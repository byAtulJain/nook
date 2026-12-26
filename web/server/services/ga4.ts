import { createSign } from 'node:crypto';
import type { AnalyticsRange } from '../db/types';

export interface Ga4ConfigInput {
  propertyId?: string;
  serviceAccountJson?: string;
  clientEmail?: string;
  privateKey?: string;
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

export interface Ga4ReportResponse {
  configured: boolean;
  propertyId?: string;
  range?: Exclude<AnalyticsRange, 'all'>;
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

interface ParsedCredentials {
  propertyId: string;
  clientEmail: string;
  privateKey: string;
}

function base64Url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function parseServiceAccountJson(raw: string): { clientEmail: string; privateKey: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const tryParse = (candidate: string): { clientEmail: string; privateKey: string } | null => {
    try {
      const obj = JSON.parse(candidate) as {
        client_email?: string;
        private_key?: string;
      };
      if (typeof obj.client_email === 'string' && typeof obj.private_key === 'string') {
        return {
          clientEmail: obj.client_email.trim(),
          privateKey: obj.private_key.replace(/\\n/g, '\n').trim(),
        };
      }
      return null;
    } catch {
      return null;
    }
  };

  const direct = tryParse(trimmed);
  if (direct) return direct;

  // Also support base64-encoded service account JSON (ideal for GitHub Secrets / .env)
  try {
    const decoded = Buffer.from(trimmed, 'base64').toString('utf8');
    return tryParse(decoded);
  } catch {
    return null;
  }
}

function resolveCredentials(input: Ga4ConfigInput = {}): ParsedCredentials | null {
  const rawPropId = (input.propertyId ?? process.env.GA4_PROPERTY_ID ?? '').trim();
  const propertyId = rawPropId.replace(/^properties\//i, '');
  if (!/^\d+$/.test(propertyId)) {
    return null;
  }

  const rawJson = input.serviceAccountJson ?? process.env.GA4_SERVICE_ACCOUNT_JSON ?? '';
  if (rawJson.trim()) {
    const parsed = parseServiceAccountJson(rawJson);
    if (parsed && parsed.clientEmail && parsed.privateKey.includes('PRIVATE KEY')) {
      return {
        propertyId,
        clientEmail: parsed.clientEmail,
        privateKey: parsed.privateKey,
      };
    }
  }

  const clientEmail = (input.clientEmail ?? process.env.GA4_CLIENT_EMAIL ?? '').trim();
  const privateKey = (input.privateKey ?? process.env.GA4_PRIVATE_KEY ?? '')
    .replace(/\\n/g, '\n')
    .trim();
  if (clientEmail && privateKey.includes('PRIVATE KEY')) {
    return { propertyId, clientEmail, privateKey };
  }

  return null;
}

function formatGaDate(yyyymmdd: string): string {
  if (/^\d{8}$/.test(yyyymmdd)) {
    return `${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}`;
  }
  return yyyymmdd;
}

interface GaRunReportRaw {
  rows?: Array<{
    dimensionValues?: Array<{ value?: string }>;
    metricValues?: Array<{ value?: string }>;
  }>;
}

export class Ga4DataService {
  private readonly credentials: ParsedCredentials | null;
  private cachedToken: { token: string; expiresAtMs: number } | null = null;
  private readonly reportCache = new Map<
    string,
    { expiresAtMs: number; payload: Ga4ReportResponse }
  >();

  constructor(config: Ga4ConfigInput = {}) {
    this.credentials = resolveCredentials(config);
  }

  isConfigured(): boolean {
    return this.credentials !== null;
  }

  private async getAccessToken(): Promise<string> {
    if (!this.credentials) {
      throw new Error('GA4 Data API is not configured.');
    }

    const nowMs = Date.now();
    if (this.cachedToken && this.cachedToken.expiresAtMs > nowMs + 60_000) {
      return this.cachedToken.token;
    }

    const nowSec = Math.floor(nowMs / 1000);
    const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claimSet = base64Url(
      JSON.stringify({
        iss: this.credentials.clientEmail,
        scope: 'https://www.googleapis.com/auth/analytics.readonly',
        aud: 'https://oauth2.googleapis.com/token',
        iat: nowSec,
        exp: nowSec + 3600,
      }),
    );

    const unsigned = `${header}.${claimSet}`;
    const signer = createSign('RSA-SHA256');
    signer.update(unsigned);
    signer.end();
    const signature = base64Url(signer.sign(this.credentials.privateKey));
    const assertion = `${unsigned}.${signature}`;

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
    });

    if (!tokenRes.ok) {
      const text = await tokenRes.text();
      throw new Error(`Google OAuth token exchange failed (${tokenRes.status}): ${text.slice(0, 220)}`);
    }

    const json = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
    if (!json.access_token) {
      throw new Error('Google OAuth response did not include access_token.');
    }

    const ttlMs = Math.max(300, Number(json.expires_in ?? 3600) - 300) * 1000;
    this.cachedToken = {
      token: json.access_token,
      expiresAtMs: nowMs + ttlMs,
    };
    return json.access_token;
  }

