"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Card,
  SectionTitle,
  ProfileHeader,
  AvatarField,
  RoleBadge,
  KpiCards,
  Gallery,
  Field,
  Input,
  Select,
  SecurityItem,
  StickyCta,
} from "@/components/profile/ui";
import {
  Reveal,
  MagneticAvatar,
  Counter,
  LiveDot,
  ConfettiBurst,
  PulseDot,
  AnimatedGradientText,
  StickyEditBar,
  useConfetti,
} from "@/components/profile/wow";
import { useEditingProfile } from "@/hooks/useEditingProfile";
import { useProvidersProfile, useUpdateProviderProfile } from "@/hooks/useProvidersProfile";
import { useMe } from "@/hooks/useSession";
import { useSetAvatar } from "@/hooks/useSetAvatar";
import { useQueryClient } from "@tanstack/react-query";
import { Toast } from "@/components/ui/toast";
import { CATEGORY_LABELS } from "@/types/listing";
import type { ProviderProfile } from "@/lib/api/client";
import { ReputationProgressCard } from "@/components/reputation/reputation-badge";
import { useMyReputation } from "@/hooks/useReputation";

interface ShopProfile {
  shopName: string;
  ownerName: string;
  email: string;
  phone: string;
  bio: string;
  avatar: string;
  category: string;
  pickupAddress: string;
  responseHours: string;
  itemsCount: number;
  rentalsCount: number;
  rating: number;
  reviewsCount: number;
  highlights: string[];
  payoutMethod: string;
  bankAccount: string;
  featured: { id: string; title: string; price: string; rating: number; rentals: number; src: string }[];
  gallery: { src: string; caption?: string }[];
}

function apiToForm(p: ProviderProfile | undefined): ShopProfile {
  if (!p) return buildEmpty();
  const cat = CATEGORY_MAP[p.category] ?? p.category;
  return {
    shopName: p.shopName,
    ownerName: p.ownerName,
    email: p.email,
    phone: p.phone ?? '',
    bio: p.bio ?? '',
    avatar: p.avatarUrl ?? '',
    category: cat,
    pickupAddress: p.pickupAddress,
    responseHours: p.responseHours,
    itemsCount: p.itemsCount,
    rentalsCount: p.rentalsCount,
    rating: p.ratingAvg,
    reviewsCount: p.reviewsCount,
    highlights: p.highlights ?? [],
    payoutMethod: p.payoutMethod ?? '',
    bankAccount: p.bankAccount ?? '',
    featured: p.featured
      .filter((f): f is typeof f & { src: string } => Boolean(f.src))
      .map((f) => ({ ...f, price: `${f.price.toLocaleString('vi-VN')}đ/ngày` })),
    gallery: p.gallery.filter((g): g is typeof g & { src: string } => Boolean(g.src)),
  };
}

function buildEmpty(): ShopProfile {
  return {
    shopName: "", ownerName: "", email: "", phone: "",
    bio: "", avatar: "", category: "Phương tiện",
    pickupAddress: "", responseHours: "24 giờ",
    itemsCount: 0, rentalsCount: 0,
    rating: 0, reviewsCount: 0, highlights: [],
    payoutMethod: "", bankAccount: "",
    featured: [], gallery: [],
  };
}

const CATEGORY_MAP: Record<string, string> = {
  CAMPING_TREKKING: "Camping & Trekking",
  VEHICLE: "Phương tiện",
  STAY: "Lưu trú",
  EXPERIENCE: "Trải nghiệm",
  OTHER: "Khác",
};
const CATEGORY_REVERSE: Record<string, string> = Object.fromEntries(
  Object.entries(CATEGORY_MAP).map(([k, v]) => [v, k]),
);

