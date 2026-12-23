'use client';

import { useState } from 'react';
import { Search, Sparkles, UserCheck } from 'lucide-react';
import { ConfirmDialog } from '@/components/admin/confirm-dialog';
import { FilterSelect, type FilterOption } from '@/components/admin/filter-select';
import { Pagination } from '@/components/admin/pagination';
import { StaffPicker } from './staff-picker';
import { useAdminToast } from '@/components/admin/use-admin-toast';
import { EmptyState } from '@/components/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import {
  useActiveStaffOptions, useAssignableBookings, useAssignBooking, useAutoAssign,
} from '@/hooks/admin/use-admin-staff';
import { formatDate, formatDateTime } from '@/lib/format';
import type { ApiError } from '@/lib/api/client';
import type { AssignableBooking, BookingStatus } from '@/types/admin';
import { BOOKING_STATUS_LABEL } from '@/types/booking';
import { bookingCode } from '@/lib/booking-code';

const STATUS_STYLES: Record<string, { bg: string; text: string; dot: string }> = {
  PENDING_APPROVAL: { bg: 'bg-yellow-50',  text: 'text-yellow-700', dot: 'bg-yellow-400' },
  CONFIRMED:        { bg: 'bg-blue-50',    text: 'text-blue-700',   dot: 'bg-blue-400' },
  IN_PROGRESS:      { bg: 'bg-emerald-50', text: 'text-emerald-700',dot: 'bg-emerald-500' },
  COMPLETED:        { bg: 'bg-slate-100',  text: 'text-slate-600',  dot: 'bg-slate-400' },
  DISPUTED:         { bg: 'bg-red-50',     text: 'text-red-700',    dot: 'bg-red-500' },
  CANCELLED:        { bg: 'bg-slate-100',  text: 'text-slate-400',  dot: 'bg-slate-300' },
};

function StatusBadge({ status }: { status: string }) {
  const s = STATUS_STYLES[status] ?? { bg: 'bg-slate-100', text: 'text-slate-600', dot: 'bg-slate-400' };
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ${s.bg} ${s.text}`}>
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${s.dot}`} />
      {BOOKING_STATUS_LABEL[status as keyof typeof BOOKING_STATUS_LABEL] ?? status}
    </span>
  );
}

const ASSIGNED_OPTIONS: FilterOption<'ALL' | 'true' | 'false'>[] = [
  { value: 'ALL', label: 'Tất cả phân công' },
  { value: 'false', label: 'Chưa gán staff', dotClass: 'bg-amber-400' },
  { value: 'true', label: 'Đã gán staff', dotClass: 'bg-emerald-500' },
];

const STATUS_OPTIONS: FilterOption<BookingStatus | 'ALL'>[] = [
  { value: 'ALL', label: 'Tất cả trạng thái' },
  { value: 'PENDING_APPROVAL' as BookingStatus, label: BOOKING_STATUS_LABEL.PENDING_APPROVAL, dotClass: STATUS_STYLES.PENDING_APPROVAL.dot },
  { value: 'CONFIRMED', label: BOOKING_STATUS_LABEL.CONFIRMED, dotClass: STATUS_STYLES.CONFIRMED.dot },
  { value: 'IN_PROGRESS' as BookingStatus, label: BOOKING_STATUS_LABEL.IN_PROGRESS, dotClass: STATUS_STYLES.IN_PROGRESS.dot },
];

// Auto-assign is hidden for now; set to true to bring the button back
const SHOW_AUTO_ASSIGN: boolean = false;
const COLUMN_COUNT = SHOW_AUTO_ASSIGN ? 7 : 6;

const CHANGE_REASONS = ['Staff nghỉ đột xuất', 'Sai khu vực', 'Quá tải việc', 'Khác'];

