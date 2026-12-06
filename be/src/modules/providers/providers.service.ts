import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { toAbsoluteUrl } from '../../common/absolute-url.util';
import { UpdateProviderDto } from './dto/update-provider.dto';

@Injectable()
export class ProvidersService {
  constructor(private readonly prisma: PrismaService) {}

  async getMyProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        roles: true,
        providerProfile: true,
        wallet: { select: { availableBalance: true, frozenBalance: true, currency: true } },
      },
    });

    if (!user) throw new NotFoundException('Người dùng không tồn tại');

    const isProvider = user.roles.some((r) => r.role === 'PROVIDER');
    if (!isProvider) {
      throw new NotFoundException(
        'Tài khoản này không có vai trò PROVIDER. Vui lòng liên hệ hỗ trợ để được cấp quyền.',
      );
    }

    // Auto-create profile if missing (first-time provider)
    let profile = user.providerProfile;
    if (!profile) {
      profile = await this.prisma.providerProfile.create({
        data: {
          userId,
          shopName: user.name + " Shop",
          ownerName: user.name,
          category: 'OTHER',
          pickupAddress: user.address ?? 'Chưa cập nhật',
          responseHours: '24 giờ',
          highlights: [],
        },
      });
    }

    // Counters on ProviderProfile are never maintained, so derive them from the source tables.
    const [listings, completedByListing, ratingByListing] = await Promise.all([
      this.prisma.listing.findMany({
        where: { providerId: userId, status: 'ACTIVE' },
        select: { id: true, title: true, price: true, imageUrls: true },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.booking.groupBy({
        by: ['listingId'],
        where: { listing: { providerId: userId }, status: 'COMPLETED' },
        _count: { _all: true },
      }),
      this.prisma.review.groupBy({
        by: ['listingId'],
        where: { targetId: userId, status: 'PUBLISHED', listingId: { not: null } },
        _avg: { rating: true },
      }),
    ]);
    const rentalsById = new Map(completedByListing.map((r) => [r.listingId, r._count._all]));
    const ratingById = new Map(ratingByListing.map((r) => [r.listingId, r._avg.rating ?? 0]));
    const items = listings
      .map((l) => ({
        id: l.id,
        title: l.title,
        price: Number(l.price),
        src: toAbsoluteUrl(l.imageUrls[0]),
        rentals: rentalsById.get(l.id) ?? 0,
        rating: Number(ratingById.get(l.id) ?? 0),
        imageUrls: l.imageUrls,
      }))
      .sort((a, b) => b.rentals - a.rentals);
    const featured = items.slice(0, 2).map(({ imageUrls: _i, ...rest }) => rest);
    const gallery = items
      .flatMap((l) => l.imageUrls.slice(0, 1).map((url) => ({ src: toAbsoluteUrl(url), caption: l.title })))
      .slice(0, 6);

    return {
      ...profile,
      email: user.email,
      phone: user.phone,
      avatarUrl: toAbsoluteUrl(user.avatarUrl),
      wallet: user.wallet,
      itemsCount: listings.length,
      rentalsCount: completedByListing.reduce((sum, r) => sum + r._count._all, 0),
      featured,
      gallery,
      ratingAvg: Number(profile.ratingAvg),
      reviewsCount: profile.reviewsCount,
      isLive: profile.isLive,
    };
  }

  async updateMyProfile(userId: string, data: UpdateProviderDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { roles: true },
    });
    if (!user) throw new NotFoundException('Người dùng không tồn tại');

    const isProvider = user.roles.some((r) => r.role === 'PROVIDER');
    if (!isProvider) throw new NotFoundException('Tài khoản này không có vai trò PROVIDER');

    const updatedProfile = await this.prisma.providerProfile.update({
      where: { userId },
      data: {
        shopName: data.shopName,
        ownerName: data.ownerName,
        bio: data.bio,
        category: data.category,
        highlights: data.highlights,
        payoutMethod: data.payoutMethod,
        bankAccount: data.bankAccount,
        pickupAddress: data.pickupAddress,
        responseHours: data.responseHours,
      },
    });

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        phone: data.phone,
        avatarUrl: data.avatarUrl,
      },
    });

    return { success: true, profile: updatedProfile };
  }
}
