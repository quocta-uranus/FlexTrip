'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ConfirmDialog } from '@/components/admin/confirm-dialog';
import { useAdminToast } from '@/components/admin/use-admin-toast';
import { Skeleton } from '@/components/ui/skeleton';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import {
  useDisputeDetail,
  useResolveDispute,
  useSetDisputeExcess,
  useSetDisputePriority,
  useSetDisputeStatus,
} from '@/hooks/admin/use-admin-disputes';
import { resolveDisputeSchema, type ResolveDisputeInput } from '@/lib/validators/admin.schema';
import { formatDate, formatDateTime, formatVnd } from '@/lib/format';
import type { DisputePriority } from '@/types/admin';
import { ContractDocument } from '@/components/contracts/ContractDocument';
import { bookingCode, disputeCode, paymentCode } from '@/lib/booking-code';
import { ExportPdfButton } from '@/components/contracts/ExportPdfButton';
import { useDisputeAssist } from '@/hooks/usePaymentAi';
import {
  BOOKING_STATUS_LABELS,
  CONTRACT_STATUS_LABELS,
  DISPUTE_ACTION_LABELS,
  DISPUTE_FIELD_LABELS,
  DISPUTE_PRIORITY_LABELS,
  DISPUTE_STATUS_LABELS,
  DISPUTE_TYPE_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  describeDisputeValue,
} from '@/lib/dispute-labels';


const statusBadge: Record<string, string> = {
  OPEN: 'bg-red-50 text-red-700',
  UNDER_REVIEW: 'bg-amber-50 text-amber-700',
  PENDING_INFO: 'bg-slate-100 text-slate-700',
  ESCALATED: 'bg-violet-50 text-violet-700',
  RESOLVED: 'bg-green-50 text-green-700',
  REJECTED: 'bg-slate-100 text-slate-600',
};

const priorityBadge: Record<string, string> = {
  CRITICAL: 'bg-red-100 text-red-700',
  HIGH: 'bg-orange-100 text-orange-700',
  MEDIUM: 'bg-amber-100 text-amber-700',
  LOW: 'bg-green-100 text-green-700',
};

function photoUrls(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : [raw];
  return list
    .map((p) => (typeof p === 'string' ? p : (p as { url?: string; push?: string } | null)?.url ?? (p as { push?: string } | null)?.push))
    .filter((u): u is string => typeof u === 'string');
}

// Hidden for now, kept so they can be re-enabled.
const SHOW_AI_ASSIST = false as boolean;
const SHOW_STATUS_ACTIONS = false as boolean;

