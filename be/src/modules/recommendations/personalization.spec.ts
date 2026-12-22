import {
  ageBandOf, ageOf, behaviorInterests, budgetFit, decay, declaredInterests, diversify, interestAffinity,
  listingActivities, mergeInterests, segmentPrior,
} from './personalization.math';

const listing = (category: string, title = '', description = '', amenities: string[] = []) => ({ category, title, description, amenities });
const pref = (o: Partial<{ tripType: string; preferredCategories: string[]; budgetMin: number | null; budgetMax: number | null }> = {}) =>
  ({ tripType: 'mixed', preferredCategories: [], budgetMin: null, budgetMax: null, ...o });

const catalog = [
  { id: 'surf', ...listing('BEACH', 'Ván lướt sóng', 'Dùng khi tắm biển') },
  { id: 'tent', ...listing('CAMPING', 'Lều 4 người') },
  { id: 'boots', ...listing('TREKKING', 'Giày leo núi') },
  { id: 'cam', ...listing('CAMERA_GEAR', 'GoPro Hero 12') },
];
const rank = (interests: ReturnType<typeof declaredInterests>) =>
  catalog
    .map((c) => ({ id: c.id, score: interestAffinity(listingActivities(c), interests).score }))
    .sort((a, b) => b.score - a.score)[0].id;

describe('personalisation', () => {
  it('cùng tuổi, một người thích biển và một người thích leo núi nhận gợi ý khác nhau', () => {
    expect(rank(declaredInterests([pref({ preferredCategories: ['BEACH'] })], null))).toBe('surf');
    expect(rank(declaredInterests([pref({ preferredCategories: ['TREKKING'] })], null))).toBe('boots');
  });

  it('suy sở thích từ phần giới thiệu bản thân khi chưa chọn danh mục', () => {
    expect(rank(declaredInterests([], 'Mình mê leo núi và phượt cuối tuần'))).toBe('boots');
    expect(rank(declaredInterests([], 'Thích đi biển, lặn snorkel'))).toBe('surf');
  });

  it('loại chuyến trekking ưu tiên leo núi và camping hơn biển', () => {
    const i = declaredInterests([pref({ tripType: 'trekking' })], null);
    expect(i.get('TREKKING')!.weight).toBeGreaterThan(i.get('CAMPING')!.weight);
    expect(i.has('BEACH')).toBe(false);
  });

  it('danh mục cũ vẫn được quy về hoạt động đúng', () => {
    expect([...listingActivities(listing('CAMPING_TREKKING')).keys()].sort()).toEqual(['CAMPING', 'TREKKING']);
    expect([...listingActivities(listing('camera')).keys()]).toContain('CAMERA_GEAR');
    expect(listingActivities(listing('STAY')).size).toBe(0);
  });

  it('mô tả máy ảnh có "đeo vai", "núi" thoáng qua không bị coi là trekking', () => {
    const acts = listingActivities(listing('CAMERA_GEAR', 'Máy ảnh Fujifilm X-S10', 'Có dây đeo vai, chụp phong cảnh núi non đẹp, bao đảo màu'));
    expect(acts.has('TREKKING')).toBe(false);
    expect(acts.has('BEACH')).toBe(false);
  });

  it('từ khóa trong nội dung được nhận dù danh mục khác', () => {
    expect(listingActivities(listing('OTHER', 'Gậy leo núi carbon')).get('TREKKING')).toBe(0.6);
  });

  it('khai báo thắng hành vi cũ, hành vi vẫn bổ sung hoạt động chưa khai', () => {
    const declared = declaredInterests([pref({ preferredCategories: ['BEACH'] })], null);
    const behavior = behaviorInterests([{ acts: listingActivities(listing('CAMPING')), weight: 3 }]);
    const merged = mergeInterests(declared, behavior);
    expect(merged.get('BEACH')!.source).toBe('declared');
    expect(merged.get('CAMPING')!.source).toBe('behavior');
    expect(merged.get('CAMPING')!.weight).toBeLessThan(merged.get('BEACH')!.weight);
  });

  it('ngân sách: trong tầm thì cộng điểm, vượt xa thì trừ', () => {
    expect(budgetFit(200_000, 1, null, null)).toBeNull();
    expect(budgetFit(200_000, 1, null, 500_000)).toBe(1);
    expect(budgetFit(600_000, 1, null, 500_000)).toBeGreaterThan(0);
    expect(budgetFit(1_500_000, 1, null, 500_000)).toBeLessThan(0);
    // thuê tối thiểu nhiều ngày thì tính theo cả chuyến
    expect(budgetFit(300_000, 3, null, 500_000)).toBeLessThan(1);
  });

  it('nhóm tuổi và độ mới của hành vi', () => {
    expect(ageBandOf(ageOf(new Date(Date.now() - 22 * 365.25 * 86_400_000)))).toBe('18-24');
    expect(ageOf(null)).toBeNull();
    expect(decay(0)).toBe(1);
    expect(decay(120)).toBeCloseTo(0.5, 1);
    expect(decay(2000)).toBe(0.25);
  });

  it('ưu tiên theo nhóm tương tự chỉ có khi đủ mẫu', () => {
    const row = (acts: string[]) => ({ gender: 'FEMALE', band: '18-24' as const, acts: acts as never[] });
    const few = Array.from({ length: 5 }, () => row(['BEACH']));
    expect(segmentPrior(few, { gender: 'FEMALE', band: '18-24' }).size).toBe(0);
    const many = [...Array.from({ length: 8 }, () => row(['BEACH'])), row(['CAMPING'])];
    const prior = segmentPrior(many, { gender: 'FEMALE', band: '18-24' });
    expect(prior.get('BEACH')).toBe(1);
    expect(prior.get('CAMPING')).toBeLessThan(0.2);
    expect(segmentPrior(many, { gender: 'MALE', band: '18-24' }).size).toBe(0);
  });

  it('đa dạng hóa: không để toàn một danh mục khi còn lựa chọn gần điểm', () => {
    const items = [
      { id: 'a', score: 1, cat: 'X' }, { id: 'b', score: 0.97, cat: 'X' }, { id: 'c', score: 0.94, cat: 'X' }, { id: 'd', score: 0.9, cat: 'Y' },
    ];
    expect(diversify(items, 3, (x) => x.cat).map((x) => x.id)).toEqual(['a', 'd', 'b']);
  });
});
