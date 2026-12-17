import { BookingStatus, PaymentGateway, SecurityDepositStatus } from '@prisma/client';
import { RefundService } from '../refund.service';
import { PaymentProcessor } from '../payment.processor';
import { PaymentsService } from '../payments.service';

// Plain functions because the suite runs as ESM, where the `jest` global is unavailable
function refundSetup(opts: {
  status?: SecurityDepositStatus; paid?: number; deducted?: number; gateway?: PaymentGateway;
}) {
  const booking = {
    travelerId: 't1',
    securityDepositStatus: opts.status ?? SecurityDepositStatus.HELD,
    securityDepositDeducted: opts.deducted ?? 0,
    listing: { title: 'Máy ảnh' },
    payment: { id: 'pay1', rentalGateway: opts.gateway ?? PaymentGateway.WALLET, securityDepositPaid: opts.paid ?? 1000 },
  };
  const walletTx: Array<{ type: string; amount: number }> = [];
  const refundRecords: Array<{ amount: number }> = [];
  const escrow = { debits: [] as number[], debit: (n: number) => Promise.resolve(escrow.debits.push(n)) };
  const tx = {
    booking: {
      findUniqueOrThrow: () => Promise.resolve(booking),
      updateMany: ({ where, data }: { where: { securityDepositStatus: SecurityDepositStatus }; data: { securityDepositStatus: SecurityDepositStatus } }) => {
        if (booking.securityDepositStatus !== where.securityDepositStatus) return Promise.resolve({ count: 0 });
        booking.securityDepositStatus = data.securityDepositStatus;
        return Promise.resolve({ count: 1 });
      },
    },
    wallet: { upsert: () => Promise.resolve({ walletId: 'w1', availableBalance: 0 }) },
    walletTransaction: { create: ({ data }: { data: { type: string; amount: number } }) => Promise.resolve(walletTx.push(data)) },
    refundRecord: { create: ({ data }: { data: { amount: number } }) => Promise.resolve(refundRecords.push(data)) },
    notification: { create: () => Promise.resolve() },
  };
  const prisma = { $transaction: (run: (t: unknown) => Promise<unknown>) => run(tx) };
  const service = new RefundService(prisma as never, escrow as never);
  return { booking, walletTx, refundRecords, escrow, service, tx };
}

describe('RefundService.settleSecurityDeposit', () => {
  it('returns the whole deposit and takes it out of escrow when paid from the wallet', async () => {
    const t = refundSetup({});
    expect(await t.service.releaseSecurityDeposit('b1')).toBe(1000);
    expect(t.booking.securityDepositStatus).toBe(SecurityDepositStatus.RELEASED);
    expect(t.walletTx).toEqual([expect.objectContaining({ type: 'REFUND', amount: 1000 })]);
    expect(t.escrow.debits).toEqual([1000]);
  });

  it('leaves escrow alone for a deposit that came through the payment gateway', async () => {
    const t = refundSetup({ gateway: PaymentGateway.PAYOS });
    expect(await t.service.releaseSecurityDeposit('b1')).toBe(1000);
    expect(t.escrow.debits).toEqual([]);
  });

  it('never refunds twice', async () => {
    const t = refundSetup({});
    await t.service.releaseSecurityDeposit('b1');
    expect(await t.service.releaseSecurityDeposit('b1')).toBe(0);
    expect(t.walletTx).toHaveLength(1);
  });

  it('refunds only what is left after a deduction', async () => {
    const t = refundSetup({ deducted: 400 });
    expect(await t.service.releaseSecurityDeposit('b1')).toBe(600);
    expect(t.booking.securityDepositStatus).toBe(SecurityDepositStatus.PARTIALLY_DEDUCTED);
  });

  it('moves nothing when the deposit was used up', async () => {
    const t = refundSetup({ deducted: 1000 });
    expect(await t.service.releaseSecurityDeposit('b1')).toBe(0);
    expect(t.booking.securityDepositStatus).toBe(SecurityDepositStatus.FORFEITED);
    expect(t.walletTx).toHaveLength(0);
  });

  it('ignores bookings that never held a deposit', async () => {
    const t = refundSetup({ status: SecurityDepositStatus.NONE });
    expect(await t.service.releaseSecurityDeposit('b1')).toBe(0);
    expect(t.walletTx).toHaveLength(0);
  });
});

