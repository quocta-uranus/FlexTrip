import { BookingStatus, DisputeScenario } from '@prisma/client';
import { DisputesService } from '../disputes.service';
import { assertNoOutstandingDebt } from '../outstanding-debt.util';

const DAY = 86_400_000;
type Row = Record<string, unknown>;

function build(booking: Row, openCount = 0) {
  const created: Row[] = [];
  const tx = {
    booking: { findUnique: async () => booking, update: async () => ({}) },
    contract: { updateMany: async () => ({}) },
    dispute: {
      count: async () => openCount,
      create: async ({ data }: { data: Row }) => { created.push(data); return { id: 'd1', ...data }; },
      findUniqueOrThrow: async () => ({ id: 'd1', bookingId: 'b1', status: 'OPEN', scenario: 'DAMAGE_MINOR', requestedAmount: null, respondByAt: null, slaDueAt: null, resolution: null, deductedFromDeposit: 0, excessAmount: 0, excessStatus: 'NONE', openedById: 'prov', createdAt: new Date(), resolvedAt: null, submissions: [] }),
    },
    systemConfig: { findMany: async () => [] },
    notification: { createMany: async () => ({}) },
  };
  const prisma = { $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx) };
  const audit = { log: async () => undefined };
  return { svc: new DisputesService(prisma as never, audit as never, { settleAgreed: async () => null, afterCommit: async () => undefined } as never), created };
}

const ctx = {} as never;
const completed = (over: Row = {}) => ({
  id: 'b1', status: BookingStatus.COMPLETED, travelerId: 'trav', assignedStaffId: null,
  claimDeadlineAt: new Date(Date.now() + DAY), startDate: new Date(Date.now() - 5 * DAY), endDate: new Date(Date.now() - 2 * DAY),
  checkedInAt: new Date(), listing: { title: 'Máy ảnh', providerId: 'prov' }, payment: { rentalPaidAt: new Date() }, ...over,
});
const dto = (over: Row = {}) => ({ scenario: DisputeScenario.DAMAGE_MINOR, statement: 'Trầy ống kính', photoUrls: ['u'], requestedAmount: 500_000, ...over }) as never;

describe('DisputesService.open', () => {
  it('Provider mở khiếu nại hư hỏng trong cửa sổ khiếu nại, đặt hạn phản hồi 24h', async () => {
    const { svc, created } = build(completed());
    await svc.open('prov', 'b1', dto(), ctx);
    expect(created).toHaveLength(1);
    const respond = (created[0].respondByAt as Date).getTime() - Date.now();
    expect(respond).toBeGreaterThan(23 * 3_600_000);
    expect(respond).toBeLessThanOrEqual(24 * 3_600_000);
  });

  it('thiếu ảnh bằng chứng thì từ chối', async () => {
    const { svc } = build(completed());
    await expect(svc.open('prov', 'b1', dto({ photoUrls: [] }), ctx)).rejects.toMatchObject({ response: { code: 'EVIDENCE_REQUIRED' } });
  });

  it('hết cửa sổ khiếu nại thì không khiếu nại hư hỏng được nữa', async () => {
    const { svc } = build(completed({ claimDeadlineAt: new Date(Date.now() - 1000) }));
    await expect(svc.open('prov', 'b1', dto(), ctx)).rejects.toMatchObject({ response: { code: 'OUTSIDE_CLAIM_WINDOW' } });
  });

  it('đơn đang trong kỳ thuê (chưa hoàn thành): khiếu nại hư hỏng được', async () => {
    const { svc, created } = build(completed({ status: BookingStatus.IN_PROGRESS, claimDeadlineAt: null }));
    await svc.open('prov', 'b1', dto(), ctx);
    expect(created).toHaveLength(1);
  });

  it('đơn chưa bàn giao (CONFIRMED) thì chưa khiếu nại hư hỏng được', async () => {
    const { svc } = build(completed({ status: BookingStatus.CONFIRMED, claimDeadlineAt: null }));
    await expect(svc.open('prov', 'b1', dto(), ctx)).rejects.toMatchObject({ response: { code: 'OUTSIDE_CLAIM_WINDOW' } });
  });

  it('Traveler không được khiếu nại hư hỏng (chỉ Provider)', async () => {
    const { svc } = build(completed());
    await expect(svc.open('trav', 'b1', dto(), ctx)).rejects.toMatchObject({ response: { code: 'SCENARIO_NOT_ALLOWED' } });
  });

  it('người ngoài đơn thuê bị từ chối', async () => {
    const { svc } = build(completed());
    await expect(svc.open('stranger', 'b1', dto(), ctx)).rejects.toMatchObject({ response: { code: 'NOT_PARTICIPANT' } });
  });

  it('đã có tranh chấp đang mở thì không mở thêm', async () => {
    const { svc } = build(completed(), 1);
    await expect(svc.open('prov', 'b1', dto(), ctx)).rejects.toMatchObject({ response: { code: 'DISPUTE_ALREADY_OPEN' } });
  });

  it('hư hỏng phải nêu số tiền yêu cầu', async () => {
    const { svc } = build(completed());
    await expect(svc.open('prov', 'b1', dto({ requestedAmount: undefined }), ctx)).rejects.toMatchObject({ response: { code: 'AMOUNT_REQUIRED' } });
  });

  it('Provider không giao hàng chỉ do Traveler khiếu nại, khi đã qua ngày bắt đầu mà chưa bàn giao', async () => {
    const b = completed({ status: BookingStatus.CONFIRMED, claimDeadlineAt: null, checkedInAt: null });
    const { svc, created } = build(b);
    await svc.open('trav', 'b1', dto({ scenario: DisputeScenario.PROVIDER_NO_DELIVERY, requestedAmount: undefined }), ctx);
    expect(created).toHaveLength(1);
  });
});

describe('assertNoOutstandingDebt', () => {
  const db = (count: number, sum = 0) => ({ dispute: { aggregate: async () => ({ _count: count, _sum: { excessAmount: sum } }) } }) as never;

  it('chặn đặt đơn khi còn công nợ vượt cọc', async () => {
    await expect(assertNoOutstandingDebt(db(1, 200_000), 'trav')).rejects.toMatchObject({ response: { code: 'OUTSTANDING_DEBT' } });
  });

  it('cho đặt đơn khi không có công nợ', async () => {
    await expect(assertNoOutstandingDebt(db(0), 'trav')).resolves.toBeUndefined();
  });
});
