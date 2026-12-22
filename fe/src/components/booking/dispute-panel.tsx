'use client';

import { useEffect, useRef, useState } from 'react';
import { disputeApi, type DisputeScenarioKey, type PartyDispute } from '@/lib/api/client';
import Link from 'next/link';
import { useBookingDisputes, useOpenDispute, usePayExcess, useSubmitDispute } from '@/hooks/useDisputes';
import { useWallet } from '@/hooks/usePayments';

const SCENARIOS: Record<DisputeScenarioKey, { label: string; needsAmount: boolean }> = {
  DAMAGE_MINOR: { label: 'Hư hỏng nhẹ', needsAmount: true },
  DAMAGE_MAJOR_OR_LOST: { label: 'Hư hỏng nặng hoặc mất thiết bị', needsAmount: true },
  LATE_RETURN: { label: 'Trả trễ', needsAmount: false },
  TRAVELER_NO_SHOW: { label: 'Khách không đến nhận', needsAmount: false },
  PROVIDER_NO_DELIVERY: { label: 'Chủ đồ không giao hoặc giao sai', needsAmount: false },
};
const BY_ROLE: Record<'provider' | 'traveler', DisputeScenarioKey[]> = {
  provider: ['DAMAGE_MINOR', 'DAMAGE_MAJOR_OR_LOST', 'LATE_RETURN', 'TRAVELER_NO_SHOW'],
  traveler: ['PROVIDER_NO_DELIVERY'],
};
const STATUS_LABEL: Record<PartyDispute['status'], string> = {
  OPEN: 'Chờ bên kia phản hồi', UNDER_REVIEW: 'Admin đang xem xét', PENDING_INFO: 'Cần bổ sung thông tin',
  ESCALATED: 'Đã chuyển Admin', RESOLVED: 'Đã giải quyết', REJECTED: 'Bị bác bỏ',
};
const ACTIVE: PartyDispute['status'][] = ['OPEN', 'UNDER_REVIEW', 'PENDING_INFO', 'ESCALATED'];
const SIDE: Record<string, string> = { TRAVELER: 'Người thuê', PROVIDER: 'Chủ thiết bị', STAFF: 'Staff' };
const vnd = (n: number) => `${n.toLocaleString('vi-VN')} VND`;

