import type { ContractDocument, DocArticle, PenaltyRule, PublicSignature } from './contract';
import type {
  ReportFrequency, ReportType, TicketCategory, TicketMessage, TicketPriority, TicketStatus, TicketTriageSource,
} from "./support";

export type Role = "TRAVELER" | "PROVIDER" | "ADMIN" | "STAFF";
export type UserStatus = "ACTIVE" | "SUSPENDED" | "DISABLED";
export type ListingStatus =
  "DRAFT" | "ACTIVE" | "INACTIVE" | "SUSPENDED" | "REMOVED";
export const USER_STATUS_LABEL: Record<UserStatus, string> = {
  ACTIVE: "Hoạt động",
  SUSPENDED: "Đã khoá",
  DISABLED: "Vô hiệu hoá",
};

export const LISTING_STATUS_LABEL: Record<ListingStatus, string> = {
  DRAFT: "Bản nháp",
  ACTIVE: "Đang hiển thị",
  INACTIVE: "Tạm ẩn",
  SUSPENDED: "Bị đình chỉ",
  REMOVED: "Đã gỡ",
};

export type ListingTab = "FLAGGED" | "PENDING_HIGH_VALUE" | "ACTIVE" | "SUSPENDED" | "REMOVED" | "ALL";
export type ModerateAction = "HIDE" | "REMOVE" | "RESTORE" | "KEEP";
export type DisputeType =
  | "REFUND_REQUEST"
  | "PAYMENT_DISPUTE"
  | "CANCELLATION_DISPUTE"
  | "DAMAGE_CLAIM";
export type DisputeStatus =
  | "OPEN"
  | "UNDER_REVIEW"
  | "PENDING_INFO"
  | "ESCALATED"
  | "RESOLVED"
  | "REJECTED";
export type DisputePriority = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type PaymentStatus = "PENDING" | "PAID" | "FAILED" | "REFUNDED";

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  PENDING: "Chờ thanh toán",
  PAID: "Đã thanh toán",
  FAILED: "Thất bại",
  REFUNDED: "Đã hoàn tiền",
};
export type PayoutStatus = "PENDING" | "PAID" | "ON_HOLD";
export type Reconciliation = "MATCHED" | "MISMATCH" | "PENDING";
export type BookingStatus =
  | "PENDING"
  | "CONFIRMED"
  | "CANCELLED"
  | "COMPLETED"
  | "REFUNDING"
  | "REFUNDED";
export type AuditModule =
  | "USER"
  | "MODERATION"
  | "DISPUTE"
  | "FINANCE"
  | "CONFIG"
  | "STAFF"
  | "KYC"
  | "PROVIDER"
  | "REVIEW"
  | "SUPPORT"
  | "REPORT";
export type ReviewStatus = "PENDING" | "PUBLISHED" | "FLAGGED" | "REJECTED";
export type ReviewSentiment = "POSITIVE" | "NEUTRAL" | "NEGATIVE" | "UNKNOWN";
export type ReviewQueueStatus =
  "WAITING" | "PROCESSING" | "RETRYING" | "FAILED" | "NOT_QUEUED";
export type ReviewAnalysisErrorCode =
  "INVALID_AI_OUTPUT" | "RATE_LIMITED" | "TIMEOUT" | "GROQ_UNAVAILABLE";

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}
export interface Ref {
  id: string;
  name: string;
}
export interface Kpi {
  value: number;
  change: number | null;
}

// ADMIN-01
export interface AdminUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  avatarUrl: string | null;
  roles: Role[];
  status: UserStatus;
  kycStatus: "PENDING" | "APPROVED" | "REJECTED" | null;
  isKycVerified: boolean;
  bookingsCount: number;
  suspensionReason: string | null;
  suspendedAt: string | null;
  createdAt: string;
  lastActiveAt: string | null;
}
export interface AdminUserStats {
  total: number;
  active: number;
  suspended: number;
  disabled: number;
  newThisMonth: number;
}

