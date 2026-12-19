import { loadTierThresholds, valueTierOf } from '../value-tier.util';

const T = { mid: 5_000_000, high: 10_000_000 };

describe('valueTierOf', () => {
  it.each([
    [null, 'LOW'],
    [undefined, 'LOW'],
    [0, 'LOW'],
    [4_999_999, 'LOW'],
    [5_000_000, 'MID'],
    [9_999_999, 'MID'],
    [10_000_000, 'HIGH'],
    [20_000_000, 'HIGH'],
  ])('%p -> %s', (value, tier) => {
    expect(valueTierOf(value, T)).toBe(tier);
  });

  it('follows changed thresholds', () => {
    expect(valueTierOf(3_000_000, { mid: 2_000_000, high: 3_000_000 })).toBe('HIGH');
  });
});

describe('loadTierThresholds', () => {
  it('falls back to defaults when nothing is configured', async () => {
    const db = { systemConfig: { findMany: async () => [] } };
    expect(await loadTierThresholds(db)).toEqual(T);
  });

  it('uses configured values', async () => {
    const db = { systemConfig: { findMany: async () => [{ key: 'value_tier_mid', value: 3_000_000 }] } };
    expect(await loadTierThresholds(db)).toEqual({ mid: 3_000_000, high: 10_000_000 });
  });
});
