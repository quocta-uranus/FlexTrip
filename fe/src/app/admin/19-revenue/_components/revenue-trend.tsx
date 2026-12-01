'use client';

import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatVnd } from '@/lib/format';
import type { Granularity, RevenuePoint } from '@/types/admin';

const METRICS = [
  { key: 'platformFee', label: 'Phí sàn' },
  { key: 'gmv', label: 'Tổng giao dịch' },
  { key: 'orders', label: 'Số đơn' },
] as const;

type MetricKey = (typeof METRICS)[number]['key'];

function compact(value: number) {
  const [divisor, unit] = value >= 1e9 ? [1e9, ' tỷ'] : value >= 1e6 ? [1e6, 'tr'] : value >= 1e3 ? [1e3, 'k'] : [1, ''];
  return `${(value / divisor).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}${unit}`;
}

function bucketLabel(bucket: string, granularity: Granularity) {
  const [year, month, day] = bucket.split('-');
  return granularity === 'month' ? `${month}/${year}` : `${day}/${month}`;
}

function PointTooltip({ active, payload, granularity }: { active?: boolean; payload?: { payload: RevenuePoint }[]; granularity: Granularity }) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  const prefix = granularity === 'month' ? 'Tháng' : granularity === 'week' ? 'Tuần từ' : 'Ngày';
  return (
    <div className="rounded-xl border border-[#e2e8f3] bg-white px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-bold text-[#0f1729]">{prefix} {bucketLabel(point.bucket, granularity)}</p>
      <p className="text-[#5a6b85]">Phí sàn: <span className="font-semibold text-[#0f1729]">{formatVnd(point.platformFee)}</span></p>
      <p className="text-[#5a6b85]">Tổng giao dịch: <span className="font-semibold text-[#0f1729]">{formatVnd(point.gmv)}</span></p>
      <p className="text-[#5a6b85]">Số đơn: <span className="font-semibold text-[#0f1729]">{point.orders}</span></p>
    </div>
  );
}

export function RevenueTrend({ points, granularity }: { points: RevenuePoint[]; granularity: Granularity }) {
  const [metric, setMetric] = useState<MetricKey>('platformFee');
  const [showTable, setShowTable] = useState(false);
  const hasData = points.some((p) => p[metric] > 0);

  return (
    <section className="rounded-2xl border border-[#e2e8f3] bg-white p-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-[#0f1729]">Diễn biến theo {granularity === 'month' ? 'tháng' : granularity === 'week' ? 'tuần' : 'ngày'}</h2>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex rounded-lg bg-[#f1f5fa] p-1">
            {METRICS.map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={() => setMetric(m.key)}
                aria-pressed={metric === m.key}
                className={`rounded-md px-3 py-1 text-xs font-semibold ${metric === m.key ? 'bg-white text-[#0f1729] shadow-sm' : 'text-[#5a6b85]'}`}
              >
                {m.label}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => setShowTable((v) => !v)} className="text-xs font-semibold text-[#2a7bd9] hover:underline">
            {showTable ? 'Xem biểu đồ' : 'Xem bảng'}
          </button>
        </div>
      </div>

      {showTable ? (
        <div className="max-h-72 overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white text-xs uppercase text-[#8694ad]">
              <tr>
                <th className="py-2 text-left font-semibold">Thời gian</th>
                <th className="py-2 text-right font-semibold">Phí sàn</th>
                <th className="py-2 text-right font-semibold">Tổng giao dịch</th>
                <th className="py-2 text-right font-semibold">Số đơn</th>
              </tr>
            </thead>
            <tbody className="tabular-nums text-[#0f1729]">
              {[...points].reverse().map((p) => (
                <tr key={p.bucket} className="border-t border-[#f1f5fa]">
                  <td className="py-2">{bucketLabel(p.bucket, granularity)}</td>
                  <td className="py-2 text-right">{formatVnd(p.platformFee)}</td>
                  <td className="py-2 text-right">{formatVnd(p.gmv)}</td>
                  <td className="py-2 text-right">{p.orders}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : !hasData ? (
        <div className="flex h-72 items-center justify-center text-sm text-[#8694ad]">Chưa có dữ liệu trong khoảng này</div>
      ) : (
        <div className="h-72 [&_*:focus:not(:focus-visible)]:outline-none">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="#eef2f8" />
              <XAxis dataKey="bucket" tickFormatter={(b: string) => bucketLabel(b, granularity)} tickLine={false} axisLine={{ stroke: '#e2e8f3' }} tick={{ fontSize: 11, fill: '#8694ad' }} minTickGap={16} />
              <YAxis allowDecimals={false} tickFormatter={compact} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#8694ad' }} width={56} />
              <Tooltip cursor={{ fill: '#f1f5fa' }} content={<PointTooltip granularity={granularity} />} />
              <Bar dataKey={metric} fill="#257de0" radius={[4, 4, 0, 0]} maxBarSize={44} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
