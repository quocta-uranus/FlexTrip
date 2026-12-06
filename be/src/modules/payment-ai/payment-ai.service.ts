import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { PrismaService } from '../../prisma/prisma.service';

// ─── Types ─────────────────────────────────────────────────────────────────

export interface FraudCheckInput {
  userId: string;
  bookingId: string;
  amount: number;
  gateway: string;
  ipAddress?: string;
}

export interface FraudCheckResult {
  riskScore: number;          // 0–100
  action: 'ALLOW' | 'REVIEW' | 'BLOCK';
  flags: string[];
}

export interface DepositRecommendation {
  recommendedRate: number;    // 0.10 – 0.60
  minRate: number;
  maxRate: number;
  reasoning: string;
  confidence: number;
}

export interface DisputeAssistResult {
  recommendation: 'full_refund' | 'partial_refund' | 'no_refund' | 'provider_wins';
  suggestedRefundPct: number; // 0–100
  reasoning: string;
  confidence: number;
  keyEvidence: string[];
}

export interface CashflowForecast {
  forecastDays: 30 | 60 | 90;
  projectedRevenue: number;
  confirmedRevenue: number;   // từ confirmed bookings
  projectedBookings: number;
  avgRevenuePerBooking: number;
  trend: 'up' | 'stable' | 'down';
  reasoning: string;
  rangeLow: number;
  rangeHigh: number;
}

const PLATFORM_COMMISSION_RATE = 0.1;

// ─── Service ────────────────────────────────────────────────────────────────

@Injectable()
export class PaymentAiService {
  private readonly logger = new Logger(PaymentAiService.name);
  private readonly gemini: ReturnType<GoogleGenerativeAI['getGenerativeModel']>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {
    const genAI = new GoogleGenerativeAI(
      this.config.get<string>('GEMINI_API_KEY', ''),
    );
    this.gemini = genAI.getGenerativeModel({ model: 'gemini-3.5-flash-lite' });
  }

  // ─── 9.1 Fraud risk scoring ─────────────────────────────────────────────

