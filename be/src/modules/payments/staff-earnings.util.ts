import { DeliveryMethod, Prisma } from '@prisma/client';
import { loadTierThresholds, valueTierOf, ValueTier } from '../listings/value-tier.util';
import { readConfig } from '../system-config/read-config';
import { COMMISSION_RATES } from './constants';

export interface StaffEarningsInput {
  delivery: boolean;
  /** Tiền thuê khách thực giữ lại; B tính trên số này để khớp phần sàn nhường lại. */
  rental: number;
  marketValue: number | null;
  tier: ValueTier;
  cfg: {
    perTripMeet: number;
    perTripDelivery: number;
    highValuePct: number;
    highValueCap: number;
  };
}

export interface StaffEarnings {
  /** A: cố định mỗi lượt, khách trả */
  fixed: number;
  /** B: theo giá trị đơn, lấy từ phần sàn */
  value: number;
  /** C: phí bảo hiểm rủi ro đồ giá trị cao, khách trả */
  highValue: number;
  /** Phí giao nhận & bảo hiểm khách trả = A + C */
  inspectionFee: number;
  total: number;
}

// Mỗi đơn có Staff gồm hai lượt: bàn giao và nhận lại
const TRIPS_PER_ORDER = 2;

export function staffEarnings(i: StaffEarningsInput): StaffEarnings {
  const perTrip = i.delivery ? i.cfg.perTripDelivery : i.cfg.perTripMeet;
  const fixed = perTrip * TRIPS_PER_ORDER;
  const value = Math.round(i.rental * COMMISSION_RATES.STAFF_SHARE);
  const highValue =
    i.tier === 'HIGH' && i.marketValue
      ? Math.min(Math.round((i.marketValue * i.cfg.highValuePct) / 100), i.cfg.highValueCap)
      : 0;
  const inspectionFee = fixed + highValue;
  return { fixed, value, highValue, inspectionFee, total: inspectionFee + value };
}

type Db = Pick<Prisma.TransactionClient, 'listing' | 'systemConfig'>;

/** Phí giao nhận & bảo hiểm (A + C) của một đơn theo cấu hình hiện tại. */
export async function computeInspectionFee(
  db: Db,
  b: { listingId: string; deliveryMethod: DeliveryMethod; rental: number },
): Promise<StaffEarnings> {
  const [listing, thresholds, cfg] = await Promise.all([
    db.listing.findUniqueOrThrow({ where: { id: b.listingId }, select: { marketValue: true } }),
    loadTierThresholds(db),
    readConfig(db, [
      'staff_fee_per_trip_meet', 'staff_fee_per_trip_delivery', 'staff_fee_high_value_pct', 'staff_fee_high_value_cap',
    ] as const),
  ]);
  const marketValue = listing.marketValue == null ? null : Number(listing.marketValue);
  return staffEarnings({
    delivery: b.deliveryMethod === DeliveryMethod.DELIVERY,
    rental: b.rental,
    marketValue,
    tier: valueTierOf(marketValue, thresholds),
    cfg: {
      perTripMeet: cfg.staff_fee_per_trip_meet,
      perTripDelivery: cfg.staff_fee_per_trip_delivery,
      highValuePct: cfg.staff_fee_high_value_pct,
      highValueCap: cfg.staff_fee_high_value_cap,
    },
  });
}