// ADMIN-03
export interface AdminListing {
  id: string;
  title: string;
  price: number;
  currency: string;
  location: string;
  category: string;
  imageUrl: string | null;
  status: ListingStatus;
  provider: Ref;
  marketValue: number | null;
  isHighValue: boolean;
  highValueApprovedAt: string | null;
  conditionCommitmentUrls: string[];
  conditionVerifiedBy: string | null;
  openFlagsCount: number;
  latestFlag: { reason: string; createdAt: string } | null;
  createdAt: string;
}
export interface ListingFlag {
  id: string;
  reason: string;
  source: "USER" | "SYSTEM";
  status: "OPEN" | "RESOLVED" | "DISMISSED";
  reporter: Ref | null;
  resolvedBy: Ref | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
  createdAt: string;
}
export interface ListingModerationStats {
  flagged: number;
  pendingHighValue: number;
  suspended: number;
  removedThisWeek: number;
  avgResolutionHours: number | null;
}

// REVIEW-03
export interface AdminReview {
  id: string;
  rating: number;
  comment: string | null;
  status: ReviewStatus;
  sentiment: ReviewSentiment;
  spamScore: number | null;
  toxicityScore: number | null;
  suspicionScore: number | null;
  displayReasons: string[];
  moderationSource: "RULE" | "AI" | "ADMIN" | null;
  analysisSource:
    | "RULE"
    | "AI"
    | "RULE_AND_AI"
    | "MODEL"
    | "RULE_AND_MODEL"
    | "ADMIN"
    | null;
  moderationNote: string | null;
  moderatedAt: string | null;
  editedAt: string | null;
  appealedAt: string | null;
  appealNote: string | null;
  suspiciousPublic: boolean;
  waitingSince: string | null;
  slaDueAt: string | null;
  overdue: boolean;
  openReports: Array<{
    id: string;
    reason: "FAKE_REVIEW" | "OFFENSIVE" | "SPAM" | "OTHER";
    details: string | null;
    createdAt: string;
    reporter: Ref;
  }>;
  createdAt: string;
  queueStatus: ReviewQueueStatus | null;
  analysisErrorCode: ReviewAnalysisErrorCode | null;
  author: Ref & { avatarUrl: string | null };
  target: Ref & { avatarUrl: string | null };
  listing: { id: string; title: string } | null;
}

// ADMIN-04
export interface AdminDispute {
  id: string;
  bookingId: string;
  listingTitle: string;
  type: DisputeType;
  status: DisputeStatus;
  priority: DisputePriority;
  traveler: Ref;
  provider: Ref & { shopName: string | null };
  amount: number;
  requestedAmount: number | null;
  refundAmount: number | null;
  reason: string;
  createdAt: string;
}
export interface AdminDisputeDetail extends AdminDispute {
  lateFee: { lateDays: number; dailyPrice: number; amount: number; returned: boolean } | null;
  description: string | null;
  resolution: string | null;
  penaltyAmount: number | null;
  scenario: DisputeScenario | null;
  respondByAt: string | null;
  slaDueAt: string | null;
  deductedFromDeposit: number | null;
  excessAmount: number | null;
  excessStatus: 'NONE' | 'OUTSTANDING' | 'PAID' | 'WAIVED';
  staffProcedureOk: boolean | null;
  hasStaff: boolean;
  securityDeposit: { status: string; held: number | null; deducted: number | null };
  submissions: DisputeSubmissionItem[];
  suggestion: DisputeSuggestion | null;
  openedBy: Ref;
  handledBy: Ref | null;
  resolvedAt: string | null;
  booking: {
    id: string;
    status: BookingStatus;
    startDate: string;
    endDate: string;
    totalPrice: number;
    listing: { id: string; title: string; location: string };
    travelerName: string;
    providerName: string;
  };
  payment: {
    id: string;
    amount: number;
    platformFee: number;
    refundedAmount: number | null;
    status: PaymentStatus;
    method: string;
    transactionId: string | null;
  } | null;
  contract: {
    status: string;
    terms: string;
    penaltyRules: PenaltyRule[] | null;
    productConditionNote: string | null;
    travelerSignedAt: string | null;
    providerSignedAt: string | null;
    checkInPhotos: string[];
    // Older staff returns stored a bare URL or `{ push }`, so entries are not always `{ url }`
    checkOutPhotos: unknown;
    contractNo?: string | null;
    templateVersion?: number;
    content?: ContractDocument | null;
    travelerSignature?: PublicSignature | null;
    providerSignature?: PublicSignature | null;
    appendices?: DocArticle[];
  } | null;
  history: AuditLogItem[];
}
export interface DisputeStats {
  byStatus: Record<DisputeStatus, number>;
  openAmount: number;
}