export function BookingsTab() {
  const [assigned, setAssigned] = useState<'ALL' | 'true' | 'false'>('ALL');
  const [status, setStatus] = useState<BookingStatus | 'ALL'>('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const debounced = useDebouncedValue(search);
  const filterKey = `${assigned}|${status}|${debounced}`;
  const [prevKey, setPrevKey] = useState(filterKey);
  if (filterKey !== prevKey) { setPrevKey(filterKey); setPage(1); }

  const { data, isLoading } = useAssignableBookings({ assigned, status, search: debounced, page });
  const { data: staffOpts } = useActiveStaffOptions();
  const assign = useAssignBooking();
  const autoAssign = useAutoAssign();
  const toast = useAdminToast();
  // A change that needs a reason waits here until the admin confirms it in the dialog.
  const [pendingChange, setPendingChange] = useState<{ booking: AssignableBooking; staffId: string | null } | null>(null);
  const bookings = data?.items ?? [];
  const staffList = staffOpts?.items ?? [];

  function requestAssign(b: AssignableBooking, staffId: string | null) {
    if (staffId === (b.assignedStaff?.id ?? null)) return;
    if (!b.assignedStaff) {
      // Nobody to replace, so nothing to explain.
      if (staffId) assign.mutate({ bookingId: b.id, staffId }, { onSuccess: () => toast.success('Đã gán nhân viên'), onError: toast.error });
      return;
    }
    // The admin BookingStatus type predates IN_PROGRESS, but the API does return it.
    if (!staffId && (b.status as string) === 'IN_PROGRESS') {
      toast.error(new Error('Đơn đã bàn giao nên không thể bỏ trống nhân viên phụ trách. Hãy đổi sang nhân viên khác.'));
      return;
    }
    setPendingChange({ booking: b, staffId });
  }

  function confirmChange(reason: string) {
    if (!pendingChange) return;
    const { booking, staffId } = pendingChange;
    assign.mutate(
      { bookingId: booking.id, staffId, reason },
      {
        onSuccess: () => { toast.success(staffId ? 'Đã đổi nhân viên phụ trách' : 'Đã bỏ gán'); setPendingChange(null); },
        onError: (err) => { toast.error(err); setPendingChange(null); },
      },
    );
  }

  return (
    <div>
      {/* Filter bar */}
      <div className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl border border-[#e2e8f3] bg-white px-5 py-4">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8694ad]" />
          <input
            type="text"
            placeholder="Tìm địa điểm, tiêu đề, booking ID..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 w-full rounded-xl border border-[#e2e8f3] bg-[#f8fafc] pl-9 pr-4 text-sm outline-none transition focus:border-[#2a7bd9] focus:ring-2 focus:ring-[#2a7bd9]/10"
          />
        </div>
        <FilterSelect
          ariaLabel="Lọc theo phân công"
          value={assigned}
          defaultValue="ALL"
          onChange={setAssigned}
          options={ASSIGNED_OPTIONS}
        />
        <FilterSelect
          ariaLabel="Lọc theo trạng thái"
          value={status}
          defaultValue="ALL"
          onChange={setStatus}
          options={STATUS_OPTIONS}
        />
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-2xl border border-[#e2e8f3] bg-white">
        <table className="w-full min-w-[940px] text-sm">
          <thead>
            <tr className="border-b border-[#f1f5fa] bg-[#f8fafc] text-left">
              {['Đơn thuê (mới nhất)', 'Sản phẩm', 'Khách thuê', 'Ngày thuê', 'Trạng thái', 'Nhân viên phụ trách', ...(SHOW_AUTO_ASSIGN ? [''] : [])].map((h) => (
                <th key={h} className="whitespace-nowrap px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-[#8694ad]">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#f1f5fa]">
            {isLoading && Array.from({ length: 4 }).map((_, i) => (
              <tr key={i}><td colSpan={COLUMN_COUNT} className="px-5 py-3"><Skeleton className="h-10 w-full" /></td></tr>
            ))}
            {!isLoading && bookings.length === 0 && (
              <tr>
                <td colSpan={COLUMN_COUNT} className="py-16">
                  <EmptyState icon={Search} title="Không có booking" description="Thử thay đổi bộ lọc tìm kiếm." />
                </td>
              </tr>
            )}
            {bookings.map((b) => (
              <tr key={b.id} className="group hover:bg-[#f8fafc]">
                {/* ID */}
                <td className="whitespace-nowrap px-4 py-3">
                  <p className="font-mono text-xs font-semibold text-[#0f1729]">{bookingCode(b.id)}</p>
                  <p className="mt-0.5 text-[11px] text-[#8694ad]">{formatDateTime(b.createdAt)}</p>
                </td>

                {/* Listing */}
                <td className="px-4 py-3">
                  <p className="max-w-[220px] truncate font-medium text-[#0f1729]" title={b.listing.title}>{b.listing.title}</p>
                  <p className="max-w-[220px] truncate text-xs text-[#8694ad]" title={b.listing.location}>{b.listing.location}</p>
                </td>

                {/* Traveler */}
                <td className="px-4 py-3">
                  <p className="max-w-[170px] truncate font-medium text-[#0f1729]" title={b.traveler.name}>{b.traveler.name}</p>
                </td>

                {/* Dates */}
                <td className="whitespace-nowrap px-4 py-3 text-xs text-[#5a6b85]">
                  <p>{formatDate(b.startDate)}</p>
                  <p className="mt-0.5">→ {formatDate(b.endDate)}</p>
                </td>

                {/* Status */}
                <td className="px-4 py-3">
                  <StatusBadge status={b.status} />
                </td>

                {/* Staff assignment */}
                <td className="px-4 py-3">
                  <StaffPicker
                    current={b.assignedStaff}
                    staff={staffList}
                    listingCategory={b.listing.category}
                    disabled={assign.isPending}
                    onChange={(staffId) => requestAssign(b, staffId)}
                  />
                </td>

                {/* Auto-assign */}
                {SHOW_AUTO_ASSIGN && (
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    <button
                      type="button"
                      disabled={autoAssign.isPending}
                      onClick={() => {
                        autoAssign.mutate(b.id, {
                          onSuccess: (r) => toast.success(`Đã gán "${r.booking.assignedStaff?.name ?? ''}" theo rule "${r.rule.name}"`),
                          onError: (err) => {
                            const apiErr = err as ApiError;
                            toast.error(apiErr.code === 'NO_MATCHING_RULE' ? apiErr : err);
                          },
                        });
                      }}
                      title={b.assignedStaff ? 'Gán lại theo rule khu vực' : 'Gán theo rule khu vực'}
                      // Unassigned rows are the work to do, so only they get the solid button
                      className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors disabled:opacity-50 ${
                        b.assignedStaff
                          ? 'text-[#5a6b85] hover:bg-[#f1f5fa] hover:text-[#2a7bd9]'
                          : 'bg-[#2a7bd9] text-white hover:bg-[#2268bd]'
                      }`}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {b.assignedStaff ? 'Gán lại' : 'Tự động gán'}
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Footer */}
      <div className="mt-4 flex items-center justify-between text-xs text-[#8694ad]">
        <span className="flex items-center gap-1.5">
          <UserCheck className="h-4 w-4" />
          Hiển thị {bookings.length} / {data?.total ?? 0} booking
        </span>
        <Pagination page={page} totalPages={data?.totalPages ?? 1} onChange={setPage} />
      </div>
      <ConfirmDialog
        open={pendingChange !== null}
        onOpenChange={(open) => { if (!open) setPendingChange(null); }}
        title={pendingChange?.staffId ? 'Đổi nhân viên phụ trách' : 'Bỏ gán nhân viên'}
        description={
          pendingChange
            ? pendingChange.staffId
              ? `Đổi từ ${pendingChange.booking.assignedStaff?.name} sang ${staffList.find((x) => x.id === pendingChange.staffId)?.name ?? 'nhân viên mới'}. Nhân viên cũ sẽ được báo.`
              : `${pendingChange.booking.assignedStaff?.name} sẽ không còn phụ trách đơn này và được báo ngay.`
            : undefined
        }
        confirmLabel={pendingChange?.staffId ? 'Đổi nhân viên' : 'Bỏ gán'}
        tone={pendingChange?.staffId ? 'default' : 'danger'}
        requireReason
        reasonPresets={CHANGE_REASONS}
        pending={assign.isPending}
        onConfirm={confirmChange}
      />
      {toast.node}
    </div>
  );
}
