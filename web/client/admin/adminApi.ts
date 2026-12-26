import type { FeedbackTopic, WishlistItem, WishlistStatus } from '../lib/api';

export type AdminRange = '7d' | '30d' | '90d' | 'all';

export interface AdminSessionStatus {
  configured: boolean;
  authenticated: boolean;
  username?: string;
  ga4Configured: boolean;
  storage: 'postgres' | 'memory';
}

export interface AnalyticsDailyPoint {
  date: string;
  pageViews: number;
  uniqueVisitors: number;
  downloadClicks: number;
}

export interface AnalyticsBreakdownRow {
  label: string;
  count: number;
}

export interface AnalyticsRecentEvent {
  id: number;
  eventName: string;
  path: string;
  referrerHost: string | null;
  deviceType: 'desktop' | 'tablet' | 'mobile';
  osName: string;
  browserName: string;
  countryCode: string | null;
  meta: Record<string, string | number | boolean>;
  createdAt: string;
}

export interface AdminOverviewPayload {
  range: AdminRange;
  generatedAt: string;
  storage: 'postgres' | 'memory';
  ga4Configured: boolean;
  summary: {
    pageViews: number;
    uniqueVisitors: number;
    downloadClicks: number;
    conversionRate: number;
    totalEvents: number;
    waitlistCount: number;
    feedbackCount: number;
    wishlistCount: number;
    viewsLast24h: number;
  };
  dailySeries: AnalyticsDailyPoint[];
  downloadByLocation: AnalyticsBreakdownRow[];
  topEvents: AnalyticsBreakdownRow[];
  sectionFunnel: AnalyticsBreakdownRow[];
  topReferrers: AnalyticsBreakdownRow[];
  devices: AnalyticsBreakdownRow[];
  operatingSystems: AnalyticsBreakdownRow[];
  browsers: AnalyticsBreakdownRow[];
  recentEvents: AnalyticsRecentEvent[];
}

export interface Ga4DailyRow {
  date: string;
  activeUsers: number;
  pageViews: number;
  sessions: number;
}

export interface Ga4MetricRow {
  label: string;
  value: number;
}

export interface Ga4ReportPayload {
  configured: boolean;
  propertyId?: string;
  range?: '7d' | '30d' | '90d';
  fetchedAt?: string;
  error?: string;
  realtimeActiveUsers?: number;
  summary?: {
    activeUsers: number;
    pageViews: number;
    sessions: number;
    eventCount: number;
    engagementRate: number;
    avgSessionDurationSec: number;
  };
  dailySeries?: Ga4DailyRow[];
  topEvents?: Ga4MetricRow[];
  topCountries?: Ga4MetricRow[];
  topSources?: Ga4MetricRow[];
}

export interface WaitlistSubscriber {
  id: number;
  email: string;
  createdAt: string;
}

export interface FeedbackEntry {
  id: number;
  name: string | null;
  email: string | null;
  topic: FeedbackTopic;
  message: string;
  createdAt: string;
}

export class AdminApiError extends Error {
  public readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'AdminApiError';
    this.status = status;
  }
}

async function adminRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...init,
    credentials: 'same-origin',
    headers,
  });

  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (!res.ok) {
    const errMsg =
      parsed && typeof parsed === 'object' && 'error' in parsed && typeof (parsed as { error?: unknown }).error === 'string'
        ? (parsed as { error: string }).error
        : `Request failed (${res.status})`;
    throw new AdminApiError(res.status, errMsg);
  }

  return parsed as T;
}

export function fetchAdminSession(): Promise<AdminSessionStatus> {
  return adminRequest<AdminSessionStatus>('/api/admin/session');
}

export function adminLogin(
  username: string,
  password: string,
): Promise<{ ok: true; authenticated: true; username: string; ga4Configured: boolean }> {
  return adminRequest('/api/admin/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
}

export function adminLogout(): Promise<{ ok: true; authenticated: false }> {
  return adminRequest('/api/admin/logout', { method: 'POST' });
}

export function fetchAdminOverview(range: AdminRange): Promise<AdminOverviewPayload> {
  return adminRequest<AdminOverviewPayload>(`/api/admin/overview?range=${encodeURIComponent(range)}`);
}

export function fetchGa4Report(range: AdminRange): Promise<Ga4ReportPayload> {
  const gaRange = range === 'all' ? '90d' : range;
  return adminRequest<Ga4ReportPayload>(`/api/admin/ga4?range=${encodeURIComponent(gaRange)}`);
}

export function fetchAdminWaitlist(): Promise<{ subscribers: WaitlistSubscriber[]; total: number }> {
  return adminRequest('/api/admin/waitlist');
}

export function deleteAdminWaitlist(id: number): Promise<{ ok: true; id: number }> {
  return adminRequest(`/api/admin/waitlist/${id}`, { method: 'DELETE' });
}

export function fetchAdminFeedback(): Promise<{ entries: FeedbackEntry[]; total: number }> {
  return adminRequest('/api/admin/feedback');
}

export function deleteAdminFeedback(id: number): Promise<{ ok: true; id: number }> {
  return adminRequest(`/api/admin/feedback/${id}`, { method: 'DELETE' });
}

export function fetchAdminWishlist(): Promise<{ items: WishlistItem[]; total: number }> {
  return adminRequest('/api/admin/wishlist');
}

export function updateAdminWishlistStatus(
  id: number,
  status: WishlistStatus,
): Promise<{ item: WishlistItem }> {
  return adminRequest(`/api/admin/wishlist/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export function deleteAdminWishlist(id: number): Promise<{ ok: true; id: number }> {
  return adminRequest(`/api/admin/wishlist/${id}`, { method: 'DELETE' });
}