// ADMIN-05
export interface AdminTransaction {
  id: string;
  bookingId: string;
  amount: number;
  platformFee: number;
  providerNet: number;
  status: PaymentStatus;
  method: string;
  transactionId: string | null;
  provider: Ref;
  createdAt: string;
}
export interface FinanceSummary {
  from: string;
  to: string;
  totalRevenue: number;
  platformCommission: number;
  providerPayouts: number;
  refundVolume: number;
  changes: Record<
    "totalRevenue" | "platformCommission" | "providerPayouts" | "refundVolume",
    number | null
  >;
  reconciliation: { matched: number; pending: number; mismatch: number };
}
export interface AdminPayout {
  id: string;
  provider: Ref & { shopName: string | null; bankAccount: string | null };
  periodStart: string;
  periodEnd: string;
  paymentCount: number;
  grossAmount: number;
  commissionAmount: number;
  expectedNet: number;
  actualPaid: number | null;
  discrepancy: number | null;
  reconciliation: Reconciliation;
  transferRef: string | null;
  status: PayoutStatus;
  note: string | null;
  paidAt: string | null;
}
export interface GeneratePayoutsResult {
  created: number;
  updated: number;
  skipped: number;
}

// ADMIN-06
export interface AnalyticsOverview {
  from: string;
  to: string;
  kpis: {
    totalRevenue: Kpi;
    platformCommission: Kpi;
    activeUsers: Kpi;
    cancellationRate: Kpi;
  };
  topMetrics: {
    avgBookingValue: number;
    totalBookings: number;
    avgRating: number | null;
    providerCount: number;
    listingCount: number;
  };
  revenueByCategory: { category: string; revenue: number; percent: number }[];
  userGrowth: {
    newTravelers: Kpi;
    newProviders: Kpi;
    repeatBookers: Kpi;
    churnedUsers: Kpi;
  };
}
export type Granularity = "day" | "week" | "month";
export interface TimeseriesPoint {
  bucket: string;
  revenue: number;
  bookings: number;
  newUsers: number;
}
export interface RevenuePoint {
  bucket: string;
  gmv: number;
  platformFee: number;
  orders: number;
}
export interface RevenueBreakdown {
  gmv: number;
  platformFee: number;
  orders: number;
}
export interface RevenueReport {
  from: string;
  to: string;
  totals: {
    platformFee: number;
    gmv: number;
    orders: number;
    refunded: number;
    staffFee: number;
    providerNet: number;
    returned: number;
    unsettled: number;
  };
  changes: Record<"platformFee" | "gmv" | "orders" | "refunded", number | null>;
  series: RevenuePoint[];
  byCategory: (RevenueBreakdown & { category: string })[];
  topProviders: (RevenueBreakdown & { id: string; name: string })[];
}
export interface AdminDashboard {
  openDisputes: number;
  openFlags: number;
  pendingKyc: number;
  resolvedToday: number;
  recentActivity: AuditLogItem[];
}

// ADMIN-08
export interface ConfigItem {
  key: string;
  label: string;
  description: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  default: number;
  value: number;
  updatedAt: string | null;
  updatedBy: Ref | null;
}
export interface ConfigGroup {
  group: string;
  label: string;
  items: ConfigItem[];
}

