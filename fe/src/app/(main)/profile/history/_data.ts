import type { RentalHistoryItem } from '@/types/rental-history';

// Mock data — replace with TanStack Query calls once the `bookings`/`listings` BE modules expose history endpoints.
export const mockTravelerHistory: RentalHistoryItem[] = [
  {
    id: 'r_1',
    title: 'Villa Đà Nẵng View Biển',
    location: 'Đà Nẵng',
    startDate: '2026-08-12',
    endDate: '2026-08-15',
    totalPrice: 3_600_000,
    status: 'completed',
  },
  {
    id: 'r_2',
    title: 'Homestay Phố Cổ Hà Nội',
    location: 'Hà Nội',
    startDate: '2026-09-20',
    endDate: '2026-09-22',
    totalPrice: 1_450_000,
    status: 'upcoming',
  },
  {
    id: 'r_3',
    title: 'Căn hộ view sông Sài Gòn',
    location: 'TP. Hồ Chí Minh',
    startDate: '2026-07-02',
    endDate: '2026-07-05',
    totalPrice: 4_200_000,
    status: 'completed',
  },
  {
    id: 'r_4',
    title: 'Bungalow Sơn Trà',
    location: 'Đà Nẵng',
    startDate: '2026-08-14',
    endDate: '2026-08-18',
    totalPrice: 2_100_000,
    status: 'ongoing',
  },
  {
    id: 'r_5',
    title: 'Phòng Superior Quận 1',
    location: 'TP. Hồ Chí Minh',
    startDate: '2026-05-30',
    endDate: '2026-06-02',
    totalPrice: 5_800_000,
    status: 'cancelled',
  },
];

export const mockProviderHistory: RentalHistoryItem[] = [];
