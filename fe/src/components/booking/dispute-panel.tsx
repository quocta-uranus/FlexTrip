'use client';

import { useRef, useState } from 'react';
import { disputeApi, type DisputeScenarioKey, type PartyDispute } from '@/lib/api/client';
import { useBookingDisputes, useOpenDispute, useSubmitDispute } from '@/hooks/useDisputes';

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

function ReplyForm({ bookingId, dispute }: { bookingId: string; dispute: PartyDispute }) {
  const submit = useSubmitDispute(bookingId);
  const [statement, setStatement] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const counterparty = !dispute.openedByMe;
  const send = (agrees: boolean) => submit.mutate({ id: dispute.id, statement: statement.trim(), photoUrls: photos, agrees }, { onSuccess: () => { setStatement(''); setPhotos([]); } });
  return (
    <div className="mt-3 space-y-2 border-t pt-3">
      <textarea value={statement} onChange={(e) => setStatement(e.target.value)} rows={2} maxLength={2000} placeholder={counterparty ? 'Phản hồi của bạn' : 'Bổ sung thông tin'} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
      <EvidenceInput urls={photos} onChange={setPhotos} />
      {submit.error && <p className="text-xs text-red-600">{submit.error instanceof Error ? submit.error.message : 'Không gửi được.'}</p>}
      <div className="flex gap-2">
        <button type="button" disabled={!statement.trim() || submit.isPending} onClick={() => send(false)} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
          {counterparty ? 'Gửi phản hồi, chuyển Admin' : 'Gửi bổ sung'}
        </button>
        {counterparty && (
          <button type="button" disabled={!statement.trim() || submit.isPending} onClick={() => send(true)} className="rounded-lg border border-green-300 px-3 py-1.5 text-xs font-semibold text-green-700 disabled:opacity-50">
            Đồng ý với yêu cầu
          </button>
        )}
      </div>
    </div>
  );
}

export function DisputePanel({ bookingId, role }: { bookingId: string; role: 'provider' | 'traveler' }) {
  const { data = [] } = useBookingDisputes(bookingId);
  const hasActive = data.some((d) => ACTIVE.includes(d.status));
  return (
    <div className="mt-6 space-y-3">
      <h3 className="text-sm font-bold text-slate-800">Khiếu nại</h3>
      {data.map((d) => (
        <div key={d.id} className="rounded-xl border border-slate-200 p-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-900">{d.scenarioLabel ?? 'Tranh chấp'}</span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">{STATUS_LABEL[d.status]}</span>
            {d.requestedAmount != null && <span className="text-xs text-slate-500">Yêu cầu {vnd(d.requestedAmount)}</span>}
          </div>
          {d.status === 'OPEN' && d.respondByAt && (
            <p className="mt-1 text-xs text-amber-700">
              {d.openedByMe ? 'Bên kia' : 'Bạn'} cần phản hồi trước {new Date(d.respondByAt).toLocaleString('vi-VN')}, quá hạn sẽ tự chuyển Admin.
            </p>
          )}
          {ACTIVE.includes(d.status) && d.status !== 'OPEN' && d.slaDueAt && (
            <p className="mt-1 text-xs text-slate-500">Admin xử lý trước {new Date(d.slaDueAt).toLocaleString('vi-VN')} (3 ngày làm việc).</p>
          )}
          <div className="mt-2 space-y-2">
            {d.submissions.map((s) => (
              <div key={s.id} className="rounded-lg bg-slate-50 p-2.5">
                <p className="text-xs font-semibold text-slate-500">{SIDE[s.side]}{s.mine ? ' (bạn)' : ''} · {new Date(s.createdAt).toLocaleString('vi-VN')}{s.agrees ? ' · Đồng ý' : ''}</p>
                <p className="mt-0.5 whitespace-pre-wrap text-slate-800">{s.statement}</p>
                {s.photoUrls.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {s.photoUrls.map((u) => <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt="" className="h-14 w-14 rounded border object-cover" /></a>)}
                  </div>
                )}
              </div>
            ))}
          </div>
          {d.resolution && <p className="mt-2 text-slate-700"><strong>Kết luận:</strong> {d.resolution}</p>}
          {d.deductedFromDeposit > 0 && <p className="mt-1 text-xs text-slate-600">Đã trừ từ cọc bồi thường: {vnd(d.deductedFromDeposit)}</p>}
          {d.excessAmount > 0 && (
            <p className="mt-1 text-xs text-amber-800">
              Phần vượt cọc {vnd(d.excessAmount)} {d.excessStatus === 'OUTSTANDING' ? 'chưa thanh toán. Sàn không thu hộ khoản này.' : d.excessStatus === 'PAID' ? 'đã thanh toán.' : 'đã được miễn.'}
            </p>
          )}
          {ACTIVE.includes(d.status) && (d.status === 'OPEN' ? <ReplyForm bookingId={bookingId} dispute={d} /> : <ReplyForm bookingId={bookingId} dispute={{ ...d, openedByMe: true }} />)}
        </div>
      ))}
      {!hasActive && <OpenForm bookingId={bookingId} role={role} />}
    </div>
  );
}
