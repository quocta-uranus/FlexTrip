'use client';

import { getOverdue } from '@/lib/overdue';
import { OverdueBadge } from '@/components/overdue-badge';
import { useParams, useSearchParams, useRouter } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { StartChatButton } from '@/components/chat/start-chat-button';
import Link from 'next/link';
import { useBooking, useCancelBooking, useDeclineBooking } from '@/hooks/useBookings';
import { useModifyRequests, useCreateModifyRequest, useAcceptModifyRequest, useRejectModifyRequest } from '@/hooks/useModifyBooking';
import { BookingStatusBadge } from '@/components/booking-status-badge';
import type { BookingStatus, ModifyRequestStatus } from '@/types/booking';
import { CATEGORY_LABELS } from '@/types/listing';
import { useAuthStore } from '@/store/auth.store';
import { ReviewForm } from '@/components/reviews/review-form';
import { SubmittedReview } from '@/components/reviews/submitted-review';
import { ReviewActions } from '@/components/reviews/review-actions';
import { useMyReviews } from '@/hooks/useReviews';
import { useContract } from '@/hooks/useContracts';
import { ContractViewer } from '@/components/contracts/ContractViewer';
import { CONTRACT_STATUS_LABEL, CONTRACT_STATUS_COLOR } from '@/types/contract';
import type { ContractStatus } from '@/types/contract';
import { ExportPdfButton } from '@/components/contracts/ExportPdfButton';
import { useInitiatePayment, usePayRental, useWallet } from '@/hooks/usePayments';
import { bookingCode } from '@/lib/booking-code';
import { PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS } from '@/lib/dispute-labels';
import { PaymentMethodPicker } from '@/components/booking/payment-method-picker';
import { rentalDays } from '@/lib/rental-days';
import { DisputePanel } from '@/components/booking/dispute-panel';
import { DisruptionBanner } from '@/components/booking/disruption-banner';
import { HandoverAck } from '@/components/booking/handover-ack';

