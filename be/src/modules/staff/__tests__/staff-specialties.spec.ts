import { matchesSpecialty, specialtiesOfCategory } from '../staff-specialties';

describe('staff specialties', () => {
  it('khớp khi nhân viên chuyên đúng danh mục của thiết bị', () => {
    expect(matchesSpecialty(['CAMERA_GEAR'], 'CAMERA_GEAR')).toBe(true);
    expect(matchesSpecialty(['CAMERA_GEAR', 'BEACH'], 'BEACH')).toBe(true);
  });

  it('không khớp khi khác danh mục hoặc chưa chọn chuyên môn', () => {
    expect(matchesSpecialty(['CAMERA_GEAR'], 'BEACH')).toBe(false);
    expect(matchesSpecialty([], 'CAMERA_GEAR')).toBe(false);
  });

  it('danh mục cũ vẫn khớp về cùng bộ giá trị', () => {
    expect(specialtiesOfCategory('camera')).toEqual(['CAMERA_GEAR']);
    expect(matchesSpecialty(['TREKKING'], 'CAMPING_TREKKING')).toBe(true);
    expect(matchesSpecialty(['FAMILY'], 'CAMPING_TREKKING')).toBe(false);
  });

  it('danh mục lạ không khớp với ai', () => {
    expect(specialtiesOfCategory('something-else')).toEqual([]);
    expect(matchesSpecialty(['CAMERA_GEAR'], 'something-else')).toBe(false);
  });
});
