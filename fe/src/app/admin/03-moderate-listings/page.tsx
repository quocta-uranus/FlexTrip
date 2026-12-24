"use client";

import { useState } from "react";
import { Reveal, LiveDot } from "@/components/profile/wow";
import { Pagination } from "@/components/admin/pagination";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { useAdminToast } from "@/components/admin/use-admin-toast";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { CATEGORY_ICONS } from "@/constants/categories";
import {
  useAdminListings,
  useListingFlags,
  useListingModerationStats,
  useModerateListing,
  useReviewHighValue,
} from "@/hooks/admin/use-admin-listings";
import { formatDate, formatDateTime, formatVnd } from "@/lib/format";
import { LISTING_STATUS_LABEL, type AdminListing, type ListingTab, type ModerateAction } from "@/types/admin";

const statusStyles: Record<string, { label: string; color: string; bg: string }> = {
  ACTIVE: { label: "Đang hiển thị", color: "#16a34a", bg: "rgba(34,197,94,0.1)" },
  INACTIVE: { label: "Tạm ẩn", color: "#ca8a04", bg: "rgba(234,179,8,0.1)" },
  SUSPENDED: { label: "Đã tạm khoá", color: "#ea580c", bg: "rgba(234,88,12,0.1)" },
  REMOVED: { label: "Đã gỡ", color: "#6b7280", bg: "rgba(107,114,128,0.1)" },
  DRAFT: { label: "Bản nháp", color: "#8694ad", bg: "rgba(134,148,173,0.15)" },
};

const categoryEmoji: Record<string, string> = CATEGORY_ICONS as Record<string, string>;

const TABS: ListingTab[] = ["PENDING_HIGH_VALUE", "FLAGGED", "ACTIVE", "SUSPENDED", "REMOVED", "ALL"];

const TAB_LABEL: Record<ListingTab, string> = {
  PENDING_HIGH_VALUE: "Chờ duyệt giá trị cao",
  FLAGGED: "Bị gắn cờ",
  ACTIVE: "Đang hiển thị",
  SUSPENDED: "Đã tạm khoá",
  REMOVED: "Đã gỡ",
  ALL: "Tất cả",
};

const ACTION_LABEL: Record<ModerateAction, string> = {
  KEEP: "giữ tin",
  HIDE: "ẩn tin",
  REMOVE: "gỡ tin",
  RESTORE: "khôi phục",
};

type Target = { listing: AdminListing; action: ModerateAction };

