import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ListingFlagStatus, ListingStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { paginate, skipTake } from '../../../common/dto/pagination.dto';
import { toNumber } from '../../../common/money.util';
import { RequestContext } from '../../../common/request-context';
import {
  ListAdminListingsQueryDto, ListingTab, ModerateAction, ModerateListingDto, ReviewHighValueDto,
} from './dto/admin-listings.dto';

const { ACTIVE, INACTIVE, DRAFT, SUSPENDED, REMOVED } = ListingStatus;

const MODERATION_NOTICE: Partial<Record<string, { title: string; body: string }>> = {
  HIDE: { title: 'Tin của bạn đã bị ẩn', body: 'đã bị quản trị viên ẩn khỏi trang tìm kiếm.' },
  REMOVE: { title: 'Tin của bạn đã bị gỡ', body: 'đã bị quản trị viên gỡ do vi phạm.' },
  RESTORE: { title: 'Tin của bạn đã được hiển thị lại', body: 'đã được hiển thị lại.' },
};

const TRANSITIONS: Record<ModerateAction, { from: ListingStatus[]; to?: ListingStatus; flags?: ListingFlagStatus }> = {
  HIDE: { from: [ACTIVE, INACTIVE], to: SUSPENDED, flags: ListingFlagStatus.RESOLVED },
  REMOVE: { from: [DRAFT, ACTIVE, INACTIVE, SUSPENDED], to: REMOVED, flags: ListingFlagStatus.RESOLVED },
  RESTORE: { from: [SUSPENDED, REMOVED], to: ACTIVE },
  KEEP: { from: [ACTIVE, INACTIVE], flags: ListingFlagStatus.DISMISSED },
};

const OPEN = { status: ListingFlagStatus.OPEN };

function tabWhere(tab: ListingTab): Prisma.ListingWhereInput {
  if (tab === 'FLAGGED') return { status: { not: REMOVED }, flags: { some: OPEN } };
  if (tab === 'PENDING_HIGH_VALUE')
    return {
      status: { notIn: [REMOVED, SUSPENDED] },
      isHighValue: true,
      highValueApprovedAt: null,
      NOT: { conditionCommitmentUrls: { equals: [] } },
    };
  if (tab === 'ALL') return {};
  return { status: tab };
}

const LIST_SELECT = {
  id: true, title: true, price: true, currency: true, location: true, category: true,
  imageUrls: true, status: true, createdAt: true,
  marketValue: true, isHighValue: true, highValueApprovedAt: true, conditionCommitmentUrls: true, conditionVerifiedBy: true,
  provider: { select: { id: true, name: true } },
  flags: { where: OPEN, orderBy: { createdAt: 'desc' as const }, take: 1, select: { reason: true, createdAt: true } },
  _count: { select: { flags: { where: OPEN } } },
} satisfies Prisma.ListingSelect;

