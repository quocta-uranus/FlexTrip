import { BookingStatus, ExcessStatus, HandoverMode, Prisma } from '@prisma/client';
import { loadTierThresholds, valueTierOf, ValueTier } from '../listings/value-tier.util';
import { readConfig } from '../system-config/read-config';

export interface HandoverFacts {
  tier: ValueTier;
  travelerCompletedBookings: number;
  travelerHasOpenDispute: boolean;
  travelerHasDebt: boolean;
  adminOverride: boolean;
  requireStaffForNewTraveler: boolean;
}

/** Lý do hiển thị cho người dùng, ứng với từng điều kiện bắt buộc có Staff. */
export function decideHandoverMode(f: HandoverFacts): { mode: HandoverMode; reason: string } {
  if (f.adminOverride) return { mode: HandoverMode.STAFF, reason: 'Admin yêu cầu nhân viên kiểm định đơn này' };
  if (f.tier !== 'LOW') return { mode: HandoverMode.STAFF, reason: 'Thiết bị có giá trị cao' };
  if (f.travelerHasOpenDispute || f.travelerHasDebt)
    return { mode: HandoverMode.STAFF, reason: 'Người thuê đang có tranh chấp hoặc công nợ chưa xử lý' };
  if (f.requireStaffForNewTraveler && f.travelerCompletedBookings === 0)
    return { mode: HandoverMode.STAFF, reason: 'Đơn đầu tiên của người thuê trên FlexTrip' };
  return { mode: HandoverMode.SELF, reason: 'Thiết bị giá trị thấp, hai bên tự bàn giao có ảnh và biên bản' };
}

const OPEN_DISPUTE = ['OPEN', 'UNDER_REVIEW', 'PENDING_INFO', 'ESCALATED'] as const;

export async function loadHandoverFacts(
  db: Pick<Prisma.TransactionClient, 'booking' | 'dispute' | 'systemConfig' | 'listing'>,
  b: { id: string; travelerId: string; listingId: string; requireStaffOverride: boolean },
): Promise<HandoverFacts> {
  const [listing, thresholds, cfg, completed, open, debt] = await Promise.all([
    db.listing.findUniqueOrThrow({ where: { id: b.listingId }, select: { marketValue: true } }),
    loadTierThresholds(db),
    readConfig(db, ['staff_required_new_traveler'] as const),
    db.booking.count({ where: { travelerId: b.travelerId, status: BookingStatus.COMPLETED, id: { not: b.id } } }),
    db.dispute.count({ where: { status: { in: [...OPEN_DISPUTE] }, booking: { travelerId: b.travelerId } } }),
    db.dispute.count({ where: { excessStatus: ExcessStatus.OUTSTANDING, booking: { travelerId: b.travelerId } } }),
  ]);
  return {
    tier: valueTierOf(listing.marketValue == null ? null : Number(listing.marketValue), thresholds),
    travelerCompletedBookings: completed,
    travelerHasOpenDispute: open > 0,
    travelerHasDebt: debt > 0,
    adminOverride: b.requireStaffOverride,
    requireStaffForNewTraveler: cfg.staff_required_new_traveler === 1,
  };
}
