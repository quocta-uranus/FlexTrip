'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useChooseDisruption, useDisruption } from '@/hooks/useDisruption';
import type { DisruptionAlternative, DisruptionChoice } from '@/lib/api/client';

function useCountdown(deadline: string | null) {
  const [left, setLeft] = useState('');
  useEffect(() => {
    if (!deadline) return;
    const tick = () => {
      const ms = new Date(deadline).getTime() - Date.now();
      if (ms <= 0) return setLeft('đã hết hạn');
      const h = Math.floor(ms / 3_600_000);
      const m = Math.floor((ms % 3_600_000) / 60_000);
      setLeft(`${h} giờ ${m} phút`);
    };
    tick();
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
  }, [deadline]);
  return left;
}

/** Hiện cho khách có đơn kế tiếp khi thiết bị của đơn trước chưa được trả. */
export function DisruptionBanner({ bookingId, flagged }: { bookingId: string; flagged: boolean }) {
  const { data } = useDisruption(bookingId, flagged);
  const choose = useChooseDisruption(bookingId);
  const left = useCountdown(data?.deadlineAt ?? null);
  const [result, setResult] = useState<{ message: string; alternatives: DisruptionAlternative[] } | null>(null);

  if (result)
    return (
      <div className="space-y-2 rounded-xl border border-green-200 bg-green-50 px-3.5 py-3 text-xs text-green-900">
        <p className="font-semibold">{result.message}</p>
        {result.alternatives.map((a) => (
          <Link key={a.id} href={`/listings/${a.id}`} className="block rounded-lg border border-green-300 bg-white px-3 py-2 font-medium text-green-800 hover:bg-green-100">
            {a.title} · {Number(a.price).toLocaleString('vi-VN')} VND/ngày · {a.location}
          </Link>
        ))}
      </div>
    );
  if (!data || data.status !== 'AFFECTED') return null;

  const pick = (c: DisruptionChoice) => choose.mutate(c, { onSuccess: (r) => setResult({ message: r.message, alternatives: r.alternatives ?? [] }) });
  return (
    <div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-3 text-xs text-amber-900">
      <p className="font-semibold">Thiết bị đang được người thuê trước trả muộn</p>
      <p>Hãy chọn một phương án trong {left || '24 giờ'}. Nếu không chọn, FlexTrip tự hoàn 100% cho bạn.</p>
      {data.alternatives.length > 0 && (
        <div className="space-y-1.5">
          <p className="font-semibold">Thiết bị thay thế còn trống đúng ngày của bạn</p>
          {data.alternatives.map((a) => (
            <p key={a.id} className="rounded-lg border border-amber-200 bg-white px-3 py-1.5">
              {a.title} · {Number(a.price).toLocaleString('vi-VN')} VND/ngày
            </p>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={choose.isPending} onClick={() => pick('SWAP')} className="rounded-lg bg-[#2a7bd9] px-3 py-2 font-semibold text-white disabled:opacity-50">
          Đổi thiết bị khác (hoàn 100%)
        </button>
        <button type="button" disabled={choose.isPending} onClick={() => pick('REFUND')} className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-800 disabled:opacity-50">
          Hoàn 100%
        </button>
        <button type="button" disabled={choose.isPending} onClick={() => pick('VOUCHER')} className="rounded-lg border border-amber-400 bg-white px-3 py-2 font-semibold text-amber-800 disabled:opacity-50">
          Hoàn 100% và nhận voucher {data.voucherValue.toLocaleString('vi-VN')} VND
        </button>
      </div>
      {choose.isError && <p className="text-red-600">Không xử lý được, vui lòng thử lại.</p>}
    </div>
  );
}