const STATUS_STEPS: BookingStatus[] = ['PENDING_PAYMENT', 'PENDING_APPROVAL', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED'];

function HoldCountdown({ expiresAt }: { expiresAt: string }) {
  const secondsLeft = () => Math.max(0, Math.round((new Date(expiresAt).getTime() - Date.now()) / 1000));
  const [left, setLeft] = useState(secondsLeft);
  useEffect(() => {
    const id = setInterval(() => setLeft(secondsLeft()), 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expiresAt]);
  const expired = left === 0;
  return (
    <div
      className="rounded-xl border p-3.5 text-center"
      style={{ borderColor: '#fed7aa', background: '#fff7ed' }}
    >
      <p className="text-xs font-medium" style={{ color: '#c2410c' }}>{expired ? 'Đã hết thời gian giữ chỗ' : 'Giữ chỗ còn'}</p>
      {!expired && (
        <p className="text-2xl font-bold tabular-nums" style={{ color: '#c2410c' }}>
          {String(Math.floor(left / 60)).padStart(2, '0')}:{String(left % 60).padStart(2, '0')}
        </p>
      )}
      <p className="mt-0.5 text-[11px]" style={{ color: '#c2410c' }}>
        {expired ? 'Đơn sẽ tự huỷ nếu chưa thanh toán khoản trả trước.' : 'Hết giờ mà chưa thanh toán, đơn sẽ tự huỷ.'}
      </p>
    </div>
  );
}

const payLabel = (v?: string | null) => (v ? PAYMENT_METHOD_LABELS[v] ?? v : '—');

function PersonCard({ title, name, avatarUrl, lines, tone }: {
  title: string; name: string; avatarUrl?: string | null; lines: Array<string | null | undefined>; tone: { bg: string; fg: string };
}) {
  return (
    <div className="rounded-2xl border bg-white p-5" style={{ borderColor: '#DCEFFB' }}>
      <h2 className="mb-3 text-sm font-semibold" style={{ color: '#0f1729' }}>{title}</h2>
      <div className="flex items-center gap-3">
        {avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={avatarUrl} alt={name} className="h-10 w-10 shrink-0 rounded-full object-cover" />
        ) : (
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold" style={{ background: tone.bg, color: tone.fg }}>
            {name.charAt(0).toUpperCase()}
          </span>
        )}
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold" style={{ color: '#0f1729' }}>{name}</p>
          {lines.filter(Boolean).map((l) => (
            <p key={l} className="truncate text-xs" style={{ color: '#5a6b85' }}>{l}</p>
          ))}
        </div>
      </div>
    </div>
  );
}

function BookingDetailContent() {
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const justCreated = searchParams.get('created') === '1';
  const justSigned = searchParams.get('pay') === '1';
  const { user } = useAuthStore();
  const { data: myReviews } = useMyReviews(user?.roles.includes('TRAVELER') ?? false);
  const { data: booking, isLoading, error } = useBooking(id);
  const { mutateAsync: cancelBookingAsync, isPending: cancelling } = useCancelBooking();
  const [showDeclineModal, setShowDeclineModal] = useState(false);
  const [declineReason, setDeclineReason] = useState('');
  const decline = useDeclineBooking();
  const { data: contract } = useContract(id);
  // Ảnh trả đồ của khách đã gửi thì khoá bước này, tránh gửi lặp.
  const returnPhotosSent = (contract?.checkOutPhotos ?? []).some((p) => p.uploadedBy === 'TRAVELER');
  const { data: modifyRequests } = useModifyRequests(id);
  const createModify = useCreateModifyRequest(id);
  const acceptModify = useAcceptModifyRequest(id);
  const rejectModify = useRejectModifyRequest(id);
  const [showModifyModal, setShowModifyModal] = useState(false);
  const [modifyStart, setModifyStart] = useState('');
  const [modifyEnd, setModifyEnd] = useState('');
  const [modifyQtyStr, setModifyQtyStr] = useState('');
  const [modifyReason, setModifyReason] = useState('');
  const [modifyError, setModifyError] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const initiatePayment = useInitiatePayment();
  const payRental = usePayRental();
  const { data: wallet } = useWallet();
  const [payError, setPayError] = useState<string | null>(null);
  // Read once per visit: the countdown below only needs day precision, and Date.now() must not run during render.
  const [now] = useState(() => Date.now());

  const handlePay = async (gateway: 'PAYOS' | 'WALLET', stage: 'deposit' | 'rental' = 'deposit') => {
    if (!booking) return;
    setPayError(null);
    const pay = stage === 'rental' ? payRental : initiatePayment;
    try {
      const result = await pay.mutateAsync({
        bookingId: booking.id,
        dto: {
          gateway,
          returnUrl: `${window.location.origin}/payment/return`,
          cancelUrl: `${window.location.origin}/payment/cancel`,
        },
      });
      console.log('[PAY] initiate result:', result);
      if ('redirectUrl' in result && result.redirectUrl) {
        window.location.href = result.redirectUrl;
      } else {
        router.push(`/bookings/${booking.id}`);
      }
    } catch (err: unknown) {
      console.error('[PAY] error:', err);
      setPayError(err instanceof Error ? err.message : 'Thanh toán thất bại. Vui lòng thử lại.');
    }
  };

  if (isLoading) {
    return (
      <div className="animate-pulse space-y-6">
        <div className="h-8 w-64 rounded bg-[#e2e8f3]" />
        <div className="h-48 rounded-2xl bg-[#e2e8f3]" />
        <div className="h-32 rounded-2xl bg-[#e2e8f3]" />
      </div>
    );
  }

  if (error || !booking) {
    return (
      <div className="flex flex-col items-center justify-center py-20">
        <span className="mb-4 text-5xl">😕</span>
        <h1 className="mb-2 text-xl font-bold" style={{ color: '#0f1729' }}>Không tìm thấy đơn</h1>
        <Link href="/bookings" className="mt-4 rounded-full px-5 py-2.5 text-sm font-semibold text-white" style={{ background: '#2a7bd9' }}>
          Về danh sách đơn
        </Link>
      </div>
    );
  }

  const price = typeof booking.totalPrice === 'number' ? booking.totalPrice : Number(booking.totalPrice);
  const startDate = new Date(booking.startDate);
  const endDate = new Date(booking.endDate);
  const nights = rentalDays(startDate, endDate);
  const currentStepIdx = STATUS_STEPS.indexOf(booking.status as BookingStatus);
  const isProvider = user?.id === booking.listing?.providerId;
  const overdue = getOverdue(booking);
  // An overdue handover is settled by an admin; the provider may still cancel because that refunds in full
  const canCancel =
    ['PENDING_PAYMENT', 'PENDING_APPROVAL', 'CONFIRMED'].includes(booking.status) && (isProvider || overdue?.kind !== 'handover');
  const currentReview = myReviews?.find((review) => review.bookingId === booking.id);
  const isPendingApproval = booking.status === 'PENDING_APPROVAL';
  const canModify = !isProvider && booking.status === 'CONFIRMED';
  const hasPendingRequest = modifyRequests?.some((r) => r.status === 'PENDING') ?? false;
  const deposit = typeof booking.depositAmount === 'number'
    ? booking.depositAmount
    : Number(booking.depositAmount ?? 0);
  const discount = Number(booking.discountAmount ?? 0);
  const rentalAmount = Math.max(price - deposit - discount, 0);
  const securityDeposit = Number(booking.securityDeposit ?? 0);
  const securityDeducted = Number(booking.securityDepositDeducted ?? 0);
  const inspectionFee = Number(booking.inspectionFee ?? 0);
  // Bước 2 thu cả tiền thuê còn lại, cọc bảo đảm và phí kiểm định (nếu có Staff) trong một lần
  const balanceDue = rentalAmount + securityDeposit + inspectionFee;
  const rentalUnpaid =
    booking.status === 'CONFIRMED' &&
    booking.payment?.status === 'PAID' &&
    !booking.payment.rentalPaidAt &&
    balanceDue > 0;
  const balanceDueText = booking.balanceDueAt
    ? new Date(booking.balanceDueAt).toLocaleString('vi-VN')
    : null;
  const rentalPaid = booking.payment?.rentalPaidAt ? Number(booking.payment.rentalAmount ?? 0) : 0;
  const daysUntilStart = Math.ceil(
    (new Date(booking.startDate).getTime() - now) / 86_400_000,
  );

  // Compute expected refund for traveler cancel
  const bStatus = booking.status;
  const refundPolicy: { amount: number; label: string; warning: string | null } =
    bStatus === 'PENDING_PAYMENT'
      ? { amount: 0, label: 'Không mất tiền (chưa thanh toán)', warning: null }
      : bStatus === 'PENDING_APPROVAL'
      ? { amount: deposit, label: 'Hoàn 100% tiền đã trả', warning: null }
      : bStatus === 'CONFIRMED' && daysUntilStart > 7
      ? { amount: deposit + rentalPaid, label: 'Hoàn 100% tiền thuê đã trả', warning: null }
      : bStatus === 'CONFIRMED' && daysUntilStart > 3
      ? {
          amount: rentalPaid,
          label: 'Không hoàn khoản trả trước',
          warning: `Còn ${daysUntilStart} ngày đến ngày thuê: chỉ hoàn phần tiền thuê còn lại đã trả. Cọc bảo đảm được hoàn đủ.`,
        }
      : bStatus === 'CONFIRMED'
      ? {
          amount: 0,
          label: 'Không hoàn tiền thuê',
          warning: `Còn ${daysUntilStart} ngày đến ngày thuê: huỷ từ 3 ngày trở xuống không được hoàn tiền thuê. Cọc bảo đảm được hoàn đủ.`,
        }
      : { amount: 0, label: '—', warning: null };

  return (
    <div className="space-y-6">
      {/* Post-sign nudge */}
      {justSigned && booking.status === 'PENDING_PAYMENT' && (
        <div className="flex items-center gap-3 rounded-xl border px-4 py-3 text-sm" style={{ borderColor: '#bfdbfe', background: '#eff6ff', color: '#1d4ed8' }}>
          <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          Hợp đồng đã được ký. Chọn phương thức thanh toán bên dưới để hoàn tất đặt thuê.
        </div>
      )}

      {/* Success toast */}
      {justCreated && (
        <div className="flex items-center gap-3 rounded-xl border px-4 py-3 text-sm" style={{ borderColor: 'rgba(146,238,232,0.4)', background: 'rgba(146,238,232,0.12)', color: '#15803d' }}>
          <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
          Đặt thuê thành công! Provider sẽ xác nhận trong vòng 24 giờ.
        </div>
      )}

      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <p className="text-sm" style={{ color: '#8694ad' }}>Đơn {bookingCode(booking.id)}</p>
          <h1 className="mt-1 text-2xl font-bold" style={{ color: '#0f1729' }}>Chi tiết đặt thuê</h1>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <OverdueBadge booking={booking} />
          <BookingStatusBadge status={booking.status as BookingStatus} />
        </div>
      </div>

      {overdue && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <p className="font-semibold">{overdue.label}</p>
          <p className="mt-1">
            {overdue.kind === 'handover'
              ? 'Đã qua ngày bắt đầu thuê nhưng thiết bị chưa được bàn giao. Vui lòng liên hệ FlexTrip để được hỗ trợ.'
              : isProvider
                ? 'Khách chưa trả thiết bị đúng hạn. Theo hợp đồng, bạn có quyền yêu cầu bồi thường thiệt hại thực tế phát sinh.'
                : 'Vui lòng trả thiết bị sớm nhất. Theo hợp đồng, bạn có thể phải bồi thường thiệt hại thực tế phát sinh do trả chậm.'}
          </p>
          <Link href="/support" className="mt-1 inline-block font-semibold underline">Liên hệ hỗ trợ</Link>
        </div>
      )}

      {/* Progress tracker */}
      {!['CANCELLED', 'REFUNDING', 'REFUNDED'].includes(booking.status) && (
        <div className="rounded-2xl border bg-white p-6" style={{ borderColor: '#DCEFFB' }}>
          <h2 className="mb-5 text-sm font-semibold" style={{ color: '#0f1729' }}>Tiến trình</h2>
          <div className="flex items-center">
            {STATUS_STEPS.map((step, i) => {
              const done = currentStepIdx >= i;
              const current = currentStepIdx === i;
              const labels: Record<string, string> = {
                PENDING_PAYMENT: 'Thanh toán trả trước',
                PENDING_APPROVAL: 'Chờ xác nhận',
                CONFIRMED: 'Đã xác nhận',
                IN_PROGRESS: 'Đang thuê',
                COMPLETED: 'Hoàn thành',
              };
              return (
                <div key={step} className="flex flex-1 items-center">
                  <div className="flex flex-col items-center gap-1">
                    <div
                      className="flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold text-white transition-all"
                      style={{ background: done ? '#2a7bd9' : '#e2e8f3', color: done ? '#fff' : '#8694ad' }}
                    >
                      {done && !current ? '✓' : i + 1}
                    </div>
                    <span className="text-center text-[10px] font-medium" style={{ color: done ? '#2a7bd9' : '#8694ad' }}>
                      {labels[step]}
                    </span>
                  </div>
                  {i < STATUS_STEPS.length - 1 && (
                    <div className="mx-2 h-0.5 flex-1" style={{ background: done && currentStepIdx > i ? '#2a7bd9' : '#e2e8f3' }} />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Hạn chọn phương án chỉ 24 giờ nên đặt ngay đầu trang thay vì cuối cột phải */}
      {!isProvider && booking.disruptionStatus && booking.disruptionStatus !== 'NONE' && (
        <DisruptionBanner bookingId={booking.id} flagged />
      )}

      {/* Main content grid */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left: listing + dates */}
        <div className="lg:col-span-2 space-y-5">
          {/* Listing card */}
          {booking.listing && (
            <div className="overflow-hidden rounded-2xl border bg-white" style={{ borderColor: '#DCEFFB' }}>
              <div className="flex items-stretch gap-0">
                <div className="h-auto w-40 shrink-0 overflow-hidden bg-[#f1f5fa]">
                  {booking.listing.imageUrls?.[0] ? (
                    <img src={booking.listing.imageUrls[0]} alt={booking.listing.title} className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full items-center justify-center text-4xl">⛺</div>
                  )}
                </div>
                <div className="flex-1 p-5">
                  <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: '#2a7bd9' }}>
                    {CATEGORY_LABELS[booking.listing.category] ?? booking.listing.category}
                  </span>
                  <p className="mt-1 font-semibold" style={{ color: '#0f1729' }}>{booking.listing.title}</p>
                  <p className="mt-1 text-sm" style={{ color: '#8694ad' }}>{booking.listing.location}</p>
                  <Link
                    href={`/listings/${booking.listing.id}`}
                    className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium"
                    style={{ color: '#2a7bd9' }}
                  >
                    Xem sản phẩm →
                  </Link>
                </div>
              </div>
            </div>
          )}

          {/* Dates */}
          <div className="rounded-2xl border bg-white p-5" style={{ borderColor: '#DCEFFB' }}>
            <h2 className="mb-4 text-sm font-semibold" style={{ color: '#0f1729' }}>Thời gian thuê</h2>
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <p className="mb-1 text-xs" style={{ color: '#8694ad' }}>Nhận đồ</p>
                <p className="font-semibold" style={{ color: '#0f1729' }}>{startDate.toLocaleDateString('vi-VN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</p>
              </div>
              <div>
                <p className="mb-1 text-xs" style={{ color: '#8694ad' }}>Trả đồ</p>
                <p className="font-semibold" style={{ color: '#0f1729' }}>{endDate.toLocaleDateString('vi-VN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</p>
              </div>
            </div>
            <div className="mt-3 rounded-lg px-3 py-2.5 text-sm" style={{ background: '#f6fbfe' }}>
              Tổng: <strong style={{ color: '#0f1729' }}>{nights} ngày</strong>
            </div>
          </div>

          {/* People */}
          <div className="grid gap-4 sm:grid-cols-2">
            {booking.traveler && (
              <PersonCard
                title="Người đặt"
                name={booking.traveler.name}
                avatarUrl={booking.traveler.avatarUrl}
                lines={[booking.traveler.email]}
                tone={{ bg: '#eff6ff', fg: '#1d4ed8' }}
              />
            )}
            {booking.listing?.provider && (
              <PersonCard
                title="Người cho thuê"
                name={booking.listing.provider.providerProfile?.shopName ?? booking.listing.provider.name}
                avatarUrl={booking.listing.provider.avatarUrl}
                lines={[
                  booking.listing.provider.providerProfile?.shopName ? booking.listing.provider.name : null,
                  booking.listing.location ? `Khu vực: ${booking.listing.location}` : null,
                ]}
                tone={{ bg: '#f5f3ff', fg: '#6d28d9' }}
              />
            )}
          </div>

          {/* Delivery info */}
          {booking.deliveryMethod && (
            <div className="rounded-2xl border bg-white p-5" style={{ borderColor: '#DCEFFB' }}>
              <h2 className="mb-4 text-sm font-semibold" style={{ color: '#0f1729' }}>Nhận hàng</h2>
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="mb-1 text-xs" style={{ color: '#8694ad' }}>Hình thức</p>
                  <p className="font-semibold" style={{ color: '#0f1729' }}>
                    {booking.deliveryMethod === 'DELIVERY' ? 'Giao hàng' : 'Lấy tại nơi'}
                  </p>
                </div>
                <div>
                  <p className="mb-1 text-xs" style={{ color: '#8694ad' }}>
                    {booking.deliveryMethod === 'DELIVERY' ? 'Địa chỉ giao hàng' : 'Khu vực nhận'}
                  </p>
                  <p className="font-semibold" style={{ color: '#0f1729' }}>
                    {booking.deliveryMethod === 'DELIVERY' ? booking.deliveryAddress ?? '—' : booking.listing?.location ?? '—'}
                  </p>
                </div>
              </div>
              <p className="mt-3 text-xs" style={{ color: '#5a6b85' }}>
                {booking.deliveryMethod === 'DELIVERY'
                  ? 'Chủ thiết bị sẽ liên hệ xác nhận phí giao (nếu có).'
                  : 'Địa điểm nhận cụ thể do chủ thiết bị hẹn với bạn sau khi xác nhận đơn.'}
              </p>
            </div>
          )}

          {/* Assigned staff card */}
          {booking.assignedStaff && !['PENDING_PAYMENT', 'CANCELLED', 'REFUNDING', 'REFUNDED'].includes(booking.status) && (
            <div className="rounded-2xl border bg-white p-5" style={{ borderColor: '#DCEFFB' }}>
              <div className="mb-3 flex items-center gap-2">
                <span className="text-sm font-semibold" style={{ color: '#0f1729' }}>Staff phụ trách</span>
              </div>

              <div className="flex items-center gap-3">
                <div
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white shadow-sm"
                  style={{ background: 'linear-gradient(135deg, #2a7bd9 0%, #1e5aa8 100%)' }}
                >
                  {booking.assignedStaff.avatarUrl
                    ? <img src={booking.assignedStaff.avatarUrl} alt="" className="h-11 w-11 rounded-full object-cover" />
                    : booking.assignedStaff.name.charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold" style={{ color: '#0f1729' }}>{booking.assignedStaff.name}</p>
                  <p className="mt-0.5 text-xs" style={{ color: '#5a6b85' }}>
                    {booking.assignedStaff.phone ?? booking.assignedStaff.staffProfile?.phone ?? booking.assignedStaff.email}
                  </p>
                  {booking.assignedStaff.staffProfile?.regions && booking.assignedStaff.staffProfile.regions.length > 0 && (
                    <p className="mt-0.5 text-xs" style={{ color: '#8694ad' }}>
                      Khu vực: {booking.assignedStaff.staffProfile.regions.join(' · ')}
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-4 rounded-xl px-3 py-2.5 text-xs leading-relaxed" style={{ background: '#f6fbfe', color: '#5a6b85' }}>
                <span className="mr-1.5 text-base">🛡️</span>
                Staff trực tiếp bàn giao thiết bị để bắt đầu thuê, kiểm tra và nhận lại khi kết thúc. Đơn chỉ được bắt đầu và hoàn thành khi staff xác nhận, đồng thời staff hỗ trợ giải quyết tranh chấp nếu có.
              </div>
            </div>
          )}
        </div>

        {/* Right: payment + actions */}
        <div className="space-y-5">
          {/* Payment */}
          <div className="rounded-2xl border bg-white p-5" style={{ borderColor: '#DCEFFB' }}>
            <h2 className="mb-4 text-sm font-semibold" style={{ color: '#0f1729' }}>Thanh toán</h2>
            <div className="space-y-2.5 text-sm">
              <div className="flex items-baseline justify-between gap-3">
                <span style={{ color: '#5a6b85' }}>Đơn giá</span>
                <span className="shrink-0 whitespace-nowrap text-right" style={{ color: '#0f1729' }}>
                  {booking.listing
                    ? `${Number(booking.listing.price).toLocaleString('vi-VN')} × ${nights} ngày`
                    : '—'}
                </span>
              </div>
              {deposit > 0 && (
                <div className="flex items-baseline justify-between gap-3">
                  <span style={{ color: '#5a6b85' }}>Trả trước</span>
                  <span className="shrink-0 whitespace-nowrap text-right" style={{ color: '#0f1729' }}>{deposit.toLocaleString('vi-VN')} VND</span>
                </div>
              )}
              {securityDeposit > 0 && (
                <div className="flex items-baseline justify-between gap-3">
                  <span style={{ color: '#5a6b85' }}>Cọc bảo đảm (hoàn lại)</span>
                  <span className="shrink-0 whitespace-nowrap text-right" style={{ color: '#0f1729' }}>{securityDeposit.toLocaleString('vi-VN')} VND</span>
                </div>
              )}
              {inspectionFee > 0 && (
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0" style={{ color: '#5a6b85' }} title="Trả cho nhân viên FlexTrip có mặt kiểm tra thiết bị khi giao và khi nhận lại. Nhân viên không thu hộ tiền thuê hay tiền cọc.">
                    Phí giao nhận &amp; bảo hiểm (nhân viên giao nhận)
                  </span>
                  <span className="shrink-0 whitespace-nowrap text-right" style={{ color: '#0f1729' }}>{inspectionFee.toLocaleString('vi-VN')} VND</span>
                </div>
              )}
              {inspectionFee > 0 && booking.handoverReason && (
                <p className="text-xs text-slate-500">Lý do cần nhân viên: {booking.handoverReason}. Hoàn lại nếu đơn bị huỷ hoặc không có nhân viên bàn giao.</p>
              )}
              {discount > 0 && (
                <div className="flex items-baseline justify-between gap-3">
                  <span style={{ color: '#5a6b85' }}>Giảm giá (voucher)</span>
                  <span className="shrink-0 whitespace-nowrap font-semibold text-emerald-700">-{discount.toLocaleString('vi-VN')} VND</span>
                </div>
              )}
              <div className="flex items-baseline justify-between gap-3 border-t pt-2.5 text-base font-bold" style={{ borderColor: '#DCEFFB' }}>
                <span className="shrink-0 whitespace-nowrap text-right" style={{ color: '#0f1729' }}>Tổng tiền thuê</span>
                <span className="shrink-0 whitespace-nowrap" style={{ color: '#2a7bd9' }}>{(price - discount).toLocaleString('vi-VN')} {booking.listing?.currency ?? 'VND'}</span>
              </div>
              {booking.payment?.status === 'PAID' && (
                <div className="mt-3 flex items-center justify-between gap-2 rounded-xl px-4 py-3" style={{ background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full" style={{ background: '#16a34a' }}>
                      <svg className="h-4 w-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                    </div>
                    <div>
                      <p className="text-sm font-semibold" style={{ color: '#15803d' }}>
                        {rentalUnpaid || (isPendingApproval && rentalAmount > 0 && !booking.payment.rentalPaidAt)
                          ? 'Đã trả trước'
                          : 'Đã thanh toán'}
                      </p>
                      <p className="text-xs" style={{ color: '#5a6b85' }}>
                        Qua {payLabel(booking.payment.gateway ?? booking.payment.method)}
                      </p>
                    </div>
                  </div>
                  <Link
                    href={`/bookings/${booking.id}/invoice`}
                    className="shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold"
                    style={{ background: '#15803d', color: '#fff' }}
                  >
                    Hóa đơn
                  </Link>
                </div>
              )}
              {booking.payment && booking.payment.status !== 'PAID' && (
                <div className="mt-2 rounded-lg px-3 py-2 text-xs" style={{ background: '#f6fbfe', color: '#5a6b85' }}>
                  Cổng thanh toán: {payLabel(booking.payment.gateway ?? booking.payment.method)} · Trạng thái: {PAYMENT_STATUS_LABELS[booking.payment.status] ?? booking.payment.status}
                </div>
              )}
            </div>

            {/* PAY-01: Payment initiation for traveler when PENDING_PAYMENT */}
            {!isProvider && booking.status === 'PENDING_PAYMENT' && (
              <div className="mt-4 space-y-2.5">
                <div className="rounded-xl bg-[#2a7bd9]/[0.07] px-3.5 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-xs text-[#1e5aa8]">Cần thanh toán ngay</span>
                    <span className="text-lg font-bold text-[#2a7bd9]">{deposit.toLocaleString('vi-VN')} VND</span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#5a6b85]">
                    Còn lại <strong className="font-semibold text-[#0f1729]">{rentalAmount.toLocaleString('vi-VN')} VND</strong>
                    {securityDeposit > 0 ? <> cộng cọc bảo đảm <strong className="font-semibold text-[#0f1729]">{securityDeposit.toLocaleString('vi-VN')} VND</strong></> : null}
                    {inspectionFee > 0 ? <>{securityDeposit > 0 ? ' và' : ' cộng'} phí kiểm định <strong className="font-semibold text-[#0f1729]">{inspectionFee.toLocaleString('vi-VN')} VND</strong> (nếu đơn cần nhân viên)</> : null}: thanh toán sau khi chủ thiết bị xác nhận đơn, trong vòng 24 giờ.
                  </p>
                </div>
                {payError && (
                  <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">{payError}</p>
                )}
                <PaymentMethodPicker
                  amount={deposit}
                  actionLabel="Thanh toán trả trước"
                  walletBalance={wallet?.availableBalance ?? null}
                  pending={initiatePayment.isPending}
                  onPay={(g) => handlePay(g)}
                />
              </div>
            )}

            {/* PAY-01b: traveler trả nốt tiền thuê sau khi provider duyệt */}
            {!isProvider && rentalUnpaid && (
              <div className="mt-4 space-y-2.5">
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs leading-relaxed text-amber-900">
                  <p className="font-semibold">Chủ thiết bị đã xác nhận đơn</p>
                  <p className="mt-0.5">
                    Thanh toán <strong>{balanceDue.toLocaleString('vi-VN')} VND</strong>
                    {balanceDueText ? <> trước <strong>{balanceDueText}</strong></> : null}. Quá hạn đơn sẽ bị huỷ.
                  </p>
                  <ul className="mt-2 space-y-1 border-t border-amber-200 pt-2">
                    <li className="flex items-baseline justify-between gap-3">
                      <span>Tiền thuê còn lại</span>
                      <strong className="shrink-0 whitespace-nowrap">{rentalAmount.toLocaleString('vi-VN')} VND</strong>
                    </li>
                    {securityDeposit > 0 && (
                      <li className="flex items-baseline justify-between gap-3">
                        <span>Cọc bảo đảm <span className="text-amber-700">(được hoàn lại)</span></span>
                        <strong className="shrink-0 whitespace-nowrap">{securityDeposit.toLocaleString('vi-VN')} VND</strong>
                      </li>
                    )}
                    {inspectionFee > 0 && (
                      <li className="flex items-baseline justify-between gap-3">
                        <span>Phí giao nhận &amp; bảo hiểm <span className="text-amber-700">(nhân viên giao nhận)</span></span>
                        <strong className="shrink-0 whitespace-nowrap">{inspectionFee.toLocaleString('vi-VN')} VND</strong>
                      </li>
                    )}
                  </ul>
                  {inspectionFee > 0 && booking.handoverReason && (
                    <p className="mt-2 border-t border-amber-200 pt-2 text-amber-800">
                      Cần nhân viên vì: {booking.handoverReason.toLowerCase()}. Hoàn phí nếu đơn bị huỷ hoặc không có nhân viên bàn giao.
                    </p>
                  )}
                </div>
                {payError && (
                  <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">{payError}</p>
                )}
                <PaymentMethodPicker
                  amount={balanceDue}
                  actionLabel="Thanh toán tiền thuê"
                  walletBalance={wallet?.availableBalance ?? null}
                  pending={payRental.isPending}
                  onPay={(g) => handlePay(g, 'rental')}
                />
              </div>
            )}

            {securityDeposit > 0 && booking.securityDepositStatus && booking.securityDepositStatus !== 'NONE' && (
              <div className="mt-4 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-3 text-xs leading-relaxed text-sky-900">
                <p className="font-semibold">Cọc bảo đảm {securityDeposit.toLocaleString('vi-VN')} VND</p>
                {booking.securityDepositStatus === 'HELD' && (
                  <p className="mt-1">
                    {isProvider
                      ? <>Sàn đang giữ cọc để bảo đảm bồi thường nếu thiết bị hư hỏng hoặc mất.{' '}
                          {booking.claimDeadlineAt
                            ? <>Bạn có thể khiếu nại đến <strong>{new Date(booking.claimDeadlineAt).toLocaleString('vi-VN')}</strong>.</>
                            : 'Bạn có thể khiếu nại trong 48 giờ kể từ khi nhận lại đồ.'}</>
                      : booking.claimDeadlineAt
                        ? <>Sàn đang giữ khoản này và sẽ hoàn vào ví của bạn lúc <strong>{new Date(booking.claimDeadlineAt).toLocaleString('vi-VN')}</strong>.</>
                        : 'Cọc sẽ được hoàn vào ví của bạn sau 48 giờ kể từ khi trả đồ.'}
                  </p>
                )}
                {booking.securityDepositStatus === 'RELEASED' && <p className="mt-1">Đã hoàn toàn bộ cọc vào ví của khách.</p>}
                {booking.securityDepositStatus === 'PARTIALLY_DEDUCTED' && (
                  <p className="mt-1">
                    Đã trừ {securityDeducted.toLocaleString('vi-VN')} VND bồi thường, phần còn lại{' '}
                    {Math.max(securityDeposit - securityDeducted, 0).toLocaleString('vi-VN')} VND đã hoàn vào ví.
                  </p>
                )}
                {booking.securityDepositStatus === 'FORFEITED' && <p className="mt-1">Toàn bộ cọc đã dùng để bồi thường thiệt hại.</p>}
              </div>
            )}

            {['CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'DISPUTED'].includes(booking.status) && (
              <DisputePanel bookingId={booking.id} role={isProvider ? 'provider' : 'traveler'} />
            )}

            {isProvider && rentalUnpaid && (
              <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-800">
                Đang chờ khách thanh toán tiền thuê còn lại{balanceDueText ? <> (hạn {balanceDueText})</> : null}.
                {booking.handoverMode === 'SELF'
                  ? 'Bạn chỉ nên bàn giao thiết bị sau khi khách đã thanh toán.'
                  : 'Nhân viên chỉ giao hàng sau khi khách đã thanh toán.'}
              </p>
            )}
          </div>

          {!isProvider && booking.status === 'PENDING_PAYMENT' && booking.holdExpiresAt && (
            <HoldCountdown expiresAt={booking.holdExpiresAt} />
          )}

          {/* Actions */}
          <div className="rounded-2xl border bg-white p-5 space-y-3" style={{ borderColor: '#DCEFFB' }}>
            <h2 className="mb-2 text-sm font-semibold" style={{ color: '#0f1729' }}>Hành động</h2>

            {/* Provider: sign contract / decline */}
            {isProvider && isPendingApproval && (
              <>
                <div
                  className="flex items-center gap-2 rounded-xl border px-4 py-3 text-sm"
                  style={{ borderColor: '#bfdbfe', background: '#eff6ff' }}
                >
                  <span className="text-base">📜</span>
                  <p className="text-xs leading-snug" style={{ color: '#1d4ed8' }}>
                    <strong>Khách đã ký hợp đồng.</strong> Bạn cần đọc và ký để xác nhận đơn.
                  </p>
                </div>
                <Link
                  href={`/bookings/${booking.id}/contract`}
                  className="flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold text-white transition"
                  style={{ background: '#2a7bd9' }}
                >
                  ✍️ Xem & ký hợp đồng
                </Link>
                <button
                  onClick={() => setShowDeclineModal(true)}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border py-2.5 text-sm font-medium transition hover:bg-red-50"
                  style={{ borderColor: '#fca5a5', color: '#dc2626' }}
                >
                  ✕ Từ chối đơn
                </button>
              </>
            )}

            {/* HD1.2: hình thức bàn giao quyết định khi Provider duyệt đơn */}
            {booking.handoverMode && ['CONFIRMED', 'IN_PROGRESS'].includes(booking.status) && (
              <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-xs leading-relaxed text-slate-700">
                <p className="font-semibold text-slate-900">
                  Hình thức bàn giao: {booking.handoverMode === 'SELF' ? 'Hai bên tự bàn giao' : 'Có nhân viên giao nhận'}
                </p>
                {booking.handoverReason && <p className="mt-0.5">{booking.handoverReason}.</p>}
              </div>
            )}
            {booking.handoverMode === 'SELF' && booking.status === 'CONFIRMED' && !rentalUnpaid && (
              isProvider ? (
                <div className="rounded-xl border border-blue-100 bg-blue-50 px-3.5 py-3 text-xs text-blue-800">
                  {booking.handoverSubmittedAt
                    ? 'Bạn đã gửi biên bản. Đang chờ người thuê xác nhận đã nhận đồ.'
                    : (
                      <>
                        Đến ngày thuê, hãy chụp ảnh tình trạng thiết bị và gửi biên bản cho người thuê.{' '}
                        <Link href={`/bookings/${booking.id}/checkin`} className="font-semibold underline">Gửi biên bản bàn giao</Link>
                      </>
                    )}
                </div>
              ) : booking.handoverSubmittedAt ? (
                <HandoverAck bookingId={booking.id} photos={contract?.checkInPhotos ?? []} note={booking.handoverCondition} />
              ) : (
                <p className="rounded-xl border border-blue-100 bg-blue-50 px-3.5 py-3 text-xs text-blue-800">
                  Chủ thiết bị sẽ gửi biên bản bàn giao kèm ảnh. Bạn xem và xác nhận trong ứng dụng để bắt đầu kỳ thuê.
                </p>
              )
            )}
            {booking.handoverMode === 'SELF' && booking.status === 'IN_PROGRESS' && (
              <p className="rounded-xl border border-blue-100 bg-blue-50 px-3.5 py-3 text-xs text-blue-800">
                {isProvider
                  ? <>Khi nhận lại đồ, hãy <Link href={`/bookings/${booking.id}/checkout`} className="font-semibold underline">xác nhận nhận lại</Link> để hoàn thành đơn.</>
                  : returnPhotosSent
                    ? <><strong>Bạn đã gửi ảnh trả đồ.</strong> Đang chờ chủ thiết bị xác nhận đã nhận lại thiết bị.</>
                    : <>Khi trả đồ, hãy <Link href={`/bookings/${booking.id}/checkout`} className="font-semibold underline">gửi ảnh trả đồ</Link>, chủ thiết bị sẽ xác nhận.</>}
              </p>
            )}

            {/* Provider: start rental */}
            {isProvider && booking.handoverMode !== 'SELF' && booking.assignedStaff && ['CONFIRMED', 'IN_PROGRESS'].includes(booking.status) && (
              <p className="rounded-xl border border-blue-100 bg-blue-50 px-3 py-2.5 text-xs leading-relaxed text-blue-800">
                Nhân viên <strong>{booking.assignedStaff.name}</strong> sẽ{' '}
                {booking.status === 'CONFIRMED' ? 'bàn giao thiết bị và bắt đầu cuộc thuê' : 'kiểm tra, nhận lại thiết bị và hoàn thành cuộc thuê'}.
                Bạn không cần thao tác bước này.
              </p>
            )}
            {/* Chưa gán Staff: bàn giao, nhận lại và hoàn thành đều chờ Staff */}
            {booking.handoverMode !== 'SELF' && !booking.assignedStaff && ['CONFIRMED', 'IN_PROGRESS'].includes(booking.status) && (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-800">
                <strong>Chờ gán nhân viên.</strong>{' '}
                {isProvider
                  ? 'Admin sẽ gán nhân viên vận hành để bàn giao và nhận lại thiết bị. Bạn không cần thao tác bước này.'
                  : 'FlexTrip đang gán nhân viên để bàn giao thiết bị cho bạn. Bạn sẽ nhận thông báo khi có nhân viên phụ trách.'}
              </p>
            )}

            {/* Chỉ chat với Staff được gán; Traveler và Provider không nhắn trực tiếp cho nhau */}
            {booking.assignedStaff && !['PENDING_PAYMENT', 'CANCELLED', 'REFUNDING', 'REFUNDED'].includes(booking.status) && (
              <StartChatButton targetUserId={booking.assignedStaff.id} label="Nhắn nhân viên phụ trách" />
            )}

            {/* Traveler: modify request */}
            {canModify && (
              <button
                onClick={() => {
                  setModifyStart(booking.startDate.slice(0, 10));
                  setModifyEnd(booking.endDate.slice(0, 10));
                  setModifyQtyStr(String(booking.quantity));
                  setModifyReason('');
                  setModifyError(null);
                  setShowModifyModal(true);
                }}
                disabled={hasPendingRequest}
                title={hasPendingRequest ? 'Đang có yêu cầu thay đổi chờ xử lý' : ''}
                className="flex w-full items-center justify-center gap-2 rounded-xl border py-2.5 text-sm font-medium transition-all hover:shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                style={{ borderColor: '#DCEFFB', color: '#5a6b85' }}
              >
                ✏️ {hasPendingRequest ? 'Đã gửi yêu cầu thay đổi' : 'Yêu cầu thay đổi ngày'}
              </button>
            )}

            {/* Traveler: cancel */}
            {!isProvider && canCancel && (
              <button
                onClick={() => setShowDeclineModal(true)}
                className="flex w-full items-center justify-center gap-2 rounded-xl border py-2.5 text-sm font-medium transition-all hover:bg-red-50"
                style={{ borderColor: '#fca5a5', color: '#dc2626' }}
              >
                ✕ Huỷ đơn
              </button>
            )}
          </div>

          {/* Modify request modal */}
          {showModifyModal && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center p-4"
              style={{ background: 'rgba(0,0,0,0.4)' }}
            >
              <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
                <h3 className="mb-1 text-base font-semibold" style={{ color: '#0f1729' }}>
                  Yêu cầu thay đổi ngày
                </h3>
                <p className="mb-4 text-xs" style={{ color: '#8694ad' }}>
                  Provider sẽ xem xét và xác nhận yêu cầu của bạn.
                </p>

                {modifyError && (
                  <div
                    className="mb-3 rounded-lg border px-3 py-2 text-sm"
                    style={{ borderColor: '#fca5a5', background: '#fef2f2', color: '#dc2626' }}
                  >
                    {modifyError}
                  </div>
                )}

                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1.5 block text-xs font-medium" style={{ color: '#5a6b85' }}>
                        Ngày nhận mới
                      </label>
                      <input
                        type="date"
                        value={modifyStart}
                        onChange={(e) => setModifyStart(e.target.value)}
                        className="w-full rounded-lg border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#2a7bd9]/30"
                        style={{ borderColor: '#d0dce8' }}
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-medium" style={{ color: '#5a6b85' }}>
                        Ngày trả mới
                      </label>
                      <input
                        type="date"
                        value={modifyEnd}
                        onChange={(e) => setModifyEnd(e.target.value)}
                        className="w-full rounded-lg border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#2a7bd9]/30"
                        style={{ borderColor: '#d0dce8' }}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium" style={{ color: '#5a6b85' }}>
                      Số lượng (tuỳ chọn)
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={modifyQtyStr}
                      onChange={(e) => setModifyQtyStr(e.target.value)}
                      className="w-full rounded-lg border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#2a7bd9]/30"
                      style={{ borderColor: '#d0dce8' }}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium" style={{ color: '#5a6b85' }}>
                      Lý do (tuỳ chọn)
                    </label>
                    <textarea
                      rows={2}
                      value={modifyReason}
                      onChange={(e) => setModifyReason(e.target.value)}
                      placeholder="Giải thích lý do thay đổi..."
                      className="w-full resize-none rounded-lg border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#2a7bd9]/30"
                      style={{ borderColor: '#d0dce8' }}
                    />
                  </div>
                </div>

                <div className="mt-5 flex gap-3">
                  <button
                    onClick={() => { setShowModifyModal(false); setModifyError(null); }}
                    className="flex-1 rounded-lg border py-2.5 text-sm font-medium"
                    style={{ borderColor: '#DCEFFB', color: '#5a6b85' }}
                  >
                    Huỷ
                  </button>
                  <button
                    onClick={async () => {
                      setModifyError(null);
                      const qty = modifyQtyStr ? parseInt(modifyQtyStr, 10) : undefined;
                      try {
                        await createModify.mutateAsync({
                          newStartDate: modifyStart,
                          newEndDate: modifyEnd,
                          newQuantity: qty,
                          reason: modifyReason || undefined,
                        });
                        setShowModifyModal(false);
                      } catch (err: unknown) {
                        setModifyError(err instanceof Error ? err.message : 'Đã xảy ra lỗi');
                      }
                    }}
                    disabled={!modifyStart || !modifyEnd || createModify.isPending}
                    className="flex-1 rounded-lg py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                    style={{ background: '#2a7bd9' }}
                  >
                    {createModify.isPending ? 'Đang gửi…' : 'Gửi yêu cầu'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Provider: reject modify request modal */}
          {rejectTarget && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center p-4"
              style={{ background: 'rgba(0,0,0,0.4)' }}
            >
              <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
                <h3 className="mb-4 text-base font-semibold" style={{ color: '#0f1729' }}>
                  Từ chối yêu cầu thay đổi
                </h3>
                <textarea
                  rows={3}
                  placeholder="Lý do từ chối (tuỳ chọn)"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  className="w-full resize-none rounded-lg border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#2a7bd9]/30"
                  style={{ borderColor: '#d0dce8' }}
                />
                <div className="mt-4 flex gap-3">
                  <button
                    onClick={() => { setRejectTarget(null); setRejectReason(''); }}
                    className="flex-1 rounded-lg border py-2.5 text-sm font-medium"
                    style={{ borderColor: '#DCEFFB', color: '#5a6b85' }}
                  >
                    Quay lại
                  </button>
                  <button
                    onClick={async () => {
                      if (!rejectTarget) return;
                      await rejectModify.mutateAsync({ requestId: rejectTarget, reason: rejectReason || undefined });
                      setRejectTarget(null);
                      setRejectReason('');
                    }}
                    disabled={rejectModify.isPending}
                    className="flex-1 rounded-lg py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                    style={{ background: '#e84040' }}
                  >
                    {rejectModify.isPending ? 'Đang xử lý…' : 'Từ chối'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Cancel / decline modal */}
          {showDeclineModal && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center p-4"
              style={{ background: 'rgba(0,0,0,0.4)' }}
            >
              <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
                <h3 className="mb-4 text-base font-semibold" style={{ color: '#0f1729' }}>
                  {isProvider ? 'Từ chối đơn' : 'Huỷ đơn'}
                </h3>

                {/* Refund policy for traveler */}
                {!isProvider && (
                  <div
                    className="mb-4 rounded-xl p-4 text-sm"
                    style={{ background: refundPolicy.amount > 0 ? '#f0fdf4' : '#fff7ed',
                      border: `1px solid ${refundPolicy.amount > 0 ? '#bbf7d0' : '#fed7aa'}` }}
                  >
                    <p className="font-semibold" style={{ color: refundPolicy.amount > 0 ? '#15803d' : '#c2410c' }}>
                      {refundPolicy.label}
                    </p>
                    {refundPolicy.amount > 0 && (
                      <p className="mt-0.5 text-xs" style={{ color: '#5a6b85' }}>
                        Hoàn lại: {refundPolicy.amount.toLocaleString('vi-VN')} VND
                      </p>
                    )}
                    {refundPolicy.warning && (
                      <p className="mt-1 text-xs" style={{ color: '#c2410c' }}>
                        ⚠ {refundPolicy.warning}
                      </p>
                    )}
                  </div>
                )}

                <textarea
                  rows={3}
                  placeholder={isProvider ? 'Lý do từ chối (tuỳ chọn)' : 'Lý do huỷ (tuỳ chọn)'}
                  value={declineReason}
                  onChange={(e) => setDeclineReason(e.target.value)}
                  className="w-full resize-none rounded-lg border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#2a7bd9]/30"
                  style={{ borderColor: '#d0dce8' }}
                />

                <div className="mt-4 flex gap-3">
                  <button
                    onClick={() => { setShowDeclineModal(false); setDeclineReason(''); }}
                    className="flex-1 rounded-lg border py-2.5 text-sm font-medium"
                    style={{ borderColor: '#DCEFFB', color: '#5a6b85' }}
                  >
                    Quay lại
                  </button>
                  <button
                    onClick={async () => {
                      if (isProvider) {
                        await decline.mutateAsync({ id: booking.id, reason: declineReason || undefined });
                      } else {
                        await cancelBookingAsync({ id: booking.id, reason: declineReason || undefined });
                      }
                      setShowDeclineModal(false);
                      setDeclineReason('');
                    }}
                    disabled={decline.isPending || cancelling}
                    className="flex-1 rounded-lg py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                    style={{ background: '#e84040' }}
                  >
                    {(decline.isPending || cancelling) ? 'Đang xử lý…'
                      : isProvider ? 'Xác nhận từ chối'
                      : 'Xác nhận huỷ'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Handover / return record confirmed by the assigned staff */}
      {booking.assignedStaff && (booking.checkedInAt || booking.checkedOutAt) && (() => {
        // Early staff returns stored `{ push: url }` instead of a list, so tolerate non-array values
        const rawReturn: unknown = contract?.checkOutPhotos;
        const returnPhotos = (Array.isArray(rawReturn) ? rawReturn : [rawReturn])
          .map((p) => (typeof p === 'string' ? p : (p as { url?: string; push?: string } | null)?.url ?? (p as { push?: string } | null)?.push))
          .filter((u): u is string => typeof u === 'string');
        const records = [
          { key: 'in', title: 'Biên bản bàn giao', at: booking.checkedInAt, note: booking.handoverCondition, photos: contract?.checkInPhotos ?? [] },
          { key: 'out', title: 'Biên bản nhận lại', at: booking.checkedOutAt, note: booking.returnCondition, photos: returnPhotos },
        ].filter((r) => r.at);
        return (
          <div className="rounded-2xl border bg-white overflow-hidden" style={{ borderColor: '#DCEFFB' }}>
            <div className="px-5 py-4" style={{ background: '#f6fbfe', borderBottom: '1px solid #DCEFFB' }}>
              <span className="text-sm font-semibold" style={{ color: '#0f1729' }}>Biên bản giao nhận do nhân viên xác nhận</span>
            </div>
            <div className="space-y-5 px-5 py-4">
              {records.map((r) => (
                <div key={r.key}>
                  <p className="text-xs font-bold uppercase tracking-wide" style={{ color: '#8694ad' }}>{r.title}</p>
                  <p className="mt-1 text-xs" style={{ color: '#15803d' }}>
                    ✓ {booking.assignedStaff?.name} xác nhận lúc {new Date(r.at as string).toLocaleString('vi-VN')}
                  </p>
                  {r.note && <p className="mt-2 whitespace-pre-line text-sm" style={{ color: '#5a6b85' }}>{r.note}</p>}
                  {r.photos.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {r.photos.map((url, i) => (
                        <a key={i} href={url} target="_blank" rel="noreferrer">
                          <img src={url} alt={`${r.title} ${i + 1}`} className="h-24 w-24 rounded-lg object-cover ring-1 ring-[#DCEFFB]" />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* Contract section — visible throughout rental */}
      {contract && (
        <div className="rounded-2xl border bg-white overflow-hidden" style={{ borderColor: '#DCEFFB' }}>
          <div className="flex items-center justify-between px-5 py-4" style={{ background: '#f6fbfe', borderBottom: '1px solid #DCEFFB' }}>
            <div className="flex items-center gap-2.5">
              <span className="text-base">📄</span>
              <span className="text-sm font-semibold" style={{ color: '#0f1729' }}>Hợp đồng thuê thiết bị</span>
              {(() => {
                const cfg = CONTRACT_STATUS_COLOR[contract.status as ContractStatus];
                return (
                  <span
                    className="rounded-full px-2.5 py-0.5 text-[10px] font-bold"
                    style={{ background: cfg.bg, color: cfg.text, border: `1px solid ${cfg.border}` }}
                  >
                    {CONTRACT_STATUS_LABEL[contract.status as ContractStatus]}
                  </span>
                );
              })()}
            </div>
            <div className="flex items-center gap-3">
              <ExportPdfButton
                contract={contract}
                travelerName={booking.traveler?.name}
                providerName={booking.listing?.provider?.providerProfile?.shopName || booking.listing?.provider?.name}
              />
              <Link
                href={`/bookings/${booking.id}/contract`}
                className="text-xs font-medium"
                style={{ color: '#2a7bd9' }}
              >
                Xem đầy đủ →
              </Link>
            </div>
          </div>
          <div className="px-5 py-4">
            <ContractViewer
              terms={contract.terms}
              penaltyRules={contract.penaltyRules ?? undefined}
              conditionNote={contract.productConditionNote}
              isHighValue={contract.isHighValue}
              content={contract.content}
              appendices={contract.appendices}
              travelerSignature={contract.travelerSignature}
              providerSignature={contract.providerSignature}
              collapsible
            />
            <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg px-3 py-2.5" style={{ background: '#f6fbfe' }}>
                <p className="font-bold uppercase tracking-wide mb-0.5" style={{ color: '#8694ad' }}>Khách thuê</p>
                {contract.travelerSignedAt
                  ? <p style={{ color: '#15803d' }}>✓ Đã ký {new Date(contract.travelerSignedAt).toLocaleString('vi-VN')}</p>
                  : <p style={{ color: '#f59e0b' }}>⏳ Chưa ký</p>}
              </div>
              <div className="rounded-lg px-3 py-2.5" style={{ background: '#f6fbfe' }}>
                <p className="font-bold uppercase tracking-wide mb-0.5" style={{ color: '#8694ad' }}>Người cho thuê</p>
                {contract.providerSignedAt
                  ? <p style={{ color: '#15803d' }}>✓ Đã ký {new Date(contract.providerSignedAt).toLocaleString('vi-VN')}</p>
                  : <p style={{ color: '#f59e0b' }}>⏳ Chưa ký</p>}
              </div>
            </div>
          </div>
        </div>
      )}

      {!isProvider && booking.status === 'COMPLETED' && (
        <div className="rounded-xl border px-4 py-3 text-sm" style={{ borderColor: '#DCEFFB', background: '#f6fbfe', color: '#5a6b85' }}>
          Thiết bị có vấn đề sau khi nhận lại? Báo cho nhân viên bàn giao hoặc{' '}
          <Link href="/support/new" className="font-semibold text-[#2a7bd9] hover:underline">gửi yêu cầu hỗ trợ</Link>
          {' '}để FlexTrip xử lý tranh chấp.
        </div>
      )}

      {!isProvider && booking.status === 'COMPLETED' && !currentReview && (
        <ReviewForm bookingId={booking.id} />
      )}

      {!isProvider && currentReview && (
        <SubmittedReview review={currentReview}>
          <ReviewActions review={currentReview} />
        </SubmittedReview>
      )}

      {/* Modify requests history */}
      {!!modifyRequests?.length && (
        <ModifyRequestsSection
          requests={modifyRequests}
          isProvider={isProvider}
          bookingId={booking.id}
          acceptModify={acceptModify}
          onReject={(requestId) => { setRejectTarget(requestId); setRejectReason(''); }}
        />
      )}
    </div>
  );
}

const MODIFY_STATUS_CONFIG: Record<ModifyRequestStatus, { label: string; bg: string; text: string; border: string }> = {
  PENDING:  { label: 'Chờ xử lý', bg: '#fefce8', text: '#a16207', border: '#fef08a' },
  ACCEPTED: { label: 'Đã chấp nhận', bg: '#f0fdf4', text: '#15803d', border: '#bbf7d0' },
  REJECTED: { label: 'Đã từ chối', bg: '#fef2f2', text: '#dc2626', border: '#fca5a5' },
};

function ModifyRequestsSection({
  requests,
  isProvider,
  bookingId: _bookingId,
  acceptModify,
  onReject,
}: {
  requests: import('@/types/booking').ModifyRequest[];
  isProvider: boolean;
  bookingId: string;
  acceptModify: ReturnType<typeof useAcceptModifyRequest>;
  onReject: (requestId: string) => void;
}) {
  return (
    <div className="rounded-2xl border bg-white p-5" style={{ borderColor: '#DCEFFB' }}>
      <h2 className="mb-4 text-sm font-semibold" style={{ color: '#0f1729' }}>
        Yêu cầu thay đổi ({requests.length})
      </h2>
      <div className="space-y-3">
        {requests.map((req) => {
          const cfg = MODIFY_STATUS_CONFIG[req.status];
          const newStart = new Date(req.newStartDate);
          const newEnd = new Date(req.newEndDate);
          const newDays = rentalDays(newStart, newEnd);
          const isAccepting = acceptModify.isPending && (acceptModify.variables as { requestId: string })?.requestId === req.id;

          return (
            <div
              key={req.id}
              className="rounded-xl border p-4"
              style={{ borderColor: req.status === 'PENDING' ? '#fef08a' : '#e2e8f3' }}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className="rounded-full px-2.5 py-0.5 text-xs font-semibold"
                    style={{ background: cfg.bg, color: cfg.text, border: `1px solid ${cfg.border}` }}
                  >
                    {cfg.label}
                  </span>
                  <span className="text-xs" style={{ color: '#8694ad' }}>
                    {new Date(req.createdAt).toLocaleDateString('vi-VN')}
                  </span>
                </div>
                {!isProvider && (
                  <span className="text-xs" style={{ color: '#8694ad' }}>
                    {req.requestedBy.name}
                  </span>
                )}
              </div>

              <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-xs font-medium mb-0.5" style={{ color: '#8694ad' }}>Ngày nhận mới</p>
                  <p className="font-medium" style={{ color: '#0f1729' }}>
                    {newStart.toLocaleDateString('vi-VN', { day: 'numeric', month: 'numeric', year: 'numeric' })}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium mb-0.5" style={{ color: '#8694ad' }}>Ngày trả mới</p>
                  <p className="font-medium" style={{ color: '#0f1729' }}>
                    {newEnd.toLocaleDateString('vi-VN', { day: 'numeric', month: 'numeric', year: 'numeric' })}
                  </p>
                </div>
              </div>

              <p className="mt-1.5 text-xs" style={{ color: '#5a6b85' }}>
                {newDays} ngày
                {req.newQuantity != null && ` · × ${req.newQuantity} thiết bị`}
              </p>

              {req.reason && (
                <p className="mt-1.5 text-xs italic" style={{ color: '#8694ad' }}>
                  &ldquo;{req.reason}&rdquo;
                </p>
              )}

              {/* Provider actions for PENDING */}
              {isProvider && req.status === 'PENDING' && (
                <div className="mt-3 flex gap-2">
                  <button
                    onClick={() => onReject(req.id)}
                    className="rounded-lg border px-3 py-1.5 text-xs font-semibold transition hover:bg-red-50"
                    style={{ borderColor: '#fca5a5', color: '#dc2626' }}
                  >
                    Từ chối
                  </button>
                  <button
                    onClick={() => acceptModify.mutate({ requestId: req.id })}
                    disabled={isAccepting}
                    className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
                    style={{ background: '#2a7bd9' }}
                  >
                    {isAccepting ? 'Đang xử lý…' : '✓ Chấp nhận'}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function BookingDetailPage() {
  return (
    <div className="min-h-screen" style={{ background: '#f6fbfe' }}>
      <div className="mx-auto max-w-5xl px-4 pb-8 pt-24 sm:pt-28 sm:px-6">
        {/* Breadcrumb */}
        <nav className="mb-6 flex items-center gap-2 text-sm" style={{ color: '#8694ad' }}>
          <Link href="/bookings" className="hover:underline" style={{ color: '#2a7bd9' }}>Đặt thuê của tôi</Link>
          <span>/</span>
          <span style={{ color: '#0f1729' }}>Chi tiết đơn</span>
        </nav>
        <Suspense fallback={<div className="h-64 animate-pulse rounded-2xl bg-[#e2e8f3]" />}>
          <BookingDetailContent />
        </Suspense>
      </div>
    </div>
  );
}