function processorSetup(opts: { status?: BookingStatus; openDispute?: boolean; deadlineInMs?: number }) {
  const calls: string[] = [];
  const booking = {
    status: opts.status ?? BookingStatus.COMPLETED,
    claimDeadlineAt: new Date(Date.now() + (opts.deadlineInMs ?? -1000)),
    disputes: opts.openDispute ? [{ id: 'd1' }] : [],
  };
  const prisma = { booking: { findUnique: () => Promise.resolve(booking), findMany: () => Promise.resolve([{ id: 'b1' }]) } };
  const commission = { split: () => Promise.resolve(void calls.push('split')) };
  const refund = { releaseSecurityDeposit: () => Promise.resolve(void calls.push('release')) };
  const processor = new PaymentProcessor(commission as never, refund as never, prisma as never);
  const run = (name: string) => processor.process({ name, data: { bookingId: 'b1' } } as never);
  return { calls, run };
}

describe('settlement after the claim window', () => {
  it('splits commission and releases the deposit once the window has passed', async () => {
    const t = processorSetup({});
    await t.run('commission-split');
    expect(t.calls).toEqual(['split', 'release']);
  });

  it('waits while a dispute is open', async () => {
    const t = processorSetup({ openDispute: true });
    await t.run('commission-split');
    expect(t.calls).toEqual([]);
  });

  it('waits while the claim window is still open', async () => {
    const t = processorSetup({ deadlineInMs: 3_600_000 });
    await t.run('commission-split');
    expect(t.calls).toEqual([]);
  });

  it('skips a booking that is no longer completed', async () => {
    const t = processorSetup({ status: BookingStatus.DISPUTED });
    await t.run('commission-split');
    expect(t.calls).toEqual([]);
  });

  it('the hourly sweep settles due bookings', async () => {
    const t = processorSetup({});
    await t.run('settle-sweep');
    expect(t.calls).toEqual(['split', 'release']);
  });
});

function completedSetup(opts: { claimDeadlineAt?: Date | null; checkedOutAt?: Date }) {
  const added: Array<{ name: string; opts: { delay: number; jobId: string } }> = [];
  const updates: unknown[] = [];
  const prisma = {
    booking: {
      findUniqueOrThrow: () => Promise.resolve({ claimDeadlineAt: opts.claimDeadlineAt ?? null, checkedOutAt: opts.checkedOutAt ?? new Date() }),
      update: ({ data }: { data: unknown }) => Promise.resolve(updates.push(data)),
    },
    systemConfig: { findMany: () => Promise.resolve([]) },
  };
  const queue = {
    getJob: () => Promise.resolve(null),
    add: (name: string, _d: unknown, o: { delay: number; jobId: string }) => Promise.resolve(void added.push({ name, opts: o })),
  };
  const safe = { earnForBookingSafe: () => Promise.resolve(), onBookingCompletedSafe: () => Promise.resolve() };
  const none = {};
  const args = [prisma, none, none, none, none, none, none, safe, safe, queue, none];
  const service = new (PaymentsService as unknown as new (...a: unknown[]) => PaymentsService)(...args);
  return { added, updates, service };
}

describe('PaymentsService.onBookingCompleted', () => {
  it('delays settlement by the claim window (48h by default)', async () => {
    const t = completedSetup({});
    await t.service.onBookingCompleted('b1');
    expect(t.updates).toHaveLength(1);
    expect(t.added[0].opts.jobId).toBe('commission-split-b1');
    expect(t.added[0].opts.delay).toBeGreaterThan(47.9 * 3_600_000);
    expect(t.added[0].opts.delay).toBeLessThanOrEqual(48 * 3_600_000);
  });

  it('keeps an existing deadline instead of extending it', async () => {
    const t = completedSetup({ claimDeadlineAt: new Date(Date.now() + 3_600_000) });
    await t.service.onBookingCompleted('b1');
    expect(t.updates).toHaveLength(0);
    expect(t.added[0].opts.delay).toBeLessThanOrEqual(3_600_000);
  });

  it('settles at once when a dispute has just been resolved', async () => {
    const t = completedSetup({});
    await t.service.onBookingCompleted('b1', { immediate: true });
    expect(t.added[0].opts.delay).toBe(0);
  });
});