export default function ModerateListingsPage() {
  const [tab, setTab] = useState<ListingTab>("PENDING_HIGH_VALUE");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const debounced = useDebouncedValue(search);
  const filterKey = `${tab}|${debounced}`;
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  if (filterKey !== prevFilterKey) {
    setPrevFilterKey(filterKey);
    setPage(1);
  }

  const { data, isLoading } = useAdminListings({ tab, search: debounced, page });
  const { data: stats } = useListingModerationStats();
  const moderate = useModerateListing();
  const toast = useAdminToast();
  const [target, setTarget] = useState<Target | null>(null);
  const [openFlagsFor, setOpenFlagsFor] = useState<string | null>(null);
  const { data: flags, isLoading: flagsLoading } = useListingFlags(openFlagsFor);

  const listings = data?.items ?? [];

  const onConfirm = (note: string) => {
    if (!target) return;
    moderate.mutate(
      { id: target.listing.id, action: target.action, note: note || undefined },
      {
        onSuccess: (res) => {
          const base = `Đã ${ACTION_LABEL[target.action]}`;
          const extra = res.flagsUpdated > 0 ? `\n${res.flagsUpdated} báo cáo đã được xử lý` : "";
          toast.success(base + extra);
          setTarget(null);
        },
        onError: toast.error,
      },
    );
  };

  const actionButtons = (listing: AdminListing) => {
    const buttons: { label: string; action: ModerateAction; className: string; style: React.CSSProperties }[] = [];
    const live = listing.status === "ACTIVE" || listing.status === "INACTIVE";

    if (live && listing.openFlagsCount > 0) {
      buttons.push(
        { label: "Giữ tin", action: "KEEP", className: "rounded-full bg-[#16a34a] px-4 py-2 text-sm font-semibold text-white transition-all hover:bg-[#15803d]", style: {} },
        { label: "Ẩn", action: "HIDE", className: "rounded-full border px-4 py-2 text-sm font-semibold transition-all hover:bg-[#fff7ed]", style: { borderColor: "#fed7aa", color: "#ea580c" } },
        { label: "Gỡ", action: "REMOVE", className: "rounded-full border px-4 py-2 text-sm font-semibold transition-all hover:bg-[#fef2f2]", style: { borderColor: "#fecaca", color: "#dc2626" } },
      );
    } else if (live) {
      buttons.push(
        { label: "Ẩn", action: "HIDE", className: "rounded-full border px-4 py-2 text-sm font-semibold transition-all hover:bg-[#fff7ed]", style: { borderColor: "#fed7aa", color: "#ea580c" } },
        { label: "Gỡ", action: "REMOVE", className: "rounded-full border px-4 py-2 text-sm font-semibold transition-all hover:bg-[#fef2f2]", style: { borderColor: "#fecaca", color: "#dc2626" } },
      );
    } else if (listing.status === "SUSPENDED") {
      buttons.push(
        { label: "Khôi phục", action: "RESTORE", className: "rounded-full bg-[#16a34a] px-4 py-2 text-sm font-semibold text-white transition-all hover:bg-[#15803d]", style: {} },
        { label: "Gỡ", action: "REMOVE", className: "rounded-full border px-4 py-2 text-sm font-semibold transition-all hover:bg-[#fef2f2]", style: { borderColor: "#fecaca", color: "#dc2626" } },
      );
    } else if (listing.status === "REMOVED") {
      buttons.push(
        { label: "Khôi phục", action: "RESTORE", className: "rounded-full bg-[#16a34a] px-4 py-2 text-sm font-semibold text-white transition-all hover:bg-[#15803d]", style: {} },
      );
    }

    return buttons;
  };

  return (
    <div className="p-8">
      <div className="mb-8 flex items-start justify-between">
        <div>
          <div className="mb-1 flex items-center gap-3">
            <LiveDot label="ĐANG KIỂM DUYỆT" tone="red" />
          </div>
          <h1 className="text-3xl font-bold" style={{ color: "#0f1729" }}>Kiểm duyệt tin đăng</h1>
          <p className="mt-1 text-sm" style={{ color: "#5a6b85" }}>Duyệt hoặc gỡ bỏ tin đăng bị gắn cờ vi phạm chính sách</p>
        </div>
      </div>

      <div className="mb-8 grid gap-4 sm:grid-cols-4">
        {[
          { label: "Tin bị gắn cờ", value: stats?.flagged ?? "—", color: "#dc2626", bg: "rgba(239,68,68,0.1)" },
          { label: "Đã tạm khoá", value: stats?.suspended ?? "—", color: "#ca8a04", bg: "rgba(234,179,8,0.1)" },
          { label: "Đã gỡ tuần này", value: stats?.removedThisWeek ?? "—", color: "#6b7280", bg: "rgba(107,114,128,0.1)" },
          { label: "Thời gian xử lý trung bình", value: stats?.avgResolutionHours == null ? "—" : `${stats.avgResolutionHours} giờ`, color: "#2a7bd9", bg: "rgba(42,123,217,0.1)" },
        ].map((stat) => (
          <Reveal key={stat.label}>
            <div className="rounded-2xl border bg-white p-4" style={{ borderColor: "#e2e8f3" }}>
              <div className="flex items-center justify-between">
                <div className="text-2xl font-bold" style={{ color: stat.color }}>{stat.value}</div>
                <div className="flex h-10 w-10 items-center justify-center rounded-xl" style={{ background: stat.bg }}>
                  <div className="h-3 w-3 rounded-full" style={{ background: stat.color }} />
                </div>
              </div>
              <div className="mt-1 text-xs" style={{ color: "#5a6b85" }}>{stat.label}</div>
            </div>
          </Reveal>
        ))}
      </div>

      <div className="mb-4">
        <div className="relative max-w-md">
          <svg className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
          </svg>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo tiêu đề, địa điểm, provider..."
            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm outline-none focus:ring-2 focus:ring-blue-500/30"
          />
        </div>
      </div>

      <div className="mb-6 flex items-center gap-2 border-b" style={{ borderColor: "#e2e8f3" }}>
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`px-4 py-3 text-sm font-semibold transition-all ${tab === t ? "border-b-2 text-[#2a7bd9]" : "text-[#5a6b85] hover:text-[#0f1729]"}`}
            style={{ borderColor: tab === t ? "#2a7bd9" : "transparent" }}
          >
            {TAB_LABEL[t]}
            {t === "PENDING_HIGH_VALUE" && (stats?.pendingHighValue ?? 0) > 0 && (
              <span className="ml-2 rounded-full px-2 py-0.5 text-xs" style={{ background: "rgba(245,158,11,0.2)", color: "#b45309" }}>
                {stats?.pendingHighValue}
              </span>
            )}
            {t === "FLAGGED" && (
              <span className="ml-2 rounded-full px-2 py-0.5 text-xs" style={{ background: "rgba(239,68,68,0.2)", color: "#dc2626" }}>
                {stats?.flagged ?? 0}
              </span>
            )}
            {t === "SUSPENDED" && (
              <span className="ml-2 rounded-full px-2 py-0.5 text-xs" style={{ background: "rgba(234,179,8,0.2)", color: "#ca8a04" }}>
                {stats?.suspended ?? 0}
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="space-y-4">
        {isLoading &&
          Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-36 w-full rounded-2xl" />)}
        {!isLoading && listings.length === 0 && (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
            Không có tin đăng trong tab này.
          </div>
        )}
        {listings.map((listing, i) => {
          const st = statusStyles[listing.status] ?? statusStyles.ACTIVE;
          const flagged = listing.openFlagsCount > 0;
          return (
            <Reveal key={listing.id} delay={i * 40}>
              <div
                className={`rounded-2xl border bg-white p-6 transition-all hover:shadow-lg ${flagged ? "ring-2 ring-red-200" : ""}`}
                style={{ borderColor: flagged ? "#fecaca" : "#e2e8f3" }}
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-4">
                    {listing.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={listing.imageUrl} alt="" className="h-14 w-14 rounded-2xl object-cover" />
                    ) : (
                      <div className="flex h-14 w-14 items-center justify-center rounded-2xl text-2xl" style={{ background: "rgba(146,238,232,0.2)" }}>
                        {categoryEmoji[listing.category] || "📦"}
                      </div>
                    )}
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-lg font-bold" style={{ color: "#0f1729" }}>{listing.title}</h3>
                        <span
                          className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold"
                          style={{ color: st.color, background: st.bg }}
                        >
                          {flagged && "🚩"}
                          {LISTING_STATUS_LABEL[listing.status] ?? listing.status}
                        </span>
                      </div>
                      <p className="mt-1 text-sm" style={{ color: "#5a6b85" }}>
                        Provider: <span className="font-semibold" style={{ color: "#0f1729" }}>{listing.provider.name}</span>
                      </p>
                      <p className="text-sm" style={{ color: "#5a6b85" }}>
                        📍 {listing.location} ·{" "}
                        <span className="font-semibold" style={{ color: "#16a34a" }}>
                          {formatVnd(listing.price)}/ngày
                        </span>
                      </p>
                      {listing.isHighValue && <HighValueReview listing={listing} />}
                      {listing.openFlagsCount > 0 && listing.latestFlag && (
                        <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3">
                          <div className="mb-1 flex items-center gap-2">
                            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-red-500 text-xs font-bold text-white">
                              {listing.openFlagsCount}
                            </span>
                            <span className="text-sm font-semibold text-red-700">Lý do gắn cờ:</span>
                          </div>
                          <p className="text-sm text-red-600">{listing.latestFlag.reason}</p>
                          <p className="mt-1 text-xs text-red-400">Báo cáo ngày {formatDate(listing.latestFlag.createdAt)}</p>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {listing.openFlagsCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setOpenFlagsFor(listing.id)}
                        className="rounded-full border px-4 py-2 text-sm font-semibold transition-all hover:bg-[#f1f5fa]"
                        style={{ borderColor: "#e2e8f3", color: "#5a6b85" }}
                      >
                        Xem báo cáo
                      </button>
                    )}
                    {/* Trang công khai chỉ mở được khi tin đang hiển thị; tin nháp hay đã khoá trả về 404 */}
                    {listing.status === "ACTIVE" && (
                      <a
                        href={`/listings/${listing.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-full border px-4 py-2 text-sm font-semibold transition-all hover:bg-[#f1f5fa]"
                        style={{ borderColor: "#e2e8f3", color: "#5a6b85" }}
                      >
                        Xem tin
                      </a>
                    )}
                    {actionButtons(listing).map((btn) => (
                      <button
                        key={btn.action}
                        type="button"
                        onClick={() => setTarget({ listing, action: btn.action })}
                        className={btn.className}
                        style={btn.style}
                      >
                        {btn.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </Reveal>
          );
        })}
      </div>

      <Pagination page={page} totalPages={data?.totalPages ?? 1} onChange={setPage} />

      <ConfirmDialog
        open={target !== null}
        onOpenChange={(o) => !o && setTarget(null)}
        title={
          target
            ? `${target.action === "REMOVE" ? "Gỡ" : target.action === "HIDE" ? "Ẩn" : target.action === "KEEP" ? "Giữ" : "Khôi phục"} tin "${target.listing.title}"?`
            : ""
        }
        confirmLabel={target ? ACTION_LABEL[target.action].replace(/^./, (c) => c.toUpperCase()) : "Xác nhận"}
        tone={target?.action === "REMOVE" ? "danger" : "default"}
        requireReason={target?.action === "HIDE" || target?.action === "REMOVE"}
        optionalReason={target?.action === "KEEP" || target?.action === "RESTORE"}
        pending={moderate.isPending}
        onConfirm={onConfirm}
      />

      <Dialog open={openFlagsFor !== null} onOpenChange={(o) => !o && setOpenFlagsFor(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Báo cáo vi phạm</DialogTitle>
          </DialogHeader>
          <div className="max-h-80 space-y-3 overflow-y-auto">
            {flagsLoading && <Skeleton className="h-20 w-full" />}
            {!flagsLoading && (flags?.length ?? 0) === 0 && (
              <p className="text-sm text-slate-500">Không có báo cáo.</p>
            )}
            {(flags ?? []).map((f) => (
              <div key={f.id} className="rounded-xl border border-slate-200 p-3">
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-slate-900">{f.reason}</span>
                  {f.source === "SYSTEM" && (
                    <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-700">AI</span>
                  )}
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">{f.status}</span>
                </div>
                <p className="text-xs text-slate-500">
                  {f.reporter?.name ?? "Hệ thống"} · {formatDateTime(f.createdAt)}
                </p>
                {f.resolvedBy && (
                  <p className="mt-1 text-xs text-slate-500">
                    Xử lý bởi {f.resolvedBy.name}
                    {f.resolutionNote ? `: ${f.resolutionNote}` : ""}
                  </p>
                )}
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {toast.node}
    </div>
  );
}

function HighValueReview({ listing }: { listing: AdminListing }) {
  const review = useReviewHighValue();
  const toast = useAdminToast();
  const [note, setNote] = useState("");
  const [viewDocs, setViewDocs] = useState(false);
  const approved = !!listing.highValueApprovedAt;
  const submitted = listing.conditionCommitmentUrls.length > 0 && !!listing.conditionVerifiedBy;

  function decide(decision: "APPROVE" | "REJECT") {
    review.mutate(
      { id: listing.id, decision, note: decision === "REJECT" ? note.trim() : undefined },
      {
        onSuccess: () => toast.success(decision === "APPROVE" ? "Đã duyệt hồ sơ" : "Đã từ chối hồ sơ"),
        onError: toast.error,
      },
    );
  }

  return (
    <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
      {toast.node}
      <p className="font-semibold text-amber-800">
        Thiết bị giá trị cao · {listing.marketValue ? formatVnd(listing.marketValue) : "chưa khai giá trị"}
        {approved && " · Đã duyệt hồ sơ"}
      </p>
      {!submitted && <p className="mt-1 text-amber-700">Provider chưa nộp đủ hồ sơ cam kết.</p>}
      {submitted && (
        <>
          <p className="mt-1 text-amber-700">Bên xác nhận: {listing.conditionVerifiedBy}</p>
          <button
            type="button"
            onClick={() => setViewDocs(true)}
            className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#2a7bd9] transition hover:bg-amber-100"
          >
            Xem hồ sơ cam kết ({listing.conditionCommitmentUrls.length} ảnh)
          </button>
          <Dialog open={viewDocs} onOpenChange={setViewDocs}>
            <DialogContent className="sm:max-w-3xl">
              <DialogHeader>
                <DialogTitle>Hồ sơ cam kết · {listing.title}</DialogTitle>
              </DialogHeader>
              <div className="grid max-h-[70vh] gap-3 overflow-y-auto sm:grid-cols-2">
                {listing.conditionCommitmentUrls.map((u, i) => (
                  <CommitmentImage key={u} url={u} index={i + 1} />
                ))}
              </div>
            </DialogContent>
          </Dialog>
          {!approved && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Lý do (bắt buộc khi từ chối)"
                className="min-w-[14rem] flex-1 rounded-lg border border-amber-200 bg-white px-3 py-1.5 text-sm outline-none"
              />
              <button
                type="button"
                disabled={review.isPending}
                onClick={() => decide("APPROVE")}
                className="rounded-full bg-green-600 px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                Duyệt hồ sơ
              </button>
              <button
                type="button"
                disabled={review.isPending || !note.trim()}
                onClick={() => decide("REJECT")}
                className="rounded-full border border-red-300 px-4 py-1.5 text-sm font-semibold text-red-600 disabled:opacity-50"
              >
                Từ chối
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// Hồ sơ có thể là ảnh hoặc tệp khác; ảnh không tải được thì còn đường dẫn để mở tệp
function CommitmentImage({ url, index }: { url: string; index: number }) {
  const [failed, setFailed] = useState(false);
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
      {failed ? (
        <div className="flex h-40 items-center justify-center text-sm font-semibold text-[#2a7bd9] underline">Mở tệp {index}</div>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={`Hồ sơ cam kết ${index}`} onError={() => setFailed(true)} className="h-56 w-full object-contain" />
      )}
      <p className="px-3 py-1.5 text-xs text-slate-500">Ảnh {index}</p>
    </a>
  );
}
