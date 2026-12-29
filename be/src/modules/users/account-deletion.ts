import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { BookingStatus, Role, UserStatus, WithdrawStatus } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { Redis } from 'ioredis';
import { BLOCK_TTL_SECONDS, blockedKey } from '../../common/redis/auth-blocklist';
import { PrismaService } from '../../prisma/prisma.service';

/** A rental in any of these states still has money or gear on the move. */
export const OPEN_BOOKINGS: BookingStatus[] = [
  BookingStatus.PENDING_APPROVAL,
  BookingStatus.CONFIRMED,
  BookingStatus.IN_PROGRESS,
  BookingStatus.DISPUTED,
  BookingStatus.REFUNDING,
];

/**
 * Bookings, contracts and payments point at the account, so the row stays and
 * everything that identifies the person goes. The email becomes free to register again.
 */
export async function deleteAccount(prisma: PrismaService, redis: Redis, userId: string, password: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { roles: true, wallet: true } });
  if (!user || user.status !== UserStatus.ACTIVE) throw new ForbiddenException();
  if (!(await bcrypt.compare(password, user.password))) {
    throw new BadRequestException({ code: 'WRONG_PASSWORD', message: 'Mật khẩu không đúng.' });
  }
  // Shops and staff hand their work over through support first.
  if (user.roles.some((r) => r.role !== Role.TRAVELER)) {
    throw new ConflictException({ code: 'NOT_A_TRAVELER', message: 'Tài khoản cửa hàng hoặc nhân viên: liên hệ FlexTrip để xóa.' });
  }
  const bookings = await prisma.booking.count({
    where: {
      travelerId: userId,
      OR: [
        { status: { in: OPEN_BOOKINGS } },
        // An unpaid order only counts while its hold is still running.
        { status: BookingStatus.PENDING_PAYMENT, holdExpiresAt: { gt: new Date() } },
      ],
    },
  });
  if (bookings > 0) {
    throw new ConflictException({ code: 'OPEN_BOOKINGS', message: 'Bạn còn đơn thuê chưa xong.' });
  }
  const { wallet } = user;
  const money = wallet && [wallet.availableBalance, wallet.frozenBalance, wallet.pendingBalance].some((b) => b.gt(0));
  const withdrawing = await prisma.withdrawRequest.count({ where: { userId, status: WithdrawStatus.PENDING } });
  if (money || withdrawing > 0) {
    throw new ConflictException({ code: 'WALLET_NOT_EMPTY', message: 'Ví của bạn còn tiền.' });
  }

  const unusable = await bcrypt.hash(randomBytes(32).toString('hex'), 10);
  const kyc = await prisma.kycApplication.findMany({ where: { userId } });

  await prisma.$transaction(async (tx) => {
    // Leave every shared trip; the name stays on the ledger the others still use.
    const seats = await tx.tripMember.findMany({ where: { userId, deletedAt: null } });
    for (const seat of seats) {
      const { seq } = await tx.trip.update({ where: { id: seat.tripId }, data: { seq: { increment: 1 } } });
      await tx.tripMember.update({ where: { id: seat.id }, data: { userId: null, isLeader: false, joinedAt: null, seq } });
      if (!seat.isLeader) continue;
      const next = await tx.tripMember.findFirst({
        where: { tripId: seat.tripId, userId: { not: null }, deletedAt: null },
        orderBy: { joinedAt: 'asc' },
      });
      if (next) await tx.tripMember.update({ where: { id: next.id }, data: { isLeader: true, seq } });
      else await tx.trip.update({ where: { id: seat.tripId }, data: { deletedAt: new Date() } });
    }

    const mine = { where: { userId } };
    await tx.authSession.deleteMany(mine);
    await tx.authProvider.deleteMany(mine);
    await tx.verificationToken.deleteMany(mine);
    await tx.passwordResetToken.deleteMany(mine);
    await tx.kycApplication.deleteMany(mine);
    await tx.travelPreference.deleteMany(mine);
    await tx.paymentMethod.deleteMany(mine);
    await tx.searchHistory.deleteMany(mine);
    await tx.wishlist.deleteMany(mine);
    await tx.cart.deleteMany({ where: { travelerId: userId } });

    await tx.user.update({
      where: { id: userId },
      data: {
        email: `deleted-${userId}@deleted.invalid`,
        password: unusable,
        name: 'Tài khoản đã xóa',
        phone: null,
        avatarUrl: null,
        status: UserStatus.DISABLED,
        isKycVerified: false,
        refreshToken: null,
        twoFactorEnabled: false,
        twoFactorSecret: null,
        twoFactorRecoveryCodes: [],
        dateOfBirth: null,
        gender: null,
        nationality: null,
        address: null,
        bio: null,
        emergencyContact: null,
      },
    });
  });

  // Access tokens already handed out stop working at once.
  await redis.set(blockedKey(userId), '1', 'EX', BLOCK_TTL_SECONDS);
  const files = [user.avatarUrl, ...kyc.flatMap((k) => Object.values(k).filter((v): v is string => typeof v === 'string'))];
  // Loaded here: the storage client needs its keys and pulls in ESM that tests cannot parse.
  const { deleteFromSupabase } = await import('../../common/upload.util');
  for (const url of files) {
    if (url?.includes('supabase.co')) await deleteFromSupabase(url);
  }
  return { ok: true };
}
