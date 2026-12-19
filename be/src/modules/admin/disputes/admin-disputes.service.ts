import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { BookingStatus, ContractStatus, DisputeStatus, ExcessStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { PaymentsService } from '../../payments/payments.service';
import { RefundService } from '../../payments/refund.service';
import { paginate, skipTake } from '../../../common/dto/pagination.dto';
import { toNumber } from '../../../common/money.util';
import { loadPresentedContract } from '../../contracts/contracts.present';
import { suggestLateFee } from '../../booking/late-fee.util';
import { suggestResolution } from '../../disputes/dispute-rules';
import { RequestContext } from '../../../common/request-context';
import {
  ListDisputesQueryDto, ResolveDisputeDto, UpdateDisputeExcessDto, UpdateDisputePriorityDto, UpdateDisputeStatusDto,
} from './dto/admin-disputes.dto';

const CLOSED: DisputeStatus[] = [DisputeStatus.RESOLVED, DisputeStatus.REJECTED];
const REFUNDABLE: BookingStatus[] = [
  BookingStatus.PENDING_APPROVAL, BookingStatus.CONFIRMED, BookingStatus.IN_PROGRESS,
  BookingStatus.COMPLETED, BookingStatus.CANCELLED, BookingStatus.DISPUTED,
];

const PARTIES = {
  booking: {
    select: {
      id: true, totalPrice: true,
      traveler: { select: { id: true, name: true } },
      listing: { select: { title: true, provider: { select: { id: true, name: true, providerProfile: { select: { shopName: true } } } } } },
    },
  },
} satisfies Prisma.DisputeInclude;

type DisputeWithParties = Prisma.DisputeGetPayload<{ include: typeof PARTIES }>;

function toItem(d: DisputeWithParties) {
  const p = d.booking.listing.provider;
  return {
    id: d.id, bookingId: d.bookingId, listingTitle: d.booking.listing.title, type: d.type, status: d.status, priority: d.priority,
    traveler: d.booking.traveler,
    provider: { id: p.id, name: p.name, shopName: p.providerProfile?.shopName ?? null },
    amount: toNumber(d.booking.totalPrice), requestedAmount: toNumber(d.requestedAmount),
    refundAmount: toNumber(d.refundAmount),
    reason: d.reason, createdAt: d.createdAt,
  };
}

@Injectable()
export class AdminDisputesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly refunds: RefundService,
    private readonly payments: PaymentsService,
  ) {}

  async list(q: ListDisputesQueryDto) {
    const search = q.search?.trim();
    // Mã hiển thị là 8 hoặc 12 ký tự cuối của ID (#TC-XXXXXXXX, #XXXXXXXXXXXX); gõ mã đó cũng phải tìm ra.
    const code = search?.replace(/^#?(TC-|GD-)?/i, '').toLowerCase();
    const byCode = code && code.length >= 6 ? [{ id: { endsWith: code } }, { bookingId: { endsWith: code } }] : [];
    const contains = (s: string) => ({ contains: s, mode: 'insensitive' as const });
    const where: Prisma.DisputeWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.type ? { type: q.type } : {}),
      ...(q.priority ? { priority: q.priority } : {}),
      ...(search
        ? { OR: [
            { id: search },
            { bookingId: search },
            ...byCode,
            { booking: { listing: { title: contains(search) } } },
            { booking: { traveler: { name: contains(search) } } },
            { booking: { listing: { provider: { name: contains(search) } } } },
          ] }
        : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.dispute.findMany({ where, include: PARTIES, orderBy: [{ status: 'asc' }, { createdAt: 'desc' }, { priority: 'desc' }], ...skipTake(q) }),
      this.prisma.dispute.count({ where }),
    ]);
    return paginate(rows.map(toItem), total, q);
  }

  async stats() {
    const [groups, open] = await Promise.all([
      this.prisma.dispute.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.$queryRaw<{ total: Prisma.Decimal | null }[]>`
        SELECT SUM(b."totalPrice") AS total FROM "Dispute" d JOIN "Booking" b ON b.id = d."bookingId"
        WHERE d."status"::text NOT IN ('RESOLVED', 'REJECTED')`,
    ]);
    const byStatus = Object.fromEntries(Object.values(DisputeStatus).map((s) => [s, 0])) as Record<DisputeStatus, number>;
    for (const g of groups) byStatus[g.status] = g._count._all;
    return { byStatus, openAmount: toNumber(open[0]?.total ?? null) ?? 0 };
  }

  async detail(id: string) {
    const d = await this.prisma.dispute.findUnique({
      where: { id },
      include: {
        ...PARTIES,
        openedBy: { select: { id: true, name: true } },
        handledBy: { select: { id: true, name: true } },
        submissions: { orderBy: { createdAt: 'asc' }, include: { user: { select: { id: true, name: true } } } },
      },
    });
    if (!d) throw new NotFoundException({ code: 'DISPUTE_NOT_FOUND', message: 'Không tìm thấy tranh chấp.' });
    const booking = await this.prisma.booking.findUniqueOrThrow({
      where: { id: d.bookingId },
      include: {
        listing: { select: { id: true, title: true, location: true, marketValue: true, provider: { select: { name: true } } } },
        traveler: { select: { name: true } },
        payment: true,
        contract: { select: { status: true, terms: true, penaltyRules: true, productConditionNote: true, travelerSignedAt: true, providerSignedAt: true, checkInPhotos: true, checkOutPhotos: true } },
      },
    });
    const history = await this.prisma.auditLog.findMany({
      where: { entityType: 'Dispute', entityId: id },
      orderBy: { createdAt: 'asc' },
      include: { actor: { select: { id: true, name: true } } },
    });
    const presentedContract = booking.contract ? await loadPresentedContract(this.prisma, d.bookingId) : null;
    return {
      ...toItem(d),
      description: d.description, resolution: d.resolution, penaltyAmount: toNumber(d.deductedFromDeposit),
      openedBy: d.openedBy, handledBy: d.handledBy, resolvedAt: d.resolvedAt,
      booking: {
        id: booking.id, status: booking.status, startDate: booking.startDate, endDate: booking.endDate,
        totalPrice: toNumber(booking.totalPrice), listing: { id: booking.listing.id, title: booking.listing.title, location: booking.listing.location },
        travelerName: booking.traveler.name, providerName: booking.listing.provider.name,
      },
      payment: booking.payment
        ? {
            id: booking.payment.id, amount: toNumber(booking.payment.totalAmount), platformFee: toNumber(booking.payment.platformFee),
            refundedAmount: toNumber(booking.payment.refundedAmount),
            status: booking.payment.status, method: booking.payment.gateway, transactionId: booking.payment.gatewayTransId,
          }
        : null,
      contract: presentedContract ? { ...booking.contract, ...presentedContract } : booking.contract,
      history,
      lateFee: suggestLateFee(booking),
      scenario: d.scenario, respondByAt: d.respondByAt, slaDueAt: d.slaDueAt,
      deductedFromDeposit: toNumber(d.deductedFromDeposit), excessAmount: toNumber(d.excessAmount), excessStatus: d.excessStatus,
      // Admin xem khi Staff bị nêu tên trong tranh chấp: true = đã làm đủ quy trình, thiệt hại không quy cho Staff
      staffProcedureOk: booking.staffProcedureOk ?? null,
      hasStaff: !!booking.assignedStaffId,
      securityDeposit: {
        status: booking.securityDepositStatus, held: toNumber(booking.payment?.securityDepositPaid ?? null),
        deducted: toNumber(booking.securityDepositDeducted),
      },
      submissions: d.submissions.map((x) => ({
        id: x.id, side: x.side, authorName: x.user.name, statement: x.statement, photoUrls: x.photoUrls,
        amount: toNumber(x.amount), agrees: x.agrees, createdAt: x.createdAt,
      })),
      suggestion: d.scenario
        ? suggestResolution({
            scenario: d.scenario, requestedAmount: toNumber(d.requestedAmount), marketValue: toNumber(booking.listing.marketValue),
            lateFee: suggestLateFee(booking)?.amount ?? null,
            advanceAmount: toNumber(booking.depositAmount) ?? 0,
            rentalPaid: booking.payment?.rentalPaidAt ? toNumber(booking.payment.rentalAmount) ?? 0 : 0,
            securityHeld: toNumber(booking.payment?.securityDepositPaid ?? null) ?? 0,
            securityDeducted: toNumber(booking.securityDepositDeducted) ?? 0,
          })
        : null,
    };
  }

  private async loadOpen(tx: Prisma.TransactionClient, id: string) {
    const d = await tx.dispute.findUnique({
      where: { id },
      include: {
        booking: {
          select: {
            id: true, status: true, checkedInAt: true, checkedOutAt: true, travelerId: true,
            listing: { select: { providerId: true, title: true } },
            payment: { select: { totalAmount: true } },
          },
        },
      },
    });
    if (!d) throw new NotFoundException({ code: 'DISPUTE_NOT_FOUND', message: 'Không tìm thấy tranh chấp.' });
    if (CLOSED.includes(d.status))
      throw new ConflictException({ code: 'DISPUTE_CLOSED', message: 'Tranh chấp đã đóng, không thể thay đổi.' });
    return d;
  }

  async changeStatus(id: string, dto: UpdateDisputeStatusDto, ctx: RequestContext) {
    return this.prisma.$transaction(async (tx) => {
      const d = await this.loadOpen(tx, id);
      const updated = await tx.dispute.update({
        where: { id },
        data: { status: dto.status, handledById: d.handledById ?? ctx.actorId },
      });
      await this.audit.log(tx, ctx, {
        action: 'DISPUTE_STATUS_CHANGED', entityType: 'Dispute', entityId: id,
        before: { status: d.status }, after: { status: updated.status, note: dto.note ?? null },
      });
      return { id, status: updated.status };
    });
  }

  async changePriority(id: string, dto: UpdateDisputePriorityDto, ctx: RequestContext) {
    return this.prisma.$transaction(async (tx) => {
      const d = await this.loadOpen(tx, id);
      const updated = await tx.dispute.update({
        where: { id },
        data: { priority: dto.priority, handledById: d.handledById ?? ctx.actorId },
      });
      await this.audit.log(tx, ctx, {
        action: 'DISPUTE_PRIORITY_CHANGED', entityType: 'Dispute', entityId: id,
        before: { priority: d.priority }, after: { priority: updated.priority },
      });
      return { id, priority: updated.priority };
    });
  }

  async setExcess(id: string, dto: UpdateDisputeExcessDto, ctx: RequestContext) {
    return this.prisma.$transaction(async (tx) => {
      const d = await tx.dispute.findUnique({ where: { id }, select: { excessAmount: true, excessStatus: true } });
      if (!d) throw new NotFoundException({ code: 'DISPUTE_NOT_FOUND', message: 'Không tìm thấy tranh chấp.' });
      if (d.excessStatus !== ExcessStatus.OUTSTANDING)
        throw new ConflictException({ code: 'NO_OUTSTANDING_EXCESS', message: 'Tranh chấp này không có công nợ cần xử lý.' });
      const updated = await tx.dispute.update({ where: { id }, data: { excessStatus: dto.status } });
      await this.audit.log(tx, ctx, {
        action: 'DISPUTE_EXCESS_UPDATED', entityType: 'Dispute', entityId: id,
        before: { excessStatus: d.excessStatus }, after: { excessStatus: updated.excessStatus, note: dto.note ?? null },
      });
      return { id, excessStatus: updated.excessStatus };
    });
  }

  async resolve(id: string, dto: ResolveDisputeDto, ctx: RequestContext) {
    let completedBookingId: string | null = null;
    const result = await this.prisma.$transaction(async (tx) => {
      const d = await this.loadOpen(tx, id);
      const refund = dto.refundAmount;
      const paid = d.booking.payment?.totalAmount;
      const fullRefund = refund !== undefined && !!paid && new Prisma.Decimal(refund).gte(paid);
      if (refund !== undefined) {
        if (dto.outcome === 'REJECTED' || !paid || new Prisma.Decimal(refund).gt(paid))
          throw new BadRequestException({
            code: 'INVALID_REFUND_AMOUNT',
            message: 'Số tiền hoàn không hợp lệ (chỉ khi chấp nhận, và không vượt quá số đã thanh toán).',
          });
        if (!REFUNDABLE.includes(d.booking.status))
          throw new ConflictException({ code: 'BOOKING_NOT_REFUNDABLE', message: `Đơn thuê ở trạng thái ${d.booking.status} không thể hoàn tiền.` });
        await this.refunds.refundDispute(tx, d.booking.id, refund, `Hoàn tiền do tranh chấp đơn thuê “${d.booking.listing.title}”`);
      }

      // Bồi thường lấy từ cọc bảo đảm; phần vượt cọc không thu hộ qua ví mà ghi thành công nợ có hồ sơ
      const penalty = dto.penaltyAmount;
      let deducted = 0;
      let excess = 0;
      if (penalty !== undefined) {
        if (dto.outcome === 'REJECTED')
          throw new BadRequestException({ code: 'INVALID_PENALTY_AMOUNT', message: 'Chỉ bồi thường khi chấp nhận tranh chấp.' });
        ({ deducted, excess } = await this.refunds.deductSecurityDeposit(tx, d.booking.id, penalty, id));
      }

      // Money moves now, so a refund goes straight to REFUNDED instead of waiting in REFUNDING.
      // A DISPUTED booking that keeps some or all of its money resumes where the dispute interrupted it,
      // and a finished rental completes so the provider's commission split finally runs.
      let nextStatus = refund !== undefined ? BookingStatus.REFUNDED : d.booking.status;
      if (d.booking.status === BookingStatus.DISPUTED && !fullRefund) {
        nextStatus = d.booking.checkedOutAt ? BookingStatus.COMPLETED
          : d.booking.checkedInAt ? BookingStatus.IN_PROGRESS : BookingStatus.CONFIRMED;
        if (nextStatus === BookingStatus.COMPLETED) completedBookingId = d.booking.id;
      }
      // Đơn đã hoàn tiền thì không còn bước chia tiền sau cửa sổ khiếu nại, nên cọc phải được trả lại ngay tại đây
      if (nextStatus === BookingStatus.REFUNDED)
        await this.refunds.settleSecurityDeposit(tx, d.booking.id, 'Hoàn cọc bảo đảm đơn thuê');
      if (nextStatus !== d.booking.status) {
        await tx.booking.update({ where: { id: d.booking.id }, data: { status: nextStatus } });
        if (d.booking.status === BookingStatus.DISPUTED) {
          const contractStatus = nextStatus === BookingStatus.IN_PROGRESS || nextStatus === BookingStatus.CONFIRMED
            ? ContractStatus.ACTIVE : ContractStatus.CLOSED;
          await tx.contract.updateMany({ where: { bookingId: d.booking.id }, data: { status: contractStatus } });
        }
      }
      const updated = await tx.dispute.update({
        where: { id },
        data: {
          status: dto.outcome,
          resolution: dto.resolution,
          refundAmount: refund !== undefined ? new Prisma.Decimal(refund) : null,
          resolvedAt: new Date(),
          handledById: d.handledById ?? ctx.actorId,
          deductedFromDeposit: new Prisma.Decimal(deducted),
          excessAmount: new Prisma.Decimal(excess),
          excessStatus: excess > 0 ? ExcessStatus.OUTSTANDING : ExcessStatus.NONE,
        },
      });
      await this.audit.log(tx, ctx, {
        action: dto.outcome === 'RESOLVED' ? 'DISPUTE_RESOLVED' : 'DISPUTE_REJECTED',
        entityType: 'Dispute', entityId: id,
        before: { status: d.status, bookingStatus: d.booking.status },
        after: {
          status: updated.status, resolution: updated.resolution, refundAmount: refund ?? null,
          penaltyAmount: penalty ?? null, deductedFromDeposit: deducted, excessAmount: excess, bookingStatus: nextStatus,
        },
      });
      return { id, status: updated.status, refundAmount: toNumber(updated.refundAmount), resolvedAt: updated.resolvedAt };
    });
    // Queued after commit so the worker sees the COMPLETED booking and the recorded refund
    if (completedBookingId) await this.payments.onBookingCompleted(completedBookingId, { immediate: true });
    return result;
  }
}
