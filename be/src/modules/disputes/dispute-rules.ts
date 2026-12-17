import { DisputePriority, DisputeScenario, DisputeSide, DisputeType } from '@prisma/client';

export interface ScenarioRule {
  label: string;
  type: DisputeType;
  priority: DisputePriority;
  // Bên được quyền mở khiếu nại cho tình huống này
  opener: DisputeSide;
  // Bằng chứng Admin cần thấy để quyết định
  evidence: string;
}

export const SCENARIOS: Record<DisputeScenario, ScenarioRule> = {
  DAMAGE_MINOR: {
    label: 'Hư hỏng nhẹ', type: DisputeType.DAMAGE_CLAIM, priority: DisputePriority.MEDIUM, opener: DisputeSide.PROVIDER,
    evidence: 'Ảnh lúc bàn giao và lúc trả, báo giá hoặc hóa đơn sửa chữa',
  },
  DAMAGE_MAJOR_OR_LOST: {
    label: 'Hư hỏng nặng hoặc mất', type: DisputeType.DAMAGE_CLAIM, priority: DisputePriority.HIGH, opener: DisputeSide.PROVIDER,
    evidence: 'Ảnh, biên bản bàn giao/trả, báo giá hoặc giá thị trường của thiết bị',
  },
  LATE_RETURN: {
    label: 'Trả trễ', type: DisputeType.DAMAGE_CLAIM, priority: DisputePriority.MEDIUM, opener: DisputeSide.PROVIDER,
    evidence: 'Mốc giờ nhận lại trong biên bản, tin nhắn nhắc trả',
  },
  TRAVELER_NO_SHOW: {
    label: 'Khách không đến nhận', type: DisputeType.CANCELLATION_DISPUTE, priority: DisputePriority.MEDIUM, opener: DisputeSide.PROVIDER,
    evidence: 'Báo vắng mặt của Staff hoặc Provider, tin nhắn liên hệ không được',
  },
  PROVIDER_NO_DELIVERY: {
    label: 'Chủ đồ không giao hoặc giao sai', type: DisputeType.REFUND_REQUEST, priority: DisputePriority.HIGH, opener: DisputeSide.TRAVELER,
    evidence: 'Ảnh thiết bị nhận được, tin nhắn, báo cáo của Staff',
  },
};

export const MINOR_DAMAGE_CAP_PCT = 30;

export interface SuggestionInput {
  scenario: DisputeScenario;
  requestedAmount: number | null;
  marketValue: number | null;
  lateFee: number | null;
  // Số tiền khách đã trả theo từng loại, để tính khoản hoàn
  advanceAmount: number;
  rentalPaid: number;
  securityHeld: number;
  securityDeducted: number;
}

export interface Suggestion {
  scenario: DisputeScenario;
  label: string;
  rule: string;
  evidence: string;
  /** Bồi thường cho Provider: trừ vào cọc trước, phần vượt cọc ghi thành công nợ */
  compensation: number;
  /** Hoàn về ví Traveler (ngoài cọc, cọc tự hoàn khi kết thúc) */
  refundAmount: number;
  cap: number | null;
  providerViolation: boolean;
}

const clamp = (v: number, cap: number | null) => Math.max(0, cap == null ? v : Math.min(v, cap));

/** Gợi ý xử lý theo bảng quy tắc. Chỉ là gợi ý: Admin vẫn là người quyết định. */
export function suggestResolution(i: SuggestionInput): Suggestion {
  const meta = SCENARIOS[i.scenario];
  const base = {
    scenario: i.scenario, label: meta.label, evidence: meta.evidence,
    compensation: 0, refundAmount: 0, cap: null as number | null, providerViolation: false,
  };
  const requested = i.requestedAmount ?? 0;

  switch (i.scenario) {
    case DisputeScenario.DAMAGE_MINOR: {
      const cap = i.marketValue != null ? Math.floor((i.marketValue * MINOR_DAMAGE_CAP_PCT) / 100) : null;
      return {
        ...base, cap, compensation: clamp(requested, cap),
        rule: `Chi phí sửa chữa hoặc thay thế có hóa đơn, tối đa ${MINOR_DAMAGE_CAP_PCT}% giá trị thiết bị. Trừ vào cọc.`,
      };
    }
    case DisputeScenario.DAMAGE_MAJOR_OR_LOST: {
      const cap = i.marketValue;
      return {
        ...base, cap, compensation: clamp(requested > 0 ? requested : (cap ?? 0), cap),
        rule: 'Tới 100% giá trị thị trường, có tính khấu hao theo hồ sơ tình trạng ban đầu. Trừ cọc trước, phần vượt cọc là công nợ theo hợp đồng.',
      };
    }
    case DisputeScenario.LATE_RETURN:
      return {
        ...base, compensation: i.lateFee != null ? i.lateFee : requested,
        rule: 'Số ngày trễ × giá thuê một ngày theo hợp đồng. Trừ vào cọc.',
      };
    case DisputeScenario.TRAVELER_NO_SHOW:
      return {
        ...base, refundAmount: Math.max(0, i.rentalPaid),
        rule: 'Khách mất khoản trả trước, được hoàn phần tiền thuê đã nộp thêm. Cọc bảo đảm tự hoàn vì chưa dùng tới.',
      };
    case DisputeScenario.PROVIDER_NO_DELIVERY:
      return {
        ...base, refundAmount: Math.max(0, i.advanceAmount + i.rentalPaid), providerViolation: true,
        rule: 'Hoàn 100% mọi khoản khách đã trả. Ghi nhận vi phạm của Provider. Cọc bảo đảm tự hoàn.',
      };
  }
}

const DAY_MS = 86_400_000;
const VN_OFFSET_MS = 7 * 3_600_000;

/** Cộng ngày làm việc (bỏ thứ Bảy, Chủ nhật theo giờ Việt Nam), giữ nguyên giờ trong ngày. */
export function addWorkingDays(from: Date, days: number): Date {
  let t = from.getTime();
  let left = days;
  while (left > 0) {
    t += DAY_MS;
    const dow = new Date(t + VN_OFFSET_MS).getUTCDay();
    if (dow !== 0 && dow !== 6) left--;
  }
  return new Date(t);
}
