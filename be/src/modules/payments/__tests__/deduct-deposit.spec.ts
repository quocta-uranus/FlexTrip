import { PaymentGateway, SecurityDepositStatus } from '@prisma/client';
import { RefundService } from '../refund.service';

function build(booking: Record<string, unknown>) {
  const debits: number[] = [];
  const credits: number[] = [];
  const updates: unknown[] = [];
  const tx = {
    booking: { findUniqueOrThrow: async () => booking, update: async (a: unknown) => { updates.push(a); return {}; } },
    wallet: { upsert: async ({ update }: { update: { availableBalance: { increment: number } } }) => { credits.push(update.availableBalance.increment); return { walletId: 'w', availableBalance: 0 }; } },
    walletTransaction: { create: async () => ({}) },
    notification: { create: async () => ({}) },
  };
  const escrow = { debit: async (n: number) => { debits.push(n); } };
  return { svc: new RefundService({} as never, escrow as never), tx, debits, credits, updates };
}

const held = (paid: number, deducted = 0, gateway: PaymentGateway = PaymentGateway.WALLET) => ({
  securityDepositStatus: SecurityDepositStatus.HELD, securityDepositDeducted: deducted,
  listing: { title: 'Lều', providerId: 'prov' }, payment: { rentalGateway: gateway, securityDepositPaid: paid },
});

describe('RefundService.deductSecurityDeposit', () => {
  it('bồi thường nhỏ hơn cọc: trừ đủ, không có công nợ', async () => {
    const { svc, tx, credits, debits } = build(held(1_000_000));
    expect(await svc.deductSecurityDeposit(tx as never, 'b1', 400_000, 'd1')).toEqual({ deducted: 400_000, excess: 0 });
    expect(credits).toEqual([400_000]);
    expect(debits).toEqual([400_000]);
  });

  it('bồi thường lớn hơn cọc: chỉ trừ phần cọc còn lại, phần vượt thành công nợ', async () => {
    const { svc, tx } = build(held(1_000_000, 300_000));
    expect(await svc.deductSecurityDeposit(tx as never, 'b1', 900_000, 'd1')).toEqual({ deducted: 700_000, excess: 200_000 });
  });

  it('cọc trả bằng PayOS: không trừ escrow', async () => {
    const { svc, tx, debits } = build(held(1_000_000, 0, PaymentGateway.PAYOS));
    await svc.deductSecurityDeposit(tx as never, 'b1', 100_000, 'd1');
    expect(debits).toEqual([]);
  });

  it('đơn không có cọc đang giữ: toàn bộ thành công nợ, không đụng ví', async () => {
    const { svc, tx, credits } = build({ ...held(0), securityDepositStatus: SecurityDepositStatus.NONE });
    expect(await svc.deductSecurityDeposit(tx as never, 'b1', 500_000, 'd1')).toEqual({ deducted: 0, excess: 500_000 });
    expect(credits).toEqual([]);
  });
});
