import { securityDepositOf } from '../security-deposit.util';

const rates = { low: 15, mid: 20, high: 25 };

describe('securityDepositOf', () => {
  it('máy ảnh 20 triệu mức CAO: cọc 5.000.000', () => {
    expect(securityDepositOf({ marketValue: 20_000_000, tier: 'HIGH', unitPrice: 600_000, quantity: 1, rates })).toBe(5_000_000);
  });

  it('thiết bị 8 triệu mức TRUNG BÌNH: 20%', () => {
    expect(securityDepositOf({ marketValue: 8_000_000, tier: 'MID', unitPrice: 300_000, quantity: 1, rates })).toBe(1_600_000);
  });

  it('thiết bị 3 triệu mức THẤP: 15% = 450.000', () => {
    expect(securityDepositOf({ marketValue: 3_000_000, tier: 'LOW', unitPrice: 150_000, quantity: 1, rates })).toBe(450_000);
  });

  it('nhân theo số lượng', () => {
    expect(securityDepositOf({ marketValue: 3_000_000, tier: 'LOW', unitPrice: 150_000, quantity: 2, rates })).toBe(900_000);
  });

  it('có sàn tối thiểu 100.000', () => {
    expect(securityDepositOf({ marketValue: 200_000, tier: 'LOW', unitPrice: 50_000, quantity: 1, rates })).toBe(100_000);
  });

  it('làm tròn lên 1.000', () => {
    expect(securityDepositOf({ marketValue: 1_234_567, tier: 'LOW', unitPrice: 50_000, quantity: 1, rates })).toBe(186_000);
  });

  it('chưa khai giá trị: 3 × giá một ngày', () => {
    expect(securityDepositOf({ marketValue: null, tier: 'LOW', unitPrice: 450_000, quantity: 1, rates })).toBe(1_350_000);
  });

  it('đổi tỉ lệ theo cấu hình', () => {
    expect(securityDepositOf({ marketValue: 10_000_000, tier: 'HIGH', unitPrice: 1, quantity: 1, rates: { ...rates, high: 30 } })).toBe(3_000_000);
  });
});
