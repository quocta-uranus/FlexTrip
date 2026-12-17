import { CONFIG_BY_KEY } from '../system-config/config-registry';

export type ValueTier = 'LOW' | 'MID' | 'HIGH';

export interface TierThresholds {
  mid: number;
  high: number;
}

// Thiết bị chưa khai giá trị (dữ liệu cũ) coi là mức THẤP để vẫn đặt được
export function valueTierOf(marketValue: number | null | undefined, t: TierThresholds): ValueTier {
  if (marketValue == null || !Number.isFinite(marketValue)) return 'LOW';
  if (marketValue >= t.high) return 'HIGH';
  if (marketValue >= t.mid) return 'MID';
  return 'LOW';
}

interface ConfigReader {
  systemConfig: {
    findMany(args: { where: { key: { in: string[] } } }): Promise<{ key: string; value: unknown }[]>;
  };
}

// Đọc thẳng bảng cấu hình thay vì inject SystemConfigService để không đổi constructor của các service đang có test
export async function loadTierThresholds(db: ConfigReader): Promise<TierThresholds> {
  const rows = await db.systemConfig.findMany({ where: { key: { in: ['value_tier_mid', 'value_tier_high'] } } });
  const byKey = new Map(rows.map((r) => [r.key, Number(r.value)]));
  return {
    mid: byKey.get('value_tier_mid') ?? CONFIG_BY_KEY.get('value_tier_mid')!.default,
    high: byKey.get('value_tier_high') ?? CONFIG_BY_KEY.get('value_tier_high')!.default,
  };
}
