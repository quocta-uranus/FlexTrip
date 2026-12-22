import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  BookingStatus, ContractStatus, DisputeScenario, DisputeSide, DisputeStatus, ExcessStatus, NotificationType, Prisma, WalletTxType,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RequestContext } from '../../common/request-context';
import { readConfig } from '../system-config/read-config';
import { daysPast } from '../booking/overdue.util';
import { isBeforeRentalStart } from '../booking/booking.constants';
import { uploadImage } from '../../common/upload.util';
import { addWorkingDays, SCENARIOS } from './dispute-rules';
import { DisputeSettlementService } from './dispute-settlement.service';
import { OpenDisputeDto, SubmitDisputeDto } from './dto/disputes.dto';

export const RESPOND_WINDOW_MS = 24 * 3_600_000;
export const ACTIVE_DISPUTE: DisputeStatus[] = [
  DisputeStatus.OPEN, DisputeStatus.UNDER_REVIEW, DisputeStatus.PENDING_INFO, DisputeStatus.ESCALATED,
];

const msg = (code: string, message: string) => ({ code, message });

@Injectable()
export class DisputesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly settlement: DisputeSettlementService,
  ) {}

  /** Bên khiếu nại mở tranh chấp: phải đúng tình huống, đúng thời hạn và có ảnh bằng chứng. */
  async open(userId: string, bookingId: string, dto: OpenDisputeDto, ctx: RequestContext) {
    if (!dto.photoUrls?.length)
      throw new BadRequestException(msg('EVIDENCE_REQUIRED', 'Cần ít nhất 1 ảnh bằng chứng.'));

    return this.prisma.$transaction(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
        select: {
          id: true, status: true, travelerId: true, assignedStaffId: true, claimDeadlineAt: true,
          startDate: true, endDate: true, checkedInAt: true,
          listing: { select: { title: true, providerId: true } },
          payment: { select: { rentalPaidAt: true } },
        },
      });
      if (!booking) throw new NotFoundException(msg('BOOKING_NOT_FOUND', 'Không tìm thấy đơn thuê.'));
      const side = this.sideOf(booking, userId);
      const rule = SCENARIOS[dto.scenario];
      if (side !== rule.opener)
        throw new ForbiddenException(msg('SCENARIO_NOT_ALLOWED', `Tình huống "${rule.label}" do ${rule.opener === DisputeSide.PROVIDER ? 'chủ thiết bị' : 'người thuê'} khiếu nại.`));
      const { claim_window_hours } = await readConfig(tx, ['claim_window_hours'] as const);
      this.assertWindow(booking, dto.scenario, claim_window_hours === 0);
      if (
        (dto.scenario === DisputeScenario.DAMAGE_MINOR || dto.scenario === DisputeScenario.DAMAGE_MAJOR_OR_LOST) &&
        !dto.requestedAmount
      )
        throw new BadRequestException(msg('AMOUNT_REQUIRED', 'Cần nêu số tiền bồi thường yêu cầu.'));

      const open = await tx.dispute.count({ where: { bookingId, status: { in: ACTIVE_DISPUTE } } });
      if (open > 0) throw new ConflictException(msg('DISPUTE_ALREADY_OPEN', 'Đơn thuê này đang có tranh chấp chưa xử lý xong.'));

      const { dispute_sla_working_days } = await readConfig(tx, ['dispute_sla_working_days'] as const);
      const now = new Date();
      const respondByAt = new Date(now.getTime() + RESPOND_WINDOW_MS);
      const dispute = await tx.dispute.create({
        data: {
          bookingId, openedById: userId, type: rule.type, priority: rule.priority, status: DisputeStatus.OPEN,
          scenario: dto.scenario, reason: `${rule.label}: ${dto.statement}`.slice(0, 500),
          description: dto.statement, requestedAmount: dto.requestedAmount,
          respondByAt, slaDueAt: addWorkingDays(respondByAt, dispute_sla_working_days),
          submissions: { create: { userId, side, statement: dto.statement, photoUrls: dto.photoUrls, amount: dto.requestedAmount } },
        },
      });

      await tx.booking.update({ where: { id: bookingId }, data: { status: BookingStatus.DISPUTED } });
      await tx.contract.updateMany({ where: { bookingId }, data: { status: ContractStatus.DISPUTED } });

      const counterparty = side === DisputeSide.TRAVELER ? booking.listing.providerId : booking.travelerId;
      const notify = [counterparty, ...(booking.assignedStaffId ? [booking.assignedStaffId] : [])];
      await tx.notification.createMany({
        data: notify.map((uid) => ({
          userId: uid, type: NotificationType.BOOKING,
          title: uid === counterparty ? 'Bạn nhận được một khiếu nại' : 'Đơn bạn phụ trách có khiếu nại',
          body: `Đơn thuê "${booking.listing.title}" có khiếu nại "${rule.label}". ${uid === counterparty ? 'Hãy nộp lời khai và ảnh trong 24 giờ.' : ''}`.trim(),
          data: { bookingId, disputeId: dispute.id },
        })),
      });
      await this.audit.log(tx, ctx, {
        action: 'DISPUTE_OPENED_BY_PARTY', entityType: 'Dispute', entityId: dispute.id,
        after: { bookingId, scenario: dto.scenario, side, requestedAmount: dto.requestedAmount ?? null },
      });
      return this.present(await this.loadFull(tx, dispute.id), userId);
    });
  }

  /** Nộp thêm lời khai/ảnh. Bên bị khiếu nại phản hồi (hoặc đồng ý) thì tranh chấp chuyển lên Admin ngay. */
  async submit(userId: string, disputeId: string, dto: SubmitDisputeDto, ctx: RequestContext) {
    let completedBookingId: string | null = null;
    const result = await this.prisma.$transaction(async (tx) => {
      const dispute = await tx.dispute.findUnique({
        where: { id: disputeId },
        include: { booking: { select: { id: true, travelerId: true, listing: { select: { providerId: true, title: true } } } } },
      });
      if (!dispute) throw new NotFoundException(msg('DISPUTE_NOT_FOUND', 'Không tìm thấy tranh chấp.'));
      const side = this.sideOf(dispute.booking, userId);
      if (!ACTIVE_DISPUTE.includes(dispute.status))
        throw new ConflictException(msg('DISPUTE_CLOSED', 'Tranh chấp đã đóng, không thể nộp thêm.'));
      const isCounterparty = userId !== dispute.openedById;
      if (dto.agrees && !isCounterparty)
        throw new BadRequestException(msg('CANNOT_AGREE_OWN', 'Chỉ bên bị khiếu nại mới có thể đồng ý.'));

      const amount = dto.agrees ? (dispute.requestedAmount ? Number(dispute.requestedAmount) : undefined) : dto.amount;
      await tx.disputeSubmission.create({
        data: {
          disputeId, userId, side, statement: dto.statement, photoUrls: dto.photoUrls ?? [],
          amount, agrees: !!dto.agrees,
        },
      });

      let escalated = false;
      let settled = false;
      if (isCounterparty && dispute.status === DisputeStatus.OPEN) {
        // Bên bị khiếu nại đồng ý thì áp dụng ngay; không đồng ý (hoặc không tự xử lý được) mới chuyển Admin
        const auto = dto.agrees ? await this.settlement.settleAgreed(tx, dispute.id, ctx) : null;
        if (auto) {
          settled = true;
          completedBookingId = auto.completedBookingId;
        } else {
          await this.escalate(tx, dispute.id, dispute.booking.listing.title);
          escalated = true;
        }
      }
      await this.audit.log(tx, ctx, {
        action: 'DISPUTE_SUBMISSION_ADDED', entityType: 'Dispute', entityId: disputeId,
        after: { side, agrees: !!dto.agrees, photos: dto.photoUrls?.length ?? 0, escalated, settled },
      });
      return this.present(await this.loadFull(tx, disputeId), userId);
    });
    await this.settlement.afterCommit(completedBookingId);
    return result;
  }

  /** Traveler trả khoản vượt cọc bằng ví; tiền chuyển thẳng sang ví Provider, không đi qua escrow. */
  async payExcess(userId: string, disputeId: string, ctx: RequestContext) {
    return this.prisma.$transaction(async (tx) => {
      const d = await tx.dispute.findUnique({
        where: { id: disputeId },
        select: {
          excessAmount: true, excessStatus: true,
          booking: { select: { id: true, travelerId: true, listing: { select: { title: true, providerId: true } } } },
        },
      });
      if (!d) throw new NotFoundException(msg('DISPUTE_NOT_FOUND', 'Không tìm thấy tranh chấp.'));
      if (d.booking.travelerId !== userId)
        throw new ForbiddenException(msg('NOT_PARTICIPANT', 'Chỉ người thuê mới trả được khoản bồi thường này.'));
      const amount = Number(d.excessAmount);
      // Nhận quyền thanh toán trước để hai lần bấm liên tiếp không trừ ví hai lần
      const claimed = await tx.dispute.updateMany({
        where: { id: disputeId, excessStatus: ExcessStatus.OUTSTANDING },
        data: { excessStatus: ExcessStatus.PAID },
      });
      if (claimed.count === 0 || amount <= 0)
        throw new ConflictException(msg('NO_OUTSTANDING_EXCESS', 'Không có khoản bồi thường nào cần thanh toán.'));

      const debited = await tx.wallet.updateMany({
        where: { userId, availableBalance: { gte: amount } },
        data: { availableBalance: { decrement: amount } },
      });
      if (debited.count === 0)
        throw new BadRequestException(msg('INSUFFICIENT_BALANCE', 'Số dư ví không đủ. Vui lòng nạp thêm tiền rồi thanh toán lại.'));
      const payer = await tx.wallet.findUniqueOrThrow({ where: { userId } });
      const provider = await tx.wallet.upsert({
        where: { userId: d.booking.listing.providerId },
        create: { userId: d.booking.listing.providerId, availableBalance: amount },
        update: { availableBalance: { increment: amount } },
      });
      const note = `Bồi thường vượt cọc đơn thuê “${d.booking.listing.title}”`;
      await tx.walletTransaction.createMany({
        data: [
          { walletId: payer.walletId, type: WalletTxType.DEBIT, amount, balanceAfter: payer.availableBalance, refType: 'dispute-excess', refId: disputeId, note },
          { walletId: provider.walletId, type: WalletTxType.CREDIT, amount, balanceAfter: provider.availableBalance, refType: 'dispute-excess', refId: disputeId, note },
        ],
      });
      await tx.notification.create({
        data: {
          userId: d.booking.listing.providerId, type: NotificationType.PAYMENT, title: 'Đã nhận tiền bồi thường',
          body: `Người thuê đã trả ${amount.toLocaleString('vi-VN')}₫ bồi thường vượt cọc cho đơn “${d.booking.listing.title}”.`,
          data: { disputeId, bookingId: d.booking.id },
        },
      });
      await this.audit.log(tx, ctx, {
        action: 'DISPUTE_EXCESS_UPDATED', entityType: 'Dispute', entityId: disputeId,
        before: { excessStatus: ExcessStatus.OUTSTANDING }, after: { excessStatus: ExcessStatus.PAID, amount, via: 'WALLET' },
      });
      return this.present(await this.loadFull(tx, disputeId), userId);
    });
  }

  /** Các tranh chấp của một đơn, chỉ hai bên của đơn xem được. */
  async forBooking(userId: string, bookingId: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      select: { id: true, travelerId: true, listing: { select: { providerId: true } } },
    });
    if (!booking) throw new NotFoundException(msg('BOOKING_NOT_FOUND', 'Không tìm thấy đơn thuê.'));
    this.sideOf(booking, userId);
    const rows = await this.prisma.dispute.findMany({
      where: { bookingId }, orderBy: { createdAt: 'desc' }, include: this.fullInclude(),
    });
    return rows.map((d) => this.present(d, userId));
  }

  async uploadEvidence(file?: Express.Multer.File) {
    if (!file) throw new BadRequestException(msg('FILE_REQUIRED', 'Vui lòng chọn ảnh.'));
    if (!file.mimetype.startsWith('image/'))
      throw new BadRequestException(msg('IMAGE_REQUIRED', 'Bằng chứng phải là tệp ảnh.'));
    return { url: await uploadImage(file.buffer, `dispute-${file.originalname}`, 'listings') };
  }

  /** Chuyển lên Admin: tính lại hạn xử lý 3 ngày làm việc từ lúc Admin nhận. */
  async escalate(tx: Prisma.TransactionClient, disputeId: string, title: string) {
    const { dispute_sla_working_days } = await readConfig(tx, ['dispute_sla_working_days'] as const);
    await tx.dispute.update({
      where: { id: disputeId },
      data: { status: DisputeStatus.ESCALATED, slaDueAt: addWorkingDays(new Date(), dispute_sla_working_days) },
    });
    const admins = await tx.user.findMany({
      where: { roles: { some: { role: 'ADMIN' } }, status: 'ACTIVE' }, select: { id: true },
    });
    if (admins.length)
      await tx.notification.createMany({
        data: admins.map((a) => ({
          userId: a.id, type: NotificationType.BOOKING, title: 'Có tranh chấp cần xử lý',
          body: `Tranh chấp đơn thuê "${title}" đã chuyển lên Admin, hạn xử lý ${dispute_sla_working_days} ngày làm việc.`,
          data: { disputeId },
        })),
      });
  }

  // ─── helpers ──────────────────────────────────────────────────────────────

  private sideOf(b: { travelerId: string; listing: { providerId: string } }, userId: string): DisputeSide {
    if (b.travelerId === userId) return DisputeSide.TRAVELER;
    if (b.listing.providerId === userId) return DisputeSide.PROVIDER;
    throw new ForbiddenException(msg('NOT_PARTICIPANT', 'Bạn không thuộc đơn thuê này.'));
  }

  /** Mỗi tình huống chỉ khiếu nại được ở đúng giai đoạn của đơn, và hư hỏng phải trong cửa sổ khiếu nại. */
  private assertWindow(
    b: { status: BookingStatus; claimDeadlineAt: Date | null; startDate: Date; endDate: Date; payment: { rentalPaidAt: Date | null } | null },
    scenario: DisputeScenario,
    // Cửa sổ 0 giờ là chia tiền ngay chứ không cấm khiếu nại; bồi thường vượt cọc đã hoàn sẽ thành công nợ của khách
    claimAlwaysOpen: boolean,
  ) {
    const inClaimWindow = b.status === BookingStatus.COMPLETED
      && (claimAlwaysOpen || (!!b.claimDeadlineAt && b.claimDeadlineAt.getTime() >= Date.now()));
    // Đơn chưa hoàn thành thì cọc còn đang giữ nên khiếu nại được ngay, không cần chờ khách trả đồ
    const awaitingReturnCheck = b.status === BookingStatus.IN_PROGRESS;
    const bad = (m: string) => new ConflictException(msg('OUTSIDE_CLAIM_WINDOW', m));
    switch (scenario) {
      case DisputeScenario.DAMAGE_MINOR:
      case DisputeScenario.DAMAGE_MAJOR_OR_LOST:
        if (!inClaimWindow && !awaitingReturnCheck) throw bad('Chỉ khiếu nại hư hỏng khi đơn đang trong kỳ thuê hoặc trong thời hạn khiếu nại sau khi hoàn thành.');
        return;
      case DisputeScenario.LATE_RETURN:
        if (!(inClaimWindow || awaitingReturnCheck || (b.status === BookingStatus.IN_PROGRESS && daysPast(b.endDate) > 0)))
          throw bad('Chỉ khiếu nại trả trễ khi đơn đã quá ngày trả, hoặc trong thời hạn khiếu nại sau khi trả đồ.');
        return;
      case DisputeScenario.TRAVELER_NO_SHOW:
        if (b.status !== BookingStatus.CONFIRMED || isBeforeRentalStart(b.startDate))
          throw bad('Chỉ khiếu nại khách không đến khi đã qua ngày bắt đầu thuê mà chưa bàn giao.');
        return;
      case DisputeScenario.PROVIDER_NO_DELIVERY:
        if (b.status !== BookingStatus.CONFIRMED || isBeforeRentalStart(b.startDate))
          throw bad('Chỉ khiếu nại không giao hàng khi đã qua ngày bắt đầu thuê mà chưa bàn giao.');
        return;
    }
  }

  private fullInclude() {
    return {
      submissions: { orderBy: { createdAt: 'asc' as const }, include: { user: { select: { id: true, name: true } } } },
    } satisfies Prisma.DisputeInclude;
  }

  private loadFull(tx: Prisma.TransactionClient, id: string) {
    return tx.dispute.findUniqueOrThrow({ where: { id }, include: this.fullInclude() });
  }

  private present(d: Prisma.DisputeGetPayload<{ include: ReturnType<DisputesService['fullInclude']> }>, viewerId: string) {
    return {
      id: d.id, bookingId: d.bookingId, status: d.status, scenario: d.scenario,
      scenarioLabel: d.scenario ? SCENARIOS[d.scenario].label : null,
      requestedAmount: d.requestedAmount ? Number(d.requestedAmount) : null,
      respondByAt: d.respondByAt, slaDueAt: d.slaDueAt, resolution: d.resolution,
      deductedFromDeposit: Number(d.deductedFromDeposit), excessAmount: Number(d.excessAmount), excessStatus: d.excessStatus,
      openedByMe: d.openedById === viewerId, createdAt: d.createdAt, resolvedAt: d.resolvedAt,
      submissions: d.submissions.map((s) => ({
        id: s.id, side: s.side, authorName: s.user.name, mine: s.userId === viewerId, statement: s.statement,
        photoUrls: s.photoUrls, amount: s.amount ? Number(s.amount) : null, agrees: s.agrees, createdAt: s.createdAt,
      })),
    };
  }
}
