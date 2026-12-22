import { fold } from './recommendations.math';

export type Activity = 'BEACH' | 'TREKKING' | 'CAMPING' | 'CAMERA_GEAR' | 'FAMILY' | 'TRAVEL_ESSENTIALS';

export const ACTIVITY_LABEL: Record<Activity, string> = {
  BEACH: 'du lịch biển',
  TREKKING: 'leo núi, trekking',
  CAMPING: 'camping',
  CAMERA_GEAR: 'quay chụp',
  FAMILY: 'đi cùng gia đình',
  TRAVEL_ESSENTIALS: 'tiện ích du lịch',
};

const ACTIVITIES = Object.keys(ACTIVITY_LABEL) as Activity[];

// Dữ liệu cũ còn các giá trị danh mục trước khi app tách danh mục; quy về cùng một bộ hoạt động
const LEGACY_CATEGORY: Record<string, Activity[]> = {
  CAMERA_GEAR: ['CAMERA_GEAR'],
  CAMERA: ['CAMERA_GEAR'],
  CAMPING: ['CAMPING'],
  TREKKING: ['TREKKING'],
  CAMPING_TREKKING: ['CAMPING', 'TREKKING'],
  BEACH: ['BEACH'],
  FAMILY: ['FAMILY'],
  TRAVEL_ESSENTIALS: ['TRAVEL_ESSENTIALS'],
};

export function categoryActivities(category: string): Activity[] {
  return LEGACY_CATEGORY[category.trim().toUpperCase()] ?? [];
}

// Từ khóa đã bỏ dấu, dùng cho cả mô tả thiết bị lẫn phần giới thiệu bản thân của người dùng
const KEYWORDS: Record<Activity, string[]> = {
  BEACH: ['bien', 'bai bien', 'luot song', 'lan bien', 'snorkel', 'boi ', 'kayak', 'paddle', 'sup ', 'dao ', 'phao', 'do boi', 'nghi duong'],
  TREKKING: ['leo nui', 'trekking', 'hiking', 'nui ', 'deo ', 'phuot', 'giay leo', 'gay leo', 'ba lo', 'balo', 'chinh phuc'],
  CAMPING: ['leu ', 'cam trai', 'camping', 'tui ngu', 'bep da ngoai', 'da ngoai', 'glamping'],
  CAMERA_GEAR: ['may anh', 'camera', 'gopro', 'osmo', 'gimbal', 'flycam', 'quay phim', 'chup anh', 'vlog', 'tripod', 'nhiep anh', 'song ao'],
  FAMILY: ['gia dinh', 'tre em', 'em be', 'xe day', 'tre nho', 'con nho', 'ba me', 'cha me'],
  TRAVEL_ESSENTIALS: ['vali', 'adapter', 'sac du phong', 'goi co', 'hanh ly', 'cong tac', 'o cam'],
};

export function keywordActivities(text: string): Activity[] {
  const folded = ` ${fold(text)} `;
  return ACTIVITIES.filter((a) => KEYWORDS[a].some((k) => folded.includes(k.endsWith(' ') ? ` ${k}` : k)));
}

export interface ListingFacts {
  category: string;
  title: string;
  description: string;
  amenities: string[];
}

// Danh mục là bằng chứng mạnh nhất, từ khóa trong nội dung là bằng chứng phụ
export function listingActivities(l: ListingFacts): Map<Activity, number> {
  const out = new Map<Activity, number>();
  for (const a of keywordActivities(`${l.title}. ${l.description.slice(0, 600)}. ${l.amenities.join(' ')}`)) out.set(a, 0.6);
  for (const a of categoryActivities(l.category)) out.set(a, 1);
  return out;
}

export type InterestSource = 'declared' | 'trip' | 'bio' | 'behavior';
export type Interests = Map<Activity, { weight: number; source: InterestSource }>;

const TRIP_TYPE_BOOST: Record<string, Array<[Activity, number]>> = {
  trekking: [['TREKKING', 0.7], ['CAMPING', 0.5]],
  leisure: [['BEACH', 0.55], ['FAMILY', 0.35], ['TRAVEL_ESSENTIALS', 0.3]],
  business: [['TRAVEL_ESSENTIALS', 0.55], ['CAMERA_GEAR', 0.2]],
};

export interface PreferenceFacts {
  tripType: string;
  preferredCategories: string[];
  budgetMin: number | null;
  budgetMax: number | null;
}

function raise(m: Interests, a: Activity, weight: number, source: InterestSource) {
  const prev = m.get(a);
  if (!prev || weight > prev.weight) m.set(a, { weight, source });
}

/** Sở thích người dùng tự khai (danh mục, loại chuyến) và suy ra từ phần giới thiệu bản thân. */
export function declaredInterests(prefs: PreferenceFacts[], bio: string | null): Interests {
  const m: Interests = new Map();
  for (const p of prefs) {
    for (const c of p.preferredCategories) for (const a of categoryActivities(c)) raise(m, a, 1, 'declared');
    for (const [a, w] of TRIP_TYPE_BOOST[p.tripType.trim().toLowerCase()] ?? []) raise(m, a, w, 'trip');
  }
  if (bio) for (const a of keywordActivities(bio)) raise(m, a, 0.7, 'bio');
  return m;
}

const HALF_LIFE_DAYS = 120;
const MIN_DECAY = 0.25;

