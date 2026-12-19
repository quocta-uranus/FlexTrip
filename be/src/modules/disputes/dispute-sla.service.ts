import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { DisputeStatus, NotificationType } from '@prisma/client';
import { Queue } from 'bullmq';
import { PrismaService } from '../../prisma/prisma.service';
import { DisputesService } from './disputes.service';

export const DISPUTE_QUEUE = 'disputes';
export const DisputeJob = { SLA_SCAN: 'dispute-sla-scan' } as const;

const HOUR_MS = 3_600_000;
const ADMIN_OPEN: DisputeStatus[] = [DisputeStatus.ESCALATED, DisputeStatus.UNDER_REVIEW, DisputeStatus.PENDING_INFO];

@Injectable()
export class DisputeSlaService implements OnApplicationBootstrap {
  private readonly logger = new Logger(DisputeSlaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly disputes: DisputesService,
    @InjectQueue(DISPUTE_QUEUE) private readonly queue: Queue,
  ) {}

  async onApplicationBootstrap() {
    await this.queue.upsertJobScheduler(
      'dispute-sla-hourly',
      { pattern: '0 * * * *', tz: 'Asia/Ho_Chi_Minh' },
      { name: DisputeJob.SLA_SCAN, data: {}, opts: { removeOnComplete: true } },
    );
  }

  /** Quá hạn phản hồi thì tự chuyển lên Admin; Admin sắp quá hạn hoặc đã quá hạn thì nhắc, mỗi mốc một lần. */
  async scan(now: Date = new Date()) {
    const admins = await this.adminIds();

    const unanswered = await this.prisma.dispute.findMany({
      where: { status: DisputeStatus.OPEN, respondByAt: { lte: now } },
      select: { id: true, bookingId: true, booking: { select: { travelerId: true, listing: { select: { title: true, providerId: true } } } } },
    });
    for (const d of unanswered) {
      await this.prisma.$transaction(async (tx) => {
        await this.disputes.escalate(tx, d.id, d.booking.listing.title);
        await tx.notification.createMany({
          data: [d.booking.travelerId, d.booking.listing.providerId].map((userId) => ({
            userId, type: NotificationType.BOOKING, title: 'Tranh chấp đã chuyển lên Admin',
            body: `Hết thời hạn phản hồi, tranh chấp đơn thuê "${d.booking.listing.title}" được chuyển lên Admin xử lý.`,
            data: { bookingId: d.bookingId, disputeId: d.id },
          })),
        });
      });
    }

    const active = await this.prisma.dispute.findMany({
      where: { status: { in: ADMIN_OPEN }, slaDueAt: { not: null } },
      select: { id: true, slaDueAt: true, booking: { select: { listing: { select: { title: true } } } } },
    });
    for (const d of active) {
      const due = d.slaDueAt!.getTime();
      const title = d.booking.listing.title;
      if (due <= now.getTime())
        await this.notifyOnce(`sla-overdue:${d.id}`, admins, 'Tranh chấp quá hạn xử lý', `Tranh chấp đơn thuê "${title}" đã quá hạn xử lý. Vui lòng quyết định ngay.`, d.id);
      else if (due - now.getTime() <= 24 * HOUR_MS)
        await this.notifyOnce(`sla-soon:${d.id}`, admins, 'Tranh chấp sắp quá hạn', `Tranh chấp đơn thuê "${title}" còn dưới 24 giờ để xử lý.`, d.id);
    }
    if (unanswered.length) this.logger.log(`Dispute SLA: escalated ${unanswered.length} unanswered dispute(s)`);
  }

  private async adminIds() {
    const rows = await this.prisma.user.findMany({
      where: { roles: { some: { role: 'ADMIN' } }, status: 'ACTIVE' }, select: { id: true },
    });
    return rows.map((a) => a.id);
  }

  // Quét lặp lại hoặc lỡ một lần chạy đều không được bỏ sót hay gửi trùng
  private async notifyOnce(key: string, userIds: string[], title: string, body: string, disputeId: string) {
    if (!userIds.length) return;
    const sent = await this.prisma.notification.findFirst({
      where: { data: { path: ['slaKey'], equals: key } }, select: { id: true },
    });
    if (sent) return;
    await this.prisma.notification.createMany({
      data: userIds.map((userId) => ({ userId, type: NotificationType.BOOKING, title, body, data: { disputeId, slaKey: key } })),
    });
  }
}
