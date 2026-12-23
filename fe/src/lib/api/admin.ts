import { api, toQuery } from '@/lib/api/client';
import type * as T from '@/types/admin';
import type { ReportFrequency, ReportType, TicketCategory, TicketPriority, TicketStatus } from '@/types/support';

type Q = Record<string, string | number | boolean | null | undefined>;
const today = () => new Date().toISOString().slice(0, 10);

export const adminApi = {
  dashboard: () => api.get('/admin/dashboard') as Promise<T.AdminDashboard>,

  users: {
    list: (q: Q) => api.get(`/admin/users${toQuery(q)}`) as Promise<T.Paginated<T.AdminUser>>,
    stats: () => api.get('/admin/users/stats') as Promise<T.AdminUserStats>,
    suspend: (id: string, reason: string) => api.patch(`/admin/users/${id}/suspend`, { reason }),
    unsuspend: (id: string, note?: string) => api.patch(`/admin/users/${id}/unsuspend`, note ? { note } : {}),
  },

  listings: {
    list: (q: Q) => api.get(`/admin/listings${toQuery(q)}`) as Promise<T.Paginated<T.AdminListing>>,
    stats: () => api.get('/admin/listings/stats') as Promise<T.ListingModerationStats>,
    flags: (id: string) => api.get(`/admin/listings/${id}/flags`) as Promise<T.ListingFlag[]>,
    reviewHighValue: (id: string, decision: 'APPROVE' | 'REJECT', note?: string) =>
      api.post(`/admin/listings/${id}/high-value-review`, note ? { decision, note } : { decision }) as Promise<{ id: string; approved: boolean }>,
    moderate: (id: string, action: T.ModerateAction, note?: string) =>
      api.patch(`/admin/listings/${id}/moderate`, note ? { action, note } : { action }) as Promise<{ id: string; status: string; flagsUpdated: number }>,
  },

  reviews: {
    list: (q: Q) => api.get(`/admin/reviews${toQuery(q)}`) as Promise<T.Paginated<T.AdminReview>>,
    moderate: (id: string, decision: 'APPROVE' | 'REJECT', note?: string) =>
      api.patch(`/admin/reviews/${id}/moderate`, note ? { decision, note } : { decision }) as Promise<T.AdminReview>,
    summary: () => api.get('/admin/reviews/summary') as Promise<T.ReviewQueueSummary>,
    bulkModerate: (ids: string[], decision: 'APPROVE' | 'REJECT', note?: string) =>
      api.post('/admin/reviews/bulk-moderate', note ? { ids, decision, note } : { ids, decision }) as Promise<T.BulkModerateResult>,
    dismissReports: (id: string, note?: string) =>
      api.patch(`/admin/reviews/${id}/dismiss-reports`, note ? { note } : {}) as Promise<{ id: string; dismissed: number }>,
    reanalyze: (id: string) => api.post(`/admin/reviews/${id}/reanalyze`, {}) as Promise<{ id: string; status: 'PENDING'; queued: boolean }>,
  },

  moderationTerms: {
    list: () => api.get('/admin/moderation-terms') as Promise<T.ModerationTermsView>,
    add: (term: string, category: T.ModerationTermCategory) =>
      api.post('/admin/moderation-terms', { term, category }) as Promise<{ id: string }>,
    remove: (id: string) => api.delete(`/admin/moderation-terms/${id}`) as Promise<{ id: string }>,
    toggleBuiltIn: (term: string, category: T.ModerationTermCategory, disabled: boolean) =>
      api.put('/admin/moderation-terms/built-in', { term, category, disabled }) as Promise<{ disabled: boolean }>,
    test: (text: string) => api.post('/admin/moderation-terms/test', { text }) as Promise<T.ModerationTextResult>,
  },

  disputes: {
    list: (q: Q) => api.get(`/admin/disputes${toQuery(q)}`) as Promise<T.Paginated<T.AdminDispute>>,
    stats: () => api.get('/admin/disputes/stats') as Promise<T.DisputeStats>,
    detail: (id: string) => api.get(`/admin/disputes/${id}`) as Promise<T.AdminDisputeDetail>,
    setStatus: (id: string, status: 'UNDER_REVIEW' | 'PENDING_INFO' | 'ESCALATED', note?: string) =>
      api.patch(`/admin/disputes/${id}/status`, note ? { status, note } : { status }),
    setPriority: (id: string, priority: T.DisputePriority) => api.patch(`/admin/disputes/${id}/priority`, { priority }),
    resolve: (id: string, body: { outcome: 'RESOLVED' | 'REJECTED'; resolution: string; refundAmount?: number; penaltyAmount?: number }) =>
      api.post(`/admin/disputes/${id}/resolve`, body),
    setExcess: (id: string, status: 'PAID' | 'WAIVED', note?: string) =>
      api.patch(`/admin/disputes/${id}/excess`, note ? { status, note } : { status }),
  },

  finance: {
    summary: (q: Q) => api.get(`/admin/finance/summary${toQuery(q)}`) as Promise<T.FinanceSummary>,
    transactions: (q: Q) => api.get(`/admin/finance/transactions${toQuery(q)}`) as Promise<T.Paginated<T.AdminTransaction>>,
    exportTransactions: (q: Q) => api.download(`/admin/finance/transactions/export${toQuery(q)}`, `giao-dich-${today()}.csv`),
    payouts: (q: Q) => api.get(`/admin/finance/payouts${toQuery(q)}`) as Promise<T.Paginated<T.AdminPayout>>,
    exportPayouts: (q: Q) => api.download(`/admin/finance/payouts/export${toQuery(q)}`, `payout-${today()}.csv`),
    generate: (periodStart: string, periodEnd: string) =>
      api.post('/admin/finance/payouts/generate', { periodStart, periodEnd }) as Promise<T.GeneratePayoutsResult>,
    updatePayout: (id: string, body: { status?: T.PayoutStatus; actualPaid?: number; transferRef?: string; note?: string }) =>
      api.patch(`/admin/finance/payouts/${id}`, body) as Promise<T.AdminPayout>,
    commissions: (q: Q) => api.get(`/admin/finance/commissions${toQuery(q)}`) as Promise<T.CommissionList>,
    staffCommissions: (staffId: string, q: Q) =>
      api.get(`/admin/finance/commissions/staff/${staffId}${toQuery(q)}`) as Promise<T.StaffCommissionSummary>,
  },

  analytics: {
    overview: (q: Q) => api.get(`/admin/analytics/overview${toQuery(q)}`) as Promise<T.AnalyticsOverview>,
    timeseries: (q: Q) => api.get(`/admin/analytics/timeseries${toQuery(q)}`) as Promise<T.TimeseriesPoint[]>,
    revenue: (q: Q) => api.get(`/admin/analytics/revenue${toQuery(q)}`) as Promise<T.RevenueReport>,
  },

  config: {
    get: () => api.get('/admin/config') as Promise<T.ConfigGroup[]>,
    update: (values: Record<string, number>) => api.put('/admin/config', { values }) as Promise<T.ConfigGroup[]>,
    reset: (keys?: string[]) => api.post('/admin/config/reset', keys ? { keys } : {}) as Promise<T.ConfigGroup[]>,
  },

  audit: {
    list: (q: Q) => api.get(`/admin/audit-logs${toQuery(q)}`) as Promise<T.Paginated<T.AuditLogItem>>,
    stats: () => api.get('/admin/audit-logs/stats') as Promise<T.AuditStats>,
    export: (q: Q) => api.download(`/admin/audit-logs/export${toQuery(q)}`, `audit-log-${today()}.csv`),
  },

  staff: {
    list: (q: Q) => api.get(`/admin/staff${toQuery(q)}`) as Promise<T.Paginated<T.AdminStaff>>,
    stats: () => api.get('/admin/staff/stats') as Promise<T.StaffStats>,
    create: (body: { name: string; email: string; phone?: string; password: string; regions: string[]; specialties?: string[] }) =>
      api.post('/admin/staff', body) as Promise<{ staff: T.AdminStaff }>,
    update: (id: string, body: Partial<{ name: string; phone: string; regions: string[]; specialties: string[]; isActive: boolean }>) =>
      api.patch(`/admin/staff/${id}`, body) as Promise<T.AdminStaff>,
    rules: () => api.get('/admin/staff-rules') as Promise<T.StaffRule[]>,
    createRule: (body: { name: string; region: string; staffId: string; priority: number; isActive?: boolean }) =>
      api.post('/admin/staff-rules', body) as Promise<T.StaffRule>,
    updateRule: (id: string, body: Partial<{ name: string; region: string; staffId: string; priority: number; isActive: boolean }>) =>
      api.patch(`/admin/staff-rules/${id}`, body) as Promise<T.StaffRule>,
    deleteRule: (id: string) => api.delete(`/admin/staff-rules/${id}`),
    bookings: (q: Q) => api.get(`/admin/bookings${toQuery(q)}`) as Promise<T.Paginated<T.AssignableBooking>>,
    assign: (bookingId: string, staffId: string, reason?: string) =>
      api.patch(`/admin/bookings/${bookingId}/assign`, { staffId, ...(reason ? { reason } : {}) }) as Promise<T.AssignableBooking>,
    autoAssign: (bookingId: string) =>
      api.post(`/admin/bookings/${bookingId}/auto-assign`, {}) as Promise<{ booking: T.AssignableBooking; rule: { id: string; name: string } }>,
    requireStaff: (bookingId: string, reason: string) =>
      api.post(`/admin/bookings/${bookingId}/require-staff`, { reason }) as Promise<T.AssignableBooking>,
    unassign: (bookingId: string, reason: string) =>
      api.delete(`/admin/bookings/${bookingId}/assign?reason=${encodeURIComponent(reason)}`) as Promise<T.AssignableBooking>,
  },

  devTools: {
    status: () => api.get('/dev/status') as Promise<{ enabled: boolean }>,
    settleNow: (bookingId: string) => api.post(`/dev/bookings/${bookingId}/settle-now`, {}) as Promise<{ settled: boolean }>,
  },

  bookings: {
    stats: () => api.get('/admin/bookings-overview/stats') as Promise<T.AdminBookingStats>,
    list: (q: Q) => api.get(`/admin/bookings-overview${toQuery(q)}`) as Promise<T.Paginated<T.AdminBookingRow>>,
    detail: (id: string) => api.get(`/admin/bookings-overview/${id}`) as Promise<T.AdminBookingDetail>,
    resolveOverdueHandover: (id: string, body: { fault: T.HandoverFault; note?: string }) =>
      api.post(`/admin/bookings-overview/${id}/overdue-handover`, body) as Promise<{ refunded: number; toProvider: number }>,
    openLateReturnDispute: (id: string) =>
      api.post(`/admin/bookings-overview/${id}/late-return-dispute`, {}) as Promise<{ disputeId: string }>,
  },

  tickets: {
    list: (q: Q) => api.get(`/admin/support/tickets${toQuery(q)}`) as Promise<T.Paginated<T.AdminTicketItem>>,
    stats: () => api.get('/admin/support/tickets/stats') as Promise<T.TicketStats>,
    detail: (id: string) => api.get(`/admin/support/tickets/${id}`) as Promise<T.AdminTicketDetail>,
    reply: (id: string, body: { body: string; nextStatus?: 'IN_PROGRESS' | 'WAITING_USER' | 'RESOLVED' }) =>
      api.post(`/admin/support/tickets/${id}/messages`, body) as Promise<T.AdminTicketDetail>,
    update: (id: string, body: Partial<{ status: TicketStatus; category: TicketCategory; priority: TicketPriority; assignToMe: boolean }>) =>
      api.patch(`/admin/support/tickets/${id}`, body) as Promise<T.AdminTicketDetail>,
    retriage: (id: string) => api.post(`/admin/support/tickets/${id}/retriage`, {}) as Promise<T.AdminTicketDetail>,
  },

  faqs: {
    list: () => api.get('/admin/support/faqs') as Promise<T.AdminFaq[]>,
    suggestions: () => api.get('/admin/support/faqs/suggestions') as Promise<T.FaqSuggestion[]>,
    create: (body: { question: string; answer: string; category: TicketCategory; isPublished?: boolean }) =>
      api.post('/admin/support/faqs', body) as Promise<T.AdminFaq>,
    update: (id: string, body: Partial<{ question: string; answer: string; category: TicketCategory; isPublished: boolean }>) =>
      api.patch(`/admin/support/faqs/${id}`, body) as Promise<T.AdminFaq>,
    remove: (id: string) => api.delete(`/admin/support/faqs/${id}`),
  },

  reports: {
    export: (q: { type: ReportType; from: string; to: string }) =>
      api.download(`/admin/reports/export${toQuery(q)}`, `bao-cao-${q.type.toLowerCase()}-${q.from}_${q.to}.csv`),
    schedules: () => api.get('/admin/reports/schedules') as Promise<T.ReportSchedule[]>,
    createSchedule: (body: { name: string; type: ReportType; frequency: ReportFrequency; recipients: string[] }) =>
      api.post('/admin/reports/schedules', body) as Promise<T.ReportSchedule>,
    updateSchedule: (id: string, body: Partial<{ name: string; type: ReportType; frequency: ReportFrequency; recipients: string[]; isActive: boolean }>) =>
      api.patch(`/admin/reports/schedules/${id}`, body) as Promise<T.ReportSchedule>,
    removeSchedule: (id: string) => api.delete(`/admin/reports/schedules/${id}`),
    runSchedule: (id: string) => api.post(`/admin/reports/schedules/${id}/run`, {}) as Promise<{ sent: boolean }>,
  },
};
