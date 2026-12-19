import { decideHandoverMode, HandoverFacts } from '../handover-mode.util';

const facts = (o: Partial<HandoverFacts> = {}): HandoverFacts => ({
  tier: 'LOW', travelerCompletedBookings: 2, travelerHasOpenDispute: false, travelerHasDebt: false,
  adminOverride: false, requireStaffForNewTraveler: false, ...o,
});

describe('decideHandoverMode', () => {
  it('đồ giá trị thấp, khách đã có đơn hoàn thành: tự bàn giao', () => {
    expect(decideHandoverMode(facts()).mode).toBe('SELF');
  });
  it('đồ giá trị trung bình trở lên: có Staff', () => {
    expect(decideHandoverMode(facts({ tier: 'MID' })).mode).toBe('STAFF');
    expect(decideHandoverMode(facts({ tier: 'HIGH' })).mode).toBe('STAFF');
  });
  it('khách mới + đồ giá trị thấp: tự bàn giao theo mặc định, không thu phí kiểm định', () => {
    expect(decideHandoverMode(facts({ travelerCompletedBookings: 0 })).mode).toBe('SELF');
  });
  it('khách mới + đồ giá trị trung bình trở lên: vẫn có Staff', () => {
    expect(decideHandoverMode(facts({ travelerCompletedBookings: 0, tier: 'MID' })).mode).toBe('STAFF');
  });
  it('Admin bật cấu hình khách mới: đồ giá trị thấp cũng có Staff', () => {
    const r = decideHandoverMode(facts({ travelerCompletedBookings: 0, requireStaffForNewTraveler: true }));
    expect(r.mode).toBe('STAFF');
    expect(r.reason).toContain('Đơn đầu tiên');
  });
  it('khách đang tranh chấp hoặc nợ: có Staff', () => {
    expect(decideHandoverMode(facts({ travelerHasOpenDispute: true })).mode).toBe('STAFF');
    expect(decideHandoverMode(facts({ travelerHasDebt: true })).mode).toBe('STAFF');
  });
  it('Admin ép kiểm định: có Staff, kể cả đồ rẻ', () => {
    const r = decideHandoverMode(facts({ adminOverride: true }));
    expect(r.mode).toBe('STAFF');
    expect(r.reason).toContain('Admin');
  });
});
