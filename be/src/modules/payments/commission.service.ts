import { Injectable, NotFoundException } from '@nestjs/common';
import { LedgerStatus, PaymentGateway, WalletTxType } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { EscrowService } from './escrow.service';
import { COMMISSION_RATES } from './constants';
import { computeInspectionFee } from './staff-earnings.util';
import { PLATFORM_RATE_FLOOR } from '../provider-incentives/provider-incentives.constants';

@Injectable()
export class CommissionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly escrow: EscrowService,
  ) {}

  async split(bookingId: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        payment: true,
        listing: { select: { providerId: true, title: true } },
      },
    });

    if (!booking?.payment) throw new NotFoundException('Không tìm thấy thanh toán của booking');

    const existing = await this.prisma.commissionLedger.findUnique({
      where: { paymentId: booking.payment.id },
    });
    if (existing?.status === LedgerStatus.SETTLED) return existing;

    // Deposit + balance together make up the price, so the commission applies to 100% of what the
    // traveler actually kept paying (a partial dispute refund is not the provider's money)
    const totalAmount = Number(booking.payment.totalAmount) - Number(booking.payment.refundedAmount);
    // Staff chỉ được trả khi đã thật sự bàn giao và nhận lại; thiếu một lượt thì đơn tính như không có Staff
    const hasStaff = !!booking.assignedStaffId && !!booking.checkedInAt && !!booking.checkedOutAt;

    const baseRate = hasStaff ? COMMISSION_RATES.PLATFORM_BASE : COMMISSION_RATES.PLATFORM_NO_STAFF;
    // Ưu đãi hết hạn (job đêm lỗi) thì không còn hiệu lực; phần staff giữ nguyên, chỉ phí nền tảng được giảm
    const incentive = await this.prisma.providerIncentive.findUnique({ where: { providerId: booking.listing.providerId } });
    const activeDiscountPct =
      incentive?.isTopRated && incentive.validUntil.getTime() > Date.now() ? incentive.feeDiscountPct.toNumber() : 0;
    const platformRate = Math.max(baseRate - activeDiscountPct / 100, Math.min(baseRate, PLATFORM_RATE_FLOOR));
    const appliedDiscountPct = Math.round((baseRate - platformRate) * 10_000) / 100;

    const platformFee = totalAmount * platformRate;
    // B lấy từ phần sàn nên không đụng phần của Provider
    const staffValueFee = hasStaff ? totalAmount * COMMISSION_RATES.STAFF_SHARE : 0;
    const providerNet = totalAmount - platformFee - staffValueFee;

    // A + C là phí kiểm định khách trả ngoài tiền thuê: Staff nhận đủ khi làm xong, nếu không thì hoàn lại khách
    const inspectionPaid = Number(booking.payment.inspectionFeePaid);
    const staffInspection = hasStaff ? inspectionPaid : 0;
    const inspectionRefund = inspectionPaid - staffInspection;
    const highValueFee = hasStaff && staffInspection > 0
      ? Math.min(
          (await computeInspectionFee(this.prisma, {
            listingId: booking.listingId, deliveryMethod: booking.deliveryMethod, rental: 0,
          })).highValue,
          staffInspection,
        )
      : 0;
    const fixedFee = staffInspection - highValueFee;
    // staffFee ledger column stays B only, so platformFee + staffFee + providerNet still equals the rental split
    const staffFee = staffValueFee;
    const staffPayout = staffValueFee + staffInspection;

    // Escrow only holds what the traveler paid from the wallet; gateway money never entered it
    const walletPaid =
      (booking.payment.gateway === PaymentGateway.WALLET ? Number(booking.payment.depositAmount) : 0) +
      (booking.payment.rentalGateway === PaymentGateway.WALLET ? Number(booking.payment.rentalAmount) : 0) +
      // Phần giảm giá do ngân sách khuyến mãi bù vào escrow nên tính như tiền ví đã vào escrow
      Number(booking.payment.discountAmount);
    const originalTotal = Number(booking.payment.totalAmount);
    // Phí kiểm định nằm ngoài tiền thuê nên ra khỏi escrow nguyên số (cho Staff hoặc hoàn khách), không chia theo tỉ lệ
    const inspectionOut = booking.payment.rentalGateway === PaymentGateway.WALLET ? inspectionPaid : 0;
    const escrowOut =
      (originalTotal > 0 ? ((providerNet + staffValueFee) * walletPaid) / originalTotal : 0) + inspectionOut;

    const providerId = booking.listing.providerId;

    return this.prisma.$transaction(async (tx) => {
      // Provider + staff amounts flow out of escrow; the platform keeps its share (platformFee) inside it
      if (escrowOut > 0) await this.escrow.debit(escrowOut, tx);

      const providerWallet = await tx.wallet.upsert({
        where: { userId: providerId },
        create: { userId: providerId, availableBalance: providerNet },
        update: { availableBalance: { increment: providerNet } },
      });

      await tx.walletTransaction.create({
        data: {
          walletId: providerWallet.walletId,
          type: WalletTxType.COMMISSION_SPLIT,
          amount: providerNet,
          balanceAfter: providerWallet.availableBalance,
          refType: 'booking',
          refId: bookingId,
          note: `Thu nhập từ đơn thuê “${booking.listing.title}”`,
        },
      });

      if (hasStaff && booking.assignedStaffId && staffPayout > 0) {
        const staffWallet = await tx.wallet.upsert({
          where: { userId: booking.assignedStaffId },
          create: { userId: booking.assignedStaffId, availableBalance: staffPayout },
          update: { availableBalance: { increment: staffPayout } },
        });
        await tx.walletTransaction.create({
          data: {
            walletId: staffWallet.walletId,
            type: WalletTxType.COMMISSION_SPLIT,
            amount: staffPayout,
            balanceAfter: staffWallet.availableBalance,
            refType: 'booking',
            refId: bookingId,
            note: `Hoa hồng staff từ đơn thuê “${booking.listing.title}”`,
          },
        });
      }

      if (inspectionRefund > 0) {
        const traveler = await tx.wallet.upsert({
          where: { userId: booking.travelerId },
          create: { userId: booking.travelerId, availableBalance: inspectionRefund },
          update: { availableBalance: { increment: inspectionRefund } },
        });
        await tx.walletTransaction.create({
          data: {
            walletId: traveler.walletId,
            type: WalletTxType.REFUND,
            amount: inspectionRefund,
            balanceAfter: traveler.availableBalance,
            refType: 'inspection-fee',
            refId: bookingId,
            note: `Hoàn phí giao nhận & bảo hiểm đơn “${booking.listing.title}” vì không có nhân viên bàn giao`,
          },
        });
      }

      await tx.payment.update({
        where: { id: booking.payment!.id },
        data: { platformFee, staffFee, providerNet },
      });

      return tx.commissionLedger.upsert({
        where: { paymentId: booking.payment!.id },
        create: {
          paymentId: booking.payment!.id,
          bookingId,
          platformFee,
          staffFee,
          staffFixedFee: fixedFee,
          staffValueFee,
          staffHighValueFee: highValueFee,
          providerNet,
          staffUserId: hasStaff ? booking.assignedStaffId : null,
          platformRate,
          incentiveDiscountPct: appliedDiscountPct,
          status: LedgerStatus.SETTLED,
          settledAt: new Date(),
        },
        update: {
          status: LedgerStatus.SETTLED,
          settledAt: new Date(),
          platformFee,
          staffFee,
          staffFixedFee: fixedFee,
          staffValueFee,
          staffHighValueFee: highValueFee,
          providerNet,
          platformRate,
          incentiveDiscountPct: appliedDiscountPct,
        },
      });
    });
  }
}
