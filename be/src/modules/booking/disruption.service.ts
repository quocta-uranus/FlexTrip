import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import {
  BookingStatus, CancelledBy, DisruptionStatus, ListingStatus, NotificationType, VoucherSource,
} from '@prisma/client';
import { Queue } from 'bullmq';
import { PrismaService } from '../../prisma/prisma.service';
import { AvailabilityService } from '../availability/availability.service';
import { PaymentsService } from '../payments/payments.service';
import { VouchersService } from '../vouchers/vouchers.service';
import { issuePersonalVoucher } from '../vouchers/issue-personal-voucher';
import { BOOKING_QUEUE, BookingJob } from './booking.constants';
import { vietnamToday } from './overdue.util';

export const DISRUPTION_WINDOW_MS = 24 * 60 * 60 * 1000;
// Voucher bù bằng 10% giá trị đơn bị huỷ
export const COMPENSATION_VOUCHER_RATE = 0.1;
const COMPENSATION_BUDGET_ID = 'late-return-compensation';
const MAX_ALTERNATIVES = 3;
const PRICE_BAND = 0.2;
const DAY_MS = 86_400_000;

export type DisruptionChoice = 'SWAP' | 'REFUND' | 'VOUCHER';

const AFFECTABLE: BookingStatus[] = [BookingStatus.CONFIRMED, BookingStatus.PENDING_APPROVAL];

@Injectable()
export class DisruptionService {
  private readonly logger = new Logger(DisruptionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly availability: AvailabilityService,
    @InjectQueue(BOOKING_QUEUE) private readonly queue: Queue,
    private readonly payments: PaymentsService,
    private readonly vouchers: VouchersService,
  ) {}

  /**
   * Gọi với đơn đang trễ. Chỉ đơn kế tiếp bắt đầu muộn nhất vào ngày mai mới bị ảnh hưởng: các đơn còn xa
   * hoặc có ngày đệm đủ rộng không nhận thông báo thừa.
   */
  async detect(late: { id: string; listingId: string; endDate: Date }, now: Date = new Date()) {
    const horizon = new Date(vietnamToday(now).getTime() + DAY_MS);
    const next = await this.prisma.booking.findMany({
      where: {
        listingId: late.listingId,
        id: { not: late.id },
        status: { in: AFFECTABLE },
        disruptionStatus: DisruptionStatus.NONE,
        startDate: { gte: late.endDate, lte: horizon },
      },
      select: { id: true, travelerId: true, listing: { select: { title: true } } },
    });

    const deadline = new Date(now.getTime() + DISRUPTION_WINDOW_MS);
    for (const b of next) {
      const { count } = await this.prisma.booking.updateMany({
        where: { id: b.id, disruptionStatus: DisruptionStatus.NONE },
        data: { disruptionStatus: DisruptionStatus.AFFECTED, disruptedByBookingId: late.id, disruptionDeadlineAt: deadline },
      });
      if (count === 0) continue;
      await this.prisma.notification.create({
        data: {
          userId: b.travelerId, type: NotificationType.BOOKING,
          title: 'Thiết bị bạn đặt đang được trả muộn',
          body: `Thiết bị "${b.listing.title}" chưa được người thuê trước trả lại. Hãy chọn một trong ba phương án (đổi thiết bị, hoàn 100%, nhận voucher) trong 24 giờ, nếu không FlexTrip sẽ hoàn 100% cho bạn.`,
          data: { bookingId: b.id, disruption: true },
        },
      });
      await this.queue.add(
        BookingJob.DISRUPTION_EXPIRY, { bookingId: b.id },
        { delay: DISRUPTION_WINDOW_MS, jobId: `disruption-${b.id}`, removeOnComplete: true },
      );
    }
    return next.length;
  }

