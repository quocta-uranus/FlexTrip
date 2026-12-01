import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { adminApi } from '@/lib/api/admin';
import type { Granularity } from '@/types/admin';

export const REVENUE_PERIODS = [
  { months: 1, label: '1 tháng', granularity: 'day' },
  { months: 3, label: '3 tháng', granularity: 'week' },
  { months: 6, label: '6 tháng', granularity: 'month' },
  { months: 12, label: '12 tháng', granularity: 'month' },
] as const satisfies readonly { months: number; label: string; granularity: Granularity }[];

export type RevenuePeriod = (typeof REVENUE_PERIODS)[number];

function rangeOf(months: number) {
  const to = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const [year, month, day] = to.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month - months, 0)).getUTCDate();
  const from = new Date(Date.UTC(year, month - 1 - months, Math.min(day, lastDay))).toISOString().slice(0, 10);
  return { from, to };
}

export function useAdminRevenue({ months, granularity }: RevenuePeriod) {
  const range = rangeOf(months);
  return useQuery({
    queryKey: ['admin', 'analytics', 'revenue', range.from, range.to, granularity],
    queryFn: () => adminApi.analytics.revenue({ ...range, granularity }),
    placeholderData: keepPreviousData,
  });
}
