import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BookingStatus, DisputeStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CommissionService } from '../payments/commission.service';
import { RefundService } from '../payments/refund.service';
import { OverdueService } from '../booking/overdue.service';
import { DisruptionService } from '../booking/disruption.service';
import { DisputeSlaService } from '../disputes/dispute-sla.service';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const OPEN_DISPUTE: DisputeStatus[] = [DisputeStatus.OPEN, DisputeStatus.UNDER_REVIEW, DisputeStatus.PENDING_INFO, DisputeStatus.ESCALATED];

/** Công cụ chỉ để diễn thử: tua thời gian của một đơn rồi chạy ngay các job lẽ ra phải chờ. */
@Injectable()
export class DevToolsService {
  private readonly logger = new Logger(DevToolsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly commission: CommissionService,
    private readonly refund: RefundService,
    private readonly overdue: OverdueService,
    private readonly disruption: DisruptionService,
    private readonly disputeSla: DisputeSlaService,
  ) {}

  isEnabled() {
    // Hai điều kiện cùng lúc để không bật nhầm trên bản deploy thật
    return this.config.get<string>('NODE_ENV') !== 'production' && this.config.get<string>('DEMO_TOOLS') === 'true';
  }

  assertEnabled() {
    if (!this.isEnabled()) throw new ForbiddenException('Công cụ demo đang tắt');
  }

  // Bỏ qua việc chờ hết cửa sổ khiếu nại, nhưng vẫn không chia khi còn tranh chấp mở
  async settleNow(bookingId: string) {
    this.assertEnabled();
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: { disputes: { select: { status: true } } },
    });
    if (!booking) throw new NotFoundException('Đơn thuê không tồn tại');
    if (booking.status !== BookingStatus.COMPLETED) throw new BadRequestException('Chỉ chuyển tiền ngay được cho đơn đã hoàn thành');
    if (booking.disputes.some((x) => OPEN_DISPUTE.includes(x.status))) throw new BadRequestException('Đơn còn tranh chấp chưa giải quyết');

    const now = new Date();
    if (booking.claimDeadlineAt && booking.claimDeadlineAt > now) {
      await this.prisma.booking.update({ where: { id: bookingId }, data: { claimDeadlineAt: now } });
    }
    await this.commission.split(bookingId);
    await this.refund.releaseSecurityDeposit(bookingId);
    this.logger.warn(`DEMO settle-now ${bookingId}`);
    return { bookingId, settled: true };
  }

  async fastForward(bookingId: string, opts: { hours?: number; days?: number }) {
    this.assertEnabled();
    const booking = await this.prisma.booking.findUnique({ where: { id: bookingId } });
    if (!booking) throw new NotFoundException('Đơn thuê không tồn tại');
    const back = (d: Date | null, ms: number) => (d ? new Date(d.getTime() - ms) : d);
    const h = (opts.hours ?? 0) * HOUR_MS;
    const d = (opts.days ?? 0) * DAY_MS;

    await this.prisma.$transaction([
      this.prisma.booking.update({
        where: { id: bookingId },
        data: {
          claimDeadlineAt: back(booking.claimDeadlineAt, h),
          balanceDueAt: back(booking.balanceDueAt, h),
          disruptionDeadlineAt: back(booking.disruptionDeadlineAt, h),
          holdExpiresAt: back(booking.holdExpiresAt, h),
          checkedOutAt: back(booking.checkedOutAt, h),
          ...(d ? { startDate: back(booking.startDate, d)!, endDate: back(booking.endDate, d)! } : {}),
        },
      }),
      ...(await this.disputeShifts(bookingId, h)),
    ]);

    const steps: string[] = [];
    const now = new Date();
    await this.overdue.scan(now);
    steps.push('quét quá hạn');
    await this.disputeSla.scan(now);
    steps.push('quét hạn tranh chấp');

    const fresh = await this.prisma.booking.findUniqueOrThrow({ where: { id: bookingId }, include: { disputes: { select: { status: true } } } });
    if (fresh.disruptionDeadlineAt && fresh.disruptionDeadlineAt <= now) {
      await this.disruption.expire(bookingId);
      steps.push('tự hoàn đơn bị ảnh hưởng');
    }
    const windowClosed = !fresh.claimDeadlineAt || fresh.claimDeadlineAt <= now;
    const hasOpenDispute = fresh.disputes.some((x) => OPEN_DISPUTE.includes(x.status));
    if (fresh.status === BookingStatus.COMPLETED && windowClosed && !hasOpenDispute) {
      await this.commission.split(bookingId);
      await this.refund.releaseSecurityDeposit(bookingId);
      steps.push('chia hoa hồng và hoàn cọc');
    }
    this.logger.warn(`DEMO fast-forward ${bookingId}: ${opts.hours ?? 0}h ${opts.days ?? 0}d -> ${steps.join(', ')}`);
    return { bookingId, shiftedHours: opts.hours ?? 0, shiftedDays: opts.days ?? 0, ran: steps };
  }

  private async disputeShifts(bookingId: string, ms: number) {
    if (!ms) return [];
    const disputes = await this.prisma.dispute.findMany({ where: { bookingId }, select: { id: true, respondByAt: true, slaDueAt: true } });
    return disputes.map((x) =>
      this.prisma.dispute.update({
        where: { id: x.id },
        data: {
          respondByAt: x.respondByAt ? new Date(x.respondByAt.getTime() - ms) : null,
          slaDueAt: x.slaDueAt ? new Date(x.slaDueAt.getTime() - ms) : null,
        },
      }),
    );
  }
}