  async options(bookingId: string, travelerId: string) {
    const b = await this.loadAffected(bookingId, travelerId, { allowCleared: true });
    const alternatives = b.disruptionStatus === DisruptionStatus.AFFECTED ? await this.alternatives(b) : [];
    return {
      status: b.disruptionStatus,
      deadlineAt: b.disruptionDeadlineAt,
      causeBookingId: b.disruptedByBookingId,
      voucherValue: Math.round(Number(b.totalPrice) * COMPENSATION_VOUCHER_RATE),
      alternatives,
    };
  }

  async choose(bookingId: string, travelerId: string, choice: DisruptionChoice) {
    const b = await this.loadAffected(bookingId, travelerId);
    if (b.disruptionStatus !== DisruptionStatus.AFFECTED)
      throw new BadRequestException('Đơn này không cần chọn phương án');
    if (await this.clearIfReturned(b)) return { status: DisruptionStatus.NONE, message: 'Thiết bị đã được trả, đơn của bạn giữ nguyên.' };

    const status = choice === 'REFUND' ? DisruptionStatus.REFUNDED : choice === 'VOUCHER' ? DisruptionStatus.VOUCHERED : DisruptionStatus.SWAPPED;
    const alternatives = choice === 'SWAP' ? await this.alternatives(b) : [];
    await this.cancelAndRefund(b, status, choice === 'VOUCHER');
    return {
      status,
      alternatives,
      message:
        choice === 'VOUCHER' ? 'Đã hoàn 100% và gửi voucher bù vào ví voucher của bạn.'
          : choice === 'SWAP' ? 'Đã hoàn 100%. Chọn thiết bị thay thế bên dưới để đặt lại.'
            : 'Đã hoàn 100% mọi khoản.',
    };
  }

  /** Job hết hạn 24 giờ: khách chưa chọn thì hoàn 100% để không giữ chỗ vô thời hạn. */
  async expire(bookingId: string) {
    const b = await this.prisma.booking.findUnique({ where: { id: bookingId }, include: this.include });
    if (!b || b.disruptionStatus !== DisruptionStatus.AFFECTED || !AFFECTABLE.includes(b.status)) return;
    if (await this.clearIfReturned(b)) return;
    await this.cancelAndRefund(b, DisruptionStatus.REFUNDED, false, true);
  }

  private readonly include = {
    listing: { select: { id: true, title: true, price: true, category: true, location: true, providerId: true } },
    payment: { select: { id: true } },
  } as const;

  private async loadAffected(bookingId: string, travelerId: string, opts: { allowCleared?: boolean } = {}) {
    const b = await this.prisma.booking.findUnique({ where: { id: bookingId }, include: this.include });
    if (!b) throw new NotFoundException('Đơn thuê không tồn tại');
    if (b.travelerId !== travelerId) throw new ForbiddenException();
    if (!opts.allowCleared && !AFFECTABLE.includes(b.status)) throw new BadRequestException('Đơn không còn ở trạng thái cho phép chọn');
    return b;
  }

  // Người thuê trước đã trả kịp thì đơn sau không cần đổi gì
  private async clearIfReturned(b: { id: string; travelerId: string; disruptedByBookingId: string | null; listing: { title: string } }) {
    if (!b.disruptedByBookingId) return false;
    const cause = await this.prisma.booking.findUnique({ where: { id: b.disruptedByBookingId }, select: { status: true } });
    if (cause?.status === BookingStatus.IN_PROGRESS) return false;
    await this.prisma.booking.update({
      where: { id: b.id },
      data: { disruptionStatus: DisruptionStatus.NONE, disruptedByBookingId: null, disruptionDeadlineAt: null },
    });
    await this.queue.remove(`disruption-${b.id}`).catch(() => null);
    await this.prisma.notification.create({
      data: {
        userId: b.travelerId, type: NotificationType.BOOKING, title: 'Thiết bị đã được trả',
        body: `Thiết bị "${b.listing.title}" đã được trả lại, đơn của bạn vẫn giữ nguyên.`,
        data: { bookingId: b.id },
      },
    });
    return true;
  }

