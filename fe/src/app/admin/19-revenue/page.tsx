'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Skeleton } from '@/components/ui/skeleton';
import { CATEGORY_LABELS } from '@/constants/categories';
import { REVENUE_PERIODS, useAdminRevenue, type RevenuePeriod } from '@/hooks/admin/use-admin-revenue';
import { formatPct, formatVnd } from '@/lib/format';
import type { ListingCategory } from '@/types/listing';
import { RevenueSplit } from './_components/revenue-split';
import { RevenueTrend } from './_components/revenue-trend';

// Tạm ẩn khối phân bổ dòng tiền; đổi thành true để hiện lại
const SHOW_MONEY_SPLIT: boolean = false;

function StatTile({ label, value, change, hint, highlight, invert }: {
  label: string; value: string; change: number | null; hint: string; highlight?: boolean; invert?: boolean;
}) {
  const good = change === null || change === 0 ? null : invert ? change < 0 : change > 0;
  return (
    <div className={`rounded-2xl border p-5 ${highlight ? 'border-[#257de0] bg-[#eff6ff]' : 'border-[#e2e8f3] bg-white'}`}>
      <p className="text-sm font-medium text-[#5a6b85]">{label}</p>
      <p className="mt-2 text-2xl font-bold text-[#0f1729]">{value}</p>
      <p className="mt-2 text-xs text-[#8694ad]">
        {change === null ? (
          'Chưa có kỳ trước để so sánh'
        ) : (
          <>
            <span className={`font-bold ${good === null ? 'text-[#5a6b85]' : good ? 'text-green-700' : 'text-red-700'}`}>
              {change > 0 ? '▲' : change < 0 ? '▼' : ''} {formatPct(change)}
            </span>{' '}
            so với kỳ trước
          </>
        )}
      </p>
      <p className="mt-1 text-xs text-[#8694ad]">{hint}</p>
    </div>
  );
}

export default function RevenuePage() {
  const [period, setPeriod] = useState<RevenuePeriod>(REVENUE_PERIODS[2]);
  const { data, isLoading, isError, isPlaceholderData } = useAdminRevenue(period);
  const maxCategory = Math.max(1, ...(data?.byCategory.map((c) => c.gmv) ?? []));

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-6 lg:p-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-[#0f1729]">Doanh thu</h1>
          <p className="mt-1 text-sm text-[#5a6b85]">Thu nhập của sàn và dòng tiền từ các đơn đã thanh toán</p>
        </div>
        <div className="flex items-center gap-2">
          {REVENUE_PERIODS.map((p) => (
            <button
              key={p.months}
              type="button"
              onClick={() => setPeriod(p)}
              aria-pressed={period.months === p.months}
              className={`rounded-full px-4 py-1.5 text-sm font-semibold ${
                period.months === p.months ? 'bg-[#257de0] text-white' : 'bg-white text-[#5a6b85] ring-1 ring-[#e2e8f3] hover:bg-[#f8fafc]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {isError && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">Không thể tải dữ liệu doanh thu. Vui lòng thử lại.</div>
      )}

      {isLoading && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-32 rounded-2xl" />)}
          </div>
          <Skeleton className="h-96 rounded-2xl" />
        </div>
      )}

      {data && (
        <div className={`space-y-6 ${isPlaceholderData ? 'opacity-60' : ''}`}>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatTile highlight label="Doanh thu sàn (phí sàn)" value={formatVnd(data.totals.platformFee)} change={data.changes.platformFee} hint="Ghi nhận khi đơn hoàn tất" />
            <StatTile label="Tổng giá trị giao dịch" value={formatVnd(data.totals.gmv)} change={data.changes.gmv} hint="Toàn bộ tiền khách đã trả" />
            <StatTile label="Đơn đã thanh toán" value={data.totals.orders.toLocaleString('vi-VN')} change={data.changes.orders} hint={`Trung bình ${formatVnd(data.totals.orders ? Math.round(data.totals.gmv / data.totals.orders) : 0)}/đơn`} />
            <StatTile invert label="Đã hoàn tiền" value={formatVnd(data.totals.refunded)} change={data.changes.refunded} hint="Gồm hoàn một phần và toàn bộ" />
          </div>

          <RevenueTrend points={data.series} granularity={period.granularity} />
          {SHOW_MONEY_SPLIT && <RevenueSplit totals={data.totals} />}

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-2xl border border-[#e2e8f3] bg-white p-6">
              <h2 className="mb-4 text-lg font-bold text-[#0f1729]">Giao dịch theo danh mục</h2>
              {data.byCategory.length === 0 && <p className="text-sm text-[#8694ad]">Chưa có dữ liệu</p>}
              <div className="space-y-4">
                {data.byCategory.map((c) => (
                  <div key={c.category}>
                    <div className="mb-1 flex justify-between gap-3 text-sm">
                      <span className="font-medium text-[#0f1729]">{CATEGORY_LABELS[c.category as ListingCategory] ?? c.category}</span>
                      <span className="font-bold tabular-nums text-[#0f1729]">{formatVnd(c.gmv)}</span>
                    </div>
                    <div className="h-2 rounded-full bg-[#f1f5fa]">
                      <div className="h-full rounded-full bg-[#257de0]" style={{ width: `${(c.gmv / maxCategory) * 100}%` }} />
                    </div>
                    <p className="mt-1 text-xs text-[#8694ad]">{c.orders} đơn · phí sàn {formatVnd(c.platformFee)}</p>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-2xl border border-[#e2e8f3] bg-white p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-lg font-bold text-[#0f1729]">Top 5 người cho thuê</h2>
                <Link href="/admin/05-transactions" className="text-xs font-semibold text-[#2a7bd9] hover:underline">Xem giao dịch →</Link>
              </div>
              {data.topProviders.length === 0 ? (
                <p className="text-sm text-[#8694ad]">Chưa có dữ liệu</p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="text-xs uppercase text-[#8694ad]">
                    <tr>
                      <th className="pb-2 text-left font-semibold">Người cho thuê</th>
                      <th className="pb-2 text-right font-semibold">Đơn</th>
                      <th className="pb-2 text-right font-semibold">Giao dịch</th>
                      <th className="pb-2 text-right font-semibold">Phí sàn</th>
                    </tr>
                  </thead>
                  <tbody className="tabular-nums text-[#0f1729]">
                    {data.topProviders.map((p, i) => (
                      <tr key={p.id} className="border-t border-[#f1f5fa]">
                        <td className="py-3"><span className="mr-2 text-[#8694ad]">{i + 1}</span>{p.name}</td>
                        <td className="py-3 text-right">{p.orders}</td>
                        <td className="whitespace-nowrap py-3 text-right font-semibold">{formatVnd(p.gmv)}</td>
                        <td className="whitespace-nowrap py-3 text-right">{formatVnd(p.platformFee)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
