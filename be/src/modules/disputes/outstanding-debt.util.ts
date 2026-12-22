import { BadRequestException } from '@nestjs/common';
import { ExcessStatus, Prisma } from '@prisma/client';

type Db = Pick<Prisma.TransactionClient, 'dispute'>;

/** Traveler còn công nợ vượt cọc chưa xử lý thì không được đặt đơn mới. */
export async function assertNoOutstandingDebt(db: Db, travelerId: string) {
  const debt = await db.dispute.aggregate({
    where: { excessStatus: ExcessStatus.OUTSTANDING, booking: { travelerId } },
    _sum: { excessAmount: true }, _count: true,
  });
  if (debt._count > 0)
    throw new BadRequestException({
      code: 'OUTSTANDING_DEBT',
      message: `Bạn còn khoản bồi thường vượt cọc ${Number(debt._sum.excessAmount ?? 0).toLocaleString('vi-VN')}₫ chưa thanh toán. Hãy vào đơn bị khiếu nại và bấm “Trả tiền đền bù” trước khi đặt đơn mới.`,
    });
}