function EvidenceInput({ urls, onChange }: { urls: string[]; onChange: (u: string[]) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function pick(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    setErr(null);
    const added: string[] = [];
    for (const f of Array.from(files)) {
      try { added.push((await disputeApi.uploadEvidence(f)).url); } catch { setErr('Có ảnh tải lên thất bại, vui lòng thử lại.'); }
    }
    if (added.length) onChange([...urls, ...added]);
    setBusy(false);
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {urls.map((u) => (
          <button key={u} type="button" title="Bấm để bỏ ảnh" onClick={() => onChange(urls.filter((x) => x !== u))}>
            <img src={u} alt="" className="h-16 w-16 rounded-lg border object-cover" />
          </button>
        ))}
      </div>
      <input ref={ref} type="file" accept="image/*" multiple hidden onChange={(e) => pick(e.target.files)} />
      <button type="button" disabled={busy} onClick={() => ref.current?.click()} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold">
        {busy ? 'Đang tải ảnh...' : 'Thêm ảnh bằng chứng'}
      </button>
      {err && <p className="text-xs text-red-600">{err}</p>}
    </div>
  );
}

function OpenForm({ bookingId, role }: { bookingId: string; role: 'provider' | 'traveler' }) {
  const open = useOpenDispute(bookingId);
  const options = BY_ROLE[role];
  const [scenario, setScenario] = useState<DisputeScenarioKey>(options[0]);
  const [statement, setStatement] = useState('');
  const [amount, setAmount] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [shown, setShown] = useState(false);
  const needsAmount = SCENARIOS[scenario].needsAmount;
  const ok = statement.trim().length > 0 && photos.length > 0 && (!needsAmount || Number(amount) > 0);

  if (!shown)
    return (
      <button type="button" onClick={() => setShown(true)} className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700">
        Khiếu nại đơn thuê
      </button>
    );
  return (
    <div className="space-y-3 rounded-xl border border-slate-200 p-4">
      <label className="block text-xs font-semibold text-slate-600">Tình huống
        <select value={scenario} onChange={(e) => setScenario(e.target.value as DisputeScenarioKey)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
          {options.map((s) => <option key={s} value={s}>{SCENARIOS[s].label}</option>)}
        </select>
      </label>
      <label className="block text-xs font-semibold text-slate-600">Mô tả sự việc
        <textarea value={statement} onChange={(e) => setStatement(e.target.value)} rows={3} maxLength={2000} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
      </label>
      {needsAmount && (
        <label className="block text-xs font-semibold text-slate-600">Số tiền bồi thường yêu cầu (VND)
          <input type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </label>
      )}
      <div>
        <p className="mb-1 text-xs font-semibold text-slate-600">Ảnh bằng chứng (bắt buộc)</p>
        <EvidenceInput urls={photos} onChange={setPhotos} />
      </div>
      {open.error && <p className="text-xs text-red-600">{open.error instanceof Error ? open.error.message : 'Không gửi được khiếu nại.'}</p>}
      <button
        type="button"
        disabled={!ok || open.isPending}
        onClick={() => open.mutate({ scenario, statement: statement.trim(), photoUrls: photos, requestedAmount: needsAmount ? Number(amount) : undefined })}
        className="rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
      >
        {open.isPending ? 'Đang gửi...' : 'Gửi khiếu nại'}
      </button>
    </div>
  );
}

const STATUS_STYLE: Record<PartyDispute['status'], string> = {
  OPEN: 'bg-amber-100 text-amber-800',
  UNDER_REVIEW: 'bg-blue-100 text-blue-800',
  PENDING_INFO: 'bg-orange-100 text-orange-800',
  ESCALATED: 'bg-violet-100 text-violet-800',
  RESOLVED: 'bg-emerald-100 text-emerald-800',
  REJECTED: 'bg-slate-200 text-slate-700',
};
const fmt = (iso: string) => new Date(iso).toLocaleString('vi-VN');

function Photos({ urls, size = 'h-16 w-16' }: { urls: string[]; size?: string }) {
  if (!urls.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {urls.map((u) => <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt="Ảnh bằng chứng" className={`${size} rounded-lg border border-slate-200 object-cover`} /></a>)}
    </div>
  );
}

function ReplyForm({ bookingId, dispute, onDone }: { bookingId: string; dispute: PartyDispute; onDone: () => void }) {
  const submit = useSubmitDispute(bookingId);
  const [statement, setStatement] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const counterparty = !dispute.openedByMe;
  const send = (agrees: boolean) => submit.mutate(
    { id: dispute.id, statement: statement.trim(), photoUrls: photos, agrees },
    { onSuccess: () => { setStatement(''); setPhotos([]); onDone(); } },
  );
  const blocked = !statement.trim() || submit.isPending;
  return (
    <div className="mt-3 space-y-3 rounded-xl border border-slate-200 bg-white p-3.5">
      <label className="block text-xs font-semibold text-slate-600">
        {counterparty ? 'Ý kiến của bạn' : 'Thông tin bổ sung'}
        <textarea
          value={statement}
          onChange={(e) => setStatement(e.target.value)}
          rows={3}
          maxLength={2000}
          placeholder={counterparty ? 'Bạn đồng ý hay không đồng ý? Vì sao?' : 'Nội dung muốn bổ sung cho Admin'}
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-800"
        />
      </label>
      <div>
        <p className="mb-1 text-xs font-semibold text-slate-600">Ảnh bằng chứng (không bắt buộc)</p>
        <EvidenceInput urls={photos} onChange={setPhotos} />
      </div>
      {submit.error && <p className="text-xs text-red-600">{submit.error instanceof Error ? submit.error.message : 'Không gửi được.'}</p>}
      {counterparty && (
        <p className="text-xs text-slate-500">Nếu bạn đồng ý, khoản bồi thường được xử lý ngay mà không cần Admin. Nếu không đồng ý, tranh chấp chuyển lên Admin quyết định.</p>
      )}
      {counterparty ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <button type="button" disabled={blocked} onClick={() => send(true)} className="rounded-xl bg-emerald-600 px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
            Đồng ý, xử lý ngay
          </button>
          <button type="button" disabled={blocked} onClick={() => send(false)} className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-800 disabled:opacity-50">
            Không đồng ý, chuyển Admin
          </button>
        </div>
      ) : (
        <button type="button" disabled={blocked} onClick={() => send(false)} className="w-full rounded-xl bg-slate-900 px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
          Gửi bổ sung
        </button>
      )}
    </div>
  );
}

function PayExcess({ bookingId, dispute: d }: { bookingId: string; dispute: PartyDispute }) {
  const { data: wallet } = useWallet();
  const pay = usePayExcess(bookingId);
  const enough = wallet != null && wallet.availableBalance >= d.excessAmount;
  return (
    <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3">
      <p className="text-xs text-amber-900">
        Cọc không đủ bù nên bạn cần trả thêm <strong>{vnd(d.excessAmount)}</strong> cho chủ thiết bị. Tiền được trừ từ ví FlexTrip và chuyển thẳng cho họ.
      </p>
      <p className={`mt-1 text-xs ${enough ? 'text-green-700' : 'text-red-600'}`}>
        Số dư ví: {vnd(wallet?.availableBalance ?? 0)}{enough ? '' : ' · không đủ'}
      </p>
      {pay.isError && <p className="mt-1 text-xs text-red-600">{pay.error instanceof Error ? pay.error.message : 'Thanh toán thất bại.'}</p>}
      {enough ? (
        <button
          type="button"
          disabled={pay.isPending}
          onClick={() => pay.mutate(d.id)}
          className="mt-2 w-full rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-600 disabled:opacity-60"
        >
          {pay.isPending ? 'Đang xử lý…' : `Trả tiền đền bù ${vnd(d.excessAmount)}`}
        </button>
      ) : (
        <Link href="/profile/payments" className="mt-2 block rounded-xl bg-amber-500 px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-amber-600">
          Nạp thêm tiền vào ví
        </Link>
      )}
    </div>
  );
}

function DisputeCard({ bookingId, dispute: d, autoOpen, role }: { bookingId: string; dispute: PartyDispute; autoOpen: boolean; role: 'provider' | 'traveler' }) {
  const active = ACTIVE.includes(d.status);
  const mustRespond = d.status === 'OPEN' && !d.openedByMe;
  const [formOpen, setFormOpen] = useState(false);
  useEffect(() => { if (autoOpen && mustRespond) setFormOpen(true); }, [autoOpen, mustRespond]);
  const opening = d.submissions[0];

  return (
    <div className={`rounded-2xl border p-4 text-sm ${mustRespond ? 'border-amber-300 bg-amber-50/60' : 'border-slate-200 bg-white'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-slate-900">{d.scenarioLabel ?? 'Tranh chấp'}</p>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLE[d.status]}`}>{STATUS_LABEL[d.status]}</span>
      </div>
      {d.requestedAmount != null && (
        <p className="mt-1 text-slate-600">Số tiền yêu cầu: <strong className="text-slate-900">{vnd(d.requestedAmount)}</strong></p>
      )}

      {mustRespond && (
        <div className="mt-3 rounded-xl bg-white p-3 ring-1 ring-amber-200">
          <p className="font-semibold text-amber-900">Bạn nhận được một khiếu nại</p>
          {d.respondByAt && (
            <p className="mt-0.5 text-xs text-amber-800">Hãy phản hồi trước <strong>{fmt(d.respondByAt)}</strong>. Quá hạn đơn sẽ tự chuyển cho Admin.</p>
          )}
          {!formOpen && (
            <button type="button" onClick={() => setFormOpen(true)} className="mt-3 w-full rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-600">
              Mở khiếu nại và phản hồi
            </button>
          )}
        </div>
      )}
      {d.status === 'OPEN' && d.openedByMe && d.respondByAt && (
        <p className="mt-2 text-xs text-amber-700">Đang chờ bên kia phản hồi trước {fmt(d.respondByAt)}. Quá hạn sẽ tự chuyển Admin.</p>
      )}
      {active && d.status !== 'OPEN' && d.slaDueAt && (
        <p className="mt-2 text-xs text-slate-500">Admin xử lý trước {fmt(d.slaDueAt)} (3 ngày làm việc).</p>
      )}

      <div className="mt-3 space-y-2">
        {d.submissions.map((x) => (
          <div key={x.id} className={`rounded-xl p-3 ${x.mine ? 'bg-blue-50/70' : 'bg-slate-50'}`}>
            <p className="text-xs font-semibold text-slate-500">
              {SIDE[x.side]}{x.mine ? ' (bạn)' : ''} · {fmt(x.createdAt)}
              {x.agrees && <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-emerald-700">Đồng ý</span>}
            </p>
            <p className="mt-1 whitespace-pre-wrap text-slate-800">{x.statement}</p>
            <Photos urls={x.photoUrls} size="h-14 w-14" />
          </div>
        ))}
      </div>

      {d.resolution && <p className="mt-3 rounded-xl bg-emerald-50 p-3 text-slate-700"><strong>Kết luận:</strong> {d.resolution}</p>}
      {d.deductedFromDeposit > 0 && <p className="mt-2 text-xs text-slate-600">Đã trừ từ cọc bồi thường: {vnd(d.deductedFromDeposit)}</p>}
      {d.excessAmount > 0 && (
        <p className="mt-2 text-xs text-amber-800">
          {d.excessStatus === 'PAID' ? `Đã thanh toán ${vnd(d.excessAmount)}.` : d.excessStatus === 'WAIVED' ? `Khoản ${vnd(d.excessAmount)} đã được miễn.` : `Chưa thanh toán ${vnd(d.excessAmount)}.`}
        </p>
      )}
      {d.excessAmount > 0 && d.excessStatus === 'OUTSTANDING' && role === 'traveler' && <PayExcess bookingId={bookingId} dispute={d} />}

      {active && !mustRespond && !formOpen && (
        <button type="button" onClick={() => setFormOpen(true)} className="mt-3 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
          Bổ sung thông tin
        </button>
      )}
      {active && formOpen && (
        <ReplyForm bookingId={bookingId} dispute={mustRespond ? d : { ...d, openedByMe: true }} onDone={() => setFormOpen(false)} />
      )}
    </div>
  );
}

export function DisputePanel({ bookingId, role }: { bookingId: string; role: 'provider' | 'traveler' }) {
  const { data = [] } = useBookingDisputes(bookingId);
  const hasActive = data.some((d) => ACTIVE.includes(d.status));
  const ref = useRef<HTMLDivElement>(null);
  const [fromLink, setFromLink] = useState(false);
  const mustRespond = data.some((d) => d.status === 'OPEN' && !d.openedByMe);
  // Thông báo dẫn về đây: cuộn tới khung khiếu nại để người dùng mở đơn ngay.
  useEffect(() => {
    if (window.location.hash !== '#khieu-nai' || !data.length) return;
    setFromLink(true);
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [data.length, mustRespond]);

  return (
    <div id="khieu-nai" ref={ref} className="mt-6 scroll-mt-28 space-y-3">
      <h3 className="text-sm font-bold text-slate-800">Khiếu nại</h3>
      {data.map((d) => <DisputeCard key={d.id} bookingId={bookingId} dispute={d} autoOpen={fromLink} role={role} />)}
      {!hasActive && <OpenForm bookingId={bookingId} role={role} />}
    </div>
  );
}
