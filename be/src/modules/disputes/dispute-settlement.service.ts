import { Injectable } from '@nestjs/common';
import { BookingStatus, ContractStatus, DisputeStatus, ExcessStatus, NotificationType, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RequestContext } from '../../common/request-context';
import { suggestLateFee } from '../booking/late-fee.util';
import { PaymentsService } from '../payments/payments.service';
import { RefundService } from '../payments/refund.service';
import { suggestResolution } from './dispute-rules';

const REFUNDABLE: BookingStatus[] = [
  BookingStatus.PENDING_APPROVAL, BookingStatus.CONFIRMED, BookingStatus.IN_PROGRESS,
  BookingStatus.COMPLETED, BookingStatus.CANCELLED, BookingStatus.DISPUTED,
];

/** Hai bên đã đồng ý nên áp dụng ngay kết quả theo bảng quy tắc, không cần Admin duyệt. */
@Injectable()
export class DisputeSettlementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly refunds: RefundService,
    private readonly payments: PaymentsService,
  ) {}

  /**
   * Trả về null khi không tự giải quyết được (thiếu tình huống, số tiền hoàn không hợp lệ...) để người gọi chuyển lên Admin.
   * `completedBookingId` có giá trị thì phải gọi `afterCommit` sau khi transaction commit.
   */
  async settleAgreed(
    tx: Prisma.TransactionClient, disputeId: string, ctx: RequestContext,
  ): Promise<{ completedBookingId: string | null } | null> {
    const d = await tx.dispute.findUniqueOrThrow({
      where: { id: disputeId },
      include: {
        booking: {
          include: {
            listing: { select: { providerId: true, title: true, marketValue: true } },
            payment: true,
          },
        },
      },
    });
    if (!d.scenario) return null;
    const b = d.booking;

    const suggestion = suggestResolution({
      scenario: d.scenario,
      requestedAmount: d.requestedAmount == null ? null : Number(d.requestedAmount),
      marketValue: b.listing.marketValue == null ? null : Number(b.listing.marketValue),
      lateFee: suggestLateFee(b)?.amount ?? null,
      advanceAmount: Number(b.depositAmount),
      rentalPaid: b.payment?.rentalPaidAt ? Number(b.payment.rentalAmount) : 0,
      securityHeld: Number(b.payment?.securityDepositPaid ?? 0),
      securityDeducted: Number(b.securityDepositDeducted),
    });
    const refund = suggestion.refundAmount > 0 ? suggestion.refundAmount : undefined;
    const penalty = suggestion.compensation > 0 ? suggestion.compensation : undefined;
    if (refund === undefined && penalty === undefined) return null;

    const paid = b.payment?.totalAmount;
    if (refund !== undefined) {
      if (!paid || new Prisma.Decimal(refund).gt(paid) || !REFUNDABLE.includes(b.status)) return null;
      await this.refunds.refundDispute(tx, b.id, refund, `Hoàn tiền do tranh chấp đơn thuê “${b.listing.title}”`);
    }
    const fullRefund = refund !== undefined && !!paid && new Prisma.Decimal(refund).gte(paid);

    let deducted = 0;
    let excess = 0;
    if (penalty !== undefined) ({ deducted, excess } = await this.refunds.deductSecurityDeposit(tx, b.id, penalty, disputeId));

    let completedBookingId: string | null = null;
    let nextStatus = refund !== undefined ? BookingStatus.REFUNDED : b.status;
    if (b.status === BookingStatus.DISPUTED && !fullRefund) {
      nextStatus = b.checkedOutAt ? BookingStatus.COMPLETED : b.checkedInAt ? BookingStatus.IN_PROGRESS : BookingStatus.CONFIRMED;
      if (nextStatus === BookingStatus.COMPLETED) completedBookingId = b.id;
    }
    if (nextStatus === BookingStatus.REFUNDED)
      await this.refunds.settleSecurityDeposit(tx, b.id, 'Hoàn cọc bảo đảm đơn thuê');
    if (nextStatus !== b.status) {
      await tx.booking.update({ where: { id: b.id }, data: { status: nextStatus } });
      if (b.status === BookingStatus.DISPUTED) {
        const contractStatus = nextStatus === BookingStatus.IN_PROGRESS || nextStatus === BookingStatus.CONFIRMED
          ? ContractStatus.ACTIVE : ContractStatus.CLOSED;
        await tx.contract.updateMany({ where: { bookingId: b.id }, data: { status: contractStatus } });
      }
    }

    await tx.dispute.update({
      where: { id: disputeId },
      data: {
        status: DisputeStatus.RESOLVED,
        resolution: 'Hai bên đã thống nhất, hệ thống tự áp dụng theo quy tắc xử lý tranh chấp.',
        refundAmount: refund !== undefined ? new Prisma.Decimal(refund) : null,
        resolvedAt: new Date(),
        deductedFromDeposit: new Prisma.Decimal(deducted),
        excessAmount: new Prisma.Decimal(excess),
        excessStatus: excess > 0 ? ExcessStatus.OUTSTANDING : ExcessStatus.NONE,
      },
    });
    await tx.notification.createMany({
      data: [b.travelerId, b.listing.providerId].map((userId) => ({
        userId, type: NotificationType.BOOKING, title: 'Tranh chấp đã được giải quyết',
        body: `Hai bên đã đồng ý nên tranh chấp đơn thuê “${b.listing.title}” được xử lý ngay.${excess > 0 ? ` Phần vượt cọc ${excess.toLocaleString('vi-VN')}₫ do người thuê trả cho chủ thiết bị.` : ''}`,
        data: { disputeId, bookingId: b.id },
      })),
    });
    await this.audit.log(tx, ctx, {
      action: 'DISPUTE_RESOLVED', entityType: 'Dispute', entityId: disputeId,
      before: { status: d.status, bookingStatus: b.status },
      after: {
        status: DisputeStatus.RESOLVED, auto: true, refundAmount: refund ?? null, penaltyAmount: penalty ?? null,
        deductedFromDeposit: deducted, excessAmount: excess, bookingStatus: nextStatus,
      },
    });
    return { completedBookingId };
  }

  /** Đơn hoàn thành sau tranh chấp thì chia tiền ngay, như khi Admin giải quyết. */
  async afterCommit(completedBookingId: string | null) {
    if (completedBookingId) await this.payments.onBookingCompleted(completedBookingId, { immediate: true });
  }
}
