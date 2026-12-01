import { BadRequestException, Injectable } from '@nestjs/common';
import { BookingStatus, CancelledBy, DisputeStatus, KycStatus, ListingFlagStatus, ListingStatus, PaymentStatus, Prisma, Role } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { DateRangeQueryDto, resolveRange, startOfTodayVn } from '../../../common/dto/date-range.dto';
import { toNumber } from '../../../common/money.util';
import { pctChange, round1 } from '../../../common/stats.util';
import { AUDIT_LOG_INCLUDE, toAuditLogItem } from '../../audit/audit-log.view';
import { TimeseriesQueryDto } from './dto/admin-analytics.dto';

const DAY = 24 * 3600_000;
const VN_OFFSET = Prisma.sql`INTERVAL '7 hours'`;

interface Range { from: Date; to: Date }

@Injectable()
export class AdminAnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  private async metrics({ from, to }: Range, prev: Range) {
    const createdAt = { gte: from, lte: to };
    const [paid, bookings, cancelled, active, newTravelers, newProviders, repeat, churn] = await Promise.all([
      this.prisma.payment.aggregate({ where: { status: PaymentStatus.PAID, createdAt }, _sum: { totalAmount: true, platformFee: true }, _count: { _all: true } }),
      // Đơn do hệ thống tự huỷ (hết hạn giữ chỗ, quá hạn duyệt) không phản ánh hành vi người dùng nên loại khỏi tỷ lệ huỷ
      this.prisma.booking.count({ where: { createdAt, NOT: { status: BookingStatus.CANCELLED, cancelledBy: CancelledBy.SYSTEM } } }),
      this.prisma.booking.count({ where: { createdAt, status: BookingStatus.CANCELLED, OR: [{ cancelledBy: null }, { cancelledBy: { not: CancelledBy.SYSTEM } }] } }),
      this.prisma.$queryRaw<{ n: number }[]>`SELECT COUNT(DISTINCT "userId")::int AS n FROM "AuthSession" WHERE "lastUsedAt" BETWEEN ${from} AND ${to}`,
      this.prisma.user.count({ where: { createdAt, roles: { some: { role: Role.TRAVELER } } } }),
      this.prisma.user.count({ where: { createdAt, roles: { some: { role: Role.PROVIDER } } } }),
      this.prisma.$queryRaw<{ n: number }[]>`
        SELECT COUNT(*)::int AS n FROM (
          SELECT "travelerId" FROM "Booking" WHERE "createdAt" BETWEEN ${from} AND ${to}
          GROUP BY "travelerId" HAVING COUNT(*) >= 2) t`,
      this.prisma.$queryRaw<{ n: number }[]>`
        SELECT COUNT(DISTINCT p."travelerId")::int AS n FROM "Booking" p
        WHERE p."createdAt" BETWEEN ${prev.from} AND ${prev.to}
          AND NOT EXISTS (SELECT 1 FROM "Booking" c WHERE c."travelerId" = p."travelerId" AND c."createdAt" BETWEEN ${from} AND ${to})`,
    ]);
    const revenue = toNumber(paid._sum.totalAmount) ?? 0;
    return {
      revenue,
      commission: toNumber(paid._sum.platformFee) ?? 0,
      paidCount: (paid._count as { _all: number })._all,
      bookings,
      cancellationRate: bookings ? round1((cancelled / bookings) * 100) : 0,
      activeUsers: active[0].n,
      newTravelers, newProviders,
      repeatBookers: repeat[0].n,
      churnedUsers: churn[0].n,
    };
  }

  async overview(q: DateRangeQueryDto) {
    const r = resolveRange(q, 30);
    const cur: Range = { from: r.from, to: r.to };
    const prev: Range = { from: r.prevFrom, to: r.prevTo };
    const length = r.to.getTime() - r.from.getTime();
    const prevPrev: Range = { from: new Date(r.prevFrom.getTime() - length - 1), to: new Date(r.prevFrom.getTime() - 1) };
    const [c, p, rating, providerCount, listingCount, byCategory] = await Promise.all([
      this.metrics(cur, prev),
      this.metrics(prev, prevPrev),
      this.prisma.review.aggregate({ where: { createdAt: { gte: r.from, lte: r.to } }, _avg: { rating: true } }),
      this.prisma.userRole.count({ where: { role: Role.PROVIDER } }),
      this.prisma.listing.count({ where: { status: ListingStatus.ACTIVE } }),
      this.prisma.$queryRaw<{ category: string; revenue: Prisma.Decimal }[]>`
        SELECT l.category, SUM(p."totalAmount") AS revenue
        FROM "Payment" p JOIN "Booking" b ON b.id = p."bookingId" JOIN "Listing" l ON l.id = b."listingId"
        WHERE p.status::text = 'PAID' AND p."createdAt" BETWEEN ${r.from} AND ${r.to}
        GROUP BY l.category ORDER BY revenue DESC`,
    ]);
    const kpi = (k: keyof typeof c) => ({ value: c[k], change: pctChange(c[k], p[k]) });
    const categoryTotal = byCategory.reduce((n, x) => n + x.revenue.toNumber(), 0);
    return {
      from: r.from, to: r.to,
      kpis: {
        totalRevenue: kpi('revenue'),
        platformCommission: kpi('commission'),
        activeUsers: kpi('activeUsers'),
        cancellationRate: kpi('cancellationRate'),
      },
      topMetrics: {
        avgBookingValue: c.paidCount ? Math.round(c.revenue / c.paidCount) : 0,
        totalBookings: c.bookings,
        avgRating: rating._avg.rating === null ? null : round1(rating._avg.rating),
        providerCount, listingCount,
      },
      revenueByCategory: byCategory.map((x) => ({
        category: x.category, revenue: x.revenue.toNumber(),
        percent: categoryTotal ? round1((x.revenue.toNumber() / categoryTotal) * 100) : 0,
      })),
      userGrowth: {
        newTravelers: kpi('newTravelers'),
        newProviders: kpi('newProviders'),
        repeatBookers: kpi('repeatBookers'),
        churnedUsers: kpi('churnedUsers'),
      },
    };
  }

  async timeseries(q: TimeseriesQueryDto) {
    const r = resolveRange(q, 30);
    if (q.granularity === 'day' && (r.to.getTime() - r.from.getTime()) / DAY > 400)
      throw new BadRequestException({ code: 'RANGE_TOO_LARGE', message: 'Khoảng thời gian quá dài cho chế độ theo ngày.' });
    const unit = q.granularity;
    const step = `1 ${unit}`;
    // Buckets are computed in Vietnam local time (UTC+7).
    const rows = await this.prisma.$queryRaw<{ bucket: Date; revenue: Prisma.Decimal | null; bookings: number; newUsers: number }[]>`
      WITH buckets AS (
        SELECT generate_series(
          date_trunc(${unit}::text, ${r.from}::timestamp + ${VN_OFFSET}),
          date_trunc(${unit}::text, ${r.to}::timestamp + ${VN_OFFSET}),
          ${step}::interval) AS bucket
      )
      SELECT b.bucket,
        (SELECT SUM(p."totalAmount") FROM "Payment" p WHERE p.status::text = 'PAID'
           AND p."createdAt" BETWEEN ${r.from} AND ${r.to}
           AND date_trunc(${unit}::text, p."createdAt" + ${VN_OFFSET}) = b.bucket) AS revenue,
        (SELECT COUNT(*)::int FROM "Booking" k WHERE k."createdAt" BETWEEN ${r.from} AND ${r.to}
           AND date_trunc(${unit}::text, k."createdAt" + ${VN_OFFSET}) = b.bucket) AS bookings,
        (SELECT COUNT(*)::int FROM "User" u WHERE u."createdAt" BETWEEN ${r.from} AND ${r.to}
           AND date_trunc(${unit}::text, u."createdAt" + ${VN_OFFSET}) = b.bucket) AS "newUsers"
      FROM buckets b ORDER BY b.bucket`;
    return rows.map((x) => ({
      bucket: x.bucket.toISOString().slice(0, 10),
      revenue: toNumber(x.revenue) ?? 0,
      bookings: x.bookings,
      newUsers: x.newUsers,
    }));
  }

  private async revenueTotals(from: Date, to: Date) {
    const createdAt = { gte: from, lte: to };
    const [paid, refunds] = await Promise.all([
      this.prisma.payment.aggregate({
        where: { status: PaymentStatus.PAID, createdAt },
        _sum: { totalAmount: true, platformFee: true, staffFee: true, providerNet: true, refundedAmount: true },
        _count: { _all: true },
      }),
      // Hoàn một phần vẫn giữ trạng thái PAID nên không lọc theo status
      this.prisma.payment.aggregate({ where: { createdAt }, _sum: { refundedAmount: true } }),
    ]);
    const gmv = toNumber(paid._sum.totalAmount) ?? 0;
    const platformFee = toNumber(paid._sum.platformFee) ?? 0;
    const staffFee = toNumber(paid._sum.staffFee) ?? 0;
    const providerNet = toNumber(paid._sum.providerNet) ?? 0;
    // Phần đã hoàn của các đơn vẫn PAID nằm trong gmv nhưng không được chia cho ai
    const returned = toNumber(paid._sum.refundedAmount) ?? 0;
    return {
      platformFee,
      gmv,
      orders: (paid._count as { _all: number })._all,
      refunded: toNumber(refunds._sum.refundedAmount) ?? 0,
      staffFee,
      providerNet,
      // Phí chỉ được chia khi đơn hoàn tất
      returned,
      unsettled: Math.max(0, gmv - platformFee - staffFee - providerNet - returned),
    };
  }

  async revenue(q: TimeseriesQueryDto) {
    const r = resolveRange(q, 180);
    const [cur, prev, series, byCategory, topProviders] = await Promise.all([
      this.revenueTotals(r.from, r.to),
      this.revenueTotals(r.prevFrom, r.prevTo),
      this.revenueSeries(q.granularity, r.from, r.to),
      this.prisma.$queryRaw<{ category: string; gmv: Prisma.Decimal; platformFee: Prisma.Decimal; orders: number }[]>`
        SELECT l.category, SUM(p."totalAmount") AS gmv, SUM(p."platformFee") AS "platformFee", COUNT(*)::int AS orders
        FROM "Payment" p JOIN "Booking" b ON b.id = p."bookingId" JOIN "Listing" l ON l.id = b."listingId"
        WHERE p.status::text = 'PAID' AND p."createdAt" BETWEEN ${r.from} AND ${r.to}
        GROUP BY l.category ORDER BY gmv DESC`,
      this.prisma.$queryRaw<{ id: string; name: string; gmv: Prisma.Decimal; platformFee: Prisma.Decimal; orders: number }[]>`
        SELECT u.id, u.name, SUM(p."totalAmount") AS gmv, SUM(p."platformFee") AS "platformFee", COUNT(*)::int AS orders
        FROM "Payment" p JOIN "Booking" b ON b.id = p."bookingId" JOIN "Listing" l ON l.id = b."listingId"
        JOIN "User" u ON u.id = l."providerId"
        WHERE p.status::text = 'PAID' AND p."createdAt" BETWEEN ${r.from} AND ${r.to}
        GROUP BY u.id, u.name ORDER BY gmv DESC, u.id LIMIT 5`,
    ]);
    const money = <T extends { gmv: Prisma.Decimal; platformFee: Prisma.Decimal }>(x: T) => ({
      ...x, gmv: x.gmv.toNumber(), platformFee: x.platformFee.toNumber(),
    });
    return {
      from: r.from,
      to: r.to,
      totals: cur,
      changes: {
        platformFee: pctChange(cur.platformFee, prev.platformFee),
        gmv: pctChange(cur.gmv, prev.gmv),
        orders: pctChange(cur.orders, prev.orders),
        refunded: pctChange(cur.refunded, prev.refunded),
      },
      series,
      byCategory: byCategory.map(money),
      topProviders: topProviders.map(money),
    };
  }

  private async revenueSeries(unit: string, from: Date, to: Date) {
    if (unit === 'day' && (to.getTime() - from.getTime()) / DAY > 400)
      throw new BadRequestException({ code: 'RANGE_TOO_LARGE', message: 'Khoảng thời gian quá dài cho chế độ theo ngày.' });
    const rows = await this.prisma.$queryRaw<{ bucket: Date; gmv: Prisma.Decimal | null; platformFee: Prisma.Decimal | null; orders: number }[]>`
      WITH buckets AS (
        SELECT generate_series(
          date_trunc(${unit}::text, ${from}::timestamp + ${VN_OFFSET}),
          date_trunc(${unit}::text, ${to}::timestamp + ${VN_OFFSET}),
          ${`1 ${unit}`}::interval) AS bucket
      ),
      paid AS (
        SELECT date_trunc(${unit}::text, "createdAt" + ${VN_OFFSET}) AS bucket,
          SUM("totalAmount") AS gmv, SUM("platformFee") AS "platformFee", COUNT(*)::int AS orders
        FROM "Payment" WHERE status::text = 'PAID' AND "createdAt" BETWEEN ${from} AND ${to}
        GROUP BY 1
      )
      SELECT b.bucket, paid.gmv, paid."platformFee", COALESCE(paid.orders, 0)::int AS orders
      FROM buckets b LEFT JOIN paid ON paid.bucket = b.bucket ORDER BY b.bucket`;
    return rows.map((x) => ({
      bucket: x.bucket.toISOString().slice(0, 10),
      gmv: toNumber(x.gmv) ?? 0,
      platformFee: toNumber(x.platformFee) ?? 0,
      orders: x.orders,
    }));
  }

  async dashboard() {
    const today = startOfTodayVn();
    const [openDisputes, openFlags, pendingKyc, disputesClosed, flagsResolved, recent] = await Promise.all([
      this.prisma.dispute.count({ where: { status: { notIn: [DisputeStatus.RESOLVED, DisputeStatus.REJECTED] } } }),
      this.prisma.listingFlag.count({ where: { status: ListingFlagStatus.OPEN } }),
      this.prisma.kycApplication.count({ where: { status: KycStatus.PENDING } }),
      this.prisma.dispute.count({ where: { resolvedAt: { gte: today } } }),
      this.prisma.listingFlag.count({ where: { resolvedAt: { gte: today } } }),
      this.prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 5, include: AUDIT_LOG_INCLUDE }),
    ]);
    return { openDisputes, openFlags, pendingKyc, resolvedToday: disputesClosed + flagsResolved, recentActivity: recent.map(toAuditLogItem) };
  }
}
