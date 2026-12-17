import { jest } from '@jest/globals';
import { BookingStatus, DisruptionStatus } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AvailabilityService } from '../../availability/availability.service';
import { PaymentsService } from '../../payments/payments.service';
import { VouchersService } from '../../vouchers/vouchers.service';
import { DisruptionService } from '../disruption.service';
import { BookingProcessor } from '../booking.processor';

const TODAY = new Date('2026-12-16T01:00:00Z'); // 08:00 giờ Việt Nam

function setup(opts: { next?: { id: string; startDate: Date }[]; cause?: BookingStatus; affected?: boolean } = {}) {
  const notifications: { userId: string; title: string }[] = [];
  const updateMany = jest.fn<(a: { where: { id: string } }) => Promise<{ count: number }>>().mockResolvedValue({ count: 1 });
  const booking = {
    id: 'b2', travelerId: 't2', status: BookingStatus.CONFIRMED, totalPrice: 1_000_000, quantity: 1,
    startDate: new Date('2026-12-17'), endDate: new Date('2026-12-19'),
    disruptionStatus: opts.affected ? DisruptionStatus.AFFECTED : DisruptionStatus.NONE,
    disruptedByBookingId: 'b1', disruptionDeadlineAt: new Date(), payment: { id: 'pay2' },
    listing: { id: 'l1', title: 'Máy ảnh', price: 500_000, category: 'camera', location: 'Đà Nẵng' },
  };
  const tx = {
    booking: { updateMany },
    payment: { update: jest.fn<() => Promise<unknown>>().mockResolvedValue({}) },
    promoBudget: { upsert: jest.fn<() => Promise<unknown>>().mockResolvedValue({}), update: jest.fn<() => Promise<unknown>>().mockResolvedValue({}) },
    voucher: { create: jest.fn<() => Promise<unknown>>().mockResolvedValue({ id: 'v1', code: 'LR-1' }) },
    notification: { create: jest.fn<(a: { data: { userId: string; title: string } }) => Promise<unknown>>().mockResolvedValue({}) },
  };
  const prisma = {
    booking: {
      findMany: jest.fn<() => Promise<unknown>>().mockResolvedValue(
        (opts.next ?? []).map((n) => ({ ...n, travelerId: 't2', listing: { title: 'Máy ảnh' } })),
      ),
      findUnique: jest.fn<(a: { where: { id: string } }) => Promise<unknown>>().mockImplementation(async (a) =>
        a.where.id === 'b1' ? { status: opts.cause ?? BookingStatus.IN_PROGRESS } : booking),
      updateMany,
      update: jest.fn<() => Promise<unknown>>().mockResolvedValue({}),
    },
    listing: { findMany: jest.fn<() => Promise<unknown>>().mockResolvedValue([{ id: 'l9', title: 'Máy khác', price: 480_000, location: 'Đà Nẵng', imageUrls: [] }]) },
    notification: { create: jest.fn<(a: { data: { userId: string; title: string } }) => Promise<unknown>>().mockImplementation(async (a) => { notifications.push(a.data); return {}; }) },
    $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx),
  };
  const queue = { add: jest.fn<() => Promise<unknown>>().mockResolvedValue({}), remove: jest.fn<() => Promise<unknown>>().mockResolvedValue(1) };
  const availability = { checkAvailability: jest.fn<() => Promise<unknown>>().mockResolvedValue({ available: true }) };
  const payments = { onBookingCancelled: jest.fn<() => Promise<unknown>>().mockResolvedValue(undefined) };
  const vouchers = { onBookingCancelled: jest.fn<() => Promise<unknown>>().mockResolvedValue(undefined) };
  const svc = new DisruptionService(
    prisma as unknown as PrismaService, availability as unknown as AvailabilityService, queue as never,
    payments as unknown as PaymentsService, vouchers as unknown as VouchersService,
  );
  return { svc, prisma, queue, payments, tx, updateMany, notifications };
}

const late = { id: 'b1', listingId: 'l1', endDate: new Date('2026-12-14') };