export default function DisputeDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data, isLoading, error } = useDisputeDetail(id);
  const { data: aiAssist, isLoading: aiLoading } = useDisputeAssist(id, !!id);
  const setStatus = useSetDisputeStatus();
  const setPriority = useSetDisputePriority();
  const setExcess = useSetDisputeExcess();
  const resolve = useResolveDispute();
  const toast = useAdminToast();
  const [escalateOpen, setEscalateOpen] = useState(false);
  const [pendingResolve, setPendingResolve] = useState<ResolveDisputeInput | null>(null);

  const maxRefund = data?.payment?.amount ?? null;
  const schema = useMemo(() => resolveDisputeSchema(maxRefund), [maxRefund]);
  const form = useForm<ResolveDisputeInput>({
    resolver: zodResolver(schema),
    defaultValues: { outcome: 'RESOLVED', resolution: '', refundAmount: undefined, penaltyAmount: undefined },
  });
  const outcome = form.watch('outcome');
  const closed = data?.status === 'RESOLVED' || data?.status === 'REJECTED';

  const changeStatus = (status: 'UNDER_REVIEW' | 'PENDING_INFO' | 'ESCALATED', note?: string) => {
    setStatus.mutate(
      { id, status, note },
      {
        onSuccess: () => {
          toast.success(`Đã chuyển sang "${DISPUTE_STATUS_LABELS[status]}"`);
          setEscalateOpen(false);
        },
        onError: toast.error,
      },
    );
  };

  if (isLoading) {
    return (
      <div className="space-y-4 p-8">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-8">
        <Link href="/admin/04-disputes-refunds" className="text-sm font-semibold text-blue-600">
          ← Quay lại danh sách
        </Link>
        <p className="mt-4 text-sm text-red-600">{error instanceof Error ? error.message : 'Không tìm thấy tranh chấp'}</p>
      </div>
    );
  }

  return (
    <div className="p-8">
      <Link href="/admin/04-disputes-refunds" className="mb-4 inline-block text-sm font-semibold text-blue-600 hover:underline">
        ← Quay lại danh sách
      </Link>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* Header */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900">Tranh chấp {disputeCode(data.id)}</h1>
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusBadge[data.status]}`}>{DISPUTE_STATUS_LABELS[data.status]}</span>
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${priorityBadge[data.priority]}`}>Ưu tiên: {DISPUTE_PRIORITY_LABELS[data.priority]}</span>
            </div>
            <p className="mt-1 text-sm text-slate-500">{DISPUTE_TYPE_LABELS[data.type]} · {formatDateTime(data.createdAt)}</p>
            <p className="mt-3 font-medium text-slate-900">{data.reason}</p>
            {data.description && <p className="mt-2 text-sm text-slate-600 whitespace-pre-wrap">{data.description}</p>}
            <div className="mt-4 grid gap-2 text-sm text-slate-600 sm:grid-cols-2">
              <div>Người mở: <span className="font-semibold text-slate-900">{data.openedBy.name}</span></div>
              <div>Người xử lý: <span className="font-semibold text-slate-900">{data.handledBy?.name ?? 'Chưa ai nhận'}</span></div>
              <div>Traveler: <span className="font-semibold text-slate-900">{data.traveler.name}</span></div>
              <div>Provider: <span className="font-semibold text-slate-900">{data.provider.shopName ?? data.provider.name}</span></div>
            </div>
          </div>

          {data.scenario && (
            <div className="rounded-2xl border border-slate-200 bg-white p-6">
              <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-slate-500">Hồ sơ tranh chấp</h2>
              <div className="grid gap-2 text-sm text-slate-600 sm:grid-cols-2">
                {data.suggestion && <div>Tình huống: <span className="font-semibold text-slate-900">{data.suggestion.label}</span></div>}
                <div>Hạn xử lý: <span className="font-semibold text-slate-900">{data.slaDueAt ? formatDateTime(data.slaDueAt) : '—'}</span></div>
                <div>Cọc đang giữ: <span className="font-semibold text-slate-900">{formatVnd(data.securityDeposit.held ?? 0)}</span></div>
                <div>Đã trừ: <span className="font-semibold text-slate-900">{formatVnd(data.securityDeposit.deducted ?? 0)}</span></div>
                {data.hasStaff && (
                  <div className="sm:col-span-2">
                    Quy trình của Staff:{' '}
                    <span className="font-semibold text-slate-900">
                      {data.staffProcedureOk === true
                        ? 'Đã kiểm đủ checklist và có ảnh cả hai lượt, thiệt hại không quy cho Staff'
                        : data.staffProcedureOk === false
                          ? 'Chưa đủ quy trình, Admin cân nhắc cảnh cáo (không tự động bồi thường)'
                          : 'Chưa hoàn tất giao nhận'}
                    </span>
                  </div>
                )}
              </div>
              {data.suggestion && (
                <div className="mt-3 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-900">
                  <p className="font-semibold">Gợi ý theo quy tắc (Admin vẫn là người quyết định)</p>
                  <p className="mt-1">{data.suggestion.rule}</p>
                  {data.suggestion.cap != null && (
                    <p className="mt-1">Mức bồi thường tối đa: <strong>{formatVnd(data.suggestion.cap)}</strong> <span className="text-blue-700">(số tiền lớn nhất có thể yêu cầu theo quy tắc, không vượt giá trị thiết bị)</span></p>
                  )}
                  {data.suggestion.compensation > 0 && <p className="mt-1">Bồi thường gợi ý: <strong>{formatVnd(data.suggestion.compensation)}</strong></p>}
                  {data.suggestion.refundAmount > 0 && <p className="mt-1">Hoàn cho traveler gợi ý: <strong>{formatVnd(data.suggestion.refundAmount)}</strong></p>}
                  {data.suggestion.providerViolation && <p className="mt-1 font-semibold">Ghi nhận vi phạm của provider.</p>}
                  <p className="mt-1 text-blue-700">Bằng chứng cần có: {data.suggestion.evidence}</p>
                </div>
              )}
              <div className="mt-4 space-y-3">
                {data.submissions.map((x) => (
                  <div key={x.id} className="rounded-lg border border-slate-200 p-3">
                    <p className="text-xs font-semibold text-slate-500">
                      {{ TRAVELER: 'Traveler', PROVIDER: 'Provider', STAFF: 'Staff' }[x.side]} · {x.authorName} · {formatDateTime(x.createdAt)}
                      {x.agrees && <span className="ml-2 rounded bg-green-50 px-1.5 py-0.5 text-green-700">Đồng ý</span>}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{x.statement}</p>
                    {x.amount != null && <p className="mt-1 text-xs text-slate-500">Số tiền: {formatVnd(x.amount)}</p>}
                    {x.photoUrls.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {x.photoUrls.map((u) => (
                          <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt="" className="h-20 w-20 rounded-lg border object-cover" /></a>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <div className="mt-4">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  In hồ sơ tranh chấp (lưu PDF)
                </button>
              </div>
            </div>
          )}

          {/* Booking */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-slate-500">Đơn thuê</h2>
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div><dt className="text-slate-500">Mã đơn</dt><dd className="font-mono font-medium">{bookingCode(data.booking.id)}</dd></div>
              <div><dt className="text-slate-500">Trạng thái</dt><dd className="font-medium">{BOOKING_STATUS_LABELS[data.booking.status] ?? data.booking.status}</dd></div>
              <div className="sm:col-span-2">
                <dt className="text-slate-500">Sản phẩm</dt>
                <dd className="font-medium">{data.booking.listing.title} · {data.booking.listing.location}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Thời gian thuê</dt>
                <dd className="font-medium">{formatDate(data.booking.startDate)} – {formatDate(data.booking.endDate)}</dd>
              </div>
              <div><dt className="text-slate-500">Tổng tiền</dt><dd className="font-medium">{formatVnd(data.booking.totalPrice)}</dd></div>
            </dl>
          </div>

          {/* Payment */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-slate-500">Thanh toán</h2>
            {data.payment ? (
              <dl className="grid gap-2 text-sm sm:grid-cols-2">
                <div><dt className="text-slate-500">Số tiền đã trả</dt><dd className="font-medium">{formatVnd(data.payment.amount)}</dd></div>
                <div><dt className="text-slate-500">Phí nền tảng</dt><dd className="font-medium">{formatVnd(data.payment.platformFee)}</dd></div>
                <div><dt className="text-slate-500">Đã hoàn</dt><dd className="font-medium">{formatVnd(data.payment.refundedAmount ?? 0)}</dd></div>
                <div><dt className="text-slate-500">Trạng thái</dt><dd className="font-medium">{PAYMENT_STATUS_LABELS[data.payment.status] ?? data.payment.status}</dd></div>
                <div><dt className="text-slate-500">Phương thức</dt><dd className="font-medium">{PAYMENT_METHOD_LABELS[data.payment.method] ?? data.payment.method}</dd></div>
                <div className="sm:col-span-2"><dt className="text-slate-500">Mã giao dịch</dt><dd className="font-medium">{paymentCode(data.payment.id)}{data.payment.transactionId ? <span className="ml-2 text-xs font-normal text-slate-500">Mã cổng thanh toán: {data.payment.transactionId}</span> : null}</dd></div>
              </dl>
            ) : (
              <p className="text-sm text-slate-500">Chưa có thanh toán</p>
            )}
          </div>

          {/* Contract */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">Hợp đồng</h2>
              {data.contract && (
                <ExportPdfButton
                  contract={{ ...data.contract, bookingId: data.booking.id }}
                  travelerName={data.booking.travelerName}
                  providerName={data.booking.providerName}
                />
              )}
            </div>
            {data.contract ? (
              <div className="space-y-3">
                <p className="text-sm">Trạng thái: <span className="font-medium">{CONTRACT_STATUS_LABELS[data.contract.status] ?? data.contract.status}</span></p>
                {data.contract.content && (
                  <details className="rounded-lg border border-slate-200">
                    <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-blue-700">
                      Xem toàn văn hợp đồng{data.contract.contractNo ? ` số ${data.contract.contractNo}` : ''}
                    </summary>
                    <div className="max-h-[70vh] overflow-auto border-t border-slate-200 p-3">
                      <ContractDocument
                        doc={data.contract.content}
                        appendices={data.contract.appendices}
                        travelerSignature={data.contract.travelerSignature}
                        providerSignature={data.contract.providerSignature}
                      />
                    </div>
                  </details>
                )}
                <p className="text-sm">
                  Traveler ký: <span className="font-medium">{data.contract.travelerSignedAt ? formatDateTime(data.contract.travelerSignedAt) : 'Chưa ký'}</span>
                </p>
                <p className="text-sm">
                  Provider ký: <span className="font-medium">{data.contract.providerSignedAt ? formatDateTime(data.contract.providerSignedAt) : 'Chưa ký'}</span>
                </p>
                {[
                  { label: 'Ảnh bàn giao', urls: data.contract.checkInPhotos },
                  { label: 'Ảnh nhận lại', urls: photoUrls(data.contract.checkOutPhotos) },
                ].map(({ label, urls }) => urls.length > 0 && (
                  <div key={label}>
                    <p className="mb-2 text-xs font-semibold text-slate-500">{label} ({urls.length})</p>
                    <div className="grid gap-3 sm:grid-cols-3">
                      {urls.map((url, i) => (
                        <a key={i} href={url} target="_blank" rel="noopener noreferrer">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={url} alt={`${label} ${i + 1}`} className="h-32 w-full rounded-lg object-cover" />
                        </a>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-500">Chưa có hợp đồng</p>
            )}
          </div>

          {/* History */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-slate-500">Lịch sử xử lý</h2>
            {data.history.length === 0 && <p className="text-sm text-slate-500">Chưa có thao tác nào</p>}
            <ol className="space-y-4 border-l-2 border-slate-100 pl-4">
              {data.history.map((h) => (
                <li key={h.id} className="relative">
                  <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-blue-500" />
                  <div className="text-xs text-slate-400">{formatDateTime(h.createdAt)} · {h.actor?.name ?? 'Hệ thống'}</div>
                  <div className="text-sm font-semibold text-slate-900">{DISPUTE_ACTION_LABELS[h.action] ?? h.action}</div>
                  {h.after != null && typeof h.after === 'object' ? (
                    <div className="mt-1 space-y-0.5 text-xs text-slate-500">
                      {Object.entries(h.after as Record<string, unknown>).filter(([k]) => k !== 'mediationId' && k !== 'bookingId').map(([k, v]) => (
                        <div key={k}>{`${DISPUTE_FIELD_LABELS[k] ?? k}: ${describeDisputeValue(k, v)}`}</div>
                      ))}
                    </div>
                  ) : null}
                </li>
              ))}
            </ol>
          </div>
        </div>

        {/* Right column */}
        <div className="space-y-6">
          {/* AI Dispute Assist */}
          {SHOW_AI_ASSIST && (
          <div className="rounded-2xl border border-blue-100 bg-blue-50/60 p-5">
            <div className="mb-3 flex items-center gap-2">
              <span className="text-base">🤖</span>
              <h2 className="text-sm font-bold uppercase tracking-wider text-blue-800">AI phân tích</h2>
            </div>
            {aiLoading ? (
              <div className="space-y-2">
                <div className="h-4 w-3/4 animate-pulse rounded bg-blue-100" />
                <div className="h-4 w-full animate-pulse rounded bg-blue-100" />
              </div>
            ) : aiAssist ? (
              <div className="space-y-3 text-sm">
                <div className="flex items-center gap-2">
                  <span
                    className="rounded-full px-2.5 py-1 text-xs font-bold uppercase tracking-wide"
                    style={
                      aiAssist.recommendation === 'full_refund'    ? { background: '#fee2e2', color: '#b91c1c' } :
                      aiAssist.recommendation === 'partial_refund' ? { background: '#fef3c7', color: '#92400e' } :
                      aiAssist.recommendation === 'no_refund'      ? { background: '#dcfce7', color: '#15803d' } :
                                                                     { background: '#ede9fe', color: '#6d28d9' }
                    }
                  >
                    {aiAssist.recommendation === 'full_refund'    && 'Hoàn toàn bộ'}
                    {aiAssist.recommendation === 'partial_refund' && `Hoàn ${aiAssist.suggestedRefundPct}%`}
                    {aiAssist.recommendation === 'no_refund'      && 'Không hoàn'}
                    {aiAssist.recommendation === 'provider_wins'  && 'Provider thắng'}
                  </span>
                  <span className="text-xs text-slate-400">
                    Độ tin cậy: {Math.round(aiAssist.confidence * 100)}%
                  </span>
                </div>
                <p className="text-slate-600 leading-relaxed">{aiAssist.reasoning}</p>
                {aiAssist.keyEvidence.length > 0 && (
                  <div>
                    <p className="mb-1 text-xs font-semibold text-slate-500">Bằng chứng chính:</p>
                    <ul className="space-y-1">
                      {aiAssist.keyEvidence.map((e, i) => (
                        <li key={i} className="flex items-start gap-1.5 text-xs text-slate-600">
                          <span className="mt-0.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-400" />
                          {e}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-400">Không thể tải phân tích AI.</p>
            )}
          </div>
          )}

          {closed ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6">
              <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-slate-500">Kết quả</h2>
              <p className="text-sm font-semibold text-slate-900">{DISPUTE_STATUS_LABELS[data.status]}</p>
              <p className="mt-2 text-sm text-slate-600 whitespace-pre-wrap">{data.resolution}</p>
              {data.refundAmount != null && (
                <p className="mt-2 text-sm">Hoàn cho traveler: <span className="font-semibold text-green-600">{formatVnd(data.refundAmount)}</span></p>
              )}
              {!!data.deductedFromDeposit && (
                <p className="mt-1 text-sm">Trừ từ cọc, trả provider: <span className="font-semibold text-red-600">{formatVnd(data.deductedFromDeposit)}</span></p>
              )}
              {!!data.excessAmount && (
                <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  <p>
                    Vượt cọc (công nợ của traveler): <strong>{formatVnd(data.excessAmount)}</strong> ·{' '}
                    {{ OUTSTANDING: 'Chưa thanh toán', PAID: 'Đã thanh toán', WAIVED: 'Đã miễn', NONE: '' }[data.excessStatus]}
                  </p>
                  <p className="mt-1 text-xs">Traveler trả phần này bằng nút “Trả tiền đền bù” (trừ ví, chuyển thẳng cho Provider). Nếu không trả, Provider có thể dùng hồ sơ tranh chấp để tự khởi kiện theo hợp đồng. Traveler bị chặn đặt đơn mới cho tới khi xử lý.</p>
                  {data.excessStatus === 'OUTSTANDING' && (
                    <div className="mt-2 flex gap-2">
                      {(['PAID', 'WAIVED'] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          disabled={setExcess.isPending}
                          onClick={() => setExcess.mutate({ id, status: st }, { onSuccess: () => toast.success('Đã cập nhật công nợ'), onError: toast.error })}
                          className="rounded-lg border border-amber-300 bg-white px-3 py-1 text-xs font-semibold"
                        >
                          {st === 'PAID' ? 'Đã thanh toán' : 'Miễn'}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <p className="mt-2 text-xs text-slate-400">{formatDateTime(data.resolvedAt)}</p>
            </div>
          ) : (
            <>
              {SHOW_STATUS_ACTIONS && (
              <div className="rounded-2xl border border-slate-200 bg-white p-6">
                <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-slate-500">Xử lý</h2>
                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    disabled={data.status === 'UNDER_REVIEW' || setStatus.isPending}
                    onClick={() => changeStatus('UNDER_REVIEW')}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-50"
                  >
                    Đang xem xét
                  </button>
                  <button
                    type="button"
                    disabled={data.status === 'PENDING_INFO' || setStatus.isPending}
                    onClick={() => changeStatus('PENDING_INFO')}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-50"
                  >
                    Chờ bổ sung thông tin
                  </button>
                  <button
                    type="button"
                    disabled={data.status === 'ESCALATED' || setStatus.isPending}
                    onClick={() => setEscalateOpen(true)}
                    className="rounded-xl border border-violet-200 px-3 py-2 text-sm font-medium text-violet-700 hover:bg-violet-50 disabled:opacity-50"
                  >
                    Chuyển cấp trên
                  </button>
                </div>
                <div className="mt-4">
                  <Label htmlFor="priority">Độ ưu tiên</Label>
                  <select
                    id="priority"
                    value={data.priority}
                    disabled={setPriority.isPending}
                    onChange={(e) =>
                      setPriority.mutate(
                        { id, priority: e.target.value as DisputePriority },
                        { onSuccess: () => toast.success('Đã cập nhật độ ưu tiên'), onError: toast.error },
                      )
                    }
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none"
                  >
                    {(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as DisputePriority[]).map((p) => (
                      <option key={p} value={p}>{DISPUTE_PRIORITY_LABELS[p]}</option>
                    ))}
                  </select>
                </div>
              </div>
              )}

              <div className="rounded-2xl border border-slate-200 bg-white p-6">
                <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-slate-500">Kết luận</h2>
                <form
                  className="space-y-3"
                  onSubmit={form.handleSubmit((values) => setPendingResolve(values))}
                >
                  <div className="flex gap-4 text-sm">
                    <label className="flex items-center gap-2">
                      <input type="radio" value="RESOLVED" {...form.register('outcome')} />
                      Chấp nhận
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="radio" value="REJECTED" {...form.register('outcome')} />
                      Từ chối
                    </label>
                  </div>
                  <div>
                    <Label htmlFor="resolution">Nội dung kết luận</Label>
                    <Textarea id="resolution" rows={4} {...form.register('resolution')} className="mt-1" />
                    {form.formState.errors.resolution && (
                      <p className="mt-1 text-xs text-red-600">{form.formState.errors.resolution.message}</p>
                    )}
                  </div>
                  {outcome === 'RESOLVED' && data.payment && (
                    <div>
                      <Label htmlFor="refundAmount">Số tiền hoàn cho traveler (không bắt buộc)</Label>
                      <Input
                        id="refundAmount"
                        type="number"
                        className="mt-1"
                        {...form.register('refundAmount', { setValueAs: (v) => (v === '' || v == null ? undefined : Number(v)) })}
                      />
                      <p className="mt-1 text-xs text-slate-500">
                        Tối đa {formatVnd(data.payment.amount)}. Tiền được hoàn ngay vào ví traveler. Hoàn toàn bộ thì đơn chuyển sang &quot;Đã hoàn tiền&quot;.
                      </p>
                      {form.formState.errors.refundAmount && (
                        <p className="mt-1 text-xs text-red-600">{form.formState.errors.refundAmount.message}</p>
                      )}
                    </div>
                  )}
                  {outcome === 'RESOLVED' && (
                    <div>
                      <Label htmlFor="penaltyAmount">Số tiền bồi thường cho provider (không bắt buộc)</Label>
                      <Input
                        id="penaltyAmount"
                        type="number"
                        className="mt-1"
                        {...form.register('penaltyAmount', { setValueAs: (v) => (v === '' || v == null ? undefined : Number(v)) })}
                      />
                      {data.suggestion && data.suggestion.compensation > 0 && (
                        <button
                          type="button"
                          onClick={() => form.setValue('penaltyAmount', data.suggestion?.compensation)}
                          className="mt-2 text-xs font-semibold text-blue-600 underline"
                        >
                          Dùng số gợi ý: {formatVnd(data.suggestion.compensation)}
                        </button>
                      )}
                      {data.lateFee && (
                        <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                          <p>
                            Trả trễ {data.lateFee.lateDays} ngày × {formatVnd(data.lateFee.dailyPrice)}/ngày = <strong>{formatVnd(data.lateFee.amount)}</strong>
                          </p>
                          {!data.lateFee.returned && <p className="mt-1">Thiết bị chưa được nhận lại, số ngày trễ còn tăng. Nên kết luận sau khi đã nhận lại.</p>}
                          <button
                            type="button"
                            onClick={() => form.setValue('penaltyAmount', data.lateFee?.amount)}
                            className="mt-1 font-semibold underline"
                          >
                            Dùng số tiền này
                          </button>
                        </div>
                      )}
                      <p className="mt-1 text-xs text-slate-500">
                        Dùng khi traveler làm hư hỏng thiết bị hoặc trả trễ. Tiền được trừ vào cọc bảo đảm đang giữ ({formatVnd(data.securityDeposit.held ?? 0)}) và cộng vào ví provider. Phần vượt cọc được ghi thành công nợ, Traveler tự trả bằng ví qua nút “Trả tiền đền bù”.
                      </p>
                      {form.formState.errors.penaltyAmount && (
                        <p className="mt-1 text-xs text-red-600">{form.formState.errors.penaltyAmount.message}</p>
                      )}
                    </div>
                  )}
                  <button
                    type="submit"
                    className="w-full rounded-xl bg-slate-900 px-3 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
                  >
                    Xác nhận kết luận
                  </button>
                </form>
              </div>
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={escalateOpen}
        onOpenChange={setEscalateOpen}
        title="Chuyển tranh chấp này lên cấp trên?"
        confirmLabel="Chuyển cấp trên"
        tone="danger"
        optionalReason
        pending={setStatus.isPending}
        onConfirm={(note) => changeStatus('ESCALATED', note || undefined)}
      />

      <ConfirmDialog
        open={pendingResolve !== null}
        onOpenChange={(o) => !o && setPendingResolve(null)}
        title={
          pendingResolve?.outcome === 'RESOLVED'
            ? `Chấp nhận tranh chấp${pendingResolve.refundAmount ? ` · hoàn ${formatVnd(pendingResolve.refundAmount)} cho traveler` : ''}${pendingResolve.penaltyAmount ? ` · bồi thường ${formatVnd(pendingResolve.penaltyAmount)} cho provider (trừ cọc)` : ''}?`
            : 'Từ chối tranh chấp?'
        }
        description={pendingResolve?.resolution}
        confirmLabel="Xác nhận"
        tone={pendingResolve?.outcome === 'REJECTED' ? 'danger' : 'default'}
        pending={resolve.isPending}
        onConfirm={() => {
          if (!pendingResolve) return;
          resolve.mutate(
            { id, ...pendingResolve },
            {
              onSuccess: () => {
                toast.success('Đã kết luận tranh chấp');
                setPendingResolve(null);
              },
              onError: toast.error,
            },
          );
        }}
      />

      {toast.node}
    </div>
  );
}
