import { jest } from '@jest/globals';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { CommissionService } from '../commission.service';
import { EscrowService } from '../escrow.service';
import { RefundService } from '../refund.service';
import { staffEarnings } from '../staff-earnings.util';

const D = (n: number) => new Prisma.Decimal(n);
const cfg = { perTripMeet: 25_000, perTripDelivery: 40_000, highValuePct: 0.3, highValueCap: 300_000 };

describe('staffEarnings', () => {
  it('pays 59k for a 450k rental met at the meeting point (A 50k + B 9k)', () => {
    const e = staffEarnings({ delivery: false, rental: 450_000, marketValue: 3_000_000, tier: 'LOW', cfg });
    expect(e).toMatchObject({ fixed: 50_000, value: 9_000, highValue: 0, inspectionFee: 50_000, total: 59_000 });
  });

  it('pays 89k for the same rental delivered to the door', () => {
    const e = staffEarnings({ delivery: true, rental: 450_000, marketValue: 3_000_000, tier: 'LOW', cfg });
    expect(e.total).toBe(89_000);
  });

  it('adds the capped high-value surcharge only for the HIGH tier', () => {
    const high = staffEarnings({ delivery: true, rental: 4_500_000, marketValue: 100_000_000, tier: 'HIGH', cfg });
    expect(high).toMatchObject({ fixed: 80_000, value: 90_000, highValue: 300_000, inspectionFee: 380_000, total: 470_000 });

    const mid = staffEarnings({ delivery: true, rental: 4_500_000, marketValue: 8_000_000, tier: 'MID', cfg });
    expect(mid.highValue).toBe(0);
  });

  it('keeps the surcharge below the cap for cheaper high-tier gear', () => {
    const e = staffEarnings({ delivery: false, rental: 1_000_000, marketValue: 20_000_000, tier: 'HIGH', cfg });
    expect(e.highValue).toBe(60_000);
  });
});

function splitSetup(opts: { checkedOut: boolean; inspectionFeePaid: number; gateway?: 'WALLET' | 'PAYOS'; marketValue?: number }) {
  const ledgerUpsert = jest.fn<(a: unknown) => Promise<unknown>>().mockResolvedValue({});
  const walletUpsert = jest.fn<(a: { where: { userId: string } }) => Promise<unknown>>().mockImplementation(async (a) => ({
    walletId: `w-${a.where.userId}`, availableBalance: D(0),
  }));
  const walletTxCreate = jest.fn<(a: unknown) => Promise<unknown>>().mockResolvedValue({});
  const paymentUpdate = jest.fn<(a: unknown) => Promise<unknown>>().mockResolvedValue({});
  const gateway = opts.gateway ?? 'WALLET';
  const tx = {
    wallet: { upsert: walletUpsert },
    walletTransaction: { create: walletTxCreate },
    payment: { update: paymentUpdate },
    commissionLedger: { upsert: ledgerUpsert },
  };
  const prisma = {
    booking: {
      findUnique: jest.fn<() => Promise<unknown>>().mockResolvedValue({
        travelerId: 't1', listingId: 'l1', deliveryMethod: 'DELIVERY', assignedStaffId: 's1',
        checkedInAt: new Date(), checkedOutAt: opts.checkedOut ? new Date() : null,
        listing: { providerId: 'p1', title: 'Máy ảnh' },
        payment: {
          id: 'pay1', totalAmount: D(4_500_000), refundedAmount: D(0), depositAmount: D(1_350_000), rentalAmount: D(3_150_000),
          discountAmount: D(0), gateway, rentalGateway: gateway, inspectionFeePaid: D(opts.inspectionFeePaid),
        },
      }),
    },
    listing: { findUniqueOrThrow: jest.fn<() => Promise<unknown>>().mockResolvedValue({ marketValue: D(opts.marketValue ?? 100_000_000) }) },
    systemConfig: { findMany: jest.fn<() => Promise<unknown[]>>().mockResolvedValue([]) },
    commissionLedger: { findUnique: jest.fn<() => Promise<unknown>>().mockResolvedValue(null) },
    providerIncentive: { findUnique: jest.fn<() => Promise<unknown>>().mockResolvedValue(null) },
    $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx),
  };
  const escrow = { debit: jest.fn<(n: number) => Promise<unknown>>().mockResolvedValue({}) };
  const service = new CommissionService(prisma as unknown as PrismaService, escrow as unknown as EscrowService);
  const ledger = () => (ledgerUpsert.mock.calls[0] as unknown as [{ create: Record<string, unknown> }])[0].create;
  return { service, ledger, escrow, walletTxCreate };
}