function payRentalSetup(opts: { balance: number; securityDeposit: number; rentalAmount?: number }) {
  const rentalAmount = opts.rentalAmount ?? 700;
  const booking = {
    id: 'b1', travelerId: 't1', status: BookingStatus.CONFIRMED, balanceDueAt: null, securityDeposit: opts.securityDeposit, inspectionFee: 0,
    securityDepositStatus: SecurityDepositStatus.NONE as SecurityDepositStatus,
    listing: { title: 'Máy ảnh', providerId: 'p1' },
  };
  const payment = {
    id: 'pay1', status: 'PAID', rentalPaidAt: null as Date | null, rentalAmount, depositAmount: 300,
    gateway: PaymentGateway.PAYOS, securityDepositPaid: 0,
  };
  const walletTx: Array<{ type: string; amount: number; refType: string }> = [];
  const decrements: number[] = [];
  const escrow = { credits: [] as number[], credit: (n: number) => Promise.resolve(escrow.credits.push(n)) };
  const payosCalls: Array<{ amount: number }> = [];
  const prisma = {
    $transaction: (run: (t: unknown) => Promise<unknown>) => run(prisma),
    booking: {
      findUnique: () => Promise.resolve({ ...booking, payment }),
      findUniqueOrThrow: () => Promise.resolve(booking),
      update: ({ data }: { data: { securityDepositStatus?: SecurityDepositStatus } }) => {
        if (data.securityDepositStatus) booking.securityDepositStatus = data.securityDepositStatus;
        return Promise.resolve(booking);
      },
    },
    payment: {
      updateMany: ({ where, data }: { where: { rentalPaidAt: null }; data: Partial<typeof payment> }) => {
        if (where.rentalPaidAt === null && payment.rentalPaidAt) return Promise.resolve({ count: 0 });
        Object.assign(payment, data);
        return Promise.resolve({ count: 1 });
      },
      findUniqueOrThrow: () => Promise.resolve({ ...payment, booking }),
      update: () => Promise.resolve(payment),
    },
    wallet: {
      findUnique: () => Promise.resolve({ walletId: 'w1' }),
      update: ({ data }: { data: { availableBalance: { decrement: number } } }) => Promise.resolve(void decrements.push(data.availableBalance.decrement)),
    },
    walletTransaction: { create: ({ data }: { data: { type: string; amount: number; refType: string } }) => Promise.resolve(walletTx.push(data)) },
    notification: { create: () => Promise.resolve() },
  };
  const wallet = { getBalance: () => Promise.resolve({ availableBalance: opts.balance }) };
  const payos = { initiate: (a: { amount: number }) => {
      payosCalls.push(a);
      return Promise.resolve({ orderCode: 'FR1', redirectUrl: 'u' });
    },
  };
  const config = { get: () => undefined };
  const vouchers = { markApplied: () => Promise.resolve(0) };
  const queue = { remove: () => Promise.resolve() };
  const none = {};
  const args = [prisma, wallet, escrow, payos, config, none, vouchers, none, none, none, queue];
  const service = new (PaymentsService as unknown as new (...a: unknown[]) => PaymentsService)(...args);
  return { booking, payment, walletTx, decrements, escrow, payosCalls, service };
}

describe('PaymentsService.payRental with a security deposit', () => {
  it('charges rental and deposit in one go and holds the deposit', async () => {
    const t = payRentalSetup({ balance: 5000, securityDeposit: 500 });
    await t.service.payRental('b1', 't1', { gateway: PaymentGateway.WALLET } as never);
    expect(t.decrements).toEqual([1200]);
    expect(t.walletTx).toEqual([
      expect.objectContaining({ amount: 700, refType: 'payment' }),
      expect.objectContaining({ amount: 500, refType: 'security-deposit' }),
    ]);
    expect(t.escrow.credits).toEqual([1200]);
    expect(t.booking.securityDepositStatus).toBe(SecurityDepositStatus.HELD);
    expect(t.payment.securityDepositPaid).toBe(500);
  });

  it('rejects a wallet that covers the rent but not the deposit', async () => {
    const t = payRentalSetup({ balance: 800, securityDeposit: 500 });
    await expect(t.service.payRental('b1', 't1', { gateway: PaymentGateway.WALLET } as never)).rejects.toThrow('Số dư ví không đủ');
    expect(t.decrements).toEqual([]);
    expect(t.booking.securityDepositStatus).toBe(SecurityDepositStatus.NONE);
  });

  it('asks PayOS for rental plus deposit', async () => {
    const t = payRentalSetup({ balance: 0, securityDeposit: 500 });
    await t.service.payRental('b1', 't1', { gateway: PaymentGateway.PAYOS } as never);
    expect(t.payosCalls).toEqual([expect.objectContaining({ amount: 1200 })]);
  });

  it('still collects the deposit when a voucher covers the whole rent', async () => {
    const t = payRentalSetup({ balance: 5000, securityDeposit: 500, rentalAmount: 0 });
    await t.service.payRental('b1', 't1', { gateway: PaymentGateway.WALLET } as never);
    expect(t.decrements).toEqual([500]);
    expect(t.walletTx).toEqual([expect.objectContaining({ amount: 500, refType: 'security-deposit' })]);
  });

  it('works unchanged for an order without a deposit (old bookings)', async () => {
    const t = payRentalSetup({ balance: 5000, securityDeposit: 0 });
    await t.service.payRental('b1', 't1', { gateway: PaymentGateway.WALLET } as never);
    expect(t.decrements).toEqual([700]);
    expect(t.booking.securityDepositStatus).toBe(SecurityDepositStatus.NONE);
  });
});
