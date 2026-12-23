// Cùng giá trị với danh mục thiết bị (Listing.category) để so khớp chuyên môn của nhân viên với đơn thuê.
export const STAFF_SPECIALTIES = ['CAMERA_GEAR', 'CAMPING', 'TREKKING', 'BEACH', 'TRAVEL_ESSENTIALS', 'FAMILY'] as const;

// Dữ liệu cũ còn dùng tên danh mục khác; gộp về cùng một bộ để chuyên môn vẫn khớp.
const LEGACY: Record<string, readonly (typeof STAFF_SPECIALTIES)[number][]> = {
  camera: ['CAMERA_GEAR'],
  camping: ['CAMPING'],
  CAMPING_TREKKING: ['CAMPING', 'TREKKING'],
  trekking: ['TREKKING'],
  beach: ['BEACH'],
};

export function specialtiesOfCategory(category: string): readonly string[] {
  return (STAFF_SPECIALTIES as readonly string[]).includes(category) ? [category] : (LEGACY[category] ?? []);
}

export function matchesSpecialty(staffSpecialties: readonly string[], listingCategory: string): boolean {
  return specialtiesOfCategory(listingCategory).some((c) => staffSpecialties.includes(c));
}