describe('DisruptionService.detect', () => {
  it('flags the next booking that starts tomorrow, notifies the traveler and schedules the 24h fallback', async () => {
    const t = setup({ next: [{ id: 'b2', startDate: new Date('2026-12-17') }] });
    expect(await t.svc.detect(late, TODAY)).toBe(1);
    expect(t.updateMany.mock.calls[0][0]).toMatchObject({ data: { disruptionStatus: DisruptionStatus.AFFECTED, disruptedByBookingId: 'b1' } });
    expect(t.notifications.map((n) => n.userId)).toEqual(['t2']);
    expect(t.queue.add).toHaveBeenCalledWith('disruption-expiry', { bookingId: 'b2' }, expect.objectContaining({ jobId: 'disruption-b2' }));
  });

  it('queries only bookings starting by tomorrow, so later ones get no stray notice', async () => {
    const t = setup({ next: [] });
    expect(await t.svc.detect(late, TODAY)).toBe(0);
    const where = (t.prisma.booking.findMany.mock.calls[0] as unknown as [{ where: { startDate: { lte: Date } } }])[0].where;
    expect(where.startDate.lte.toISOString().slice(0, 10)).toBe('2026-12-17');
    expect(t.notifications).toHaveLength(0);
  });
});

describe('DisruptionService.choose', () => {
  it('REFUND cancels as SYSTEM and sends the full refund through the payment queue', async () => {
    const t = setup({ affected: true });
    const r = await t.svc.choose('b2', 't2', 'REFUND');
    expect(r.status).toBe(DisruptionStatus.REFUNDED);
    expect(t.updateMany.mock.calls[0][0]).toMatchObject({ data: { status: BookingStatus.CANCELLED, cancelledBy: 'SYSTEM' } });
    expect(t.payments.onBookingCancelled).toHaveBeenCalledWith('b2', 'SYSTEM', BookingStatus.CONFIRMED);
    expect(t.tx.voucher.create).not.toHaveBeenCalled();
  });

  it('VOUCHER refunds and issues a voucher worth 10% of the order, funded in the budget', async () => {
    const t = setup({ affected: true });
    await t.svc.choose('b2', 't2', 'VOUCHER');
    expect(t.tx.voucher.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ value: 100_000, source: 'COMPENSATION' }) }));
    expect(t.tx.promoBudget.update).toHaveBeenCalledWith(expect.objectContaining({ data: { totalAmount: { increment: 100_000 } } }));
  });

  it('SWAP refunds and returns up to three available alternatives', async () => {
    const t = setup({ affected: true });
    const r = await t.svc.choose('b2', 't2', 'SWAP');
    expect(r.status).toBe(DisruptionStatus.SWAPPED);
    expect(r.alternatives).toHaveLength(1);
  });

  it('keeps the order when the earlier renter returned in time', async () => {
    const t = setup({ affected: true, cause: BookingStatus.COMPLETED });
    const r = await t.svc.choose('b2', 't2', 'REFUND');
    expect(r.status).toBe(DisruptionStatus.NONE);
    expect(t.payments.onBookingCancelled).not.toHaveBeenCalled();
  });

  it('rejects a traveler who does not own the order', async () => {
    const t = setup({ affected: true });
    await expect(t.svc.choose('b2', 'someone-else', 'REFUND')).rejects.toThrow();
  });

  it('rejects an order that is not affected', async () => {
    const t = setup({ affected: false });
    await expect(t.svc.choose('b2', 't2', 'REFUND')).rejects.toThrow('không cần chọn');
  });
});

describe('DisruptionService.expire', () => {
  it('refunds 100% automatically when the traveler never chose', async () => {
    const t = setup({ affected: true });
    await t.svc.expire('b2');
    expect(t.payments.onBookingCancelled).toHaveBeenCalledTimes(1);
    expect(t.notifications.some((n) => n.title.includes('tự động'))).toBe(true);
  });

  it('does nothing for an order that was never flagged', async () => {
    const t = setup({ affected: false });
    await t.svc.expire('b2');
    expect(t.payments.onBookingCancelled).not.toHaveBeenCalled();
  });
});

describe('BookingProcessor AUTO_START', () => {
  it('never moves a confirmed order to IN_PROGRESS by itself', async () => {
    const update = jest.fn();
    const processor = new BookingProcessor({ booking: { update, updateMany: update } } as unknown as PrismaService);
    await processor.process({ name: 'auto-start', data: { bookingId: 'b1' } } as never);
    expect(update).not.toHaveBeenCalled();
  });
});
