import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import {
  CancelledBy, BookingStatus, PaymentGateway, PaymentStatus, Prisma, RefundReason, RefundStatus,
  SecurityDepositStatus, WalletTxType,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { EscrowService } from './escrow.service';

@Injectable()
export class RefundService {
  private readonly logger = new Logger(RefundService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly escrow: EscrowService,
  ) {}

  /**
   * Trả phần cọc bảo đảm còn lại về ví traveler. Chỉ chạy khi cọc đang HELD, nên gọi lại không hoàn hai lần.
   * Cọc nằm ngoài totalAmount nên không đụng `refundedAmount` (hoa hồng tính trên totalAmount − refundedAmount).
   */
  async settleSecurityDeposit(tx: Prisma.TransactionClient, bookingId: string, why: string): Promise<number> {
    const booking = await tx.booking.findUniqueOrThrow({
      where: { id: bookingId },
      select: {
        travelerId: true, securityDepositStatus: true, securityDepositDeducted: true,
        listing: { select: { title: true } },
        payment: { select: { id: true, rentalGateway: true, securityDepositPaid: true } },
      },
    });
    const payment = booking.payment;
    if (booking.securityDepositStatus !== SecurityDepositStatus.HELD || !payment) return 0;

    const deducted = Number(booking.securityDepositDeducted);
    const refund = Math.max(0, Number(payment.securityDepositPaid) - deducted);
    const finalStatus =
      deducted <= 0 ? SecurityDepositStatus.RELEASED
        : refund <= 0 ? SecurityDepositStatus.FORFEITED : SecurityDepositStatus.PARTIALLY_DEDUCTED;

    const claimed = await tx.booking.updateMany({
      where: { id: bookingId, securityDepositStatus: SecurityDepositStatus.HELD },
      data: { securityDepositStatus: finalStatus },
    });
    if (claimed.count === 0 || refund <= 0) return 0;

    const note = `${why} “${booking.listing.title}”`;
    const wallet = await tx.wallet.upsert({
      where: { userId: booking.travelerId },
      create: { userId: booking.travelerId, availableBalance: refund },
      update: { availableBalance: { increment: refund } },
    });
    await tx.walletTransaction.create({
      data: {
        walletId: wallet.walletId, type: WalletTxType.REFUND, amount: refund,
        balanceAfter: wallet.availableBalance, refType: 'security-deposit', refId: bookingId, note,
      },
    });
    await tx.refundRecord.create({
      data: {
        paymentId: payment.id, amount: refund, reason: RefundReason.SYSTEM,
        status: RefundStatus.PROCESSED, note, processedAt: new Date(),
      },
    });
    // Chỉ cọc trả bằng ví mới nằm trong escrow (tiền qua cổng thanh toán chưa bao giờ vào escrow)
    if (payment.rentalGateway === PaymentGateway.WALLET) await this.escrow.debit(refund, tx);
    await tx.notification.create({
      data: {
        userId: booking.travelerId, type: 'PAYMENT', title: 'Đã hoàn cọc bảo đảm',
        body: `Cọc bảo đảm ${refund.toLocaleString('vi-VN')}₫ của đơn thuê “${booking.listing.title}” đã được hoàn vào ví.`,
        data: { bookingId },
      },
    });
    return refund;
  }

  /**
   * Trừ cọc bảo đảm để bồi thường cho Provider theo quyết định tranh chấp. Chỉ trừ tối đa phần cọc còn lại,
   * phần vượt trả về cho người gọi ghi thành công nợ. Phần còn lại của cọc vẫn hoàn bình thường sau đó.
   */
  async deductSecurityDeposit(
    tx: Prisma.TransactionClient, bookingId: string, amount: number, disputeId: string,
  ): Promise<{ deducted: number; excess: number }> {
    const booking = await tx.booking.findUniqueOrThrow({
      where: { id: bookingId },
      select: {
        securityDepositStatus: true, securityDepositDeducted: true,
        listing: { select: { title: true, providerId: true } },
        payment: { select: { rentalGateway: true, securityDepositPaid: true } },
      },
    });
    if (booking.securityDepositStatus !== SecurityDepositStatus.HELD || !booking.payment)
      return { deducted: 0, excess: amount };

    const remaining = Math.max(0, Number(booking.payment.securityDepositPaid) - Number(booking.securityDepositDeducted));
    const deducted = Math.min(amount, remaining);
    if (deducted > 0) {
      await tx.booking.update({ where: { id: bookingId }, data: { securityDepositDeducted: { increment: deducted } } });
      const provider = await tx.wallet.upsert({
        where: { userId: booking.listing.providerId },
        create: { userId: booking.listing.providerId, availableBalance: deducted },
        update: { availableBalance: { increment: deducted } },
      });
      await tx.walletTransaction.create({
        data: {
          walletId: provider.walletId, type: WalletTxType.CREDIT, amount: deducted, balanceAfter: provider.availableBalance,
          refType: 'dispute-deposit', refId: disputeId,
          note: `Bồi thường từ cọc bảo đảm đơn thuê “${booking.listing.title}”`,
        },
      });
      if (booking.payment.rentalGateway === PaymentGateway.WALLET) await this.escrow.debit(deducted, tx);
      await tx.notification.create({
        data: {
          userId: booking.listing.providerId, type: 'PAYMENT', title: 'Đã nhận bồi thường từ cọc',
          body: `Bạn nhận ${deducted.toLocaleString('vi-VN')}₫ bồi thường từ cọc bảo đảm đơn thuê “${booking.listing.title}”.`,
          data: { disputeId },
        },
      });
    }
    return { deducted, excess: amount - deducted };
  }

  /** Đơn huỷ thì Staff chưa làm gì, nên hoàn đủ phí kiểm định. Chỉ hoàn một lần nhờ claim trên inspectionFeePaid. */
  async refundInspectionFee(tx: Prisma.TransactionClient, bookingId: string): Promise<number> {
    const booking = await tx.booking.findUniqueOrThrow({
      where: { id: bookingId },
      select: {
        travelerId: true, listing: { select: { title: true } },
        payment: { select: { id: true, rentalGateway: true, inspectionFeePaid: true } },
      },
    });
    const payment = booking.payment;
    const fee = payment ? Number(payment.inspectionFeePaid) : 0;
    if (!payment || fee <= 0) return 0;
    const claimed = await tx.payment.updateMany({
      where: { id: payment.id, inspectionFeePaid: { gt: 0 } },
      data: { inspectionFeePaid: 0 },
    });
    if (claimed.count === 0) return 0;

    const note = `Hoàn phí giao nhận & bảo hiểm đơn thuê “${booking.listing.title}” do đơn bị huỷ`;
    const wallet = await tx.wallet.upsert({
      where: { userId: booking.travelerId },
      create: { userId: booking.travelerId, availableBalance: fee },
      update: { availableBalance: { increment: fee } },
    });
    await tx.walletTransaction.create({
      data: {
        walletId: wallet.walletId, type: WalletTxType.REFUND, amount: fee,
        balanceAfter: wallet.availableBalance, refType: 'inspection-fee', refId: bookingId, note,
      },
    });
    await tx.refundRecord.create({
      data: { paymentId: payment.id, amount: fee, reason: RefundReason.CANCELLATION, status: RefundStatus.PROCESSED, note, processedAt: new Date() },
    });
    if (payment.rentalGateway === PaymentGateway.WALLET) await this.escrow.debit(fee, tx);
    return fee;
  }

  /** Hết cửa sổ khiếu nại mà không có tranh chấp: hoàn cọc cho traveler. */
  async releaseSecurityDeposit(bookingId: string) {
    return this.prisma.$transaction((tx) => this.settleSecurityDeposit(tx, bookingId, 'Hoàn cọc bảo đảm đơn thuê'));
  }

  /** Pays an admin-approved dispute refund into the traveler's wallet inside the caller's transaction */
  async refundDispute(tx: Prisma.TransactionClient, bookingId: string, amount: number, note: string) {
    const booking = await tx.booking.findUniqueOrThrow({
      where: { id: bookingId },
      select: { travelerId: true, payment: true },
    });
    const payment = booking.payment;
    if (!payment) throw new BadRequestException('Đơn thuê chưa có thanh toán để hoàn tiền');

    // A wallet-paid deposit is still frozen until the balance is paid, so the hold ends with the refund
    const depositStillFrozen = payment.gateway === PaymentGateway.WALLET && !payment.rentalPaidAt;
    const wallet = await tx.wallet.upsert({
      where: { userId: booking.travelerId },
      create: { userId: booking.travelerId, availableBalance: amount },
      update: {
        availableBalance: { increment: amount },
        ...(depositStillFrozen ? { frozenBalance: { decrement: Number(payment.depositAmount) } } : {}),
      },
    });
    await tx.walletTransaction.create({
      data: {
        walletId: wallet.walletId, type: WalletTxType.REFUND, amount,
        balanceAfter: wallet.availableBalance, refType: 'booking', refId: bookingId, note,
      },
    });
    await tx.refundRecord.create({
      data: {
        paymentId: payment.id, amount, reason: RefundReason.DISPUTE,
        status: RefundStatus.PROCESSED, note, processedAt: new Date(),
      },
    });
    const refunded = Number(payment.refundedAmount) + amount;
    await tx.payment.update({
      where: { id: payment.id },
      data: {
        refundedAmount: refunded,
        ...(refunded >= Number(payment.totalAmount) ? { status: PaymentStatus.REFUNDED } : {}),
      },
    });
  }

  async processCancellationRefund(
    bookingId: string,
    cancelledBy: CancelledBy,
    bookingStatus: BookingStatus,
  ) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: { payment: true, listing: { select: { providerId: true, title: true } } },
    });
    if (!booking?.payment) return;

    await this.prisma.$transaction((tx) => this.refundInspectionFee(tx, bookingId));

    const depositAmount = Number(booking.payment.depositAmount);
    const rentalAmount = Number(booking.payment.rentalAmount);
    // Tiền thuê chỉ thu sau khi provider duyệt nên có thể chưa trả khi huỷ
    const rentalPaid = !!booking.payment.rentalPaidAt;
    const totalPaid = depositAmount + (rentalPaid ? rentalAmount : 0);
    const depositStillFrozen = booking.payment.gateway === PaymentGateway.WALLET && !rentalPaid;
    const daysUntilStart = Math.ceil(
      (booking.startDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24),
    );

    const refundAmount = this.calculateRefund({
      cancelledBy,
      bookingStatus,
      totalPaid,
      depositAmount,
      rentalAmount: rentalPaid ? rentalAmount : 0,
      daysUntilStart,
    });

    // Cọc bảo đảm chưa dùng tới nên luôn hoàn đủ khi đơn bị huỷ, không chịu phạt huỷ
    if (refundAmount <= 0) {
      await this.releaseSecurityDeposit(bookingId);
      return;
    }

    const refunded = await this.prisma.$transaction(async (tx) => {
      const wallet = await tx.wallet.upsert({
        where: { userId: booking.travelerId },
        create: { userId: booking.travelerId, availableBalance: refundAmount },
        update: {
          availableBalance: { increment: refundAmount },
          // A wallet-paid deposit is still frozen until the balance is paid, so the hold ends with the cancellation
          ...(depositStillFrozen ? { frozenBalance: { decrement: depositAmount } } : {}),
        },
      });

      await tx.walletTransaction.create({
        data: {
          walletId: wallet.walletId,
          type: WalletTxType.REFUND,
          amount: refundAmount,
          balanceAfter: wallet.availableBalance,
          refType: 'booking',
          refId: bookingId,
          note: `Hoàn tiền hủy đơn thuê “${booking.listing.title}”`,
        },
      });

      await tx.refundRecord.create({
        data: {
          paymentId: booking.payment!.id,
          amount: refundAmount,
          reason: RefundReason.CANCELLATION,
          status: RefundStatus.PROCESSED,
          processedAt: new Date(),
        },
      });

      await tx.payment.update({
        where: { id: booking.payment!.id },
        data: { refundedAmount: { increment: refundAmount } },
      });
      return refundAmount + (await this.settleSecurityDeposit(tx, bookingId, 'Hoàn cọc bảo đảm đơn bị huỷ'));
    });

    return refunded;
  }

  private calculateRefund(params: {
    cancelledBy: CancelledBy;
    bookingStatus: BookingStatus;
    totalPaid: number;
    depositAmount: number;
    rentalAmount: number;
    daysUntilStart: number;
  }): number {
    const { cancelledBy, bookingStatus, totalPaid, depositAmount, rentalAmount, daysUntilStart } = params;

    // Provider cancels → full refund to traveler
    if (cancelledBy === CancelledBy.PROVIDER) return totalPaid;

    // System cancels (hold expired, etc.) → full refund
    if (cancelledBy === CancelledBy.SYSTEM) return totalPaid;

    // Traveler cancels before approval → full refund
    if (bookingStatus === BookingStatus.PENDING_APPROVAL) return totalPaid;

    // Traveler cancels after confirmation
    if (cancelledBy === CancelledBy.TRAVELER) {
      if (daysUntilStart > 7) return totalPaid;             // >7 days: full refund
      if (daysUntilStart > 3) return rentalAmount;           // 4–7 days: return rental, forfeit deposit
      if (daysUntilStart > 0) return 0;                      // ≤3 days: forfeit everything
      return 0;                                               // after start: no refund
    }

    return 0;
  }
}
