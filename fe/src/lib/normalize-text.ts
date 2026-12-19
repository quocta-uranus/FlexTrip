/** Đưa mọi chuỗi trong một cấu trúc về dạng Unicode NFC (dấu tiếng Việt dựng sẵn) để font hiển thị đúng. */
export function normalizeNfc<T>(value: T): T {
  if (typeof value === 'string') return value.normalize('NFC') as T;
  if (Array.isArray(value)) return value.map((v) => normalizeNfc(v)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, normalizeNfc(v)])) as T;
  }
  return value;
}
