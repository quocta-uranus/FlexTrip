'use client';

import Link from 'next/link';
import { UserRoundCog } from 'lucide-react';
import type { PersonalizationSummary } from '@/lib/api/recommendations';

const SOURCE_LABEL: Record<PersonalizationSummary['interests'][number]['source'], string> = {
  declared: 'bạn đã chọn',
  trip: 'theo loại chuyến đi',
  bio: 'từ giới thiệu của bạn',
  behavior: 'từ lịch sử của bạn',
};

const vnd = (n: number) => n.toLocaleString('vi-VN');

export function PersonalizationBanner({ profile }: { profile?: PersonalizationSummary }) {
  if (!profile) return null;
  const { interests, ageBand, budget, missing } = profile;
  if (interests.length === 0 && missing.length === 0) return null;

  const budgetText = budget?.max != null ? `≤ ${vnd(budget.max)}₫/chuyến` : budget?.min != null ? `từ ${vnd(budget.min)}₫/chuyến` : null;

  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-violet-100 bg-violet-50/60 px-4 py-3 text-sm">
      <div className="min-w-0 space-y-1.5">
        {interests.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-violet-900">Gợi ý dựa trên:</span>
            {interests.map((i) => (
              <span key={i.activity} title={SOURCE_LABEL[i.source]} className="rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-violet-700 ring-1 ring-violet-200">
                {i.label}
              </span>
            ))}
            {budgetText && <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-violet-700 ring-1 ring-violet-200">{budgetText}</span>}
            {ageBand && <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-violet-700 ring-1 ring-violet-200">{ageBand}</span>}
          </div>
        )}
        {missing.length > 0 && (
          <p className="text-xs text-slate-600">
            Bổ sung <strong>{missing.slice(0, 3).join(', ')}</strong> để gợi ý sát với bạn hơn.
          </p>
        )}
      </div>
      {missing.length > 0 && (
        <Link
          href="/profile/travel"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-violet-600 px-3 py-2 text-xs font-semibold text-white hover:bg-violet-700"
        >
          <UserRoundCog className="h-3.5 w-3.5" />
          Cập nhật hồ sơ sở thích
        </Link>
      )}
    </div>
  );
}