  async fraudCheck(input: FraudCheckInput): Promise<FraudCheckResult> {
    const [user, recentBookings, recentFails, disputes, completedBookingCount, kycApp] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: input.userId },
        select: { id: true, createdAt: true },
      }),
      this.prisma.booking.findMany({
        where: { travelerId: input.userId, createdAt: { gte: new Date(Date.now() - 3_600_000) } },
        select: { id: true },
      }),
      this.prisma.payment.findMany({
        where: {
          booking: { travelerId: input.userId },
          status: 'FAILED',
          createdAt: { gte: new Date(Date.now() - 86_400_000) },
        },
        select: { id: true },
      }),
      this.prisma.dispute.findMany({
        where: { openedById: input.userId },
        select: { id: true },
      }),
      this.prisma.booking.count({ where: { travelerId: input.userId } }),
      this.prisma.kycApplication.findFirst({
        where: { userId: input.userId },
        select: { status: true },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const accountAgedays = user
      ? Math.floor((Date.now() - new Date(user.createdAt).getTime()) / 86_400_000)
      : 0;
    const totalBookings = completedBookingCount;
    const kycStatus = kycApp?.status ?? 'NONE';

    const context = {
      accountAgeDays: accountAgedays,
      totalBookings,
      kycStatus,
      bookingsLastHour: recentBookings.length,
      failedPaymentsLast24h: recentFails.length,
      disputeCount: disputes.length,
      amount: input.amount,
      gateway: input.gateway,
    };

    const prompt = `Bạn là hệ thống phát hiện gian lận thanh toán của FlexTrip (nền tảng cho thuê thiết bị du lịch tại Việt Nam).

Phân tích rủi ro giao dịch sau và trả về JSON:

Dữ liệu:
${JSON.stringify(context, null, 2)}

Quy tắc đánh giá:
- accountAgeDays < 7 và amount > 1.000.000 → +30 điểm
- bookingsLastHour > 2 → +25 điểm (velocity abuse)
- failedPaymentsLast24h > 2 → +20 điểm
- disputeCount > 2 → +15 điểm
- kycStatus = 'NONE' và amount > 2.000.000 → +15 điểm
- totalBookings > 5 và kycStatus = 'APPROVED' → -20 điểm (good history)

Trả về JSON hợp lệ (không có markdown):
{
  "riskScore": <0-100>,
  "action": "ALLOW" | "REVIEW" | "BLOCK",
  "flags": ["<lý do 1>", "<lý do 2>"]
}

action: ALLOW nếu riskScore < 40, REVIEW nếu 40-79, BLOCK nếu >= 80`;

    try {
      const result = await this.gemini.generateContent(prompt);
      const text = result.response.text().trim();
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (!jsonMatch) throw new Error('No JSON in response');
      return JSON.parse(jsonMatch[0]) as FraudCheckResult;
    } catch (err) {
      this.logger.warn(`Fraud check AI failed, using rule-based fallback: ${String(err)}`);
      return this.fraudCheckFallback(context);
    }
  }

  // ─── 9.2 Dynamic deposit recommendation ────────────────────────────────

  async recommendDeposit(listingId: string, travelerId: string): Promise<DepositRecommendation> {
    const [listing, completedBookings, disputeCount, kycApp] = await Promise.all([
      this.prisma.listing.findUnique({
        where: { id: listingId },
        select: {
          category: true, price: true, depositRate: true,
          isHighValue: true, marketValue: true,
        },
      }),
      this.prisma.booking.count({ where: { travelerId, status: 'COMPLETED' } }),
      this.prisma.dispute.count({ where: { booking: { travelerId } } }),
      this.prisma.kycApplication.findFirst({
        where: { userId: travelerId },
        select: { status: true },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    if (!listing) return { recommendedRate: 0.30, minRate: 0.20, maxRate: 0.50, reasoning: 'Listing không tồn tại', confidence: 0 };

    const kycStatus = kycApp?.status ?? 'NONE';
    const marketValue = listing.marketValue ? Number(listing.marketValue) : Number(listing.price) * 30;

    const context = {
      category: listing.category,
      isHighValue: listing.isHighValue,
      marketValue,
      currentDepositRate: Number(listing.depositRate),
      travelerCompletedBookings: completedBookings,
      travelerKycStatus: kycStatus,
      travelerDisputeCount: disputeCount,
    };

    const prompt = `Bạn là AI tính mức cọc phù hợp cho FlexTrip (nền tảng cho thuê thiết bị du lịch VN).

Dữ liệu:
${JSON.stringify(context, null, 2)}

Nguyên tắc:
- Thiết bị giá trị cao (isHighValue = true) → cọc tối thiểu 40%
- Traveler chưa KYC + mới (<3 booking) → cọc tối thiểu 35%
- Traveler đã KYC + lịch sử tốt (>5 completed, 0 dispute) → cọc 15–25%
- Camera, drone → cọc cao hơn 10% so với đồ cắm trại cùng giá
- Cọc tối đa 60%, tối thiểu 10%

Trả về JSON hợp lệ (không có markdown):
{
  "recommendedRate": <0.10-0.60>,
  "minRate": <0.10-0.60>,
  "maxRate": <0.10-0.60>,
  "reasoning": "<1 câu giải thích ngắn gọn bằng tiếng Việt>",
  "confidence": <0.0-1.0>
}`;

    try {
      const result = await this.gemini.generateContent(prompt);
      const text = result.response.text().trim();
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (!jsonMatch) throw new Error('No JSON in response');
      return JSON.parse(jsonMatch[0]) as DepositRecommendation;
    } catch (err) {
      this.logger.warn(`Deposit recommendation AI failed, using fallback: ${String(err)}`);
      return this.depositFallback(listing.isHighValue, kycStatus, completedBookings, disputeCount);
    }
  }

  // ─── 9.3 Dispute resolution assistant ──────────────────────────────────

  async assistDispute(disputeId: string): Promise<DisputeAssistResult> {
    const dispute = await this.prisma.dispute.findUnique({
      where: { id: disputeId },
      include: {
        booking: {
          include: {
            listing: { select: { title: true, category: true, penaltyRules: true } },
            payment: { select: { totalAmount: true, depositAmount: true } },
            contract: {
              select: {
                penaltyRules: true,
                checkInPhotos: true,
                checkOutPhotos: true,
                productConditionNote: true,
              },
            },
          },
        },
      },
    });

    if (!dispute) {
      return {
        recommendation: 'partial_refund',
        suggestedRefundPct: 50,
        reasoning: 'Không tìm thấy tranh chấp',
        confidence: 0,
        keyEvidence: [],
      };
    }

    const contract = dispute.booking.contract;
    const checkInPhotoCount = contract?.checkInPhotos?.length ?? 0;
    const checkOutPhotos = (contract?.checkOutPhotos ?? []) as Array<{ uploadedBy: string }>;
    const providerOutPhotos = checkOutPhotos.filter((p) => p.uploadedBy === 'PROVIDER').length;
    const travelerOutPhotos = checkOutPhotos.filter((p) => p.uploadedBy === 'TRAVELER').length;

    const context = {
      disputeType: dispute.type,
      disputeDescription: dispute.description,
      claimAmount: dispute.requestedAmount ? Number(dispute.requestedAmount) : null,
      depositAmount: dispute.booking.payment ? Number(dispute.booking.payment.depositAmount) : 0,
      totalAmount: dispute.booking.payment ? Number(dispute.booking.payment.totalAmount) : 0,
      listingCategory: dispute.booking.listing.category,
      penaltyRules: contract?.penaltyRules ?? [],
      productConditionNote: contract?.productConditionNote ?? null,
      checkInPhotoCount,
      providerOutPhotoCount: providerOutPhotos,
      travelerOutPhotoCount: travelerOutPhotos,
    };

    const prompt = `Bạn là trợ lý giải quyết tranh chấp của FlexTrip (nền tảng cho thuê thiết bị du lịch VN).
Admin sẽ là người ra quyết định cuối — bạn chỉ đưa ra gợi ý dựa trên bằng chứng.

Dữ liệu tranh chấp:
${JSON.stringify(context, null, 2)}

Phân tích:
- checkInPhotoCount = 0 → bằng chứng giao hàng yếu, lợi cho traveler
- providerOutPhotoCount > 0 → có bằng chứng hư hỏng
- Nếu claimAmount > depositAmount → chỉ có thể phán quyết tối đa depositAmount
- Tham chiếu penaltyRules để đánh giá mức phạt hợp lý

Trả về JSON hợp lệ (không có markdown):
{
  "recommendation": "full_refund" | "partial_refund" | "no_refund" | "provider_wins",
  "suggestedRefundPct": <0-100>,
  "reasoning": "<2-3 câu phân tích bằng tiếng Việt>",
  "confidence": <0.0-1.0>,
  "keyEvidence": ["<bằng chứng 1>", "<bằng chứng 2>"]
}

full_refund = hoàn 100% deposit cho traveler
no_refund = giữ 100% deposit cho provider
partial_refund = hoàn một phần
provider_wins = provider giữ toàn bộ do traveler vi phạm nghiêm trọng`;

    try {
      const result = await this.gemini.generateContent(prompt);
      const text = result.response.text().trim();
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (!jsonMatch) throw new Error('No JSON in response');
      return JSON.parse(jsonMatch[0]) as DisputeAssistResult;
    } catch (err) {
      this.logger.warn(`Dispute assist AI failed: ${String(err)}`);
      return {
        recommendation: 'partial_refund',
        suggestedRefundPct: 50,
        reasoning: 'AI không thể phân tích. Admin vui lòng xem xét thủ công.',
        confidence: 0,
        keyEvidence: [],
      };
    }
  }

  // ─── 9.4 Provider cashflow forecast ─────────────────────────────────────

  async cashflowForecast(providerId: string, days: 30 | 60 | 90): Promise<CashflowForecast> {
    const DAY = 86_400_000;
    const now = Date.now();
    const futureCutoff = new Date(now + days * DAY);
    // Commission is deducted so every figure is what the provider actually receives.
    const net = (price: unknown) => Number(price) * (1 - PLATFORM_COMMISSION_RATE);

    const [confirmedBookings, historicalBookings, listings] = await Promise.all([
      this.prisma.booking.findMany({
        where: {
          listing: { providerId },
          status: { in: ['CONFIRMED', 'IN_PROGRESS'] },
          startDate: { lte: futureCutoff },
        },
        select: { totalPrice: true },
      }),
      this.prisma.booking.findMany({
        where: {
          listing: { providerId },
          status: 'COMPLETED',
          createdAt: { gte: new Date(now - 90 * DAY) },
        },
        select: { totalPrice: true, createdAt: true },
      }),
      this.prisma.listing.count({ where: { providerId, status: 'ACTIVE' } }),
    ]);

    const confirmedRevenue = confirmedBookings.reduce((sum, b) => sum + net(b.totalPrice), 0);

    // monthly[0] = last 30 days, [1] = 30-60 days ago, [2] = 60-90 days ago
    const monthly = [0, 0, 0];
    for (const b of historicalBookings) {
      const idx = Math.min(2, Math.floor((now - b.createdAt.getTime()) / (30 * DAY)));
      monthly[idx] += net(b.totalPrice);
    }

    // Recent months weigh more because demand drifts; 3:2:1 is the simplest weighting that reflects that.
    const weightedMonthly = (monthly[0] * 3 + monthly[1] * 2 + monthly[2]) / 6;
    const scale = days / 30;

    // Run-rate already includes bookings that are confirmed today, so take the larger of the two instead of adding them.
    const projectedRevenue = Math.round(Math.max(weightedMonthly * scale, confirmedRevenue));
    const rangeLow = Math.round(Math.max(Math.min(...monthly) * scale, confirmedRevenue));
    const rangeHigh = Math.round(Math.max(Math.max(...monthly) * scale, projectedRevenue));

    const priorAvg = (monthly[1] + monthly[2]) / 2;
    let trend: CashflowForecast['trend'] = 'stable';
    if (priorAvg > 0) {
      const ratio = monthly[0] / priorAvg;
      if (ratio > 1.1) trend = 'up';
      else if (ratio < 0.9) trend = 'down';
    } else if (monthly[0] > 0) {
      trend = 'up';
    }

    const avgRevenuePerBooking = historicalBookings.length > 0
      ? Math.round(monthly.reduce((a, b) => a + b, 0) / historicalBookings.length)
      : 0;
    const projectedBookings = avgRevenuePerBooking > 0 ? Math.round(projectedRevenue / avgRevenuePerBooking) : 0;

    const facts = {
      days,
      activeListings: listings,
      confirmedBookingCount: confirmedBookings.length,
      confirmedRevenue: Math.round(confirmedRevenue),
      netRevenueLast30d: Math.round(monthly[0]),
      netRevenue30to60d: Math.round(monthly[1]),
      netRevenue60to90d: Math.round(monthly[2]),
      completedBookings90d: historicalBookings.length,
      projectedRevenue,
      rangeLow,
      rangeHigh,
      trend,
    };

    const result: CashflowForecast = {
      forecastDays: days,
      projectedRevenue,
      confirmedRevenue: Math.round(confirmedRevenue),
      projectedBookings,
      avgRevenuePerBooking,
      trend,
      rangeLow,
      rangeHigh,
      reasoning: `Dự báo dựa trên doanh thu thực nhận (sau hoa hồng) 90 ngày qua, ưu tiên tháng gần nhất; ${listings} thiết bị đang hoạt động.`,
    };

    // The numbers are fixed by the formula above; the model only explains them, so it cannot invent figures.
    try {
      const prompt = `Bạn là trợ lý tài chính của FlexTrip (nền tảng cho thuê thiết bị du lịch VN).
Dưới đây là kết quả dự báo doanh thu đã được hệ thống tính sẵn. KHÔNG tính lại, KHÔNG đổi số.

${JSON.stringify(facts, null, 2)}

Viết đúng 2 câu tiếng Việt cho provider: (1) dự báo dựa trên những dữ liệu nào, (2) xu hướng ra sao và khoảng dao động rangeLow-rangeHigh. Chỉ dùng số trong dữ liệu. Trả về văn bản thuần, không markdown.`;
      const res = await this.gemini.generateContent(prompt);
      const text = res.response.text().trim();
      if (text) result.reasoning = text;
    } catch (err) {
      this.logger.warn(`Cashflow forecast explanation failed, using template: ${String(err)}`);
    }
    return result;
  }

  // ─── Fallbacks ──────────────────────────────────────────────────────────

  private fraudCheckFallback(ctx: {
    accountAgeDays: number;
    totalBookings: number;
    kycStatus: string;
    bookingsLastHour: number;
    failedPaymentsLast24h: number;
    disputeCount: number;
    amount: number;
  }): FraudCheckResult {
    let score = 0;
    const flags: string[] = [];

    if (ctx.accountAgeDays < 7 && ctx.amount > 1_000_000) { score += 30; flags.push('Tài khoản mới + giao dịch lớn'); }
    if (ctx.bookingsLastHour > 2) { score += 25; flags.push('Nhiều booking trong 1 giờ'); }
    if (ctx.failedPaymentsLast24h > 2) { score += 20; flags.push('Nhiều lần thanh toán thất bại'); }
    if (ctx.disputeCount > 2) { score += 15; flags.push('Lịch sử tranh chấp cao'); }
    if (ctx.kycStatus === 'NONE' && ctx.amount > 2_000_000) { score += 15; flags.push('Chưa KYC + giao dịch lớn'); }
    if (ctx.totalBookings > 5 && ctx.kycStatus === 'APPROVED') score -= 20;

    score = Math.max(0, Math.min(100, score));
    return {
      riskScore: score,
      action: score >= 80 ? 'BLOCK' : score >= 40 ? 'REVIEW' : 'ALLOW',
      flags,
    };
  }

  private depositFallback(
    isHighValue: boolean,
    kycStatus: string,
    completedBookings: number,
    disputeCount: number,
  ): DepositRecommendation {
    let rate = 0.30;
    if (isHighValue) rate = Math.max(rate, 0.40);
    if (kycStatus === 'NONE') rate = Math.max(rate, 0.35);
    if (completedBookings > 5 && disputeCount === 0 && kycStatus === 'APPROVED') rate = 0.20;
    if (disputeCount > 1) rate = Math.min(0.50, rate + 0.10);
    return {
      recommendedRate: rate,
      minRate: Math.max(0.10, rate - 0.10),
      maxRate: Math.min(0.60, rate + 0.10),
      reasoning: 'Mức cọc được tính theo lịch sử giao dịch và trạng thái KYC.',
      confidence: 0.7,
    };
  }
}
