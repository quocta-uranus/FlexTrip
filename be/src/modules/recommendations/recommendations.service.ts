import { Injectable, Logger, NotFoundException, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { ListingStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  EmbeddableListing, SearchTerm, blendScore, contentHash, cosine, embeddingText, isRepeatedSearch, searchAffinity, weightedMean,
} from './recommendations.math';
import {
  AGE_BAND_LABEL, ACTIVITY_LABEL, Activity, Interests, ageBandOf, ageOf, behaviorInterests, budgetFit, decay,
  declaredInterests, diversify, interestAffinity, listingActivities, mergeInterests, segmentPrior,
} from './personalization.math';

const EMBEDDING_MODEL = 'gemini-embedding-001';
const EMBEDDING_DIM = 768;
const CANDIDATE_LIMIT = 500;
// One Gemini batch per request keeps latency bounded; the rest are picked up by later requests
const EMBED_BATCH = 40;
// Gemini cosine: related items land ~0.7+, unrelated ones ~0.5, so only claim similarity above this
const RELATED_SIMILARITY = 0.6;
// Measured with gemini-embedding-001: real need-to-item matches score 0.67-0.80, unrelated pairs top out near 0.62
const NEED_SIMILARITY = 0.66;
const PER_NEED = 3;
// Searches older than this say little about what the user wants now
const SEARCH_WINDOW_MS = 30 * 24 * 3600_000;
const SEARCH_KEPT = 50;
const SEARCH_USED = 20;
// An identical search repeated within this window (typing, paging, re-sorting) counts once
const SEARCH_DEDUP_MS = 10 * 60_000;
// Weight of a search match next to the 0.75 similarity term of blendScore
const SEARCH_WEIGHT = 0.2;
// Personalisation terms sit beside blendScore (~0.4-0.7 for behaviour-based similarity): a declared interest has to be able to
// outrank a generic look-alike, while budget and peer-group stay tie-breakers
const AFFINITY_WEIGHT = 0.55;
const BUDGET_WEIGHT = 0.12;
const SEGMENT_WEIGHT = 0.08;
const DIVERSITY_PENALTY = 0.12;
const SEGMENT_CACHE_MS = 10 * 60_000;
const SEGMENT_HISTORY_DAYS = 365;
const SEGMENT_HISTORY_LIMIT = 3000;

const candidateSelect = {
  id: true, title: true, description: true, category: true, location: true, amenities: true, providerId: true,
  price: true, minRentalDays: true,
  embedding: { select: { vector: true, contentHash: true } },
  provider: { select: { providerProfile: { select: { ratingAvg: true } } } },
  _count: { select: { bookings: true } },
} satisfies Prisma.ListingSelect;

type Row = Prisma.ListingGetPayload<{ select: typeof candidateSelect }>;

export interface RecommendedListing {
  aiReason: string;
  [key: string]: unknown;
}

export interface PersonalizationSummary {
  interests: Array<{ activity: Activity; label: string; source: 'declared' | 'trip' | 'bio' | 'behavior' }>;
  ageBand: string | null;
  gender: string | null;
  budget: { min: number | null; max: number | null } | null;
  /** Thông tin hồ sơ còn thiếu, để người dùng bổ sung cho gợi ý sát hơn */
  missing: string[];
}

export interface RecommendationResult {
  source: 'personalized' | 'popular' | 'similar';
  items: RecommendedListing[];
  profile?: PersonalizationSummary;
}

type Signal = { listingId: string; weight: number; verb: string };

@Injectable()
export class RecommendationsService implements OnApplicationBootstrap {
  private readonly logger = new Logger(RecommendationsService.name);
  private readonly embedder: ReturnType<GoogleGenerativeAI['getGenerativeModel']> | null;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    const key = config.get<string>('GEMINI_API_KEY', '');
    this.embedder = key ? new GoogleGenerativeAI(key).getGenerativeModel({ model: EMBEDDING_MODEL }) : null;
  }

  onApplicationBootstrap() {
    // Not awaited: warming the vectors must never delay or fail app startup
    void this.loadActive().catch((e) => this.logger.warn(`Embedding warm-up failed: ${e}`));
  }

  // ─── "Sản phẩm tương tự" ──────────────────────────────────────────────────

  async similar(listingId: string, limit: number): Promise<RecommendationResult> {
    const target = await this.prisma.listing.findUnique({ where: { id: listingId }, select: candidateSelect });
    if (!target) throw new NotFoundException('Listing không tồn tại');

    const candidates = (await this.loadActive()).filter((c) => c.id !== listingId);
    await this.ensureEmbeddings([target]);
    const targetVec = target.embedding?.vector ?? [];

    const ranked = candidates
      .map((c) => {
        const sameCategory = c.category === target.category;
        const sameLocation = c.location === target.location;
        const similarity = targetVec.length ? cosine(targetVec, c.embedding?.vector ?? []) : 0;
        const score = blendScore({
          similarity, sameCategory, sameLocation, rating: this.rating(c), bookings: c._count.bookings,
        });
        const parts = [
          sameCategory && 'Cùng danh mục',
          sameLocation && `Cùng khu vực ${c.location}`,
          !sameCategory && similarity >= RELATED_SIMILARITY && 'Nội dung tương tự',
        ].filter(Boolean);
        return { id: c.id, score, reason: parts.length ? parts.join(' · ') : 'Có thể bạn quan tâm' };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    return { source: 'similar', items: await this.hydrate(ranked) };
  }

  // ─── "Dành cho bạn" ───────────────────────────────────────────────────────

  async recordSearch(userId: string, term: SearchTerm) {
    const keyword = term.keyword?.trim() || null;
    const location = term.location?.trim() || null;
    const category = term.category || null;
    if (!keyword && !location && !category) return;

    const last = await this.prisma.searchHistory.findFirst({ where: { userId }, orderBy: { createdAt: 'desc' } });
    const repeated = isRepeatedSearch(last, { keyword, location, category }, SEARCH_DEDUP_MS);
    if (repeated) return;

    await this.prisma.searchHistory.create({ data: { userId, keyword, location, category } });
    const stale = await this.prisma.searchHistory.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      skip: SEARCH_KEPT,
      select: { id: true },
    });
    if (stale.length > 0) await this.prisma.searchHistory.deleteMany({ where: { id: { in: stale.map((r) => r.id) } } });
  }

  private recentSearches(userId: string): Promise<SearchTerm[]> {
    return this.prisma.searchHistory.findMany({
      where: { userId, createdAt: { gte: new Date(Date.now() - SEARCH_WINDOW_MS) } },
      orderBy: { createdAt: 'desc' },
      take: SEARCH_USED,
      select: { keyword: true, category: true, location: true },
    });
  }

  async forYou(userId: string, limit: number): Promise<RecommendationResult> {
    const [signals, searches, persona] = await Promise.all([
      this.collectSignals(userId), this.recentSearches(userId), this.loadPersona(userId),
    ]);
    const candidates = (await this.loadActive()).filter((c) => c.providerId !== userId && !signals.has(c.id));

    const signalRows = signals.size
      ? await this.prisma.listing.findMany({ where: { id: { in: [...signals.keys()] } }, select: candidateSelect })
      : [];
    await this.ensureEmbeddings(signalRows);

    const behavior = behaviorInterests(
      signalRows.map((r) => ({ acts: listingActivities(r), weight: signals.get(r.id)?.weight ?? 0 })),
    );
    const interests = mergeInterests(persona.declared, behavior);
    const summary = this.summarise(persona, interests);

    const hasBehavior = signalRows.length > 0;
    if (!hasBehavior && searches.length === 0 && persona.declared.size === 0) {
      return { ...(await this.popular(candidates, limit)), profile: summary };
    }

    const profileVec = weightedMean(
      signalRows.map((r) => ({ vector: r.embedding?.vector ?? [], weight: signals.get(r.id)?.weight ?? 0 })),
    );
    const categories = new Set(signalRows.map((r) => r.category));
    const locations = new Set(signalRows.map((r) => r.location));
    const prior = persona.segment.band || persona.segment.gender
      ? segmentPrior((await this.segmentHistory()).filter((h) => h.travelerId !== userId), persona.segment)
      : new Map<Activity, number>();

    const scored = candidates.map((c) => {
      const acts = listingActivities(c);
      const aff = interestAffinity(acts, interests);
      const fit = budgetFit(Number(c.price), c.minRentalDays, persona.budgetMin, persona.budgetMax);
      let peer = 0;
      for (const [a, w] of acts) peer = Math.max(peer, (prior.get(a) ?? 0) * w);
      const match = searchAffinity(c, searches);
      const vec = c.embedding?.vector ?? [];
      const quality = blendScore({
        similarity: profileVec && vec.length ? cosine(profileVec, vec) : 0,
        sameCategory: categories.has(c.category),
        sameLocation: locations.has(c.location),
        rating: this.rating(c),
        bookings: c._count.bookings,
      });
      const score =
        quality + match.score * SEARCH_WEIGHT + aff.score * AFFINITY_WEIGHT + (fit ?? 0) * BUDGET_WEIGHT + peer * SEGMENT_WEIGHT;
      return { c, id: c.id, score, aff, fit, peer, match, acts, category: c.category };
    });

    // Chưa có hành vi thì chỉ giữ thiết bị thật sự liên quan tới điều người dùng đã khai hoặc đã tìm
    const eligible = hasBehavior ? scored : scored.filter((x) => x.aff.score > 0 || x.match.score > 0);
    if (eligible.length === 0) return { ...(await this.popular(candidates, limit)), profile: summary };

    // Hành vi hoặc lượt tìm kiếm gần đây không được lấn hết sở thích đã khai: mỗi sở thích khai báo (tối đa 3) có ít nhất một đại diện
    const declaredTop = [...interests.entries()]
      .filter(([, x]) => x.source === 'declared')
      .sort((a, b) => b[1].weight - a[1].weight)
      .slice(0, 3)
      .map(([a]) => a);
    const reserved: typeof eligible = [];
    for (const a of declaredTop) {
      const best = eligible
        .filter((x) => !reserved.includes(x) && (x.acts.get(a) ?? 0) >= 0.6)
        .sort((x, y) => y.score - x.score)[0];
      if (best) reserved.push(best);
    }
    const reservedPerCategory = (cat: string) => reserved.filter((r) => r.category === cat).length;
    const rest = eligible
      .filter((x) => !reserved.includes(x))
      .map((x) => ({ ...x, score: x.score - DIVERSITY_PENALTY * reservedPerCategory(x.category) }));
    const chosen = [...reserved, ...diversify(rest, Math.max(0, limit - reserved.length), (x) => x.category, DIVERSITY_PENALTY)];
    const top = chosen.sort((a, b) => b.score - a.score).map((x) => ({
      id: x.id,
      reason: this.personalReason(x, interests, persona, signalRows, signals, summary),
    }));
    // Kho ít thiết bị đúng sở thích thì bổ sung thiết bị phổ biến để danh sách không quá ngắn
    const MIN_ITEMS = Math.min(limit, 4);
    if (top.length < MIN_ITEMS) {
      const taken = new Set(top.map((t) => t.id));
      top.push(...this.popularRanked(candidates.filter((c) => !taken.has(c.id))).slice(0, MIN_ITEMS - top.length));
    }
    return { source: 'personalized', items: await this.hydrate(top), profile: summary };
  }

  // ─── AI search by need ────────────────────────────────────────────────────

  async embedTexts(texts: string[]): Promise<number[][] | null> {
    if (!this.embedder || texts.length === 0) return null;
    try {
      const res = await this.embedder.batchEmbedContents({
        requests: texts.map((t) => ({
          content: { role: 'user', parts: [{ text: t }] },
          outputDimensionality: EMBEDDING_DIM,
        })),
      });
      const vectors = res.embeddings.map((e) => e.values);
      return vectors.every((v) => v.length > 0) ? vectors : null;
    } catch (error) {
      this.logger.warn(`Need embedding failed: ${error instanceof Error ? error.message : error}`);
      return null;
    }
  }

  // Mixes the best matches for each need (round-robin) so a "baby + trip" query yields a stroller AND a suitcase, not one category
  async rankByNeeds(candidateIds: string[], needs: string[], limit: number) {
    if (candidateIds.length === 0 || needs.length === 0) return [];
    const rows = await this.prisma.listing.findMany({
      where: { id: { in: candidateIds }, status: ListingStatus.ACTIVE },
      select: candidateSelect,
    });
    // ensureEmbeddings handles EMBED_BATCH rows per pass
    for (let pass = 0; pass < Math.ceil(rows.length / EMBED_BATCH); pass++) await this.ensureEmbeddings(rows);

    const needVectors = await this.embedTexts(needs);
    if (!needVectors) return [];

    const perNeed = needs.map((need, i) =>
      rows
        .map((r) => ({ id: r.id, score: cosine(needVectors[i], r.embedding?.vector ?? []), need }))
        .filter((x) => x.score >= NEED_SIMILARITY)
        .sort((a, b) => b.score - a.score)
        .slice(0, PER_NEED),
    );

    const picked = new Map<string, { id: string; reason: string }>();
    for (let rank = 0; rank < PER_NEED && picked.size < limit; rank++) {
      for (const list of perNeed) {
        const hit = list[rank];
        if (hit && !picked.has(hit.id) && picked.size < limit) {
          picked.set(hit.id, { id: hit.id, reason: `Hợp với nhu cầu: ${hit.need}` });
        }
      }
    }
    return [...picked.values()];
  }

  toListings(ranked: Array<{ id: string; reason: string }>) {
    return this.hydrate(ranked);
  }

  // ─── internals ────────────────────────────────────────────────────────────

  private popularRanked(candidates: Row[]) {
    return candidates
      .map((c) => ({
        id: c.id,
        score: blendScore({ similarity: 0, sameCategory: false, sameLocation: false, rating: this.rating(c), bookings: c._count.bookings }),
        reason: c._count.bookings > 0 ? 'Được thuê nhiều trên FlexTrip' : 'Mới trên FlexTrip',
      }))
      .sort((a, b) => b.score - a.score);
  }

  private async popular(candidates: Row[], limit: number): Promise<RecommendationResult> {
    return { source: 'popular', items: await this.hydrate(this.popularRanked(candidates).slice(0, limit)) };
  }

  private async collectSignals(userId: string): Promise<Map<string, Signal>> {
    const [wishlist, bookings, reviews] = await Promise.all([
      this.prisma.wishlist.findMany({ where: { userId }, select: { listingId: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 30 }),
      this.prisma.booking.findMany({
        where: { travelerId: userId, status: { notIn: ['CANCELLED', 'PENDING_PAYMENT'] } },
        select: { listingId: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 20,
      }),
      this.prisma.review.findMany({
        where: { authorId: userId, rating: { gte: 4 }, listingId: { not: null } },
        select: { listingId: true, createdAt: true }, take: 20,
      }),
    ]);

    const signals = new Map<string, Signal>();
    // Tương tác càng cũ càng ít trọng số (xem decay)
    const add = (listingId: string | null, weight: number, verb: string, at: Date) => {
      if (!listingId) return;
      const w = weight * decay((Date.now() - at.getTime()) / 86_400_000);
      const prev = signals.get(listingId);
      if (!prev || w > prev.weight) signals.set(listingId, { listingId, weight: w, verb });
    };
    wishlist.forEach((w) => add(w.listingId, 2, 'lưu', w.createdAt));
    reviews.forEach((r) => add(r.listingId, 2, 'đánh giá cao', r.createdAt));
    bookings.forEach((b) => add(b.listingId, 3, 'thuê', b.createdAt));
    return signals;
  }

  // Hồ sơ người dùng: sở thích đã khai, giới thiệu bản thân, giới tính, tuổi, ngân sách
  private async loadPersona(userId: string) {
    const [user, prefs] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId }, select: { gender: true, dateOfBirth: true, bio: true } }),
      this.prisma.travelPreference.findMany({ where: { userId } }),
    ]);
    const facts = prefs.map((p) => ({
      tripType: p.tripType,
      preferredCategories: p.preferredCategories,
      budgetMin: p.budgetMin == null ? null : Number(p.budgetMin),
      budgetMax: p.budgetMax == null ? null : Number(p.budgetMax),
    }));
    const mins = facts.map((f) => f.budgetMin).filter((v): v is number => v != null);
    const maxs = facts.map((f) => f.budgetMax).filter((v): v is number => v != null);
    const age = ageOf(user?.dateOfBirth ?? null);
    const band = ageBandOf(age);
    return {
      declared: declaredInterests(facts, user?.bio?.trim() || null),
      gender: user?.gender ?? null,
      segment: { gender: user?.gender ?? null, band },
      budgetMin: mins.length ? Math.min(...mins) : null,
      budgetMax: maxs.length ? Math.max(...maxs) : null,
      hasBio: !!user?.bio?.trim(),
      hasCategories: facts.some((f) => f.preferredCategories.length > 0),
    };
  }

  private segmentCache: { at: number; rows: Array<{ travelerId: string; gender: string | null; band: ReturnType<typeof ageBandOf>; acts: Activity[] }> } | null = null;

  // Đơn thuê của mọi người dùng theo nhóm tuổi và giới tính, để biết nhóm tương tự hay thuê gì
  private async segmentHistory() {
    if (this.segmentCache && Date.now() - this.segmentCache.at < SEGMENT_CACHE_MS) return this.segmentCache.rows;
    const bookings = await this.prisma.booking.findMany({
      where: {
        status: { notIn: ['CANCELLED', 'PENDING_PAYMENT'] },
        createdAt: { gte: new Date(Date.now() - SEGMENT_HISTORY_DAYS * 86_400_000) },
      },
      select: {
        travelerId: true,
        traveler: { select: { gender: true, dateOfBirth: true } },
        listing: { select: { category: true, title: true, description: true, amenities: true } },
      },
      take: SEGMENT_HISTORY_LIMIT,
      orderBy: { createdAt: 'desc' },
    });
    const rows = bookings.map((b) => ({
      travelerId: b.travelerId,
      gender: b.traveler.gender ?? null,
      band: ageBandOf(ageOf(b.traveler.dateOfBirth)),
      acts: [...listingActivities(b.listing).keys()],
    }));
    this.segmentCache = { at: Date.now(), rows };
    return rows;
  }

  private summarise(persona: Awaited<ReturnType<RecommendationsService['loadPersona']>>, interests: Interests): PersonalizationSummary {
    const missing = [
      !persona.hasCategories && 'sở thích du lịch',
      !persona.segment.band && 'ngày sinh',
      !persona.gender && 'giới tính',
      !persona.hasBio && 'giới thiệu bản thân',
      persona.budgetMin == null && persona.budgetMax == null && 'ngân sách',
    ].filter((x): x is string => !!x);
    return {
      interests: [...interests.entries()]
        .sort((a, b) => b[1].weight - a[1].weight)
        .slice(0, 4)
        .map(([activity, x]) => ({ activity, label: ACTIVITY_LABEL[activity], source: x.source })),
      ageBand: persona.segment.band ? AGE_BAND_LABEL[persona.segment.band] : null,
      gender: persona.gender,
      budget: persona.budgetMin != null || persona.budgetMax != null ? { min: persona.budgetMin, max: persona.budgetMax } : null,
      missing,
    };
  }

  private personalReason(
    x: { c: Row; aff: { score: number; best: Activity | null }; fit: number | null; peer: number; match: { score: number; term: SearchTerm | null } },
    interests: Interests,
    persona: Awaited<ReturnType<RecommendationsService['loadPersona']>>,
    signalRows: Row[],
    signals: Map<string, Signal>,
    summary: PersonalizationSummary,
  ): string {
    const parts: string[] = [];
    const best = x.aff.best ? { activity: x.aff.best, ...interests.get(x.aff.best)! } : null;
    if (x.match.score >= 0.7) parts.push(this.searchReason(x.match.term));
    if (best && x.aff.score >= 0.4) {
      const label = ACTIVITY_LABEL[best.activity];
      parts.push(
        best.source === 'declared' ? `Hợp sở thích ${label} bạn đã chọn`
          : best.source === 'trip' ? `Hợp chuyến đi ${label} của bạn`
          : best.source === 'bio' ? `Hợp sở thích ${label} trong giới thiệu của bạn`
          : `Giống gu ${label} bạn hay thuê`,
      );
    }
    if (parts.length === 0 && signalRows.length) parts.push(this.reasonFor(x.c, signalRows, signals));
    if (x.peer >= 0.6 && persona.segment.band) parts.push(`Nhóm ${AGE_BAND_LABEL[persona.segment.band]} hay thuê`);
    if (parts.length === 0) return 'Có thể bạn quan tâm';
    // Chỉ vế đầu viết hoa; các vế sau viết thường để đọc liền một câu
    return parts.map((p, idx) => (idx === 0 ? p : p.charAt(0).toLowerCase() + p.slice(1))).join(' · ');
  }

  // Explains the pick by the most similar thing the user already interacted with
  private reasonFor(candidate: Row, signalRows: Row[], signals: Map<string, Signal>): string {
    const vec = candidate.embedding?.vector ?? [];
    let best: { row: Row; sim: number } | null = null;
    for (const row of signalRows) {
      const sim = vec.length ? cosine(vec, row.embedding?.vector ?? []) : 0;
      if (!best || sim > best.sim) best = { row, sim };
    }
    if (best && best.sim >= RELATED_SIMILARITY) {
      return `Giống "${best.row.title}" bạn đã ${signals.get(best.row.id)?.verb ?? 'quan tâm'}`;
    }
    const sameCat = signalRows.find((r) => r.category === candidate.category);
    return sameCat ? `Cùng danh mục với "${sameCat.title}"` : 'Có thể bạn quan tâm';
  }

  private searchReason(term: SearchTerm | null): string {
    if (term?.keyword) return `Hợp với tìm kiếm "${term.keyword}"`;
    return 'Giống thiết bị bạn vừa tìm';
  }

  private rating(row: Row): number {
    return Number(row.provider.providerProfile?.ratingAvg ?? 0) || 0;
  }

  private async loadActive(): Promise<Row[]> {
    const rows = await this.prisma.listing.findMany({
      where: { status: ListingStatus.ACTIVE },
      select: candidateSelect,
      orderBy: { createdAt: 'desc' },
      take: CANDIDATE_LIMIT,
    });
    await this.ensureEmbeddings(rows);
    return rows;
  }

  // Fills in missing/stale vectors in place; any failure just leaves rows without a vector so callers fall back to rules
  private async ensureEmbeddings(rows: Row[]) {
    if (!this.embedder) return;
    const stale = rows
      .filter((r) => !r.embedding || r.embedding.contentHash !== contentHash(r as EmbeddableListing))
      .slice(0, EMBED_BATCH);
    if (stale.length === 0) return;

    try {
      const res = await this.embedder.batchEmbedContents({
        requests: stale.map((r) => ({
          content: { role: 'user', parts: [{ text: embeddingText(r as EmbeddableListing) }] },
          outputDimensionality: EMBEDDING_DIM,
        })),
      });
      await Promise.all(
        stale.map(async (r, i) => {
          const vector = res.embeddings[i]?.values;
          if (!vector?.length) return;
          const hash = contentHash(r as EmbeddableListing);
          await this.prisma.listingEmbedding.upsert({
            where: { listingId: r.id },
            create: { listingId: r.id, vector, contentHash: hash, model: EMBEDDING_MODEL },
            update: { vector, contentHash: hash, model: EMBEDDING_MODEL },
          });
          r.embedding = { vector, contentHash: hash };
        }),
      );
    } catch (error) {
      this.logger.warn(`Embedding request failed: ${error instanceof Error ? error.message : error}`);
    }
  }

  private async hydrate(ranked: Array<{ id: string; reason: string }>): Promise<RecommendedListing[]> {
    if (ranked.length === 0) return [];
    const listings = await this.prisma.listing.findMany({
      where: { id: { in: ranked.map((r) => r.id) } },
      include: {
        provider: {
          select: {
            id: true, name: true, avatarUrl: true,
            providerProfile: { select: { shopName: true, ratingAvg: true, reviewsCount: true, responseHours: true } },
          },
        },
        _count: { select: { reviews: true, bookings: true } },
      },
    });
    const byId = new Map(listings.map((l) => [l.id, l]));
    return ranked.flatMap((r) => {
      const listing = byId.get(r.id);
      return listing ? [{ ...listing, aiReason: r.reason }] : [];
    });
  }
}
