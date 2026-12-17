import { decideHandoverMode, HandoverFacts } from '../handover-mode.util';

const facts = (o: Partial<HandoverFacts> = {}): HandoverFacts => ({
  tier: 'LOW', travelerCompletedBookings: 2, travelerHasOpenDispute: false, travelerHasDebt: false,
  adminOverride: false, requireStaffForNewTraveler: true, ...o,
});

describe('decideHandoverMode', () => {
  it('đồ giá trị thấp, khách đã có đơn hoàn thành: tự bàn giao', () => {
    expect(decideHandoverMode(facts()).mode).toBe('SELF');
  });
  it('đồ giá trị trung bình trở lên: có Staff', () => {
    expect(decideHandoverMode(facts({ tier: 'MID' })).mode).toBe('STAFF');
    expect(decideHandoverMode(facts({ tier: 'HIGH' })).mode).toBe('STAFF');
  });
  it('khách mới: có Staff, tắt cấu hình thì tự bàn giao', () => {
    expect(decideHandoverMode(facts({ travelerCompletedBookings: 0 })).mode).toBe('STAFF');
    expect(decideHandoverMode(facts({ travelerCompletedBookings: 0, requireStaffForNewTraveler: false })).mode).toBe('SELF');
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