/** Hành vi càng cũ càng ít nói lên nhu cầu hiện tại, nhưng không về 0 để vẫn giữ gu lâu dài. */
export function decay(ageDays: number): number {
  return Math.max(MIN_DECAY, Math.pow(0.5, Math.max(0, ageDays) / HALF_LIFE_DAYS));
}

/** Sở thích học từ hành vi: mỗi thiết bị đã tương tác đóng góp theo trọng số và độ mới; trần 0,8 để không lấn át khai báo. */
export function behaviorInterests(items: Array<{ acts: Map<Activity, number>; weight: number }>): Interests {
  const total = new Map<Activity, number>();
  let max = 0;
  for (const { acts, weight } of items) {
    for (const [a, v] of acts) {
      const next = (total.get(a) ?? 0) + v * weight;
      total.set(a, next);
      max = Math.max(max, next);
    }
  }
  const m: Interests = new Map();
  if (max <= 0) return m;
  for (const [a, v] of total) m.set(a, { weight: 0.8 * (v / max), source: 'behavior' });
  return m;
}

export function mergeInterests(...parts: Interests[]): Interests {
  const out: Interests = new Map();
  for (const p of parts) for (const [a, x] of p) raise(out, a, x.weight, x.source);
  return out;
}

/** 0..1, nhiều sở thích cùng khớp thì cao hơn nhưng không vượt 1. */
export function interestAffinity(acts: Map<Activity, number>, interests: Interests): { score: number; best: Activity | null } {
  let miss = 1;
  let best: { a: Activity; v: number } | null = null;
  for (const [a, listingW] of acts) {
    const interest = interests.get(a);
    if (!interest) continue;
    const v = listingW * interest.weight;
    miss *= 1 - v;
    if (!best || v > best.v) best = { a, v };
  }
  return { score: 1 - miss, best: best?.a ?? null };
}

/** +1 nằm trong ngân sách, về 0 khi vượt xa, âm nhẹ khi vượt hẳn. null khi người dùng chưa khai ngân sách. */
export function budgetFit(price: number, minRentalDays: number, min: number | null, max: number | null): number | null {
  if (min == null && max == null) return null;
  const trip = price * Math.max(1, minRentalDays);
  if (max != null && trip > max) return Math.max(-1, 1 - (trip - max) / (max * 0.5 || 1) * 2);
  if (min != null && trip < min * 0.3) return 0.2;
  return 1;
}

export type AgeBand = 'under18' | '18-24' | '25-34' | '35-49' | '50plus';

export function ageOf(dob: Date | null, now = new Date()): number | null {
  if (!dob) return null;
  const age = Math.floor((now.getTime() - dob.getTime()) / (365.25 * 86_400_000));
  return age >= 5 && age <= 100 ? age : null;
}

export function ageBandOf(age: number | null): AgeBand | null {
  if (age == null) return null;
  if (age < 18) return 'under18';
  if (age < 25) return '18-24';
  if (age < 35) return '25-34';
  if (age < 50) return '35-49';
  return '50plus';
}

export const AGE_BAND_LABEL: Record<AgeBand, string> = {
  under18: 'dưới 18 tuổi', '18-24': '18-24 tuổi', '25-34': '25-34 tuổi', '35-49': '35-49 tuổi', '50plus': 'từ 50 tuổi',
};

export interface Segment {
  gender: string | null;
  band: AgeBand | null;
}

const MIN_SEGMENT_SAMPLE = 8;

/**
 * Nhóm người dùng tương tự (cùng nhóm tuổi và giới tính) hay thuê loại nào, học từ đơn thuê thật.
 * Dưới ngưỡng mẫu thì trả rỗng: không đoán khi dữ liệu chưa đủ.
 */
export function segmentPrior(
  history: Array<{ gender: string | null; band: AgeBand | null; acts: Activity[] }>,
  seg: Segment,
): Map<Activity, number> {
  const out = new Map<Activity, number>();
  if (!seg.band && !seg.gender) return out;
  const same = history.filter((h) => (!seg.band || h.band === seg.band) && (!seg.gender || h.gender === seg.gender));
  if (same.length < MIN_SEGMENT_SAMPLE) return out;
  const count = new Map<Activity, number>();
  for (const h of same) for (const a of h.acts) count.set(a, (count.get(a) ?? 0) + 1);
  const top = Math.max(...count.values());
  for (const [a, c] of count) out.set(a, c / top);
  return out;
}

/** Đẩy các mục cùng danh mục xuống để danh sách không toàn một loại thiết bị. */
export function diversify<T extends { score: number }>(ranked: T[], limit: number, keyOf: (x: T) => string, penalty = 0.07): T[] {
  const pool = [...ranked].sort((a, b) => b.score - a.score);
  const picked: T[] = [];
  const seen = new Map<string, number>();
  while (picked.length < limit && pool.length > 0) {
    let bestIdx = 0;
    let bestVal = -Infinity;
    pool.forEach((x, i) => {
      const val = x.score - penalty * (seen.get(keyOf(x)) ?? 0);
      if (val > bestVal) { bestVal = val; bestIdx = i; }
    });
    const [chosen] = pool.splice(bestIdx, 1);
    picked.push(chosen);
    seen.set(keyOf(chosen), (seen.get(keyOf(chosen)) ?? 0) + 1);
  }
  return picked;
}
