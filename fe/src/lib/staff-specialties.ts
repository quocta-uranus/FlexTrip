import { LISTING_CATEGORIES, type ListingCategory } from '@/constants/categories';

export const STAFF_SPECIALTIES = LISTING_CATEGORIES.map((c) => c.value) as [ListingCategory, ...ListingCategory[]];

export function specialtyMeta(value: string) {
  return LISTING_CATEGORIES.find((c) => c.value === value);
}

// Dữ liệu cũ còn dùng tên danh mục khác; gộp về cùng bộ giá trị với BE để chuyên môn vẫn khớp.
const LEGACY: Record<string, ListingCategory[]> = {
  camera: ['CAMERA_GEAR'],
  camping: ['CAMPING'],
  CAMPING_TREKKING: ['CAMPING', 'TREKKING'],
  trekking: ['TREKKING'],
  beach: ['BEACH'],
};

export function matchesSpecialty(specialties: readonly string[], listingCategory: string): boolean {
  const cats = (STAFF_SPECIALTIES as readonly string[]).includes(listingCategory)
    ? [listingCategory]
    : (LEGACY[listingCategory] ?? []);
  return cats.some((c) => specialties.includes(c));
}
