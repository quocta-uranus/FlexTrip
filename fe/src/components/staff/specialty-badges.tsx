import { specialtyMeta } from '@/lib/staff-specialties';

interface Props {
  specialties: readonly string[];
  emptyText?: string;
  highlight?: string;
}

export function SpecialtyBadges({ specialties, emptyText = 'Chưa chọn chuyên môn', highlight }: Props) {
  if (specialties.length === 0) return <span className="text-xs text-[#8694ad]">{emptyText}</span>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {specialties.map((s) => {
        const meta = specialtyMeta(s);
        return (
          <span
            key={s}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
              highlight === s ? 'ring-2 ring-emerald-400' : ''
            }`}
            style={{ backgroundColor: meta?.bg ?? '#f1f5fa', color: meta?.color ?? '#5a6b85' }}
          >
            <span aria-hidden>{meta?.emoji}</span>
            {meta?.label ?? s}
          </span>
        );
      })}
    </div>
  );
}
