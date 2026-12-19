import { jest } from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import { DevToolsService } from './dev-tools.service';

function service(env: Record<string, string>) {
  const config = { get: (k: string) => env[k] } as unknown as ConfigService;
  return new DevToolsService(null as never, config, null as never, null as never, null as never, null as never, null as never);
}

describe('DevToolsService.assertEnabled', () => {
  it('is off unless DEMO_TOOLS is exactly "true"', () => {
    expect(() => service({}).assertEnabled()).toThrow();
    expect(() => service({ DEMO_TOOLS: 'false' }).assertEnabled()).toThrow();
  });

  it('stays off in production even when the flag is set', () => {
    expect(() => service({ NODE_ENV: 'production', DEMO_TOOLS: 'true' }).assertEnabled()).toThrow();
  });

  it('turns on for a non-production demo machine', () => {
    expect(() => service({ NODE_ENV: 'development', DEMO_TOOLS: 'true' }).assertEnabled()).not.toThrow();
  });
});

describe('DevToolsService.settleNow', () => {
  function withBooking(booking: { status: string; claimDeadlineAt: Date | null; disputes: { status: string }[] }) {
    const prisma = { booking: { findUnique: jest.fn<() => Promise<unknown>>().mockResolvedValue(booking), update: jest.fn() } };
    const commission = { split: jest.fn() };
    const refund = { releaseSecurityDeposit: jest.fn() };
    const config = { get: (k: string) => ({ DEMO_TOOLS: 'true' } as Record<string, string>)[k] } as unknown as ConfigService;
    const svc = new DevToolsService(prisma as never, config, commission as never, refund as never, null as never, null as never, null as never);
    return { svc, prisma, commission, refund };
  }
  const future = new Date(Date.now() + 40 * 3_600_000);

  it('splits and releases the deposit right away, closing the claim window', async () => {
    const t = withBooking({ status: 'COMPLETED', claimDeadlineAt: future, disputes: [] });
    await t.svc.settleNow('b1');
    expect(t.prisma.booking.update).toHaveBeenCalled();
    expect(t.commission.split).toHaveBeenCalledWith('b1');
    expect(t.refund.releaseSecurityDeposit).toHaveBeenCalledWith('b1');
  });

  it('refuses while a dispute is still open', async () => {
    const t = withBooking({ status: 'COMPLETED', claimDeadlineAt: future, disputes: [{ status: 'ESCALATED' }] });
    await expect(t.svc.settleNow('b1')).rejects.toThrow('tranh chấp');
    expect(t.commission.split).not.toHaveBeenCalled();
  });

  it('refuses a booking that is not completed', async () => {
    const t = withBooking({ status: 'IN_PROGRESS', claimDeadlineAt: null, disputes: [] });
    await expect(t.svc.settleNow('b1')).rejects.toThrow('hoàn thành');
  });
});