export default function ShopProfilePage() {
  const router = useRouter();
  const { data: me } = useMe();
  const { data: reputation } = useMyReputation();
  const { data: apiData, isLoading, error } = useProvidersProfile();
  // Bảo vệ route: chỉ PROVIDER mới được vào /profile/shop
  useEffect(() => {
    if (!me) return;
    const roles = (me.roles ?? []) as string[];
    if (!roles.includes('PROVIDER')) {
      router.replace(roles.includes('TRAVELER') ? '/profile/travel' : '/profile');
    }
  }, [me, router]);
  const { data: p, setData: setP, editing, setEditing, save, cancel, savedAt } =
    useEditingProfile<ShopProfile>("flextrip.profile.shop", buildEmpty());
  const [showSaved, setShowSaved] = useState(false);
  const [newHighlight, setNewHighlight] = useState("");

  // Chỉ hiện toast khi savedAt thay đổi (tức save thật sự)
  useEffect(() => {
    if (!savedAt) return;
    setShowSaved(true);
    const timer = setTimeout(() => setShowSaved(false), 3000);
    return () => clearTimeout(timer);
  }, [savedAt]);

  const { mutateAsync: uploadAvatar, isPending: avatarUploading } = useSetAvatar();
  const { mutateAsync: updateProvider } = useUpdateProviderProfile();
  const qc = useQueryClient();
  const [showConfetti, setShowConfetti] = useState(false);
  const confetti = useConfetti(36);

  // Sync local state when API data loads
  useEffect(() => {
    if (apiData) {
      setP(apiToForm(apiData));
    }
  }, [apiData, setP]);

  const completion = computeCompletion(p);
  const providerReputation = reputation?.badges.find(
    (badge) => badge.code === 'TRUSTED_PROVIDER',
  );

  function update<K extends keyof ShopProfile>(k: K, v: ShopProfile[K]) {
    setP((s) => ({ ...s, [k]: v }));
  }
  function removeHighlight(h: string) {
    setP((s) => ({ ...s, highlights: s.highlights.filter((x) => x !== h) }));
  }
  function addHighlight() {
    const h = newHighlight.trim();
    if (!h || p.highlights.includes(h) || p.highlights.length >= 8) return;
    setP((s) => ({ ...s, highlights: [...s.highlights, h] }));
    setNewHighlight("");
  }
  async function handleSave() {
    try {
      await updateProvider({
        shopName: p.shopName,
        ownerName: p.ownerName,
        phone: p.phone || undefined,
        bio: p.bio || undefined,
        avatarUrl: p.avatar || undefined,
        category: CATEGORY_REVERSE[p.category] || p.category,
        pickupAddress: p.pickupAddress,
        responseHours: p.responseHours,
        highlights: p.highlights,
        payoutMethod: p.payoutMethod,
        bankAccount: p.bankAccount,
      });
      save();
      setShowConfetti(true);
      setTimeout(() => setShowConfetti(false), 1600);
    } catch (err) {
      console.error("Lưu thất bại:", err);
    }
  }

  return (
    <div className="pb-28 pt-24 sm:pt-28">
      <ProfileHeader
        showCover
        eyebrow="PROVIDER"
        roleBadge={<RoleBadge role="PROVIDER" />}
        name={p.shopName}
        subtitle={`Chủ shop: ${p.ownerName} · ${(CATEGORY_LABELS as Record<string, string>)[p.category] ?? CATEGORY_MAP[p.category] ?? p.category} · 📍 ${p.pickupAddress}`}
        completion={completion}
        avatar={
          <div className="relative">
            <MagneticAvatar>
              <AvatarField
                name={p.shopName}
                value={p.avatar}
                uploading={avatarUploading}
                onUpload={async (file) => {
                  const url = await uploadAvatar(file);
                  qc.invalidateQueries({ queryKey: ['me'] });
                  qc.invalidateQueries({ queryKey: ['provider-profile'] });
                  return url;
                }}
                onChange={(v) => update("avatar", v)}
                disabled={!editing}
                size="lg"
              />
            </MagneticAvatar>
            {/* Live badge "LIVE" đập đỏ trên avatar shop */}
            <div className="absolute -bottom-2 -right-2">
              <LiveDot label="TRỰC TIẾP" tone="red" />
            </div>
          </div>
        }
        actions={
          !editing ? (
            <>
              <button
                onClick={() => setEditing(true)}
                className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold text-white shadow-md transition-transform hover:scale-105"
                style={{ background: "#2a7bd9", boxShadow: "0 8px 20px -8px rgba(42,123,217,0.5)" }}
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                </svg>
                Chỉnh sửa shop
              </button>
            </>
          ) : (
            <>
              <button
                onClick={handleSave}
                className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold text-white shadow-md transition-transform hover:scale-105"
                style={{ background: "#2a7bd9", boxShadow: "0 8px 20px -8px rgba(42,123,217,0.5)" }}
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
                Lưu
              </button>
              <button
                onClick={cancel}
                className="rounded-full border bg-white px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-[var(--surface-muted)]"
                style={{ borderColor: "#e2e8f3" }}
              >
                Hủy
              </button>
            </>
          )
        }
      />

      {savedAt && (
        <div className="mx-auto mt-4 max-w-6xl px-6">
          <div
            className="flex items-center gap-2 rounded-lg border px-4 py-2.5 text-sm"
            style={{ borderColor: "rgba(146,238,232,0.4)", background: "rgba(146,238,232,0.15)", color: "#1e5aa8" }}
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
            Đã lưu hồ sơ shop lúc {savedAt}
          </div>
        </div>
      )}

      <section className="mx-auto mt-4 max-w-6xl px-6">
        <Reveal>
          <KpiCards
            items={[
              {
                label: "Đồ đang cho thuê",
                value: p.itemsCount,
                hint: `${p.featured.length} nổi bật`,
                valueNode: <Counter value={p.itemsCount} />,
                icon: (
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
                  </svg>
                ),
              },
              {
                label: "Lượt thuê",
                value: p.rentalsCount,
                hint: "tất cả thời gian",
                valueNode: <Counter value={p.rentalsCount} />,
                icon: (
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
                  </svg>
                ),
              },
              {
                label: "Cam kết phản hồi",
                value: p.responseHours,
                hint: "do shop đặt",
                icon: (
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                ),
              },
              {
                label: "Đánh giá",
                value: `${p.rating.toFixed(1)} ⭐`,
                hint: `${p.reviewsCount} reviews`,
                valueNode: <><Counter value={p.rating} decimals={1} /> ⭐</>,
                icon: (
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.286 3.957a1 1 0 00.95.69h4.162c.969 0 1.371 1.24.588 1.81l-3.37 2.448a1 1 0 00-.364 1.118l1.287 3.957c.3.921-.755 1.688-1.539 1.118l-3.36-2.448a1 1 0 00-1.176 0l-3.36 2.448c-.783.57-1.838-.197-1.539-1.118l1.287-3.957a1 1 0 00-.364-1.118L2.05 9.384c-.783-.57-.38-1.81.588-1.81h4.162a1 1 0 00.95-.69l1.286-3.957z" />
                  </svg>
                ),
              },
            ]}
          />
        </Reveal>
      </section>

      {providerReputation && (
        <section className="mx-auto mt-4 max-w-6xl px-6">
          <Reveal>
            <ReputationProgressCard badge={providerReputation} />
          </Reveal>
        </section>
      )}

      <section className="mx-auto mt-4 max-w-6xl px-6">
        <Reveal>
          <div className="flex flex-wrap gap-3 mb-2">
            <Link
              href="/dashboard/listings"
              className="inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-all hover:shadow-md"
              style={{ borderColor: '#2a7bd9', color: '#2a7bd9', background: 'rgba(42,123,217,0.06)' }}
            >
              <span>📦</span> Quản lý sản phẩm
            </Link>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-all hover:shadow-md"
              style={{ borderColor: '#DCEFFB', color: '#5a6b85', background: '#fff' }}
            >
              <span>🏕️</span> Provider Dashboard
            </Link>
          </div>
        </Reveal>
      </section>

      <section className="mx-auto mt-4 max-w-6xl px-6">
        <Reveal>
          <SectionTitle
            eyebrow={
              <span className="inline-flex items-center gap-1.5">
                <PulseDot color="#92eee8" size={6} />
                Why me
              </span>
            }
            title={<AnimatedGradientText>Tại sao chọn tôi</AnimatedGradientText>}
            desc="Các cam kết giúp traveler tin tưởng khi đặt thuê."
          />
        </Reveal>
        {p.highlights.length === 0 && !editing && (
          <p className="text-sm" style={{ color: "#5a6b85" }}>
            Chưa có cam kết nào. Bấm &quot;Chỉnh sửa shop&quot; để thêm cam kết giúp traveler tin tưởng hơn.
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {p.highlights.map((h) => (
            <div
              key={h}
              className="flex w-full items-center justify-between gap-2 rounded-xl border p-4 text-left"
              style={{ borderColor: "#92eee8", background: "rgba(146,238,232,0.18)", color: "#1e5aa8" }}
            >
              <span className="text-base font-semibold">{h}</span>
              {editing && (
                <button type="button" onClick={() => removeHighlight(h)} aria-label={`Xóa ${h}`} className="text-sm font-bold opacity-60 hover:opacity-100">
                  ✕
                </button>
              )}
            </div>
          ))}
        </div>
        {editing && p.highlights.length < 8 && (
          <div className="mt-3 flex max-w-md gap-2">
            <Input value={newHighlight} onChange={setNewHighlight} placeholder="VD: Giao nhận tận nơi" />
            <button
              type="button"
              onClick={addHighlight}
              className="shrink-0 rounded-lg px-4 text-sm font-semibold text-white"
              style={{ background: "#2a7bd9" }}
            >
              Thêm
            </button>
          </div>
        )}
      </section>

      <section className="mx-auto mt-4 max-w-6xl px-6">
        <SectionTitle eyebrow="Gallery" title="Setup của tôi" desc="Ảnh thực tế đồ cho thuê tại shop." />
        {p.gallery.length > 0 ? (
          <Gallery images={p.gallery} total={p.gallery.length} />
        ) : (
          <p className="text-sm" style={{ color: "#5a6b85" }}>Chưa có ảnh. Ảnh được lấy từ các sản phẩm đang cho thuê của shop.</p>
        )}
      </section>

      <section className="mx-auto mt-4 grid max-w-6xl gap-6 px-6 lg:grid-cols-3">
        <Card title="Thông tin shop" subtitle="Hồ sơ Provider" className="lg:col-span-2">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Tên shop" required>
              <Input value={p.shopName} onChange={(v) => update("shopName", v)} disabled={!editing} />
            </Field>
            <Field label="Chủ shop" required>
              <Input value={p.ownerName} onChange={(v) => update("ownerName", v)} disabled={!editing} />
            </Field>
            <Field label="Email đăng nhập (không đổi được tại đây)">
              <Input type="email" value={p.email} onChange={() => {}} disabled />
            </Field>
            <Field label="Số điện thoại / Zalo" required>
              <Input value={p.phone} onChange={(v) => update("phone", v)} disabled={!editing} />
            </Field>
            <Field label="Danh mục chính" full>
              <Select
                value={p.category}
                onChange={(v) => update("category", v)}
                disabled={!editing}
                options={[
                  { value: "Camping & Trekking", label: "Camping & Trekking" },
                  { value: "Phương tiện", label: "Phương tiện (xe máy, ô tô)" },
                  { value: "Lưu trú", label: "Lưu trú (homestay, villa)" },
                  { value: "Trải nghiệm", label: "Trải nghiệm (tour, workshop)" },
                  { value: "Khác", label: "Khác" },
                ]}
              />
            </Field>
            <Field label="Điểm giao nhận" full>
              <Input
                value={p.pickupAddress}
                onChange={(v) => update("pickupAddress", v)}
                disabled={!editing}
                icon={
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                  </svg>
                }
              />
            </Field>
            <Field label="Cam kết phản hồi" full>
              <Input value={`${p.responseHours}`} onChange={(v) => update("responseHours", v)} disabled={!editing} placeholder="VD: 2 giờ" />
            </Field>
            <Field label="Ngân hàng nhận tiền">
              <Input value={p.payoutMethod} onChange={(v) => update("payoutMethod", v)} disabled={!editing} placeholder="VD: Vietcombank" />
            </Field>
            <Field label="Số tài khoản">
              <Input value={p.bankAccount} onChange={(v) => update("bankAccount", v)} disabled={!editing} placeholder="VD: 0123456789" />
            </Field>
            <Field label="Mô tả shop" full>
              <textarea
                value={p.bio}
                disabled={!editing}
                onChange={(e) => update("bio", e.target.value)}
                rows={4}
                className="w-full rounded-lg border bg-white px-4 py-2.5 text-sm outline-none focus:ring-2 disabled:bg-[var(--surface-muted)]"
                style={{ borderColor: "#e2e8f3" }}
              />
            </Field>
          </div>
        </Card>

        <Card title="Đồ cho thuê nổi bật" subtitle="Top 2 theo lượt thuê" className="lg:col-span-2">
          {p.featured.length === 0 && (
            <p className="text-sm" style={{ color: "#5a6b85" }}>Shop chưa có sản phẩm nào đang cho thuê.</p>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {p.featured.map((it) => (
              <div
                key={it.id}
                className="overflow-hidden rounded-xl border"
                style={{ borderColor: "#e2e8f3" }}
              >
                <div className="relative aspect-[4/3] overflow-hidden bg-[var(--surface-muted)]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={it.src} alt={it.title} className="h-full w-full object-cover" />
                  <div className="absolute right-2 top-2 rounded-full bg-white/95 px-2 py-0.5 text-[11px] font-bold" style={{ color: "#2a7bd9" }}>
                    ⭐ {it.rating.toFixed(1)}
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-sm font-semibold">{it.title}</div>
                  <div className="mt-1 flex items-center justify-between text-xs" style={{ color: "#5a6b85" }}>
                    <span>{it.rentals} lượt thuê</span>
                    <span className="font-bold" style={{ color: "#2a7bd9" }}>{it.price}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <Link
            href="/dashboard/listings"
            className="mt-4 inline-flex items-center gap-1 text-sm font-semibold"
            style={{ color: "#2a7bd9" }}
          >
            Xem tất cả {p.itemsCount} đồ đang cho thuê →
          </Link>
        </Card>

        <Card title="Điểm giao nhận" subtitle="Địa chỉ traveler đến nhận đồ">
          <p className="text-sm" style={{ color: "#0f1729" }}>📍 {p.pickupAddress || "Chưa cập nhật"}</p>
        </Card>

        <Card title="Bảo mật" subtitle="Mật khẩu & xác thực" className="lg:col-span-2">
          <div className="grid gap-6 sm:grid-cols-2">
            <SecurityItem
              icon={
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                </svg>
              }
              title="Mật khẩu"
              desc="Đổi mật khẩu đăng nhập của bạn"
              action="Đổi"
              href="/forgot-password"
            />
            <SecurityItem
              icon={
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                </svg>
              }
              title="Xác thực 2 lớp (2FA)"
              desc={me?.twoFactorEnabled ? "Đang bật" : "Chưa bật"}
            />
          </div>
        </Card>
      </section>

      <StickyCta primary={{ label: "📦 Quản lý sản phẩm", onClick: () => router.push("/dashboard/listings") }} />
      <StickyEditBar visible={editing} savedAt={savedAt} onSave={handleSave} onCancel={cancel} brand="#2a7bd9" />
      {showConfetti && <ConfettiBurst pieces={confetti} />}
      <Toast position="top-right" show={showSaved} message="Đã lưu hồ sơ thành công!" onClose={() => setShowSaved(false)} />
    </div>
  );
}

function computeCompletion(p: ShopProfile): number {
  const checks: boolean[] = [
    Boolean(p.shopName.trim()),
    Boolean(p.ownerName.trim()),
    /^\S+@\S+\.\S+$/.test(p.email),
    Boolean(p.phone.trim()),
    Boolean(p.pickupAddress.trim()),
    Boolean(p.category),
    Boolean(p.bio.trim()) && p.bio.length >= 50,
    Boolean(p.avatar),
    p.highlights.length >= 3,
    p.gallery.length >= 5,
  ];
  return Math.round((checks.filter(Boolean).length / checks.length) * 100);
}
