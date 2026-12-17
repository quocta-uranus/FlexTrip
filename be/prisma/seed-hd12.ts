import { BookingStatus, ListingStatus, PaymentStatus, PrismaClient, Role, UserStatus } from '@prisma/client';
import * as bcrypt from 'bcrypt';

// Dữ liệu demo cho hội đồng 1.2. Chạy lại được nhiều lần: mọi bản ghi có id/email cố định và được ghi đè về trạng thái ban đầu.
const prisma = new PrismaClient();
const PASSWORD = process.env.SEED_DEMO_PASSWORD ?? 'Demo@123456';
const DAY_MS = 86_400_000;
const WALLET_TOPUP = 50_000_000;

const USERS = [
  { key: 'provider', email: 'hd12-provider@flextrip.dev', name: 'Provider Demo (P1)', role: Role.PROVIDER },
  { key: 'traveler1', email: 'hd12-traveler1@flextrip.dev', name: 'Khách quen (T1)', role: Role.TRAVELER },
  { key: 'traveler2', email: 'hd12-traveler2@flextrip.dev', name: 'Khách mới (T2)', role: Role.TRAVELER },
  { key: 'traveler3', email: 'hd12-traveler3@flextrip.dev', name: 'Khách đặt sau (T3)', role: Role.TRAVELER },
  { key: 'staff', email: 'hd12-staff@flextrip.dev', name: 'Staff Đà Nẵng (S1)', role: Role.STAFF },
] as const;

const LISTINGS = [
  { id: 'hd12-backpack', title: 'Ba lô du lịch 60L', price: 450_000, marketValue: 2_000_000, category: 'camping' },
  { id: 'hd12-gopro', title: 'GoPro Hero 12', price: 600_000, marketValue: 8_000_000, category: 'camera' },
  { id: 'hd12-sony', title: 'Máy ảnh Sony A7 IV', price: 1_500_000, marketValue: 20_000_000, category: 'camera' },
  // Đích của "đổi thiết bị cùng loại" trong K3: cùng danh mục, cùng khu vực, giá trong ±20% của GoPro
  { id: 'hd12-gopro-2', title: 'Action cam DJI Osmo Action 4', price: 580_000, marketValue: 7_500_000, category: 'camera' },
] as const;

const day = (offset: number) => new Date(new Date(Date.now() + offset * DAY_MS).toISOString().slice(0, 10));

// Xoá mọi đơn trên thiết bị demo (kể cả đơn tạo lúc diễn thử) cùng các bản ghi tiền không có cascade
async function clearDemoOrders() {
  const bookings = await prisma.booking.findMany({ where: { listingId: { startsWith: 'hd12-' } }, select: { id: true } });
  const bookingIds = bookings.map((b) => b.id);
  if (!bookingIds.length) return;
  const payments = await prisma.payment.findMany({ where: { bookingId: { in: bookingIds } }, select: { id: true } });
  const paymentIds = payments.map((p) => p.id);
  await prisma.$transaction([
    prisma.voucherRedemption.deleteMany({ where: { bookingId: { in: bookingIds } } }),
    prisma.contract.deleteMany({ where: { bookingId: { in: bookingIds } } }),
    prisma.commissionLedger.deleteMany({ where: { paymentId: { in: paymentIds } } }),
    prisma.refundRecord.deleteMany({ where: { paymentId: { in: paymentIds } } }),
    prisma.paymentWebhookLog.deleteMany({ where: { paymentId: { in: paymentIds } } }),
    prisma.payment.deleteMany({ where: { id: { in: paymentIds } } }),
    prisma.booking.deleteMany({ where: { id: { in: bookingIds } } }),
  ]);
}

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Không seed dữ liệu demo trong production.');
  const password = await bcrypt.hash(PASSWORD, 10);

  const ids: Record<string, string> = {};
  for (const u of USERS) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: { password, status: UserStatus.ACTIVE, emailVerifiedAt: new Date() },
      create: { email: u.email, name: u.name, password, status: UserStatus.ACTIVE, emailVerifiedAt: new Date(), roles: { create: [{ role: u.role }] } },
    });
    await prisma.userRole.upsert({ where: { userId_role: { userId: user.id, role: u.role } }, update: {}, create: { userId: user.id, role: u.role } });
    // Traveler cũng có thể đóng vai Provider khi cần, nên không thêm vai nào khác
    ids[u.key] = user.id;
    // Staff phải có đủ hồ sơ mới vào được trang làm việc, nên điền sẵn cho tài khoản demo
    if (u.role === Role.STAFF) {
      await prisma.user.update({
        where: { id: user.id },
        data: { phone: '0900000012', dateOfBirth: new Date('1995-01-01'), gender: 'MALE', nationality: 'Việt Nam', address: 'Đà Nẵng', emergencyContact: 'Người thân - 0900000013' },
      });
    }
    await prisma.wallet.upsert({
      where: { userId: user.id },
      update: { availableBalance: u.role === Role.TRAVELER ? WALLET_TOPUP : 0, frozenBalance: 0, pendingBalance: 0 },
      create: { userId: user.id, availableBalance: u.role === Role.TRAVELER ? WALLET_TOPUP : 0 },
    });
  }
  await prisma.staffProfile.upsert({
    where: { userId: ids.staff },
    update: { isActive: true, regions: ['Đà Nẵng'] },
    create: { userId: ids.staff, employeeCode: 'EMP-ST-HD12', regions: ['Đà Nẵng'], isActive: true },
  });

  const now = new Date();
  for (const l of LISTINGS) {
    const high = l.marketValue >= 10_000_000;
    const data = {
      title: l.title, description: `${l.title} dùng cho demo hội đồng 1.2`, price: l.price, location: 'Đà Nẵng', category: l.category,
      amenities: [], imageUrls: [], status: ListingStatus.ACTIVE, providerId: ids.provider, marketValue: l.marketValue, isHighValue: high,
      ...(high ? { conditionCommitmentUrls: ['https://example.com/hd12/cam-ket-tinh-trang.pdf'], conditionVerifiedBy: 'Admin demo', highValueApprovedAt: now } : {}),
    };
    await prisma.listing.upsert({ where: { id: l.id }, update: data, create: { id: l.id, ...data } });
  }

  // Khách quen: ba đơn đã hoàn thành để đơn kế tiếp đủ điều kiện tự bàn giao. Xoá đơn demo cũ trước để chạy lại sạch.
  await clearDemoOrders();
  for (let i = 0; i < 3; i++) {
    const start = day(-40 - i * 10);
    const end = day(-38 - i * 10);
    const booking = await prisma.booking.create({
      data: {
        id: `hd12-history-${i}`, startDate: start, endDate: end, totalPrice: 1_350_000, depositAmount: 405_000, status: BookingStatus.COMPLETED,
        travelerId: ids.traveler1, listingId: 'hd12-backpack', checkedInAt: start, checkedOutAt: end,
      },
    });
    await prisma.payment.create({
      data: {
        bookingId: booking.id, totalAmount: 1_350_000, depositAmount: 405_000, rentalAmount: 945_000, status: PaymentStatus.PAID,
        rentalPaidAt: start, platformFee: 135_000, providerNet: 1_215_000,
      },
    });
  }

  console.log(`Demo HD1.2 sẵn sàng. Mật khẩu chung: ${PASSWORD}`);
  for (const u of USERS) console.log(`  ${u.name}: ${u.email}`);
  console.log('Admin: chạy npm run seed:admin (admin@flextrip.dev).');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
