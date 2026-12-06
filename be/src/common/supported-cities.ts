// The platform only operates in these three cities. Keep in sync with fe/src/constants/cities.ts.
export const SUPPORTED_CITIES = ['Hà Nội', 'Đà Nẵng', 'TP. Hồ Chí Minh'] as const;
export type SupportedCity = (typeof SUPPORTED_CITIES)[number];

// Folded (no diacritics, lower case) spellings people actually type for each city.
const CITY_ALIASES: Record<SupportedCity, string[]> = {
  'Hà Nội': ['ha noi', 'hanoi'],
  'Đà Nẵng': ['da nang', 'danang'],
  'TP. Hồ Chí Minh': ['ho chi minh', 'hcm', 'sai gon', 'saigon'],
};

function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Returns the canonical city a free-text location belongs to, or null when it is outside the three cities. */
export function matchSupportedCity(location: string): SupportedCity | null {
  const folded = ` ${fold(location)} `;
  for (const city of SUPPORTED_CITIES) {
    if (CITY_ALIASES[city].some((alias) => folded.includes(` ${alias} `))) return city;
  }
  return null;
}

// Shorter text that still matches older, longer stored addresses such as "Quận 1, Hồ Chí Minh".
const CITY_SEARCH_TERM: Record<SupportedCity, string> = {
  'Hà Nội': 'Hà Nội',
  'Đà Nẵng': 'Đà Nẵng',
  'TP. Hồ Chí Minh': 'Hồ Chí Minh',
};

/** Text to use in a "contains" filter: the city's search term when the input is one of the cities, otherwise the input. */
export function locationSearchTerm(input: string): string {
  const city = matchSupportedCity(input);
  return city ? CITY_SEARCH_TERM[city] : input;
}
