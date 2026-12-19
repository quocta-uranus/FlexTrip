import { loadTierThresholds, ValueTier, valueTierOf } from '../listings/value-tier.util';
import { readConfig } from '../system-config/read-config';

export interface DepositRatesPct {
  low: number;
  mid: number;
  high: number;
}

export const MIN_SECURITY_DEPOSIT = 100_000;
const ROUND_TO = 1_000;
// Thiết bị chưa khai giá trị: cọc bằng số ngày thuê này nhân giá một ngày
export const FALLBACK_DEPOSIT_DAYS = 3;

/**
 * Cọc bảo đảm = giá trị thiết bị × tỉ lệ theo mức, nhân số lượng thuê, làm tròn lên 1.000đ, tối thiểu 100.000đ.
 * Chưa khai giá trị (dữ liệu cũ) thì cọc = 3 × giá thuê một ngày.
 */
export function securityDepositOf(input: {
  marketValue: number | null;
  tier: ValueTier;
  unitPrice: number;
  quantity: number;
  rates: DepositRatesPct;
}): number {
  const { marketValue, tier, unitPrice, quantity, rates } = input;
  const perUnit =
    marketValue != null && marketValue > 0
      ? (marketValue * rates[tier.toLowerCase() as 'low' | 'mid' | 'high']) / 100
      : unitPrice * FALLBACK_DEPOSIT_DAYS;
  const raw = perUnit * quantity;
  return Math.max(MIN_SECURITY_DEPOSIT, Math.ceil(raw / ROUND_TO) * ROUND_TO);
}

type ConfigDb = Parameters<typeof readConfig>[0];

/** Cọc cho một đơn: đọc ngưỡng và tỉ lệ từ cấu hình hiện hành, dùng chung cho đặt đơn, giỏ hàng và đổi đơn. */
export async function computeSecurityDeposit(
  db: ConfigDb,
  input: { marketValue: number | null; unitPrice: number; quantity: number },
): Promise<number> {
  const [tiers, rates] = await Promise.all([
    loadTierThresholds(db),
    readConfig(db, ['deposit_rate_low', 'deposit_rate_mid', 'deposit_rate_high'] as const),
  ]);
  return securityDepositOf({
    ...input,
    tier: valueTierOf(input.marketValue, tiers),
    rates: { low: rates.deposit_rate_low, mid: rates.deposit_rate_mid, high: rates.deposit_rate_high },
  });
}
