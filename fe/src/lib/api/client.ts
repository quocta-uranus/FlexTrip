/* eslint-disable @typescript-eslint/no-explicit-any -- the response shapes of the session, wallet, KYC and payment-method endpoints are not modelled yet */
import type {
  AuthTokens,
  LoginResult,
  RegistrationResult,
  Session,
  TwoFactorSetup,
  TwoFactorEnableResult,
} from '@/types/auth';
import type { NotificationListResult, NotificationType } from '@/types/notification';
import type {
  AppealReviewPayload,
  CreateReviewPayload,
  EditReviewPayload,
  ReportReviewPayload,
  Review,
  SentimentDashboardData,
  SentimentRange,
} from '@/types/review';
import type { MyReputation, PublicReputationBadge } from '@/types/reputation';
import { getAccessToken, setAccessToken, getRefreshToken, setRefreshToken } from '@/lib/api/token';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api/v1';

let _isRefreshing = false;
// Queued callbacks waiting for the in-flight refresh to resolve
let _refreshWaiters: Array<(token: string | null) => void> = [];

function redirectToLogin() {
  if (typeof window === 'undefined') return;
  if (window.location.pathname === '/login') return;
  const redirect = encodeURIComponent(window.location.pathname + window.location.search);
  window.location.replace(`/login?redirect=${redirect}`);
}

function clearTokens() {
  setAccessToken(null);
  setRefreshToken(null); // clears localStorage + cookie
}

