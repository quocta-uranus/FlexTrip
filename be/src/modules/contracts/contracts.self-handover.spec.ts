import { ContractsService } from './contracts.service';

const DAY = 86_400_000;
type Row = Record<string, unknown>;

function build(booking: Row, contractExtra: Row = {}) {
  const calls: string[] = [];
  const disputes: Row[] = [];
  const completed: string[] = [];
  const tx = {
    booking: { update: async (a: { data: Row }) => { calls.push(`booking:${JSON.stringify(a.data)}`); return {}; } },
    contract: { update: async (a: { data: Row }) => { calls.push(`contract:${JSON.stringify(a.data)}`); return {}; } },
    dispute: {
      findFirst: async () => null,
      create: async ({ data }: { data: Row }) => { disputes.push(data); return { id: 'd1' }; },
    },
    notification: { create: async () => ({}), createMany: async () => ({}) },
    user: { findMany: async () => [] },
  };
  const prisma = {
    contract: { findUnique: async () => ({ bookingId: 'b1', checkOutPhotos: [], ...contractExtra, booking }), update: tx.contract.update },
    booking: { update: tx.booking.update },
    notification: tx.notification,
    systemConfig: { findMany: async () => [] },
    $transaction: async (arg: unknown) => (typeof arg === 'function' ? (arg as (t: typeof tx) => unknown)(tx) : Promise.all(arg as Promise<unknown>[])),
  };
  const payments = { onBookingCompleted: async (id: string) => { completed.push(id); } };
  const svc = new ContractsService(prisma as never, { get: () => undefined } as never, {} as never, payments as never);
  return { svc, calls, disputes, completed };
}

const base = (o: Row = {}) => ({
  status: 'CONFIRMED', travelerId: 'trav', assignedStaffId: null, handoverMode: 'SELF', handoverSubmittedAt: new Date(), checkedInAt: null,
  startDate: new Date(Date.now() - DAY), endDate: new Date(Date.now() + 2 * DAY),
  listing: { providerId: 'prov', title: 'Lều' }, payment: { rentalAmount: 0, rentalPaidAt: new Date() }, ...o,
});
const photos = ['a', 'b', 'c'];

describe('tự bàn giao: checkin của Provider', () => {
  it('đơn cần Staff thì Provider không tự bàn giao được', async () => {
    const { svc } = build(base({ handoverMode: 'STAFF' }));
    await expect(svc.checkin('b1', 'prov', { checkInPhotos: photos })).rejects.toMatchObject({ response: { code: 'STAFF_REQUIRED' } });
  });
  it('đơn cũ chưa có chế độ coi như cần Staff', async () => {
    const { svc } = build(base({ handoverMode: null }));
    await expect(svc.checkin('b1', 'prov', { checkInPhotos: photos })).rejects.toMatchObject({ response: { code: 'STAFF_REQUIRED' } });
  });
  it('đơn tự bàn giao: lưu ảnh, chưa đổi trạng thái', async () => {
    const { svc, calls } = build(base());
    await svc.checkin('b1', 'prov', { checkInPhotos: photos });
    expect(calls.some((c) => c.includes('IN_PROGRESS'))).toBe(false);
    expect(calls.some((c) => c.includes('handoverSubmittedAt'))).toBe(true);
  });
  it('chưa trả nốt tiền thì chặn bàn giao', async () => {
    const { svc } = build(base({ payment: { rentalAmount: 1000, rentalPaidAt: null } }));
    await expect(svc.checkin('b1', 'prov', { checkInPhotos: photos })).rejects.toMatchObject({ response: { code: 'RENTAL_UNPAID' } });
  });
  it('chưa tới ngày thuê thì chặn', async () => {
    const { svc } = build(base({ startDate: new Date(Date.now() + 3 * DAY) }));
    await expect(svc.checkin('b1', 'prov', { checkInPhotos: photos })).rejects.toMatchObject({ response: { code: 'HANDOVER_TOO_EARLY' } });
  });
});

describe('tự bàn giao: Traveler xác nhận nhận đồ', () => {
  it('đúng mô tả: sang IN_PROGRESS', async () => {
    const { svc, calls } = build(base());
    await svc.acknowledgeHandover('b1', 'trav', { matches: true });
    expect(calls.some((c) => c.includes('IN_PROGRESS'))).toBe(true);
  });
  it('Provider chưa gửi biên bản thì chưa xác nhận được', async () => {
    const { svc } = build(base({ handoverSubmittedAt: null }));
    await expect(svc.acknowledgeHandover('b1', 'trav', { matches: true })).rejects.toMatchObject({ response: { code: 'HANDOVER_NOT_SUBMITTED' } });
  });
  it('báo sai lệch thiếu ảnh thì từ chối', async () => {
    const { svc } = build(base());
    await expect(svc.acknowledgeHandover('b1', 'trav', { matches: false, note: 'Trầy' })).rejects.toMatchObject({ response: { code: 'DISCREPANCY_EVIDENCE_REQUIRED' } });
  });
  it('báo sai lệch: không sang IN_PROGRESS, mở tranh chấp lên Admin', async () => {
    const { svc, calls, disputes } = build(base());
    const r = await svc.acknowledgeHandover('b1', 'trav', { matches: false, note: 'Thiếu sạc', photos: ['p'] });
    expect(r.disputeId).toBe('d1');
    expect(disputes[0]).toMatchObject({ status: 'ESCALATED', scenario: 'PROVIDER_NO_DELIVERY' });
    expect(calls.some((c) => c.includes('IN_PROGRESS'))).toBe(false);
  });
  it('người khác không xác nhận thay được', async () => {
    const { svc } = build(base());
    await expect(svc.acknowledgeHandover('b1', 'prov', { matches: true })).rejects.toThrow();
  });
});

describe('tự bàn giao: trả đồ', () => {
  const inProgress = (o: Row = {}) => base({ status: 'IN_PROGRESS', checkedInAt: new Date(), ...o });
  it('Provider xác nhận nhận lại khi Traveler đã gửi ảnh: hoàn thành và mở cửa sổ khiếu nại', async () => {
    const { svc, calls, completed } = build(inProgress(), { checkOutPhotos: [{ url: 'x', uploadedBy: 'TRAVELER', uploadedAt: '' }] });
    await svc.checkout('b1', 'prov', { photos: ['y'], action: 'complete' });
    expect(calls.some((c) => c.includes('COMPLETED'))).toBe(true);
    expect(completed).toEqual(['b1']);
  });
  it('Traveler chưa gửi ảnh thì Provider chưa xác nhận được', async () => {
    const { svc } = build(inProgress());
    await expect(svc.checkout('b1', 'prov', { photos: ['y'], action: 'complete' })).rejects.toMatchObject({ response: { code: 'RETURN_PHOTOS_MISSING' } });
  });
  it('đơn cần Staff: Provider vẫn không tự hoàn thành được', async () => {
    const { svc } = build(inProgress({ handoverMode: 'STAFF' }), { checkOutPhotos: [{ url: 'x', uploadedBy: 'TRAVELER', uploadedAt: '' }] });
    await expect(svc.checkout('b1', 'prov', { photos: ['y'], action: 'complete' })).rejects.toMatchObject({ response: { code: 'STAFF_REQUIRED' } });
  });
});
