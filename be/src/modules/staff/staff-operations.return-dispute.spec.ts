import { jest } from '@jest/globals';
import { ConflictException } from '@nestjs/common';
import { BookingStatus } from '@prisma/client';
import { StaffOperationsService } from './staff-operations.service';

describe('StaffOperationsService.confirmReturn after a resolved dispute', () => {
  const booking = (disputes: Array<{ id: string }>) => ({
    id: 'b1',
    status: BookingStatus.IN_PROGRESS,
    assignedStaffId: 'staff1',
    checkedInAt: new Date(),
    checkedOutAt: null,
    disputes,
    travelerId: 't1',
    listing: { title: 'Lều trại', provider: { id: 'p1' } },
  });
  const failingChecklist = { checklist: [{ label: 'Ngoại quan nguyên vẹn', ok: false }], photoUrl: 'p.jpg' } as never;
  const ctx = {} as never;

  function make(disputes: Array<{ id: string }>) {
    const tx = {
      contract: { findUnique: async () => null, upsert: async () => ({}) },
      booking: { update: async () => ({}) },
      notification: { create: async () => ({}) },
    };
    const prisma = {
      booking: { findUnique: async () => booking(disputes) },
      $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
    };
    const audit = { log: async () => undefined };
    const payments = { onBookingCompleted: jest.fn<(id: string) => Promise<void>>() };
    const service = new StaffOperationsService(prisma as never, audit as never, payments as never);
    return { service, payments };
  }

  it('still blocks a failed checklist when no dispute was resolved', async () => {
    const { service } = make([]);
    const err = await service.confirmReturn('staff1', 'b1', failingChecklist, ctx).catch((e) => e);
    expect(err).toBeInstanceOf(ConflictException);
    expect(err.getResponse()).toMatchObject({ code: 'INSPECTION_NOT_PASSED' });
  });

  it('completes the booking despite a failed checklist once admin resolved a dispute', async () => {
    const { service, payments } = make([{ id: 'd1' }]);
    await service.confirmReturn('staff1', 'b1', failingChecklist, ctx);
    expect(payments.onBookingCompleted).toHaveBeenCalledWith('b1');
  });
});
