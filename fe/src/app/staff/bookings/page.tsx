'use client';

import { OverdueBadge } from '@/components/overdue-badge';
import { BookingStatusBadge } from '@/components/booking-status-badge';
import { useState } from 'react';
import { ClipboardList } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Skeleton } from '@/components/ui/skeleton';
import { useMyBookings } from '@/hooks/use-staff-operations';
import { bookingCode } from '@/lib/booking-code';
import type { StaffBooking } from '@/types/staff';
import type { BookingStatus } from '@/types/booking';

type StatusFilter = 'ALL' | 'CONFIRMED' | 'IN_PROGRESS' | 'COMPLETED' | 'DISPUTED';

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

const COLUMNS = ['Mã đơn', 'Sản phẩm', 'Khách thuê', 'Người cho thuê', 'Thời gian thuê', 'Hình thức', 'Trạng thái'];

function BookingRow({ booking }: { booking: StaffBooking }) {
  const router = useRouter();
  const href = `/staff/bookings/${booking.id}`;
  const isDelivery = booking.deliveryMethod === 'DELIVERY';
  const openMediations = booking.staffMediations.filter((m) => m.status === 'OPEN').length;
  const location = booking.deliveryAddress ?? booking.listing.location;

  return (
    <tr
      onClick={() => router.push(href)}
      className="cursor-pointer border-t border-[#e2e8f3] align-top transition-colors hover:bg-[#f8fafc]"
    >
      <td className="whitespace-nowrap px-4 py-3">
        <Link href={href} onClick={(e) => e.stopPropagation()} className="font-mono font-semibold text-[#2a7bd9] hover:underline">
          {bookingCode(booking.id)}
        </Link>
        <p className="mt-0.5 text-xs text-[#8694ad]">Tạo {formatDate(booking.createdAt)}</p>
      </td>
      <td className="px-4 py-3">
        <p className="max-w-56 truncate font-semibold text-[#0f1729]" title={booking.listing.title}>{booking.listing.title}</p>
        <p className="mt-0.5 max-w-56 truncate text-xs text-[#8694ad]" title={location}>{location}</p>
      </td>
      <td className="whitespace-nowrap px-4 py-3">
        <p className="text-[#0f1729]">{booking.traveler.name}</p>
        <p className="mt-0.5 text-xs text-[#8694ad]">{booking.traveler.phone ?? booking.traveler.email}</p>
      </td>
      <td className="whitespace-nowrap px-4 py-3">
        <p className="text-[#0f1729]">{booking.listing.provider.name}</p>
        <p className="mt-0.5 text-xs text-[#8694ad]">{booking.listing.provider.phone ?? '—'}</p>
      </td>
      <td className="whitespace-nowrap px-4 py-3 text-[#5a6b85]">
        <p>{formatDate(booking.startDate)}</p>
        <p className="mt-0.5">→ {formatDate(booking.endDate)}</p>
      </td>
      <td className="whitespace-nowrap px-4 py-3 text-[#5a6b85]">{isDelivery ? 'Giao hàng' : 'Nhận trực tiếp'}</td>
      <td className="whitespace-nowrap px-4 py-3">
        <div className="flex flex-col items-start gap-1">
          <BookingStatusBadge status={booking.status as BookingStatus} />
          <OverdueBadge booking={booking} />
          {openMediations > 0 && (
            <span className="text-xs font-semibold text-amber-700">{openMediations} thương lượng đang mở</span>
          )}
          {booking.checkedInAt && !booking.checkedOutAt && (
            <span className="text-xs font-semibold text-emerald-700">Đã bàn giao</span>
          )}
        </div>
      </td>
    </tr>
  );
}

const FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'ALL',         label: 'Tất cả' },
  { value: 'CONFIRMED',   label: 'Đã xác nhận' },
  { value: 'IN_PROGRESS', label: 'Đang thuê' },
  { value: 'DISPUTED',    label: 'Tranh chấp' },
  { value: 'COMPLETED',   label: 'Hoàn thành' },
];

export default function MyBookingsPage() {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [page, setPage] = useState(1);

  const { data, isLoading, isError } = useMyBookings({
    status: statusFilter === 'ALL' ? undefined : statusFilter,
    sort: 'newest',
    page,
  });

  const bookings = data?.items ?? [];

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-6 pb-8 pt-24 sm:pt-28">
      {/* Header */}
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#2a7bd9]">Staff Portal</p>
        <h1 className="mt-1 text-2xl font-bold text-[#0f1729]">Booking của tôi</h1>
        <p className="mt-1 text-sm text-[#5a6b85]">
          {data ? `${data.total} booking được phân công` : 'Đang tải...'}
        </p>
      </div>

      {/* Filter tabs */}
      <div className="flex flex-wrap gap-2">
        {FILTERS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            onClick={() => { setStatusFilter(value); setPage(1); }}
            className={`rounded-full px-4 py-1.5 text-sm font-semibold transition-colors ${
              statusFilter === value
                ? 'bg-[#2a7bd9] text-white shadow-sm'
                : 'bg-white text-[#5a6b85] ring-1 ring-[#e2e8f3] hover:bg-[#f8fafc]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Content */}
      {isLoading && (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-14 rounded-lg" />)}
        </div>
      )}

      {isError && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          Không thể tải danh sách booking. Vui lòng thử lại.
        </div>
      )}

      {!isLoading && !isError && bookings.length === 0 && (
        <div className="rounded-2xl border border-dashed border-[#e2e8f3] bg-white py-16 text-center">
          <ClipboardList className="mx-auto mb-3 h-10 w-10 text-[#8694ad]" />
          <p className="font-semibold text-[#5a6b85]">Không có booking nào</p>
          <p className="mt-1 text-sm text-[#8694ad]">
            {statusFilter === 'ALL' ? 'Chưa có booking nào được phân công cho bạn.' : 'Không có booking ở trạng thái này.'}
          </p>
        </div>
      )}

      {bookings.length > 0 && (
        <div className="overflow-x-auto rounded-xl bg-white shadow-sm ring-1 ring-[#e2e8f3]">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#f8fafc] text-xs uppercase tracking-wide text-[#8694ad]">
              <tr>
                {COLUMNS.map((c) => <th key={c} scope="col" className="whitespace-nowrap px-4 py-3 font-semibold">{c}</th>)}
              </tr>
            </thead>
            <tbody>
              {bookings.map((b) => <BookingRow key={b.id} booking={b} />)}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination */}
      {data && data.totalPages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
            className="rounded-lg border border-[#e2e8f3] bg-white px-3 py-1.5 text-sm font-medium text-[#5a6b85] disabled:opacity-40 hover:bg-[#f8fafc]"
          >
            ← Trước
          </button>
          <span className="text-sm text-[#5a6b85]">
            Trang {page} / {data.totalPages}
          </span>
          <button
            type="button"
            disabled={page >= data.totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="rounded-lg border border-[#e2e8f3] bg-white px-3 py-1.5 text-sm font-medium text-[#5a6b85] disabled:opacity-40 hover:bg-[#f8fafc]"
          >
            Sau →
          </button>
        </div>
      )}
    </div>
  );
}
