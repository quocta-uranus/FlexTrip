import { jest } from '@jest/globals'; import { BookingStatus } from '@prisma/client';
import { BookingService } from '../booking.service';

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000 - 3_600_000);

async function cancel(days: number) {
  const prisma: any = {
    booking: {
      findUnique: jest.fn<any>().mockResolvedValue({
        id: 'b', travelerId: 't', status: BookingStatus.CONFIRMED, startDate: inDays(days), depositAmount: 135,
        listing: { id: 'l', title: 'x', providerId: 'p' },
        payment: { rentalPaidAt: new Date(), rentalAmount: 315 },
      }),
      update: jest.fn<any>(),
    },
    payment: { update: jest.fn<any>() },
    notification: { create: jest.fn<any>() },
    $transaction: jest.fn<any>().mockResolvedValue([]),
  };
  const payments = { onBookingCancelled: jest.fn<any>() };
  const service: any = Object.create(BookingService.prototype);
  Object.assign(service, { prisma, paymentsSvc: payments, bookingQueue: { remove: jest.fn<any>() } });
  const result = await service.cancel('b', 't', {});
  return { result, prisma, payments };
}

describe('traveler cancelling a confirmed booking (contract, article 9)', () => {
  it.each([
    [10, 450],
    [8, 450],
    [7, 315],
    [4, 315],
    [3, 0],
    [1, 0],
  ])('%i days before: refunds %i of the rent', async (days, refund) => {
    const { result, payments } = await cancel(days);
    expect(result.refundAmount).toBe(refund);
    // The refund job always runs: it also returns the security deposit
    expect(payments.onBookingCancelled).toHaveBeenCalledTimes(1);
  });

  it('keeps the payment as paid when no rent goes back', async () => {
    const { prisma } = await cancel(2);
    expect(prisma.payment.update).not.toHaveBeenCalled();
  });
});
