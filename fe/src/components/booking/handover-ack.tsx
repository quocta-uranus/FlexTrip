'use client';

import { useState } from 'react';
import { useAcknowledgeHandover } from '@/hooks/useContracts';
import { PhotoUploadGrid } from '@/components/contracts/PhotoUploadGrid';

/** Bước Traveler xem biên bản của Provider rồi xác nhận đã nhận đồ hoặc báo sai lệch. */
export function HandoverAck({ bookingId, photos, note }: { bookingId: string; photos: string[]; note?: string | null }) {
  const ack = useAcknowledgeHandover();
  const [reporting, setReporting] = useState(false);
  const [text, setText] = useState('');
  const [evidence, setEvidence] = useState<string[]>([]);
  const [done, setDone] = useState<string | null>(null);

  if (done) return <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-900">{done}</p>;
  return (
    <div className="space-y-3 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-3 text-xs text-sky-900">
      <p className="font-semibold">Chủ thiết bị đã gửi biên bản bàn giao. Hãy kiểm tra rồi xác nhận.</p>
      {note && <p>Ghi chú: {note}</p>}
      <div className="flex flex-wrap gap-2">
        {photos.map((u) => <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt="" className="h-20 w-20 rounded-lg border object-cover" /></a>)}
      </div>
      {!reporting ? (
        <div className="flex gap-2">
          <button
            type="button" disabled={ack.isPending}
            onClick={() => ack.mutate({ bookingId, matches: true })}
            className="rounded-lg bg-green-600 px-3 py-2 font-semibold text-white disabled:opacity-50"
          >
            Đã nhận, đúng như mô tả
          </button>
          <button type="button" onClick={() => setReporting(true)} className="rounded-lg border border-red-300 px-3 py-2 font-semibold text-red-700">
            Có sai lệch
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} placeholder="Mô tả điểm sai lệch" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <PhotoUploadGrid photos={evidence} onChange={setEvidence} minCount={1} maxCount={10} label="Ảnh sai lệch" />
          <button
            type="button" disabled={ack.isPending || !text.trim() || evidence.length < 1}
            onClick={() => ack.mutate({ bookingId, matches: false, note: text.trim(), photos: evidence }, { onSuccess: () => setDone('Đã báo sai lệch. Tranh chấp được chuyển Admin xử lý, đơn chưa bắt đầu.') })}
            className="rounded-lg bg-red-600 px-3 py-2 font-semibold text-white disabled:opacity-50"
          >
            Gửi báo cáo sai lệch
          </button>
        </div>
      )}
      {ack.error && <p className="text-red-600">{ack.error instanceof Error ? ack.error.message : 'Không gửi được.'}</p>}
    </div>
  );
}
