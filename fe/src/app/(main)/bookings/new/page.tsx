'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useListing, useDepositEstimate } from '@/hooks/useListings';
import { useCreateBooking } from '@/hooks/useBookings';
import { useContractPreview, useTravelerSignContract } from '@/hooks/useContracts';
import { CATEGORY_LABELS } from '@/types/listing';
import { ContractViewer } from '@/components/contracts/ContractViewer';
import { SignatureCheckbox } from '@/components/contracts/SignatureCheckbox';
import { SignaturePad } from '@/components/contracts/SignaturePad';
import { CartItemVoucher, type AppliedVoucher } from '@/components/voucher/cart-item-voucher';
import { DEPOSIT_RATE } from '@/lib/deposit';
import { rentalDays as calcRentalDays } from '@/lib/rental-days';

function BookingCheckoutForm() {
  const router = useRouter();
  const sp = useSearchParams();

  const listingId = sp.get('listingId') ?? '';
  const from = sp.get('from') ?? '';
  const to = sp.get('to') ?? '';
  const qty = parseInt(sp.get('qty') ?? '1', 10);
  const delivery = (sp.get('delivery') ?? 'PICKUP') as 'PICKUP' | 'DELIVERY';
  const address = sp.get('address') ?? '';

  const { data: listing, isLoading } = useListing(listingId);
  const createBooking = useCreateBooking();
  const travelerSign = useTravelerSignContract();

  const [voucher, setVoucher] = useState<AppliedVoucher | null>(null);
  const [checkoutStep, setCheckoutStep] = useState<1 | 2>(1); // 1=info, 2=contract
  const [contractAgreed, setContractAgreed] = useState(false);
  const [signature, setSignature] = useState<string | null>(null);
  const [step, setStep] = useState<'form' | 'processing' | 'done'>('form');
  const [bookingId, setBookingId] = useState<string | null>(null);
  const [holdExpiry, setHoldExpiry] = useState<Date | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [fatalError, setFatalError] = useState<string | null>(null);

  // Preview contract — cần bookingId tạm (dùng listingId làm key preview trước khi có bookingId)
  // Preview được fetch sau khi tạo booking (bookingId có)
  const { data: contractPreview } = useContractPreview(bookingId ?? '', !!bookingId);

  const price = listing ? (typeof listing.price === 'number' ? listing.price : Number(listing.price)) : 0;
  const { data: depositEstimate } = useDepositEstimate(listingId, qty);
  const securityDeposit = depositEstimate?.securityDeposit ?? 0;
  const cur = !listing?.currency || listing.currency === 'VND' ? '₫' : ` ${listing.currency}`;
  const providerName = listing?.provider?.providerProfile?.shopName ?? listing?.provider?.name;
  const depositRate = DEPOSIT_RATE;
  const rentalDays = from && to
    ? calcRentalDays(from, to)
    : 0;
  const subtotal = price * qty * rentalDays;
  const deposit = subtotal * depositRate;

  // Countdown for hold expiry
  useEffect(() => {
    if (!holdExpiry) return;
    const tick = setInterval(() => {
      const s = Math.max(0, Math.round((holdExpiry.getTime() - Date.now()) / 1000));
      setSecondsLeft(s);
      if (s === 0) clearInterval(tick);
    }, 1000);
    return () => clearInterval(tick);
  }, [holdExpiry]);

  async function handleCreateBooking() {
    if (!listingId || !from || !to) return;
    setFatalError(null);
    try {
      const booking = await createBooking.mutateAsync({
        listingId,
        startDate: from,
        endDate: to,
        quantity: qty,
        deliveryMethod: delivery,
        deliveryAddress: delivery === 'DELIVERY' ? address : undefined,
        voucherCode: voucher?.code,
      });
      setBookingId(booking.id);
      if (booking.holdExpiresAt) setHoldExpiry(new Date(booking.holdExpiresAt));
      setCheckoutStep(2); // chuyển sang bước xem hợp đồng
    } catch (err) {
      setFatalError((err as Error).message ?? 'Đã xảy ra lỗi. Vui lòng thử lại.');
    }
  }

  // Hợp đồng v2 (có content) bắt buộc chữ ký tay; hợp đồng cũ chỉ cần tick đồng ý.
  const isV2 = !!contractPreview?.content;
  const canSign = contractAgreed && (!isV2 || !!signature);

  async function handleSignAndProceed() {
    if (!bookingId || !canSign) return;
    setStep('processing');
    setFatalError(null);
    try {
      await travelerSign.mutateAsync({ bookingId, signatureImage: isV2 ? (signature ?? undefined) : undefined });
      // Redirect to booking detail — payment is done there via VNPay
      router.push(`/bookings/${bookingId}?pay=1`);
    } catch (err) {
      setFatalError((err as Error).message ?? 'Đã xảy ra lỗi. Vui lòng thử lại.');
      setStep('form');
    }
  }

  if (!listingId || !from || !to) {
    return (
      <div className="flex flex-col items-center justify-center py-20 min-h-screen" style={{ background: '#f6fbfe' }}>
        <span className="mb-4 text-5xl">🗓️</span>
        <p className="text-sm mb-4" style={{ color: '#8694ad' }}>Thông tin đặt thuê không hợp lệ.</p>
        <Link href="/search" className="rounded-full px-5 py-2.5 text-sm font-semibold text-white" style={{ background: '#2a7bd9' }}>
          Tìm sản phẩm
        </Link>
      </div>
    );
  }


  return (
    <div className="min-h-screen" style={{ background: '#f6fbfe' }}>
      <div className="mx-auto max-w-4xl px-4 pb-8 pt-24 sm:pt-28 sm:px-6">
        {/* Breadcrumb */}
        <nav className="mb-6 flex items-center gap-2 text-sm" style={{ color: '#8694ad' }}>
          <Link href="/search" className="hover:underline" style={{ color: '#2a7bd9' }}>Tìm kiếm</Link>
          <span>/</span>
          {listing && (
            <Link href={`/listings/${listing.id}`} className="hover:underline" style={{ color: '#2a7bd9' }}>
              {listing.title}
            </Link>
          )}
          <span>/</span>
          <span style={{ color: '#0f1729' }}>Đặt thuê</span>
        </nav>

        <h1 className="mb-8 text-2xl font-bold" style={{ color: '#0f1729' }}>Xác nhận đặt thuê</h1>

        <div className="grid gap-8 lg:grid-cols-3">
          {/* Left: details */}
          {/* Step indicator */}
          <div className="lg:col-span-3 mb-2">
            <div className="flex items-center gap-3 text-sm">
              <div className="flex items-center gap-2">
                <div
                  className="flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold"
                  style={{ background: checkoutStep >= 1 ? '#2a7bd9' : '#e2e8f3', color: checkoutStep >= 1 ? '#fff' : '#8694ad' }}
                >1</div>
                <span style={{ color: checkoutStep === 1 ? '#0f1729' : '#8694ad', fontWeight: checkoutStep === 1 ? 600 : 400 }}>Thông tin</span>
              </div>
              <div className="h-px flex-1" style={{ background: '#DCEFFB' }} />
              <div className="flex items-center gap-2">
                <div
                  className="flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold"
                  style={{ background: checkoutStep >= 2 ? '#2a7bd9' : '#e2e8f3', color: checkoutStep >= 2 ? '#fff' : '#8694ad' }}
                >2</div>
                <span style={{ color: checkoutStep === 2 ? '#0f1729' : '#8694ad', fontWeight: checkoutStep === 2 ? 600 : 400 }}>Ký hợp đồng</span>
              </div>
              <div className="h-px flex-1" style={{ background: '#DCEFFB' }} />
              <div className="flex items-center gap-2">
                <div className="flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold" style={{ background: '#e2e8f3', color: '#8694ad' }}>3</div>
                <span style={{ color: '#8694ad' }}>Thanh toán</span>
              </div>
            </div>
          </div>

        <div className="lg:col-span-2 space-y-5">
            {/* Step 1: trip info */}
            {checkoutStep === 1 && (
              <><div className="rounded-2xl border bg-white p-6" style={{ borderColor: '#DCEFFB' }}>
                <h2 className="mb-4 text-base font-semibold" style={{ color: '#0f1729' }}>Thông tin chuyến thuê</h2>
                <div className="grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <p className="text-xs font-medium mb-1" style={{ color: '#8694ad' }}>Ngày bắt đầu</p>
                    <p className="font-semibold" style={{ color: '#0f1729' }}>
                      {new Date(from).toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' })}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-medium mb-1" style={{ color: '#8694ad' }}>Ngày kết thúc</p>
                    <p className="font-semibold" style={{ color: '#0f1729' }}>
                      {new Date(to).toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' })}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-medium mb-1" style={{ color: '#8694ad' }}>Số lượng</p>
                    <p className="font-semibold" style={{ color: '#0f1729' }}>{qty} thiết bị</p>
                  </div>
                  <div>
                    <p className="text-xs font-medium mb-1" style={{ color: '#8694ad' }}>Nhận hàng</p>
                    <p className="font-semibold" style={{ color: '#0f1729' }}>
                      {delivery === 'PICKUP' ? '🏪 Lấy tại nơi' : '🚚 Giao hàng'}
                    </p>
                  </div>
                  {delivery === 'PICKUP' && listing?.location && (
                    <div>
                      <p className="text-xs font-medium mb-1" style={{ color: '#8694ad' }}>Khu vực nhận</p>
                      <p className="font-semibold" style={{ color: '#0f1729' }}>{listing.location}</p>
                    </div>
                  )}
                  {providerName && (
                    <div>
                      <p className="text-xs font-medium mb-1" style={{ color: '#8694ad' }}>Chủ thiết bị</p>
                      <p className="font-semibold" style={{ color: '#0f1729' }}>{providerName}</p>
                    </div>
                  )}
                  {delivery === 'DELIVERY' && address && (
                    <div className="col-span-2">
                      <p className="text-xs font-medium mb-1" style={{ color: '#8694ad' }}>Địa chỉ giao</p>
                      <p className="font-semibold" style={{ color: '#0f1729' }}>{address}</p>
                    </div>
                  )}
                </div>
                <p className="mt-4 border-t pt-3 text-xs" style={{ borderColor: '#DCEFFB', color: '#5a6b85' }}>
                  {delivery === 'PICKUP'
                    ? 'Địa điểm nhận cụ thể do chủ thiết bị hẹn với bạn sau khi duyệt đơn.'
                    : 'Chủ thiết bị sẽ liên hệ xác nhận phí giao (nếu có).'}
                </p>
              </div>
              <div className="rounded-xl border p-4 text-sm" style={{ borderColor: '#DCEFFB', background: '#f6fbfe' }}>
                <p className="font-medium mb-1" style={{ color: '#0f1729' }}>Chính sách huỷ</p>
                <p style={{ color: '#5a6b85' }}>
                  Huỷ trước 3 ngày: hoàn tiền đã trả trước. Huỷ sau 3 ngày hoặc khi đang thuê: mất khoản trả trước. Cọc bảo đảm luôn được hoàn khi huỷ.
                </p>
              </div></>
            )}

            {/* Step 2: Contract review */}
            {checkoutStep === 2 && (
              <div className="space-y-4">
                <h2 className="text-base font-semibold" style={{ color: '#0f1729' }}>Hợp đồng thuê thiết bị</h2>
                {contractPreview ? (
                  <ContractViewer
                    terms={contractPreview.terms}
                    penaltyRules={contractPreview.penaltyRules}
                    conditionNote={contractPreview.productConditionNote}
                    isHighValue={contractPreview.isHighValue}
                    content={contractPreview.content}
                    collapsible={!contractPreview.content}
                  />
                ) : (
                  <div className="h-40 animate-pulse rounded-2xl bg-[#e2e8f3]" />
                )}
                <SignatureCheckbox
                  checked={contractAgreed}
                  onChange={setContractAgreed}
                />
                {isV2 && (
                  <div className="space-y-2 rounded-2xl border bg-white p-4" style={{ borderColor: '#DCEFFB' }}>
                    <p className="text-sm font-semibold" style={{ color: '#0f1729' }}>Ký tên (Bên B)</p>
                    <SignaturePad onChange={setSignature} disabled={step === 'processing'} />
                  </div>
                )}
              </div>
            )}

            {/* Error */}
            {fatalError && (
              <div className="rounded-lg border px-4 py-3 text-sm" style={{ borderColor: '#fca5a5', background: '#fef2f2', color: '#dc2626' }}>
                {fatalError}
              </div>
            )}
          </div>

          {/* Right: order summary */}
          <div>
            <div className="sticky top-24 space-y-4">
              {/* Listing card */}
              {isLoading ? (
                <div className="h-40 animate-pulse rounded-2xl bg-[#e2e8f3]" />
              ) : listing ? (
                <div className="overflow-hidden rounded-2xl border bg-white" style={{ borderColor: '#DCEFFB' }}>
                  <div className="h-32 overflow-hidden bg-[#f1f5fa]">
                    {listing.imageUrls?.[0] ? (
                      <img src={listing.imageUrls[0]} alt={listing.title} className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full items-center justify-center text-4xl">⛺</div>
                    )}
                  </div>
                  <div className="p-4">
                    <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: '#2a7bd9' }}>
                      {CATEGORY_LABELS[listing.category] ?? listing.category}
                    </span>
                    <p className="mt-1 text-sm font-semibold line-clamp-2" style={{ color: '#0f1729' }}>{listing.title}</p>
                    <p className="mt-1 text-xs" style={{ color: '#8694ad' }}>{listing.location}</p>
                  </div>
                </div>
              ) : null}

              {/* Price breakdown */}
              <div className="rounded-2xl border bg-white p-5" style={{ borderColor: '#DCEFFB' }}>
                <h3 className="mb-4 text-sm font-semibold" style={{ color: '#0f1729' }}>Chi tiết giá</h3>
                <div className="space-y-2.5 text-sm">
                  <div className="flex items-baseline justify-between gap-3">
                    <span style={{ color: '#5a6b85' }}>Giá/ngày</span>
                    <span className="shrink-0 whitespace-nowrap" style={{ color: '#0f1729' }}>{price.toLocaleString('vi-VN')}{cur}</span>
                  </div>
                  {checkoutStep === 2 && (
                    <>
                      <div className="flex items-baseline justify-between gap-3">
                        <span style={{ color: '#5a6b85' }}>Nhận</span>
                        <span className="shrink-0 whitespace-nowrap" style={{ color: '#0f1729' }}>{new Date(from).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })}</span>
                      </div>
                      <div className="flex items-baseline justify-between gap-3">
                        <span style={{ color: '#5a6b85' }}>Trả</span>
                        <span className="shrink-0 whitespace-nowrap" style={{ color: '#0f1729' }}>{new Date(to).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })}</span>
                      </div>
                      <div className="flex items-baseline justify-between gap-3">
                        <span style={{ color: '#5a6b85' }}>Nhận hàng</span>
                        <span className="shrink-0 whitespace-nowrap" style={{ color: '#0f1729' }}>{delivery === 'PICKUP' ? 'Lấy tại nơi' : 'Giao hàng'}</span>
                      </div>
                    </>
                  )}
                  <div className="flex items-baseline justify-between gap-3">
                    <span style={{ color: '#5a6b85' }}>Số ngày</span>
                    <span className="shrink-0 whitespace-nowrap" style={{ color: '#0f1729' }}>{rentalDays} ngày</span>
                  </div>
                  {qty > 1 && (
                    <div className="flex items-baseline justify-between gap-3">
                      <span style={{ color: '#5a6b85' }}>Số lượng</span>
                      <span className="shrink-0 whitespace-nowrap" style={{ color: '#0f1729' }}>× {qty}</span>
                    </div>
                  )}
                </div>

                {checkoutStep === 1 && (
                  <CartItemVoucher
                    item={{ listingId, startDate: from, endDate: to, quantity: qty }}
                    applied={voucher ?? undefined}
                    onChange={setVoucher}
                  />
                )}
                {voucher && (
                  <div className="mt-3 flex justify-between text-sm" style={{ color: '#15803d' }}>
                    <span>Giảm giá ({voucher.code})</span>
                    <span>-{voucher.discount.toLocaleString('vi-VN')}{cur}</span>
                  </div>
                )}

                <div className="mt-3 flex items-baseline justify-between gap-3 border-t pt-2.5 text-[15px] font-bold" style={{ borderColor: '#DCEFFB' }}>
                  <span className="shrink-0 whitespace-nowrap" style={{ color: '#0f1729' }}>Tổng tiền thuê</span>
                  <span className="shrink-0 whitespace-nowrap" style={{ color: '#0f1729' }}>{(subtotal - (voucher?.discount ?? 0)).toLocaleString('vi-VN')}{cur}</span>
                </div>

                {depositRate > 0 && (
                  <div className="mt-3 border-t pt-3" style={{ borderColor: '#DCEFFB' }}>
                    <div className="flex items-baseline justify-between gap-3 py-1 text-sm">
                      <span style={{ color: '#1e5aa8' }}>Trả trước ({(depositRate * 100).toFixed(0)}% tiền thuê)</span>
                      <span className="shrink-0 whitespace-nowrap font-semibold" style={{ color: '#2a7bd9' }}>{deposit.toLocaleString('vi-VN')}{cur}</span>
                    </div>
                    <div className="flex items-baseline justify-between gap-3 py-1 text-sm">
                      <span style={{ color: '#5a6b85' }}>Trả sau</span>
                      <span className="shrink-0 whitespace-nowrap" style={{ color: '#0f1729' }}>{Math.max(subtotal - deposit - (voucher?.discount ?? 0), 0).toLocaleString('vi-VN')}{cur}</span>
                    </div>
                    {securityDeposit > 0 && (
                      <div className="flex items-baseline justify-between gap-3 py-1 text-sm">
                        <span style={{ color: '#5a6b85' }}>Cọc bảo đảm (trả sau)</span>
                        <span className="shrink-0 whitespace-nowrap" style={{ color: '#0f1729' }}>{securityDeposit.toLocaleString('vi-VN')}{cur}</span>
                      </div>
                    )}
                    <p className="mt-2 text-[11px] leading-relaxed" style={{ color: '#8694ad' }}>
                      Phần trả sau và cọc bảo đảm thanh toán khi chủ thiết bị duyệt đơn, trong vòng 24 giờ.
                      Cọc bảo đảm được hoàn vào ví sau 48 giờ kể từ khi trả đồ nếu không có khiếu nại.
                    </p>
                  </div>
                )}

                {checkoutStep === 1 ? (
                  <button
                    onClick={handleCreateBooking}
                    disabled={createBooking.isPending || !listing}
                    className="mt-5 w-full rounded-xl py-3.5 text-sm font-semibold text-white transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                    style={{ background: '#2a7bd9', boxShadow: '0 8px 24px -6px rgba(42,123,217,0.4)' }}
                  >
                    {createBooking.isPending ? (
                      <span className="flex items-center justify-center gap-2">
                        <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                        </svg>
                        Đang xử lý…
                      </span>
                    ) : 'Tiếp tục xem hợp đồng →'}
                  </button>
                ) : (
                  <button
                    onClick={handleSignAndProceed}
                    disabled={step === 'processing' || !canSign}
                    className="mt-5 w-full rounded-xl py-3.5 text-sm font-semibold text-white transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                    style={{ background: canSign ? '#2a7bd9' : '#94a3b8', boxShadow: canSign ? '0 8px 24px -6px rgba(42,123,217,0.4)' : 'none' }}
                  >
                    {step === 'processing' ? (
                      <span className="flex items-center justify-center gap-2">
                        <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                        </svg>
                        Đang xử lý…
                      </span>
                    ) : 'Ký hợp đồng và thanh toán'}
                  </button>
                )}

                <p className="mt-2 text-center text-xs" style={{ color: '#8694ad' }}>
                  {checkoutStep === 1
                    ? 'Giữ chỗ 15 phút sau khi đặt. Thanh toán ở bước tiếp theo.'
                    : 'Ký điện tử có giá trị pháp lý. Bạn sẽ chọn cổng thanh toán ở trang tiếp theo.'}
                </p>
                {checkoutStep === 2 && !canSign && (
                  <p className="mt-1.5 text-center text-xs" style={{ color: '#5a6b85' }}>
                    Để tiếp tục: {[!contractAgreed && 'tick đồng ý điều khoản', isV2 && !signature && 'ký tên ở phần Ký tên (Bên B)'].filter(Boolean).join(' và ')}.
                  </p>
                )}
              </div>

              {/* Hold countdown (shown after booking created) */}
              {holdExpiry && secondsLeft > 0 && (
                <div
                  className="rounded-xl border p-4 text-center"
                  style={{ borderColor: '#fed7aa', background: '#fff7ed' }}
                >
                  <p className="text-xs font-medium mb-1" style={{ color: '#c2410c' }}>Thời gian giữ chỗ còn</p>
                  <p className="text-2xl font-bold tabular-nums" style={{ color: '#c2410c' }}>
                    {String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:{String(secondsLeft % 60).padStart(2, '0')}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function BookingNewPage() {
  return (
    <Suspense>
      <BookingCheckoutForm />
    </Suspense>
  );
}
