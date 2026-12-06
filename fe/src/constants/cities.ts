// The platform only operates in these three cities. Keep in sync with be/src/common/supported-cities.ts.
export const SUPPORTED_CITIES = [
  // name is what gets stored on a listing; searchTerm is the shorter text that still matches older, longer addresses.
  { name: 'Hà Nội', searchTerm: 'Hà Nội' },
  { name: 'Đà Nẵng', searchTerm: 'Đà Nẵng' },
  { name: 'TP. Hồ Chí Minh', searchTerm: 'Hồ Chí Minh' },
] as const;

export type SupportedCityName = (typeof SUPPORTED_CITIES)[number]['name'];

/** Maps an older, more detailed location ("Quận 1, TP. Hồ Chí Minh") onto one of the supported city names. */
export function toSupportedCity(location: string | null | undefined): SupportedCityName | '' {
  const text = (location ?? '').toLowerCase();
  const city = SUPPORTED_CITIES.find((c) => text.includes(c.searchTerm.toLowerCase()));
  return city?.name ?? '';
}
