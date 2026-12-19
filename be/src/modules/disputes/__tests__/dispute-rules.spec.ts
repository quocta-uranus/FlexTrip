import { DisputeScenario } from '@prisma/client';
import { addWorkingDays, suggestResolution, SuggestionInput } from '../dispute-rules';

const base = (o: Partial<SuggestionInput> = {}): SuggestionInput => ({
  scenario: DisputeScenario.DAMAGE_MINOR, requestedAmount: null, marketValue: 20_000_000, lateFee: null,
  advanceAmount: 540_000, rentalPaid: 1_260_000, securityHeld: 5_000_000, securityDeducted: 0, ...o,
});

describe('suggestResolution', () => {
  it('hư hỏng nhẹ: đúng số khách yêu cầu nếu dưới trần 30% giá trị', () => {
    const s = suggestResolution(base({ requestedAmount: 800_000 }));
    expect(s.compensation).toBe(800_000);
    expect(s.cap).toBe(6_000_000);
  });

  it('hư hỏng nhẹ: bị chặn ở trần 30% giá trị thiết bị', () => {
    expect(suggestResolution(base({ requestedAmount: 9_000_000 })).compensation).toBe(6_000_000);
  });

  it('hư hỏng nhẹ: không có giá trị thiết bị thì không áp trần', () => {
    const s = suggestResolution(base({ requestedAmount: 700_000, marketValue: null }));
    expect(s.compensation).toBe(700_000);
    expect(s.cap).toBeNull();
  });

  it('mất thiết bị: tối đa bằng giá trị thị trường', () => {
    const s = suggestResolution(base({ scenario: DisputeScenario.DAMAGE_MAJOR_OR_LOST, requestedAmount: 25_000_000 }));
    expect(s.compensation).toBe(20_000_000);
  });

  it('mất thiết bị mà không nêu số tiền: lấy theo giá trị thị trường', () => {
    expect(suggestResolution(base({ scenario: DisputeScenario.DAMAGE_MAJOR_OR_LOST })).compensation).toBe(20_000_000);
  });

  it('trả trễ: dùng số tiền phạt tính theo ngày trễ', () => {
    const s = suggestResolution(base({ scenario: DisputeScenario.LATE_RETURN, lateFee: 1_200_000, requestedAmount: 5_000_000 }));
    expect(s.compensation).toBe(1_200_000);
  });

  it('khách không đến: hoàn tiền thuê đã nộp thêm, không bồi thường', () => {
    const s = suggestResolution(base({ scenario: DisputeScenario.TRAVELER_NO_SHOW }));
    expect(s.compensation).toBe(0);
    expect(s.refundAmount).toBe(1_260_000);
  });

  it('khách không đến mà chưa trả nốt: không có gì để hoàn', () => {
    expect(suggestResolution(base({ scenario: DisputeScenario.TRAVELER_NO_SHOW, rentalPaid: 0 })).refundAmount).toBe(0);
  });

  it('chủ đồ không giao: hoàn 100% và ghi nhận vi phạm', () => {
    const s = suggestResolution(base({ scenario: DisputeScenario.PROVIDER_NO_DELIVERY }));
    expect(s.refundAmount).toBe(1_800_000);
    expect(s.providerViolation).toBe(true);
  });
});

describe('addWorkingDays', () => {
  const vn = (iso: string) => new Date(`${iso}+07:00`);

  it('thứ Hai + 3 ngày làm việc = thứ Năm', () => {
    expect(addWorkingDays(vn('2026-12-14T10:00:00'), 3).toISOString()).toBe(vn('2026-12-17T10:00:00').toISOString());
  });

  it('thứ Năm + 3 ngày làm việc nhảy qua cuối tuần = thứ Hai', () => {
    expect(addWorkingDays(vn('2026-12-17T10:00:00'), 3).toISOString()).toBe(vn('2026-12-22T10:00:00').toISOString());
  });

  it('thứ Bảy + 1 ngày làm việc = thứ Hai', () => {
    expect(addWorkingDays(vn('2026-12-19T10:00:00'), 1).toISOString()).toBe(vn('2026-12-21T10:00:00').toISOString());
  });

  it('0 ngày thì giữ nguyên', () => {
    const d = vn('2026-12-14T10:00:00');
    expect(addWorkingDays(d, 0).getTime()).toBe(d.getTime());
  });
});