async function tryRefresh(): Promise<string | null> {
  // If a refresh is already in-flight, queue this caller
  if (_isRefreshing) {
    return new Promise((resolve) => { _refreshWaiters.push(resolve); });
  }

  const refreshToken = getRefreshToken();
  if (!refreshToken) {
    redirectToLogin();
    return null;
  }

  _isRefreshing = true;
  try {
    const res = await fetch(`${API_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
      credentials: 'include',
    });

    if (!res.ok) {
      // Refresh token is expired / revoked — force re-login
      clearTokens();
      _refreshWaiters.forEach((fn) => fn(null));
      _refreshWaiters = [];
      redirectToLogin();
      return null;
    }

    const data: AuthTokens = await res.json();
    setAccessToken(data.accessToken);
    setRefreshToken(data.refreshToken);
    _refreshWaiters.forEach((fn) => fn(data.accessToken));
    _refreshWaiters = [];
    return data.accessToken;
  } catch {
    clearTokens();
    _refreshWaiters.forEach((fn) => fn(null));
    _refreshWaiters = [];
    redirectToLogin();
    return null;
  } finally {
    _isRefreshing = false;
  }
}

function buildHeaders(extra?: HeadersInit, body?: BodyInit | null): HeadersInit {
  const token = getAccessToken();
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
  const headers: HeadersInit = {
    // FormData: browser tự set 'multipart/form-data; boundary=...'
    // KHÔNG set 'application/json' vì sẽ thiếu boundary
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
  return headers;
}

export interface ApiError extends Error {
  status?: number;
  code?: string;
}

async function apiDownload(path: string, filename: string): Promise<void> {
  const doFetch = () => fetch(`${API_URL}${path}`, { headers: buildHeaders(), credentials: 'include' });
  let res = await doFetch();
  if (res.status === 401 && (await tryRefresh())) res = await doFetch();
  if (!res.ok) {
    const err = new Error(`Tải file thất bại (HTTP ${res.status})`) as ApiError;
    err.status = res.status;
    throw err;
  }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function toQuery(params: Record<string, string | number | boolean | null | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '' || v === 'ALL') continue;
    q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `?${s}` : '';
}

const VIETNAMESE_CHARS = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

const STATUS_MESSAGES: Record<number, string> = {
  400: 'Dữ liệu không hợp lệ, vui lòng kiểm tra lại.',
  401: 'Phiên đăng nhập đã hết hạn hoặc thông tin đăng nhập không đúng.',
  403: 'Bạn không có quyền thực hiện thao tác này.',
  404: 'Không tìm thấy dữ liệu yêu cầu.',
  409: 'Dữ liệu đã thay đổi hoặc bị trùng, vui lòng tải lại trang.',
  413: 'Tệp tải lên quá lớn.',
  422: 'Dữ liệu không hợp lệ, vui lòng kiểm tra lại.',
  429: 'Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút.',
};

// Backend messages are Vietnamese. Anything left in English (framework defaults, validator text)
// is replaced here so users never see it.
function toVietnameseMessage(status: number, message: string | undefined): string {
  if (message && VIETNAMESE_CHARS.test(message)) return message;
  if (message && !/[A-Za-z]/.test(message)) return message;
  if (status >= 500) return 'Hệ thống đang gặp sự cố, vui lòng thử lại sau.';
  return STATUS_MESSAGES[status] ?? 'Đã có lỗi xảy ra, vui lòng thử lại.';
}

async function apiFetch<T = any>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const doFetch = async (headers: HeadersInit) => {
    try {
      return await fetch(`${API_URL}${path}`, {
        ...options,
        headers,
        credentials: 'include',
      });
    } catch {
      throw new Error('Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng và thử lại.');
    }
  };

  let res = await doFetch(buildHeaders(options.headers, options.body));

  if (res.status === 401) {
    const newToken = await tryRefresh();
    if (newToken) {
      res = await doFetch(buildHeaders(options.headers, options.body));
    }
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({ message: undefined }));
    const raw = Array.isArray(body.message) ? body.message.join('\n') : body.message;
    const err = new Error(toVietnameseMessage(res.status, raw)) as ApiError;
    err.status = res.status;
    err.code = typeof body.code === 'string' ? body.code : undefined;
    throw err;
  }

  if (res.status === 204) return undefined as unknown as T;

  return res.json() as Promise<T>;
}

export const api = {
  get: (path: string, headers?: HeadersInit) =>
    apiFetch(path, { method: 'GET', headers }),

  post: (path: string, body: unknown, headers?: HeadersInit) =>
    apiFetch(path, {
      method: 'POST',
      body: JSON.stringify(body),
      headers,
    }),

  /** Multipart upload. Body là FormData, KHÔNG set Content-Type (browser tự thêm boundary). */
  upload: <T = any>(path: string, formData: FormData) =>
    apiFetch<T>(path, {
      method: 'POST',
      body: formData,
      headers: undefined, // để apiFetch KHÔNG inject 'application/json'
    }),

  patch: (path: string, body: unknown, headers?: HeadersInit) =>
    apiFetch(path, {
      method: 'PATCH',
      body: JSON.stringify(body),
      headers,
    }),

  put: (path: string, body: unknown, headers?: HeadersInit) =>
    apiFetch(path, {
      method: 'PUT',
      body: JSON.stringify(body),
      headers,
    }),

  delete: (path: string, headers?: HeadersInit) =>
    apiFetch(path, { method: 'DELETE', headers }),

  download: (path: string, filename: string) => apiDownload(path, filename),
};

// ─── User / Profile ─────────────────────────────────────────────────────────

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string | null;
  phone?: string | null;
  preferredLanguage?: string | null;
  roles: string[];
  status: string;
  twoFactorEnabled?: boolean;
  isKycVerified?: boolean;
  kycStatus?: string | null;
  createdAt?: string;
  dateOfBirth?: string | null;
  gender?: 'MALE' | 'FEMALE' | 'OTHER' | null;
  nationality?: string | null;
  address?: string | null;
  bio?: string | null;
  emergencyContact?: string | null;
  languages?: string[];
  providerProfile?: {
    shopName: string;
    ratingAvg: number;
    reviewsCount: number;
    responseHours: string;
    category: string;
  } | null;
  adminProfile?: {
    employeeId: string;
    department: string;
    level: string;
  } | null;
}

export interface UpdateMePayload {
  name?: string;
  phone?: string;
  avatarUrl?: string;
  preferredLanguage?: string;
  dateOfBirth?: string;
  gender?: string;
  nationality?: string;
  address?: string;
  bio?: string;
  emergencyContact?: string;
  languages?: string[];
}

export const userApi = {
  me: (accessToken?: string) => api.get('/users/me', accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined) as Promise<UserProfile>,

  updateMe: (data: UpdateMePayload) => api.patch('/users/me', data) as Promise<UserProfile>,

  // Travel preferences (PROF-02)
  getPreferences: () =>
    api.get('/profile/preferences') as Promise<import('@/types/preference').TravelPreference[]>,

  addPreference: (data: import('@/types/preference').CreatePreferencePayload) =>
    api.post('/profile/preferences', data) as Promise<import('@/types/preference').TravelPreference>,

  updatePreference: (id: string, data: import('@/types/preference').UpdatePreferencePayload) =>
    api.patch(`/profile/preferences/${id}`, data) as Promise<import('@/types/preference').TravelPreference>,

  deletePreference: (id: string) =>
    api.delete(`/profile/preferences/${id}`) as Promise<{ ok: boolean }>,

  // Password
  changePassword: (oldPassword: string, newPassword: string) =>
    api.post('/profile/password', { oldPassword, newPassword }) as Promise<{ ok: boolean }>,

  /**
   * Upload file avatar lên BE (multipart/form-data, field "file").
   * BE lưu vào /uploads và trả về { avatarUrl, avatarPublicUrl }.
   * FE trả URL tuyệt đối cho <img src> (không dùng base64).
   */
  setAvatar: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return api.upload<{ userId: string; avatarUrl: string; avatarPublicUrl: string }>(
      '/profile/avatar',
      fd,
    );
  },

  // Sessions
  getSessions: () => api.get('/users/me/sessions') as Promise<any[]>,

  revokeSession: (id: string) =>
    api.delete(`/users/me/sessions/${id}`) as Promise<any>,
};

// ─── Wallet ─────────────────────────────────────────────────────────────────

export const walletApi = {
  getBalance: () =>
    api.get('/wallet') as Promise<{
      walletId: string | null;
      balance: number;
      currency: string;
      hasWallet: boolean;
    }>,

  getTransactions: (limit = 20) =>
    api.get(`/wallet/transactions?limit=${limit}`) as Promise<any[]>,

  deposit: (amount: number, paymentMethodId?: string) =>
    api.post('/wallet/deposit', { amount, paymentMethodId }) as Promise<{
      balance: number;
      currency: string;
    }>,

  withdraw: (amount: number) =>
    api.post('/wallet/withdraw', { amount }) as Promise<{
      balance: number;
      currency: string;
    }>,
};

// ─── Auth ────────────────────────────────────────────────────────────────────

export const authApi = {
  register: (data: { name: string; email: string; password: string; phone?: string; referralCode?: string }) =>
    api.post('/auth/register', data) as Promise<RegistrationResult>,

  verifyOtp: (email: string, code: string) =>
    api.post('/auth/verify-otp', { email, code }) as Promise<{ code: string }>,

  resendOtp: (email: string) =>
    api.post('/auth/resend-otp', { email }) as Promise<{ code: string }>,

  login: (data: { email: string; password: string; deviceName?: string }) =>
    api.post('/auth/login', data) as Promise<LoginResult>,

  refresh: (refreshToken: string) =>
    api.post('/auth/refresh', { refreshToken }) as Promise<AuthTokens>,

  logout: (refreshToken: string) =>
    api.post('/auth/logout', { refreshToken }) as Promise<void>,

  forgotPassword: (email: string) =>
    api.post('/auth/forgot-password', { email }) as Promise<{ code: string }>,

  resetPassword: (token: string, newPassword: string) =>
    api.post('/auth/reset-password', { token, newPassword }) as Promise<{ code: string }>,

  setup2fa: () =>
    api.post('/auth/2fa/setup', {}) as Promise<TwoFactorSetup>,

  enable2fa: (code: string) =>
    api.post('/auth/2fa/enable', { code }) as Promise<TwoFactorEnableResult>,

  verify2fa: (challengeToken: string, code: string) =>
    api.post('/auth/2fa/verify', { challengeToken, code }) as Promise<AuthTokens>,

  disable2fa: (code: string) =>
    api.post('/auth/2fa/disable', { code }) as Promise<{ ok: boolean }>,

  setupPassword: (token: string, password: string) =>
    api.post('/auth/setup-password', { token, password }) as Promise<{ code: string }>,

  sessions: () =>
    api.get('/auth/sessions') as Promise<Session[]>,

  revokeSession: (id: string) =>
    api.delete(`/auth/sessions/${id}`) as Promise<void>,

  revokeOtherSessions: () =>
    api.delete('/auth/sessions/others') as Promise<{ revoked: number }>,
};

/** @deprecated Dùng authApi thay thế */
export const twoFactorApi = {
  setup: () => authApi.setup2fa(),
  enable: (code: string) => authApi.enable2fa(code),
  verify: (challengeToken: string, code: string) => authApi.verify2fa(challengeToken, code),
  disable: (code: string) => authApi.disable2fa(code),
};

// ─── KYC ──────────────────────────────────────────────────────────────────

export const kycApi = {
  submit: (data: { docType: string; docFrontUrl: string; docBackUrl?: string; docNumber?: string }) =>
    api.post('/kyc/submissions', data) as Promise<any>,

  mySubmissions: () => api.get('/kyc/me') as Promise<any[]>,

  getPending: () => api.get('/kyc/pending') as Promise<any[]>,

  review: (id: string, decision: 'APPROVED' | 'REJECTED', reason?: string) =>
    api.post(`/kyc/submissions/${id}/review`, { decision, reason }) as Promise<any>,
};

// ─── Provider Profile ─────────────────────────────────────────────────────────

export interface ProviderProfile {
  id: string;
  userId: string;
  shopName: string;
  ownerName: string;
  category: string;
  pickupAddress: string;
  pickupLat?: number | null;
  pickupLng?: number | null;
  responseHours: string;
  bio?: string | null;
  highlights: string[];
  itemsCount: number;
  rentalsCount: number;
  ratingAvg: number;
  reviewsCount: number;
  isLive: boolean;
  payoutMethod?: string | null;
  bankAccount?: string | null;
  featured: { id: string; title: string; price: number; src: string | null; rentals: number; rating: number }[];
  gallery: { src: string | null; caption?: string }[];
  // User fields
  email: string;
  phone?: string | null;
  avatarUrl?: string | null;
  wallet?: { balance: unknown; currency: string } | null;
}

export const providersApi = {
  me: () => api.get('/providers/me') as Promise<ProviderProfile>,
  updateMe: (data: Partial<ProviderProfile>) =>
    api.patch('/providers/me', data) as Promise<ProviderProfile>,
};

// ─── Payment Methods ────────────────────────────────────────────────────────

export const paymentMethodApi = {
  list: () => api.get('/payment-methods') as Promise<any[]>,
  create: (data: { type: 'CARD' | 'E_WALLET'; token: string; provider: string; last4?: string; isDefault?: boolean }) =>
    api.post('/payment-methods', data) as Promise<any>,
  setDefault: (id: string) => api.post(`/payment-methods/${id}/default`, {}) as Promise<any>,
  delete: (id: string) => api.delete(`/payment-methods/${id}`) as Promise<{ ok: boolean }>,
};

// ─── Listings ────────────────────────────────────────────────────────────────

import type { Listing, SearchFilters, ListingCategory } from '@/types/listing';
import type { Booking, Cart, CartItem, CreateBookingPayload, ModifyRequest } from '@/types/booking';
import type {
  AttachmentInput, Conversation, Message, MessagePage, SendMessageInput, SharedAttachment, SharedKind, SharedLink, SharedPage,
} from '@/types/message';

export interface ListingPage {
  items: Listing[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export const listingApi = {
  list: (params?: Pick<SearchFilters, 'page' | 'limit' | 'category' | 'keyword' | 'location' | 'minPrice' | 'maxPrice' | 'sort' | 'dateFrom' | 'dateTo'>) => {
    const q = new URLSearchParams();
    if (params?.page) q.set('page', String(params.page));
    if (params?.limit) q.set('limit', String(params.limit));
    if (params?.category) q.set('category', params.category);
    if (params?.keyword) q.set('keyword', params.keyword);
    if (params?.location) q.set('location', params.location);
    if (params?.minPrice != null) q.set('minPrice', String(params.minPrice));
    if (params?.maxPrice != null) q.set('maxPrice', String(params.maxPrice));
    if (params?.sort) q.set('sort', params.sort);
    if (params?.dateFrom) q.set('dateFrom', params.dateFrom);
    if (params?.dateTo) q.set('dateTo', params.dateTo);
    const qs = q.toString();
    return api.get(`/listings${qs ? `?${qs}` : ''}`) as Promise<ListingPage>;
  },

  // Place names of every publicly visible listing, already normalized by the backend.
  locations: () =>
    api.get('/listings/locations') as Promise<{ items: Array<{ value: string; count: number }> }>,

  depositEstimate: (id: string, quantity = 1) =>
    api.get(`/listings/${id}/deposit-estimate?quantity=${quantity}`) as Promise<{ securityDeposit: number }>,

  deliveryFeeEstimate: (id: string, rental: number) =>
    api.get(`/listings/${id}/delivery-fee-estimate?rental=${Math.round(rental)}`) as Promise<{
      delivery: number;
      insurance: number;
      total: number;
    }>,

  valueTiers: () => api.get('/listings/value-tiers') as Promise<{ mid: number; high: number }>,

  get: (id: string) => api.get(`/listings/${id}`) as Promise<Listing>,

  create: (data: {
    title: string;
    description: string;
    price: number;
    currency?: string;
    location: string;
    category: ListingCategory;
    amenities?: string[];
    imageUrls?: string[];
    latitude?: number;
    longitude?: number;
    conditionNote?: string;
    marketValue: number;
    conditionCommitmentUrls?: string[];
    conditionVerifiedBy?: string;
    penaltyRules?: Array<{ item: string; description: string; minAmount: number; maxAmount: number }>;
  }) => api.post('/listings', data) as Promise<Listing>,

  update: (id: string, data: Partial<{
    title: string;
    description: string;
    price: number;
    location: string;
    category: ListingCategory;
    currency: string;
    amenities: string[];
    imageUrls: string[];
    latitude: number;
    longitude: number;
    conditionNote: string;
    marketValue: number;
    conditionCommitmentUrls: string[];
    conditionVerifiedBy: string;
    penaltyRules: Array<{ item: string; description: string; minAmount: number; maxAmount: number }>;
    status: string;
  }>) => api.patch(`/listings/${id}`, data) as Promise<Listing>,

  delete: (id: string) => api.delete(`/listings/${id}`) as Promise<{ ok: boolean }>,

  myListings: (params?: { page?: number; limit?: number }) => {
    const q = new URLSearchParams();
    if (params?.page) q.set('page', String(params.page));
    if (params?.limit) q.set('limit', String(params.limit));
    const qs = q.toString();
    return api.get(`/listings/me${qs ? `?${qs}` : ''}`) as Promise<Listing[]>;
  },

  publish: (id: string) => api.patch(`/listings/${id}/publish`, {}) as Promise<Listing>,
  pause: (id: string) => api.patch(`/listings/${id}/pause`, {}) as Promise<Listing>,
  resume: (id: string) => api.patch(`/listings/${id}/resume`, {}) as Promise<Listing>,

  uploadImage: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return api.upload<{ url: string }>('/listings/upload-image', fd);
  },

  deleteImage: (url: string) =>
    api.delete(`/listings/delete-image?url=${encodeURIComponent(url)}`) as Promise<{ ok: boolean }>,

  bulkUpload: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return api.upload<{ created: number; ids: string[] }>('/listings/bulk-upload', fd);
  },

  // AI endpoints
  aiSuggest: (title: string, description?: string) =>
    api.post('/listings/ai/suggest-category', { title, description }) as Promise<{
      category: string; tags: string[]; reason: string;
    }>,

  aiGenerateDescription: (data: {
    title: string; category: string; location: string; amenities?: string[]; price?: number;
  }) => api.post('/listings/ai/generate-description', data) as Promise<{ description: string }>,

  aiOptimize: (data: { description: string; title: string; category: string }) =>
    api.post('/listings/ai/optimize-description', data) as Promise<{
      optimized: string; improvements: string[];
    }>,

  aiQualityScore: (data: {
    title: string; description: string; category: string;
    imageUrls: string[]; amenities?: string[]; price?: number;
  }) => api.post('/listings/ai/quality-score', data) as Promise<{
    score: number;
    breakdown: { title: number; description: number; images: number; amenities: number; price: number };
    suggestions: string[];
    grade: string;
  }>,
};

// ─── Wishlist (SRC-07) ──────────────────────────────────────────────────────

export const wishlistApi = {
  list: (params: { page?: number; limit?: number } = {}) => {
    const query = new URLSearchParams();
    if (params.page) query.set('page', String(params.page));
    if (params.limit) query.set('limit', String(params.limit));
    const suffix = query.toString();
    return api.get(`/wishlist${suffix ? `?${suffix}` : ''}`) as Promise<import('@/types/wishlist').WishlistPage>;
  },
  ids: () => api.get('/wishlist/ids') as Promise<{ listingIds: string[] }>,
  add: (listingId: string) =>
    api.post(`/wishlist/${encodeURIComponent(listingId)}`, {}) as Promise<{ status: 'added' | 'alreadyExists' }>,
  remove: (listingId: string) =>
    api.delete(`/wishlist/${encodeURIComponent(listingId)}`) as Promise<{ removed: boolean }>,
  sync: async (listingIds: string[]) => {
    const combined: import('@/types/wishlist').WishlistSyncResult = {
      added: [], alreadyExists: [], skipped: [], retryableFailed: [],
    };
    for (let index = 0; index < listingIds.length; index += 100) {
      const result = await api.post('/wishlist/sync', {
        listingIds: listingIds.slice(index, index + 100),
      }) as import('@/types/wishlist').WishlistSyncResult;
      combined.added.push(...result.added);
      combined.alreadyExists.push(...result.alreadyExists);
      combined.skipped.push(...result.skipped);
      combined.retryableFailed.push(...result.retryableFailed);
    }
    return combined;
  },
  resolveGuest: async (listingIds: string[]) => {
    const items: Listing[] = [];
    for (let index = 0; index < listingIds.length; index += 100) {
      const result = await api.post('/wishlist/guest/resolve', {
        listingIds: listingIds.slice(index, index + 100),
      }) as { items: Listing[] };
      items.push(...result.items);
    }
    return { items };
  },
};

// ─── Availability ─────────────────────────────────────────────────────────────

export const availabilityApi = {
  get: (listingId: string, from: string, to: string) =>
    api.get(`/listings/${listingId}/availability?from=${from}&to=${to}`) as Promise<{
      listingId: string;
      from: string;
      to: string;
      config: { quantity: number; minRentalDays: number; maxRentalDays: number | null; depositRate: string };
      manuallyBlocked: Array<{ date: string; note: string | null }>;
      fullyBooked: string[];
    }>,

  // Same rules as booking creation: blocked days, stock for the quantity, minimum and maximum rental days
  check: (listingId: string, body: { startDate: string; endDate: string; quantity: number }) =>
    api.post(`/listings/${listingId}/availability/check`, body) as Promise<{
      available: boolean;
      reason?: 'BLOCKED_DATE' | 'INSUFFICIENT_STOCK' | 'MIN_RENTAL_DAYS' | 'MAX_RENTAL_DAYS';
    }>,

  block: (listingId: string, dates: string[], note?: string) =>
    api.post(`/listings/${listingId}/availability/block`, { dates, note }) as Promise<{ blocked: number }>,

  unblock: (listingId: string, dates: string[]) =>
    api.post(`/listings/${listingId}/availability/unblock`, { dates }) as Promise<{ unblocked: number }>,

  getRentalConfig: (listingId: string) =>
    api.get(`/listings/${listingId}/rental-config`) as Promise<{
      id: string; minRentalDays: number; maxRentalDays: number | null; quantity: number; depositRate: string;
    }>,

  updateRentalConfig: (listingId: string, data: {
    minRentalDays: number; maxRentalDays?: number | null; depositRate?: number;
  }) => api.patch(`/listings/${listingId}/rental-config`, data) as Promise<{
    id: string; minRentalDays: number; maxRentalDays: number | null; quantity: number; depositRate: string;
  }>,
};

// ─── Bookings ────────────────────────────────────────────────────────────────

export type DisputeScenarioKey = 'DAMAGE_MINOR' | 'DAMAGE_MAJOR_OR_LOST' | 'LATE_RETURN' | 'TRAVELER_NO_SHOW' | 'PROVIDER_NO_DELIVERY';

export interface PartyDispute {
  id: string;
  bookingId: string;
  status: 'OPEN' | 'UNDER_REVIEW' | 'PENDING_INFO' | 'ESCALATED' | 'RESOLVED' | 'REJECTED';
  scenario: DisputeScenarioKey | null;
  scenarioLabel: string | null;
  requestedAmount: number | null;
  respondByAt: string | null;
  slaDueAt: string | null;
  resolution: string | null;
  deductedFromDeposit: number;
  excessAmount: number;
  excessStatus: 'NONE' | 'OUTSTANDING' | 'PAID' | 'WAIVED';
  openedByMe: boolean;
  createdAt: string;
  resolvedAt: string | null;
  submissions: {
    id: string; side: 'TRAVELER' | 'PROVIDER' | 'STAFF'; authorName: string; mine: boolean; statement: string;
    photoUrls: string[]; amount: number | null; agrees: boolean; createdAt: string;
  }[];
}

export const disputeApi = {
  forBooking: (bookingId: string) => api.get(`/bookings/${bookingId}/disputes`) as Promise<PartyDispute[]>,
  open: (bookingId: string, body: { scenario: DisputeScenarioKey; statement: string; photoUrls: string[]; requestedAmount?: number }) =>
    api.post(`/bookings/${bookingId}/disputes`, body) as Promise<PartyDispute>,
  submit: (id: string, body: { statement: string; photoUrls?: string[]; agrees?: boolean; amount?: number }) =>
    api.post(`/disputes/${id}/submissions`, body) as Promise<PartyDispute>,
  payExcess: (id: string) => api.post(`/disputes/${id}/pay-excess`, {}) as Promise<PartyDispute>,
  uploadEvidence: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return api.upload<{ url: string }>('/disputes/upload-evidence', fd);
  },
};

export const bookingApi = {
  create: (data: CreateBookingPayload) =>
    api.post('/bookings', data) as Promise<Booking>,

  myBookings: (params?: { status?: string; page?: number; limit?: number }) => {
    const q = new URLSearchParams();
    if (params?.status) q.set('status', params.status);
    if (params?.page) q.set('page', String(params.page));
    if (params?.limit) q.set('limit', String(params.limit));
    const qs = q.toString();
    return api.get(`/bookings${qs ? `?${qs}` : ''}`)
      .then((res: Booking[] | { items?: Booking[] }) => (Array.isArray(res) ? res : res.items ?? [])) as Promise<Booking[]>;
  },

  get: (id: string) => api.get(`/bookings/${id}`) as Promise<Booking>,

  cancel: (id: string, reason?: string) =>
    api.post(`/bookings/${id}/cancel`, { reason }) as Promise<{ message: string; refundAmount: number }>,

  start: (id: string) => api.post(`/bookings/${id}/start`, {}) as Promise<Booking>,

  complete: (id: string) => api.post(`/bookings/${id}/complete`, {}) as Promise<Booking>,

  confirmPayment: (id: string, data: { method: string; transactionRef?: string }) =>
    api.post(`/bookings/${id}/confirm-payment`, data) as Promise<Booking>,

  approve: (id: string) => api.post(`/bookings/${id}/approve`, {}) as Promise<Booking>,

  decline: (id: string, reason?: string) =>
    api.post(`/bookings/${id}/decline`, { reason }) as Promise<Booking>,

  // Provider: bookings for provider's listings
  providerBookings: (params?: { status?: string; page?: number; limit?: number }) => {
    const q = new URLSearchParams();
    q.set('as', 'provider');
    if (params?.status) q.set('status', params.status);
    if (params?.page) q.set('page', String(params.page));
    if (params?.limit) q.set('limit', String(params.limit));
    return api.get(`/bookings?${q.toString()}`)
      .then((res: Booking[] | { items?: Booking[] }) => (Array.isArray(res) ? res : res.items ?? [])) as Promise<Booking[]>;
  },
};

// ─── Reviews ─────────────────────────────────────────────────────────────────

export const reviewApi = {
  policy: () => api.get('/reviews/policy') as Promise<{ reviewWindowDays: number; reviewEditHours: number }>,
  create: (data: CreateReviewPayload) => api.post('/reviews', data) as Promise<Review>,
  edit: ({ reviewId, rating, comment }: EditReviewPayload) =>
    api.patch(`/reviews/${reviewId}`, { rating, comment }) as Promise<Review>,
  appeal: ({ reviewId, reason }: AppealReviewPayload) =>
    api.post(`/reviews/${reviewId}/appeal`, { reason }) as Promise<Review>,
  report: ({ reviewId, reason, details }: ReportReviewPayload) =>
    api.post(`/reviews/${reviewId}/report`, details ? { reason, details } : { reason }) as Promise<{ id: string }>,
  mine: () => api.get('/reviews/mine') as Promise<Review[]>,
  received: () => api.get('/reviews/received') as Promise<Review[]>,
  respond: (reviewId: string, response: string) =>
    api.put(`/reviews/${reviewId}/response`, { response }) as Promise<Review>,
  forListing: (listingId: string) => api.get(`/listings/${listingId}/reviews`) as Promise<Review[]>,
  sentiment: (range: SentimentRange) =>
    api.get(`/reviews/sentiment?range=${range}`) as Promise<SentimentDashboardData>,
};

// ─── Reputation ──────────────────────────────────────────────────────────────

export const reputationApi = {
  mine: () => api.get('/reputation/me') as Promise<MyReputation>,
  publicForUser: (userId: string) =>
    api.get(`/reputation/users/${userId}`) as Promise<{
      userId: string;
      badges: PublicReputationBadge[];
    }>,
};

// ─── Cart ─────────────────────────────────────────────────────────────────────

export const cartApi = {
  get: () => api.get('/cart') as Promise<Cart>,

  addItem: (data: {
    listingId: string; startDate: string; endDate: string;
    quantity?: number; deliveryMethod?: string; deliveryAddress?: string;
  }) => api.post('/cart/items', data) as Promise<CartItem>,

  updateItem: (itemId: string, data: {
    startDate?: string; endDate?: string; quantity?: number;
    deliveryMethod?: string; deliveryAddress?: string;
  }) => api.patch(`/cart/items/${itemId}`, data) as Promise<CartItem>,

  removeItem: (itemId: string) =>
    api.delete(`/cart/items/${itemId}`) as Promise<{ message: string }>,

  checkout: (data: { paymentMethod: string; transactionRef?: string; vouchers?: Array<{ cartItemId: string; code: string }> }) =>
    api.post('/cart/checkout', data) as Promise<{
      message: string;
      bookings: Array<{ id: string; listingTitle: string; status: string }>;
    }>,
};

// ─── Modify Booking ───────────────────────────────────────────────────────────

export const modifyBookingApi = {
  list: (bookingId: string) =>
    api.get(`/bookings/${bookingId}/modify-requests`) as Promise<ModifyRequest[]>,

  create: (bookingId: string, data: {
    newStartDate: string; newEndDate: string;
    newQuantity?: number; reason?: string;
  }) => api.post(`/bookings/${bookingId}/modify-requests`, data) as Promise<ModifyRequest>,

  accept: (bookingId: string, requestId: string, reason?: string) =>
    api.post(`/bookings/${bookingId}/modify-requests/${requestId}/accept`, { reason }) as Promise<{ message: string }>,

  reject: (bookingId: string, requestId: string, reason?: string) =>
    api.post(`/bookings/${bookingId}/modify-requests/${requestId}/reject`, { reason }) as Promise<{ message: string }>,
};

// ─── Messages ────────────────────────────────────────────────────────────────

// ─── Provider Applications ───────────────────────────────────────────────────

export interface ProviderApplication {
  id: string;
  name: string;
  phone: string;
  email: string;
  city: string;
  categories: string[];
  description?: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  adminNote?: string | null;
  createdAt: string;
  updatedAt: string;
}

export const providerApplicationApi = {
  submit: (data: {
    name: string;
    phone: string;
    email: string;
    city: string;
    categories: string[];
    description?: string;
  }) => api.post('/provider-applications', data) as Promise<ProviderApplication>,

  mine: () =>
    api.get('/provider-applications/me') as Promise<{
      application: Pick<
        ProviderApplication,
        'id' | 'status' | 'adminNote' | 'name' | 'phone' | 'email' | 'city' | 'categories' | 'description' | 'createdAt' | 'updatedAt'
      > | null;
    }>,

  list: (status?: 'PENDING' | 'APPROVED' | 'REJECTED') => {
    const qs = status ? `?status=${status}` : '';
    return api.get(`/provider-applications${qs}`) as Promise<ProviderApplication[]>;
  },

  approve: (id: string) =>
    api.patch(`/provider-applications/${id}/approve`, {}) as Promise<{ message: string }>,

  reject: (id: string, adminNote?: string) =>
    api.patch(`/provider-applications/${id}/reject`, { adminNote }) as Promise<ProviderApplication>,
};

export const messageApi = {
  getConversations: () => api.get('/messages/conversations') as Promise<Conversation[]>,

  getConversation: (id: string) => api.get(`/messages/conversations/${id}/info`) as Promise<Conversation>,

  startConversation: (targetUserId: string) =>
    api.post('/messages/conversations', { targetUserId }) as Promise<Conversation>,

  getMessages: (id: string, cursor?: string) =>
    api.get(`/messages/conversations/${id}${toQuery({ cursor, limit: 30 })}`) as Promise<MessagePage>,

  sendMessage: (id: string, body: SendMessageInput) =>
    api.post(`/messages/conversations/${id}`, body) as Promise<Message>,

  editMessage: (id: string, content: string) => api.patch(`/messages/${id}`, { content }) as Promise<Message>,

  deleteMessage: (id: string) => api.delete(`/messages/${id}`) as Promise<{ ok: boolean }>,

  uploadAttachments: (conversationId: string, files: File[]) => {
    const fd = new FormData();
    files.forEach((f) => fd.append('files', f));
    return api.upload<AttachmentInput[]>(`/messages/conversations/${conversationId}/attachments`, fd);
  },

  markRead: (id: string) => api.post(`/messages/conversations/${id}/read`, {}) as Promise<{ ok: boolean }>,

  shared: (id: string, kind: SharedKind, cursor?: string) =>
    api.get(`/messages/conversations/${id}/shared${toQuery({ kind, cursor, limit: 30 })}`) as Promise<
      SharedPage<SharedAttachment | SharedLink>
    >,
};

// ─── Notifications ──────────────────────────────────────────────────────────

export const notificationApi = {
  list: (params?: { limit?: number; unreadOnly?: boolean; type?: NotificationType }) => {
    const query = new URLSearchParams();
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.unreadOnly) query.set('unreadOnly', 'true');
    if (params?.type) query.set('type', params.type);
    const suffix = query.toString();
    return api.get(`/notifications${suffix ? `?${suffix}` : ''}`) as Promise<NotificationListResult>;
  },
  markRead: (id: string) =>
    api.patch(`/notifications/${id}/read`, {}) as Promise<{ ok: boolean }>,
  markAllRead: () =>
    api.patch('/notifications/read-all', {}) as Promise<{ ok: boolean; updated: number }>,
  remove: (id: string) =>
    api.delete(`/notifications/${id}`) as Promise<{ ok: boolean }>,
};

// ─── Public Stats & Reviews ──────────────────────────────────────────────────

export interface PublicStats {
  activeListings: number;
  approvedProviders: number;
  completedBookings: number;
  averageRating: number;
  publishedReviews: number;
}

export interface FeaturedReview {
  id: string;
  rating: number;
  comment: string | null;
  createdAt: string;
  authorName: string;
  authorAvatarUrl: string | null;
  listingTitle: string | null;
}

export const publicStatsApi = {
  getStats: () => api.get('/public/stats') as Promise<PublicStats>,
  getFeaturedReviews: () => api.get('/public/reviews/featured') as Promise<FeaturedReview[]>,
};


export type DisruptionChoice = 'SWAP' | 'REFUND' | 'VOUCHER';
export interface DisruptionAlternative {
  id: string;
  title: string;
  price: number | string;
  location: string;
  imageUrls: string[];
}
export interface DisruptionInfo {
  status: 'NONE' | 'AFFECTED' | 'SWAPPED' | 'REFUNDED' | 'VOUCHERED';
  deadlineAt: string | null;
  causeBookingId: string | null;
  voucherValue: number;
  alternatives: DisruptionAlternative[];
}

export const disruptionApi = {
  get: (bookingId: string) => api.get(`/bookings/${bookingId}/disruption`) as Promise<DisruptionInfo>,
  choose: (bookingId: string, choice: DisruptionChoice) =>
    api.post(`/bookings/${bookingId}/disruption`, { choice }) as Promise<{ status: DisruptionInfo['status']; message: string; alternatives?: DisruptionAlternative[] }>,
};
