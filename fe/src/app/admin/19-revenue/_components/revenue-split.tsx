import { formatVnd } from '@/lib/format';
import type { RevenueReport } from '@/types/admin';

const PARTS = [
  { key: 'platformFee', label: 'Sàn FlexTrip', color: 'bg-[#257de0]' },
  { key: 'providerNet', label: 'Người cho thuê', color: 'bg-[#f47230]' },
  { key: 'staffFee', label: 'Nhân viên', color: 'bg-[#00b894]' },
  { key: 'returned', label: 'Hoàn lại khách', color: 'bg-[#f2a600]' },
  { key: 'unsettled', label: 'Chưa chia (đơn chưa hoàn tất)', color: 'bg-[#cbd5e1]' },
] as const;

export function RevenueSplit({ totals }: { totals: RevenueReport['totals'] }) {
  const sum = PARTS.reduce((n, p) => n + totals[p.key], 0);
  const percent = (value: number) => (sum ? (value / sum) * 100 : 0);

  return (
    <section className="rounded-2xl border border-[#e2e8f3] bg-white p-6">
      <h2 className="text-lg font-bold text-[#0f1729]">Tiền khách trả đi về đâu</h2>
      <p className="mb-4 text-sm text-[#5a6b85]">Phân bổ trên tổng {formatVnd(totals.gmv)}</p>
      <div className="flex h-4 gap-0.5 overflow-hidden rounded-full bg-[#f1f5fa]">
        {PARTS.filter((p) => totals[p.key] > 0).map((p) => (
          <div key={p.key} className={p.color} style={{ width: `${percent(totals[p.key])}%` }} title={`${p.label}: ${formatVnd(totals[p.key])}`} />
        ))}
      </div>
      <dl className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {PARTS.map((p) => (
          <div key={p.key}>
            <dt className="flex items-center gap-2 text-xs text-[#5a6b85]">
              <span className={`h-2.5 w-2.5 shrink-0 rounded-sm ${p.color}`} />
              {p.label}
            </dt>
            <dd className="mt-1 text-base font-bold tabular-nums text-[#0f1729]">
              {formatVnd(totals[p.key])} <span className="text-xs font-medium text-[#8694ad]">{percent(totals[p.key]).toFixed(1)}%</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
