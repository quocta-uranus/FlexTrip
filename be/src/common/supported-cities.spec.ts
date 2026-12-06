import { locationSearchTerm, matchSupportedCity } from './supported-cities';

describe('matchSupportedCity', () => {
  it.each([
    ['Hà Nội', 'Hà Nội'],
    ['Hoàn Kiếm, Hà Nội', 'Hà Nội'],
    ['hanoi', 'Hà Nội'],
    ['Hải Châu, Đà Nẵng', 'Đà Nẵng'],
    ['da nang', 'Đà Nẵng'],
    ['Quận 1, TP. Hồ Chí Minh', 'TP. Hồ Chí Minh'],
    ['Hồ Chí Minh', 'TP. Hồ Chí Minh'],
    ['Sài Gòn', 'TP. Hồ Chí Minh'],
  ])('maps %s to %s', (input, expected) => {
    expect(matchSupportedCity(input)).toBe(expected);
  });

  it.each(['Đà Lạt, Lâm Đồng', 'Nha Trang', 'Phú Quốc', '', 'Hà Nam'])('rejects %s', (input) => {
    expect(matchSupportedCity(input)).toBeNull();
  });
});

describe('locationSearchTerm', () => {
  it('shortens the Ho Chi Minh City name so older stored addresses still match', () => {
    expect(locationSearchTerm('TP. Hồ Chí Minh')).toBe('Hồ Chí Minh');
  });
  it('leaves other input untouched', () => {
    expect(locationSearchTerm('Đà Lạt')).toBe('Đà Lạt');
  });
});