describe('CommissionService.split with the inspection fee', () => {
  it('pays Staff A + B + C, leaves the provider 90% and reconciles escrow', async () => {
    const t = splitSetup({ checkedOut: true, inspectionFeePaid: 380_000 });
    await t.service.split('b1');
    const l = t.ledger();
    expect(l).toMatchObject({ staffFixedFee: 80_000, staffHighValueFee: 300_000, staffValueFee: 90_000, staffFee: 90_000 });
    expect(Number(l.providerNet)).toBe(4_050_000);
    expect(Number(l.platformFee)).toBe(360_000);

    // Escrow holds rental money (4.5M, all wallet) plus the 380k fee. Out: provider + B + A/C. Platform keeps 8%.
    const out = t.escrow.debit.mock.calls[0][0];
    expect(out).toBe(4_050_000 + 90_000 + 380_000);
    expect(4_500_000 + 380_000 - out).toBe(Number(l.platformFee));
  });

  it('treats the order as unstaffed and refunds the fee when Staff never confirmed the return', async () => {
    const t = splitSetup({ checkedOut: false, inspectionFeePaid: 380_000 });
    await t.service.split('b1');
    const l = t.ledger();
    expect(l).toMatchObject({ staffFee: 0, staffUserId: null });
    expect(Number(l.platformFee)).toBe(450_000);
    expect(t.walletTxCreate.mock.calls.some((c) => (c[0] as { data: { refType: string; amount: number } }).data.refType === 'inspection-fee')).toBe(true);
    expect(t.escrow.debit.mock.calls[0][0]).toBe(4_050_000 + 380_000);
  });

  it('keeps the old 2% staff share for legacy orders that never paid a fee', async () => {
    const t = splitSetup({ checkedOut: true, inspectionFeePaid: 0 });
    await t.service.split('b1');
    expect(t.ledger()).toMatchObject({ staffFee: 90_000, staffFixedFee: 0, staffHighValueFee: 0 });
  });
});

describe('RefundService.refundInspectionFee', () => {
  function setup(fee: number, gateway: 'WALLET' | 'PAYOS' = 'WALLET') {
    const payment = { id: 'pay1', rentalGateway: gateway, inspectionFeePaid: fee };
    const tx = {
      booking: { findUniqueOrThrow: async () => ({ travelerId: 't1', listing: { title: 'Máy ảnh' }, payment }) },
      payment: {
        updateMany: async () => {
          if (payment.inspectionFeePaid <= 0) return { count: 0 };
          payment.inspectionFeePaid = 0;
          return { count: 1 };
        },
      },
      wallet: { upsert: jest.fn<() => Promise<unknown>>().mockResolvedValue({ walletId: 'w1', availableBalance: D(fee) }) },
      walletTransaction: { create: jest.fn<(a: unknown) => Promise<unknown>>().mockResolvedValue({}) },
      refundRecord: { create: jest.fn<() => Promise<unknown>>().mockResolvedValue({}) },
    };
    const escrow = { debit: jest.fn<(n: number) => Promise<unknown>>().mockResolvedValue({}) };
    const svc = new RefundService({} as PrismaService, escrow as unknown as EscrowService);
    return { svc, tx: tx as unknown as Prisma.TransactionClient, escrow, raw: tx };
  }

  it('returns the whole fee once, and debits escrow only for wallet payments', async () => {
    const t = setup(380_000);
    expect(await t.svc.refundInspectionFee(t.tx, 'b1')).toBe(380_000);
    expect(t.escrow.debit).toHaveBeenCalledWith(380_000, t.tx);
    expect(await t.svc.refundInspectionFee(t.tx, 'b1')).toBe(0);
    expect(t.raw.walletTransaction.create).toHaveBeenCalledTimes(1);
  });

  it('does not touch escrow for gateway money', async () => {
    const t = setup(50_000, 'PAYOS');
    await t.svc.refundInspectionFee(t.tx, 'b1');
    expect(t.escrow.debit).not.toHaveBeenCalled();
  });

  it('does nothing when no fee was collected', async () => {
    const t = setup(0);
    expect(await t.svc.refundInspectionFee(t.tx, 'b1')).toBe(0);
  });
});
