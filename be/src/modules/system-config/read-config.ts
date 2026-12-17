import { CONFIG_BY_KEY, ConfigKey } from './config-registry';

interface ConfigReader {
  systemConfig: {
    findMany(args: { where: { key: { in: string[] } } }): Promise<{ key: string; value: unknown }[]>;
  };
}

// Đọc cấu hình ở nơi không tiện inject SystemConfigService (trong transaction, hoặc service có test dựng tay constructor)
export async function readConfig<K extends ConfigKey>(db: ConfigReader, keys: readonly K[]): Promise<Record<K, number>> {
  const rows = await db.systemConfig.findMany({ where: { key: { in: [...keys] } } });
  const stored = new Map(rows.map((r) => [r.key, Number(r.value)]));
  const out = {} as Record<K, number>;
  for (const k of keys) out[k] = stored.get(k) ?? CONFIG_BY_KEY.get(k)!.default;
  return out;
}