@Injectable()
export class AdminListingsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async list(q: ListAdminListingsQueryDto) {
    const search = q.search?.trim();
    const where: Prisma.ListingWhereInput = {
      ...tabWhere(q.tab),
      ...(q.category ? { category: q.category } : {}),
      ...(search
        ? { OR: [
            { title: { contains: search, mode: 'insensitive' } },
            { provider: { name: { contains: search, mode: 'insensitive' } } },
            { id: search },
          ] }
        : {}),
    };
    // Prisma cannot order by a filtered relation count; total flag count is a close proxy.
    const orderBy: Prisma.ListingOrderByWithRelationInput[] =
      q.tab === 'FLAGGED' ? [{ flags: { _count: 'desc' } }, { createdAt: 'desc' }] : [{ createdAt: 'desc' }];
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.listing.findMany({ where, select: LIST_SELECT, orderBy, ...skipTake(q) }),
      this.prisma.listing.count({ where }),
    ]);
    return paginate(
      rows.map((l) => ({
        id: l.id, title: l.title, price: toNumber(l.price), currency: l.currency, location: l.location,
        category: l.category, imageUrl: l.imageUrls[0] ?? null, status: l.status, provider: l.provider,
        marketValue: toNumber(l.marketValue), isHighValue: l.isHighValue, highValueApprovedAt: l.highValueApprovedAt,
        conditionCommitmentUrls: l.conditionCommitmentUrls, conditionVerifiedBy: l.conditionVerifiedBy,
        openFlagsCount: l._count.flags, latestFlag: l.flags[0] ?? null, createdAt: l.createdAt,
      })),
      total,
      q,
    );
  }

  async stats() {
    const weekAgo = new Date(Date.now() - 7 * 24 * 3600_000);
    const [flagged, pendingHighValue, suspended, removedThisWeek, avg] = await Promise.all([
      this.prisma.listing.count({ where: tabWhere('FLAGGED') }),
      this.prisma.listing.count({ where: tabWhere('PENDING_HIGH_VALUE') }),
      this.prisma.listing.count({ where: { status: SUSPENDED } }),
      this.prisma.auditLog.count({ where: { action: 'LISTING_REMOVE', createdAt: { gte: weekAgo } } }),
      this.prisma.$queryRaw<{ hours: number | null }[]>`
        SELECT AVG(EXTRACT(EPOCH FROM ("resolvedAt" - "createdAt")) / 3600)::float AS hours
        FROM "ListingFlag" WHERE "resolvedAt" >= NOW() - INTERVAL '30 days'`,
    ]);
    const hours = avg[0]?.hours;
    return { flagged, pendingHighValue, suspended, removedThisWeek, avgResolutionHours: hours === null || hours === undefined ? null : Math.round(hours * 10) / 10 };
  }

  async flags(listingId: string) {
    return this.prisma.listingFlag.findMany({
      where: { listingId },
      orderBy: { createdAt: 'desc' },
      include: {
        reporter: { select: { id: true, name: true } },
        resolvedBy: { select: { id: true, name: true } },
      },
    });
  }

  async moderate(id: string, dto: ModerateListingDto, ctx: RequestContext) {
    return this.prisma.$transaction(async (tx) => {
      const listing = await tx.listing.findUnique({ where: { id }, select: { status: true, title: true, providerId: true } });
      if (!listing) throw new NotFoundException({ code: 'LISTING_NOT_FOUND', message: 'Không tìm thấy tin đăng.' });
      const rule = TRANSITIONS[dto.action];
      if (!rule.from.includes(listing.status))
        throw new ConflictException({
          code: 'INVALID_TRANSITION',
          message: `Không thể thực hiện ${dto.action} với tin ở trạng thái ${listing.status}.`,
        });
      if (dto.action === 'KEEP' && (await tx.listingFlag.count({ where: { listingId: id, ...OPEN } })) === 0)
        throw new ConflictException({ code: 'NO_OPEN_FLAGS', message: 'Tin này không có báo cáo nào đang chờ.' });

      const status = rule.to ?? listing.status;
      if (rule.to) await tx.listing.update({ where: { id }, data: { status: rule.to } });
      let flagsUpdated = 0;
      if (rule.flags) {
        const res = await tx.listingFlag.updateMany({
          where: { listingId: id, ...OPEN },
          data: { status: rule.flags, resolvedById: ctx.actorId, resolvedAt: new Date(), resolutionNote: dto.note ?? null },
        });
        flagsUpdated = res.count;
      }
      await this.audit.log(tx, ctx, {
        action: `LISTING_${dto.action}`,
        entityType: 'Listing', entityId: id,
        before: { status: listing.status },
        after: { status, flagsUpdated, note: dto.note ?? null },
      });
      const notice = MODERATION_NOTICE[dto.action];
      if (notice && rule.to) {
        await tx.notification.create({
          data: {
            userId: listing.providerId,
            type: 'SYSTEM',
            title: notice.title,
            body: `Tin "${listing.title}" ${notice.body}${dto.note ? ` Lý do: ${dto.note}` : ''}`,
            data: { listingId: id },
          },
        });
      }
      return { id, status, flagsUpdated };
    });
  }
  /** Thiết bị mức CAO chỉ được đăng sau khi Admin duyệt hồ sơ cam kết tình trạng. */
  async reviewHighValue(id: string, dto: ReviewHighValueDto, ctx: RequestContext) {
    return this.prisma.$transaction(async (tx) => {
      const l = await tx.listing.findUnique({
        where: { id },
        select: {
          title: true, providerId: true, isHighValue: true, highValueApprovedAt: true,
          conditionCommitmentUrls: true, conditionVerifiedBy: true,
        },
      });
      if (!l) throw new NotFoundException({ code: 'LISTING_NOT_FOUND', message: 'Không tìm thấy tin đăng.' });
      if (!l.isHighValue)
        throw new ConflictException({ code: 'NOT_HIGH_VALUE', message: 'Tin này không thuộc mức giá trị cao.' });
      if (l.highValueApprovedAt)
        throw new ConflictException({ code: 'ALREADY_APPROVED', message: 'Hồ sơ đã được duyệt.' });
      if (!l.conditionCommitmentUrls.length || !l.conditionVerifiedBy?.trim())
        throw new ConflictException({ code: 'COMMITMENT_MISSING', message: 'Provider chưa nộp đủ hồ sơ cam kết.' });

      const approve = dto.decision === 'APPROVE';
      if (approve)
        await tx.listing.update({
          where: { id },
          data: { highValueApprovedAt: new Date(), highValueApprovedById: ctx.actorId },
        });
      await this.audit.log(tx, ctx, {
        action: approve ? 'LISTING_HIGH_VALUE_APPROVED' : 'LISTING_HIGH_VALUE_REJECTED',
        entityType: 'Listing', entityId: id,
        before: { approved: false }, after: { approved: approve, note: dto.note ?? null },
      });
      await tx.notification.create({
        data: {
          userId: l.providerId,
          type: 'SYSTEM',
          title: approve ? 'Hồ sơ cam kết đã được duyệt' : 'Hồ sơ cam kết bị từ chối',
          body: approve
            ? `Hồ sơ cam kết của "${l.title}" đã được duyệt, bạn có thể đăng tin.`
            : `Hồ sơ cam kết của "${l.title}" bị từ chối. Lý do: ${dto.note}. Vui lòng bổ sung hồ sơ.`,
          data: { listingId: id },
        },
      });
      return { id, approved: approve };
    });
  }
}