// ADMIN-09
export interface AuditLogItem {
  id: string;
  createdAt: string;
  actor: (Ref & { email?: string }) | null;
  actorRole: Role | null;
  action: string;
  module: AuditModule;
  entityType: string;
  entityId: string | null;
  before: unknown;
  after: unknown;
  ipAddress: string | null;
}
export interface AuditStats {
  actionsToday: number;
  activeActorsToday: number;
  configChangesWeek: number;
  suspensionsWeek: number;
}

// ADMIN-10
export interface AdminStaff {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  employeeCode: string;
  regions: string[];
  specialties: string[];
  isActive: boolean;
  userStatus: UserStatus;
  openAssignments: number;
  completedAssignments: number;
  lastActiveAt: string | null;
  passwordSet: boolean;
}
export interface StaffStats {
  total: number;
  active: number;
  openAssignments: number;
  unassignedBookings: number;
}
export interface StaffRule {
  id: string;
  name: string;
  region: string;
  priority: number;
  isActive: boolean;
  staff: Ref & { employeeCode: string | null };
}
export interface AssignableBooking {
  id: string;
  status: BookingStatus;
  createdAt: string;
  startDate: string;
  endDate: string;
  listing: { id: string; title: string; location: string; category: string };
  traveler: Ref;
  assignedStaff: (Ref & { employeeCode: string | null }) | null;
}


// ─── Admin Bookings Overview ──────────────────────────────────────────────────
export interface AdminBookingStats {
  total: number;
  withStaff: number;
  withoutStaff: number;
  byStatus: Partial<Record<BookingStatus, number>>;
  overdue: number;
}
export interface AdminBookingRow {
  id: string;
  status: BookingStatus;
  startDate: string;
  endDate: string;
  totalPrice: number | string;
  quantity: number;
  deliveryMethod: string | null;
  createdAt: string;
  listing: { id: string; title: string; location: string; imageUrls: string[] };
  traveler: { id: string; name: string; email: string; phone: string | null; avatarUrl: string | null };
  assignedStaff: { id: string; name: string; avatarUrl: string | null; staffProfile: { employeeCode: string } | null } | null;
  payment: { status: string; gateway: string } | null;
  _count: { staffMediations: number };
}
export interface AdminBookingDetail extends AdminBookingRow {
  canSettleNow: boolean;
  notes: string | null;
  cancelledBy: string | null;
  cancellationReason: string | null;
  cancelledAt: string | null;
  checkedInAt: string | null;
  checkedOutAt: string | null;
  handoverMode: 'SELF' | 'STAFF' | null;
  handoverReason: string | null;
  handoverSubmittedAt: string | null;
  listing: AdminBookingRow['listing'] & {
    price: number | string;
    currency: string;
    provider: { id: string; name: string; email: string; phone: string | null; avatarUrl: string | null };
  };
  assignedStaff: (AdminBookingRow['assignedStaff'] & {
    email: string;
    phone: string | null;
    staffProfile: { employeeCode: string; phone: string | null; regions: string[] } | null;
  }) | null;
  payment: { id: string; status: string; gateway: string; totalAmount: number; gatewayTransId: string | null } | null;
  contract: {
    id: string; status: string; travelerSignedAt: string | null; providerSignedAt: string | null;
      terms: string;
      penaltyRules: PenaltyRule[] | null;
      productConditionNote: string | null;
      contractNo?: string | null;
      templateVersion?: number;
      content?: ContractDocument | null;
      travelerSignature?: PublicSignature | null;
      providerSignature?: PublicSignature | null;
      appendices?: DocArticle[];
  } | null;
  staffMediations: { id: string; status: string; issue: string; resolution: string | null; createdAt: string }[];
}