  private async runReport(
    accessToken: string,
    endpoint: 'runReport' | 'runRealtimeReport',
    body: Record<string, unknown>,
  ): Promise<GaRunReportRaw> {
    if (!this.credentials) {
      throw new Error('GA4 Data API is not configured.');
    }

    const url = `https://analyticsdata.googleapis.com/v1beta/properties/${this.credentials.propertyId}:${endpoint}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`GA4 ${endpoint} failed (${res.status}): ${errText.slice(0, 220)}`);
    }

    return (await res.json()) as GaRunReportRaw;
  }

  async getReport(rangeInput: AnalyticsRange = '30d'): Promise<Ga4ReportResponse> {
    if (!this.credentials) {
      return { configured: false };
    }

    const range: Exclude<AnalyticsRange, 'all'> =
      rangeInput === '7d' || rangeInput === '90d' ? rangeInput : '30d';

    const cached = this.reportCache.get(range);
    if (cached && cached.expiresAtMs > Date.now()) {
      return cached.payload;
    }

    const startDate = range === '7d' ? '7daysAgo' : range === '90d' ? '90daysAgo' : '30daysAgo';
    const dateRanges = [{ startDate, endDate: 'today' }];

    try {
      const token = await this.getAccessToken();
      const [realtimeRaw, summaryRaw, dailyRaw, eventsRaw, countriesRaw, sourcesRaw] =
        await Promise.all([
          this.runReport(token, 'runRealtimeReport', {
            metrics: [{ name: 'activeUsers' }],
          }).catch(() => ({ rows: [] }) as GaRunReportRaw),
          this.runReport(token, 'runReport', {
            dateRanges,
            metrics: [
              { name: 'activeUsers' },
              { name: 'screenPageViews' },
              { name: 'sessions' },
              { name: 'eventCount' },
              { name: 'engagementRate' },
              { name: 'averageSessionDuration' },
            ],
          }),
          this.runReport(token, 'runReport', {
            dateRanges,
            dimensions: [{ name: 'date' }],
            metrics: [
              { name: 'activeUsers' },
              { name: 'screenPageViews' },
              { name: 'sessions' },
            ],
            orderBys: [{ dimension: { dimensionName: 'date' } }],
          }),
          this.runReport(token, 'runReport', {
            dateRanges,
            dimensions: [{ name: 'eventName' }],
            metrics: [{ name: 'eventCount' }],
            orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }],
            limit: 12,
          }),
          this.runReport(token, 'runReport', {
            dateRanges,
            dimensions: [{ name: 'country' }],
            metrics: [{ name: 'activeUsers' }],
            orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }],
            limit: 10,
          }),
          this.runReport(token, 'runReport', {
            dateRanges,
            dimensions: [{ name: 'sessionSource' }],
            metrics: [{ name: 'sessions' }],
            orderBys: [{ metric: { metricName: 'sessions' }, desc: true }],
            limit: 10,
          }),
        ]);

      const num = (val: string | undefined): number => {
        const parsed = Number(val ?? 0);
        return Number.isFinite(parsed) ? parsed : 0;
      };

      const realtimeActiveUsers = Math.round(
        num(realtimeRaw.rows?.[0]?.metricValues?.[0]?.value),
      );
      const sumVals = summaryRaw.rows?.[0]?.metricValues ?? [];
      const summary = {
        activeUsers: Math.round(num(sumVals[0]?.value)),
        pageViews: Math.round(num(sumVals[1]?.value)),
        sessions: Math.round(num(sumVals[2]?.value)),
        eventCount: Math.round(num(sumVals[3]?.value)),
        engagementRate: Math.round(num(sumVals[4]?.value) * 1000) / 10,
        avgSessionDurationSec: Math.round(num(sumVals[5]?.value)),
      };

      const dailySeries: Ga4DailyRow[] = (dailyRaw.rows ?? []).map((row) => ({
        date: formatGaDate(row.dimensionValues?.[0]?.value ?? ''),
        activeUsers: Math.round(num(row.metricValues?.[0]?.value)),
        pageViews: Math.round(num(row.metricValues?.[1]?.value)),
        sessions: Math.round(num(row.metricValues?.[2]?.value)),
      }));

      const mapRows = (raw: GaRunReportRaw): Ga4MetricRow[] =>
        (raw.rows ?? []).map((row) => ({
          label: row.dimensionValues?.[0]?.value || '(not set)',
          value: Math.round(num(row.metricValues?.[0]?.value)),
        }));

      const payload: Ga4ReportResponse = {
        configured: true,
        propertyId: this.credentials.propertyId,
        range,
        fetchedAt: new Date().toISOString(),
        realtimeActiveUsers,
        summary,
        dailySeries,
        topEvents: mapRows(eventsRaw),
        topCountries: mapRows(countriesRaw),
        topSources: mapRows(sourcesRaw),
      };

      this.reportCache.set(range, {
        expiresAtMs: Date.now() + 60_000,
        payload,
      });

      return payload;
    } catch (err) {
      return {
        configured: true,
        propertyId: this.credentials.propertyId,
        range,
        fetchedAt: new Date().toISOString(),
        error: err instanceof Error ? err.message : 'Unable to query Google Analytics Data API.',
      };
    }
  }
}
