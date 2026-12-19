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
  const voucher = data.voucherValue.toLocaleString('vi-VN');
  return (
    <div className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
      <div>
        <p className="font-semibold">Thiết bị của bạn đang được người thuê trước trả muộn</p>
        <p className="mt-0.5 text-xs text-amber-800">
          Chọn một phương án trong <strong>{left || '24 giờ'}</strong>. Nếu không chọn, FlexTrip sẽ hoàn 100% tiền cho bạn.
        </p>
      </div>

      {data.alternatives.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-white p-3">
          <p className="text-xs font-semibold text-slate-700">Thiết bị thay thế còn trống đúng ngày của bạn</p>
          <ul className="mt-1.5 space-y-1">
            {data.alternatives.map((a) => (
              <li key={a.id} className="flex items-baseline justify-between gap-3 text-xs text-slate-800">
                <span className="min-w-0 truncate">{a.title}</span>
                <span className="shrink-0 font-semibold">{Number(a.price).toLocaleString('vi-VN')} VND/ngày</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-2 sm:grid-cols-2">
        {data.alternatives.length > 0 && (
          <button type="button" disabled={choose.isPending} onClick={() => pick('SWAP')} className="rounded-xl bg-[#2a7bd9] px-4 py-3 text-left text-white disabled:opacity-50">
            <span className="block text-sm font-semibold">Đổi sang thiết bị khác</span>
            <span className="block text-xs text-blue-100">Hoàn 100% tiền đã trả cho đơn này</span>
          </button>
        )}
        <button type="button" disabled={choose.isPending} onClick={() => pick('VOUCHER')} className="rounded-xl border border-amber-400 bg-white px-4 py-3 text-left disabled:opacity-50">
          <span className="block text-sm font-semibold text-amber-900">Huỷ đơn và nhận voucher</span>
          <span className="block text-xs text-amber-800">Hoàn 100% tiền, tặng thêm voucher {voucher} VND</span>
        </button>
      </div>
      {choose.isError && <p className="text-xs text-red-600">Không xử lý được, vui lòng thử lại.</p>}
    </div>
  );
}