export type LedgerStatus = 'PENDING' | 'SETTLED' | 'CANCELLED';
export interface CommissionRow {
  id: string;
  bookingId: string;
  listingTitle: string | null;
  travelerName: string | null;
  startDate: string | null;
  endDate: string | null;
  gateway: string | null;
  platformFee: number;
  staffFee: number;
  staffFixedFee: number;
  staffHighValueFee: number;
  providerNet: number;
  staffId: string | null;
  staffName: string | null;
  status: LedgerStatus;
  settledAt: string | null;
  createdAt: string;
}
export interface CommissionList extends Paginated<CommissionRow> {
  summary: { count: number; platformFee: number; staffFee: number; staffInspectionFee: number; providerNet: number };
}
export interface StaffCommissionSummary {
  staff: { id: string; name: string; email: string } | null;
  totalEarned: number;
  bookingCount: number;
  rows: {
    bookingId: string;
    listingTitle: string | null;
    startDate: string | null;
    endDate: string | null;
    staffFee: number;
    staffFixedFee: number;
    staffHighValueFee: number;
    settledAt: string | null;
  }[];
}

export type ModerationTermCategory = "PROFANITY" | "INSULT" | "THREAT";

export interface ModerationTermsView {
  custom: Array<{ id: string; term: string; category: ModerationTermCategory; createdAt: string }>;
  builtIn: Array<{ term: string; category: ModerationTermCategory; disabled: boolean }>;
}

export interface ModerationTextResult {
  flagged: boolean;
  spamDetected: boolean;
  toxicityDetected: boolean;
  reasons: string[];
}

export interface ReviewQueueSummary {
  flagged: number;
  overdue: number;
  appealed: number;
  reported: number;
  suspicious: number;
  slaHours: number;
}

export interface BulkModerateResult {
  succeeded: string[];
  failed: Array<{ id: string; code: string; message: string }>;
}

// ── Support & reports ─────────────────────────────────────────────────────────
export interface AdminTicketItem {
  id: string;
  subject: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  triageSource: TicketTriageSource;
  requester: { id: string; name: string; email: string };
  assignedTo: { id: string; name: string } | null;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}
export interface AdminTicketDetail extends AdminTicketItem {
  description: string;
  triageReason: string | null;
  resolvedAt: string | null;
  booking: { id: string; status: string; title: string } | null;
  messages: TicketMessage[];
}
export interface TicketStats {
  byStatus: Record<TicketStatus, number>;
  activeByCategory: Partial<Record<TicketCategory, number>>;
  unassigned: number;
}
export interface AdminFaq {
  id: string;
  question: string;
  answer: string;
  category: TicketCategory;
  isPublished: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}
export interface FaqSuggestion {
  category: TicketCategory;
  ticketCount: number;
  sampleTicketIds: string[];
  question: string;
  answer: string;
  source: "AI" | "RULES";
}
export interface ReportSchedule {
  id: string;
  name: string;
  type: ReportType;
  frequency: ReportFrequency;
  recipients: string[];
  isActive: boolean;
  nextRunAt: string;
  lastRunAt: string | null;
  lastError: string | null;
  createdBy: { id: string; name: string } | null;
}

export type HandoverFault = 'TRAVELER_NO_SHOW' | 'PROVIDER_FAULT' | 'PLATFORM_FAULT';

export type DisputeScenario = 'DAMAGE_MINOR' | 'DAMAGE_MAJOR_OR_LOST' | 'LATE_RETURN' | 'TRAVELER_NO_SHOW' | 'PROVIDER_NO_DELIVERY';

export interface DisputeSubmissionItem {
  id: string;
  side: 'TRAVELER' | 'PROVIDER' | 'STAFF';
  authorName: string;
  statement: string;
  photoUrls: string[];
  amount: number | null;
  agrees: boolean;
  createdAt: string;
}

export interface DisputeSuggestion {
  scenario: DisputeScenario;
  label: string;
  rule: string;
  evidence: string;
  compensation: number;
  refundAmount: number;
  cap: number | null;
  providerViolation: boolean;
}
