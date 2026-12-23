import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { BookingStatus, HandoverMode, NotificationType, Prisma, Role, UserStatus } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { paginate, skipTake } from '../../../common/dto/pagination.dto';
import { normalizeVi } from '../../../common/text.util';
import { RequestContext } from '../../../common/request-context';
import { bookingCode, bookingCodeTail } from '../../../common/booking-code.util';
import { computeInspectionFee } from '../../payments/staff-earnings.util';
import { AdminStaffService, OPEN_BOOKING_STATUSES } from './admin-staff.service';
import { matchesSpecialty } from '../../staff/staff-specialties';
import { AssignStaffDto, ListAssignableBookingsQueryDto } from './dto/admin-staff-rules.dto';

const BOOKING_SELECT = {
  id: true, status: true, startDate: true, endDate: true, assignedStaffId: true, checkedInAt: true, createdAt: true, handoverMode: true, handoverReason: true, deliveryMethod: true,
  payment: { select: { rentalAmount: true, rentalPaidAt: true } },
  listing: { select: { id: true, title: true, location: true, category: true, providerId: true } },
  traveler: { select: { id: true, name: true } },
  assignedStaff: { select: { id: true, name: true, staffProfile: { select: { employeeCode: true } } } },
} satisfies Prisma.BookingSelect;
type BookingRow = Prisma.BookingGetPayload<{ select: typeof BOOKING_SELECT }>;

const toItem = (b: BookingRow) => ({
  id: b.id, status: b.status, createdAt: b.createdAt, handoverMode: b.handoverMode, handoverReason: b.handoverReason, startDate: b.startDate, endDate: b.endDate, listing: b.listing, traveler: b.traveler,
  assignedStaff: b.assignedStaff
    ? { id: b.assignedStaff.id, name: b.assignedStaff.name, employeeCode: b.assignedStaff.staffProfile?.employeeCode ?? null }
    : null,
});

// Traveler and provider both need to know who will hand over and take back the equipment
const notifyParties = (tx: Prisma.TransactionClient, b: BookingRow, staffName: string) =>
  Promise.all(
    [b.traveler.id, b.listing.providerId].map((userId) =>
      tx.notification.create({
        data: {
          userId,
          type: NotificationType.BOOKING,
          title: 'Đã có nhân viên phụ trách đơn thuê',
          body: `${staffName} sẽ phụ trách bàn giao và nhận lại thiết bị "${b.listing.title}".`,
          data: { bookingId: b.id },
        },
      }),
    ),
  );

const requireReason = (reason?: string) => {
  const r = reason?.trim();
  if (!r) throw new UnprocessableEntityException({ code: 'REASON_REQUIRED', message: 'Cần ghi lý do khi đổi hoặc bỏ nhân viên phụ trách.' });
  return r;
};

// Without this the previous staff keeps preparing for a booking that is no longer theirs
const notifyRemovedStaff = (tx: Prisma.TransactionClient, b: BookingRow, reason: string) =>
  tx.notification.create({
    data: {
      userId: b.assignedStaffId!,
      type: NotificationType.BOOKING,
      title: 'Bạn không còn phụ trách đơn thuê',
      body: `Admin đã rút bạn khỏi đơn thuê ${bookingCode(b.id)} — ${b.listing.title}. Lý do: ${reason}`,
      data: { bookingId: b.id },
    },
  });