  private async alternatives(b: { id: string; startDate: Date; endDate: Date; quantity: number; listing: { id: string; price: unknown; category: string; location: string } }) {
    const price = Number(b.listing.price);
    const candidates = await this.prisma.listing.findMany({
      where: {
        id: { not: b.listing.id },
        status: ListingStatus.ACTIVE,
        category: b.listing.category,
        location: b.listing.location,
        price: { gte: price * (1 - PRICE_BAND), lte: price * (1 + PRICE_BAND) },
      },
      select: { id: true, title: true, price: true, location: true, imageUrls: true },
      take: 12,
    });
    const out: typeof candidates = [];
    for (const c of candidates) {
      if (out.length >= MAX_ALTERNATIVES) break;
      const check = await this.availability.checkAvailability(c.id, b.startDate, b.endDate, b.quantity);
      if (check.available) out.push(c);
    }
    return out;
  }

  private async cancelAndRefund(
    b: { id: string; travelerId: string; status: BookingStatus; totalPrice: unknown; payment: { id: string } | null; listing: { title: string } },
    status: DisruptionStatus, withVoucher: boolean, auto = false,
  ) {
    const reason = 'Thiết bị đang được người thuê trước trả muộn';
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.booking.updateMany({
        where: { id: b.id, disruptionStatus: DisruptionStatus.AFFECTED },
        data: { status: BookingStatus.CANCELLED, cancelledBy: CancelledBy.SYSTEM, cancellationReason: reason, cancelledAt: new Date(), disruptionStatus: status },
      });
      // Hai lần gọi gần nhau (khách bấm đúng lúc job chạy) chỉ xử lý một lần
      if (count === 0) throw new BadRequestException('Đơn đã được xử lý');
      if (b.payment) await tx.payment.update({ where: { bookingId: b.id }, data: { status: 'REFUNDED' } });
      if (withVoucher) {
        const value = Math.round(Number(b.totalPrice) * COMPENSATION_VOUCHER_RATE);
        if (value > 0) {
          const voucher = await issuePersonalVoucher(tx, {
            userId: b.travelerId, name: 'Voucher bù đơn bị ảnh hưởng', description: 'Tặng khi thiết bị bạn đặt bị trả muộn',
            value, validDays: 90, source: VoucherSource.COMPENSATION, codePrefix: 'LR',
            budgetId: COMPENSATION_BUDGET_ID, budgetName: 'Bù đơn bị ảnh hưởng do trả muộn',
          });
          // Nguồn bù là phí phạt khách trả muộn và quỹ sàn; ngân sách tăng đúng bằng voucher đã cấp
          await tx.promoBudget.update({ where: { id: COMPENSATION_BUDGET_ID }, data: { totalAmount: { increment: value } } });
          await tx.notification.create({
            data: {
              userId: b.travelerId, type: NotificationType.SYSTEM, title: 'Bạn nhận được voucher bù',
              body: `Voucher ${value.toLocaleString('vi-VN')} ₫ (mã ${voucher.code}) đã có trong mục Voucher của tôi.`,
              data: { voucherId: voucher.id },
            },
          });
        }
      }
    });
    await this.queue.remove(`disruption-${b.id}`).catch(() => null);
    await this.payments.onBookingCancelled(b.id, CancelledBy.SYSTEM, b.status);
    await this.vouchers.onBookingCancelled(b.id, CancelledBy.SYSTEM);
    await this.prisma.notification.create({
      data: {
        userId: b.travelerId, type: NotificationType.BOOKING,
        title: auto ? 'Đơn đã được hoàn 100% tự động' : 'Đã xử lý đơn bị ảnh hưởng',
        body: `Đơn "${b.listing.title}" đã được huỷ không mất phí và hoàn 100% mọi khoản, kể cả cọc và phí kiểm định.`,
        data: { bookingId: b.id },
      },
    });
    this.logger.log(`Disruption resolved for ${b.id}: ${status}`);
  }
}