@Injectable()
export class AdminStaffBookingsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly staff: AdminStaffService) {}

  async list(q: ListAssignableBookingsQueryDto) {
    const search = q.search?.trim();
    const codeTail = search ? bookingCodeTail(search) : null;
    const contains = (s: string) => ({ contains: s, mode: 'insensitive' as const });
    const where: Prisma.BookingWhereInput = {
      ...(q.assigned === true ? { assignedStaffId: { not: null } } : q.assigned === false ? { assignedStaffId: null } : {}),
      ...(q.staffId ? { assignedStaffId: q.staffId } : {}),
      // Đơn tự bàn giao không cần Staff nên không nằm trong hàng chờ gán (đơn cũ chưa có chế độ coi như cần Staff)
      AND: [{ OR: [{ handoverMode: null }, { handoverMode: HandoverMode.STAFF }] }],
      ...(q.status ? { status: q.status } : { status: { in: OPEN_BOOKING_STATUSES } }),
      ...(search
        ? { OR: [{ id: search }, ...(codeTail ? [{ id: { endsWith: codeTail } }] : []), { listing: { title: contains(search) } }, { listing: { location: contains(search) } }] }
        : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.booking.findMany({ where, select: BOOKING_SELECT, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...skipTake(q) }),
      this.prisma.booking.count({ where }),
    ]);
    return paginate(rows.map(toItem), total, q);
  }

  private async loadAssignable(tx: Prisma.TransactionClient, id: string) {
    const b = await tx.booking.findUnique({ where: { id }, select: BOOKING_SELECT });
    if (!b) throw new NotFoundException({ code: 'BOOKING_NOT_FOUND', message: 'Không tìm thấy booking.' });
    if (!OPEN_BOOKING_STATUSES.includes(b.status))
      throw new ConflictException({ code: 'BOOKING_NOT_ASSIGNABLE', message: `Đơn thuê ở trạng thái ${b.status} không thể phân công.` });
    if (b.handoverMode === HandoverMode.SELF)
      throw new ConflictException({
        code: 'SELF_HANDOVER_BOOKING',
        message: 'Đơn này hai bên tự bàn giao. Muốn gán nhân viên, hãy chuyển đơn sang chế độ có nhân viên kiểm định trước.',
      });
    return b;
  }

  /** Admin ép đơn tự bàn giao sang có Staff (chỉ khi chưa bàn giao). Không có chiều ngược lại. */
  async requireStaff(id: string, reasonInput: string | undefined, ctx: RequestContext) {
    return this.prisma.$transaction(async (tx) => {
      const b = await tx.booking.findUnique({ where: { id }, select: BOOKING_SELECT });
      if (!b) throw new NotFoundException({ code: 'BOOKING_NOT_FOUND', message: 'Không tìm thấy booking.' });
      if (b.status !== BookingStatus.CONFIRMED || b.checkedInAt)
        throw new ConflictException({ code: 'BOOKING_NOT_ASSIGNABLE', message: 'Chỉ đổi chế độ khi đơn đã xác nhận và chưa bàn giao.' });
      if (b.handoverMode === HandoverMode.STAFF) return toItem(b);
      const reason = requireReason(reasonInput);
      // Khách đã trả nốt thì không còn lúc nào thu phí kiểm định; Staff chỉ nhận phần B từ sàn
      const inspectionFee = b.payment && !b.payment.rentalPaidAt
        ? (await computeInspectionFee(tx, { listingId: b.listing.id, deliveryMethod: b.deliveryMethod, rental: Number(b.payment.rentalAmount) })).inspectionFee
        : 0;
      const updated = await tx.booking.update({
        where: { id },
        data: { handoverMode: HandoverMode.STAFF, requireStaffOverride: true, handoverReason: `Admin yêu cầu nhân viên kiểm định: ${reason}`, handoverSubmittedAt: null, inspectionFee },
        select: BOOKING_SELECT,
      });
      await tx.notification.createMany({
        data: [b.traveler.id, b.listing.providerId].map((userId) => ({
          userId, type: NotificationType.BOOKING, title: 'Đơn chuyển sang có nhân viên kiểm định',
          body: `Đơn thuê "${b.listing.title}" sẽ có nhân viên kiểm định tham gia giao nhận. Lý do: ${reason}`, data: { bookingId: id },
        })),
      });
      await this.audit.log(tx, ctx, {
        action: 'BOOKING_STAFF_REQUIRED', entityType: 'Booking', entityId: id,
        before: { handoverMode: b.handoverMode }, after: { handoverMode: HandoverMode.STAFF, reason },
      });
      return toItem(updated);
    });
  }

  async assign(id: string, dto: AssignStaffDto, ctx: RequestContext) {
    return this.prisma.$transaction(async (tx) => {
      const b = await this.loadAssignable(tx, id);
      if (b.assignedStaffId === dto.staffId) return toItem(b);
      const changing = b.assignedStaffId !== null;
      const reason = changing ? requireReason(dto.reason) : dto.reason?.trim() || undefined;
      await this.staff.assertStaffAvailable(tx, dto.staffId);
      const updated = await tx.booking.update({ where: { id }, data: { assignedStaffId: dto.staffId }, select: BOOKING_SELECT });
      await this.audit.log(tx, ctx, {
        action: 'BOOKING_STAFF_ASSIGNED', entityType: 'Booking', entityId: id,
        before: { assignedStaffId: b.assignedStaffId }, after: { assignedStaffId: dto.staffId, reason },
      });
      if (changing) await notifyRemovedStaff(tx, b, reason!);
      await tx.notification.create({
        data: {
          userId: dto.staffId,
          type: NotificationType.BOOKING,
          title: 'Đơn thuê mới được phân công',
          body: `Bạn được giao phụ trách đơn thuê ${bookingCode(id)} — ${updated.listing.title}.`,
          data: { bookingId: id },
        },
      });
      await notifyParties(tx, updated, updated.assignedStaff?.name ?? 'Nhân viên vận hành');
      return toItem(updated);
    });
  }

  async autoAssign(id: string, ctx: RequestContext) {
    return this.prisma.$transaction(async (tx) => {
      const b = await this.loadAssignable(tx, id);
      const rules = await tx.staffAssignmentRule.findMany({
        where: {
          isActive: true,
          staff: { status: UserStatus.ACTIVE, roles: { some: { role: Role.STAFF } }, staffProfile: { is: { isActive: true } } },
        },
        include: { staff: { select: { staffProfile: { select: { specialties: true } } } } },
        orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
      });
      const location = normalizeVi(b.listing.location);
      // Cùng khu vực thì ưu tiên nhân viên chuyên đúng danh mục của thiết bị
      const inRegion = rules.filter((r) => location.includes(normalizeVi(r.region)));
      const rule = inRegion.find((r) => matchesSpecialty(r.staff.staffProfile?.specialties ?? [], b.listing.category)) ?? inRegion[0];
      if (!rule)
        throw new UnprocessableEntityException({ code: 'NO_MATCHING_RULE', message: 'Không có rule phân công nào khớp với khu vực của booking.' });
      if (b.assignedStaffId === rule.staffId) return { booking: toItem(b), rule: { id: rule.id, name: rule.name } };
      const updated = await tx.booking.update({ where: { id }, data: { assignedStaffId: rule.staffId }, select: BOOKING_SELECT });
      if (b.assignedStaffId) await notifyRemovedStaff(tx, b, 'Đơn được tự động gán lại theo rule khu vực.');
      await this.audit.log(tx, ctx, {
        action: 'BOOKING_STAFF_AUTO_ASSIGNED', entityType: 'Booking', entityId: id,
        before: { assignedStaffId: b.assignedStaffId }, after: { assignedStaffId: rule.staffId, ruleId: rule.id },
      });
      await tx.notification.create({
        data: {
          userId: rule.staffId,
          type: NotificationType.BOOKING,
          title: 'Đơn thuê mới được phân công',
          body: `Bạn được tự động giao phụ trách đơn thuê ${bookingCode(id)} — ${updated.listing.title}.`,
          data: { bookingId: id },
        },
      });
      await notifyParties(tx, updated, updated.assignedStaff?.name ?? 'Nhân viên vận hành');
      return { booking: toItem(updated), rule: { id: rule.id, name: rule.name } };
    });
  }

  async unassign(id: string, reasonInput: string | undefined, ctx: RequestContext) {
    return this.prisma.$transaction(async (tx) => {
      const b = await this.loadAssignable(tx, id);
      if (!b.assignedStaffId) return toItem(b);
      // Only the assigned staff can confirm the return, so a handed-over booking must always keep one
      if (b.status === BookingStatus.IN_PROGRESS || b.checkedInAt)
        throw new ConflictException({
          code: 'CANNOT_UNASSIGN_HANDED_OVER',
          message: 'Đơn đã bàn giao nên không thể bỏ trống nhân viên phụ trách. Hãy đổi sang nhân viên khác.',
        });
      const reason = requireReason(reasonInput);
      const updated = await tx.booking.update({ where: { id }, data: { assignedStaffId: null }, select: BOOKING_SELECT });
      await this.audit.log(tx, ctx, {
        action: 'BOOKING_STAFF_UNASSIGNED', entityType: 'Booking', entityId: id,
        before: { assignedStaffId: b.assignedStaffId }, after: { assignedStaffId: null, reason },
      });
      await notifyRemovedStaff(tx, b, reason);
      return toItem(updated);
    });
  }
}
