import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Pool } from 'pg';
import type {
  AdminAnalyticsOverview,
  AnalyticsBreakdownRow,
  AnalyticsDailyPoint,
  AnalyticsRange,
  AnalyticsRecentEvent,
  CreateFeedbackInput,
  CreateWishlistInput,
  FeedbackEntry,
  RecordAnalyticsEventInput,
  Repository,
  ToggleUpvoteResult,
  WaitlistResult,
  WaitlistSubscriber,
  WishlistCategory,
  WishlistItem,
  WishlistStatus,
} from './types';

const SECTION_FUNNEL_ORDER = [
  'top',
  'modes',
  'highlights',
  'shortcuts',
  'faq',
  'footer',
] as const;

function rangeStartDate(range: AnalyticsRange, nowMs = Date.now()): Date | null {
  if (range === 'all') return null;
  const days = range === '7d' ? 7 : range === '30d' ? 30 : 90;
  return new Date(nowMs - days * 24 * 60 * 60 * 1000);
}

function buildEmptyDailySeries(range: AnalyticsRange, nowMs = Date.now()): Map<string, AnalyticsDailyPoint> {
  const days = range === '7d' ? 7 : range === '30d' ? 30 : range === '90d' ? 90 : 30;
  const map = new Map<string, AnalyticsDailyPoint>();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(nowMs - i * 24 * 60 * 60 * 1000);
    const key = d.toISOString().slice(0, 10);
    map.set(key, {
      date: key,
      pageViews: 0,
      uniqueVisitors: 0,
      downloadClicks: 0,
    });
  }
  return map;
}

function toIsoDate(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function sanitizeMetaRecord(raw: unknown): Record<string, string | number | boolean> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      out[k] = v;
    }
  }
  return out;
}

interface SeedDefinition {
  slug: string;
  title: string;
  description: string;
  category: WishlistCategory;
  status: WishlistStatus;
  authorName: string;
  createdAt: string;
  initialVotes: number;
}

const SEED_ITEMS: readonly SeedDefinition[] = [
  {
    slug: 'active-monitor-follow',
    title: 'Active-monitor Notch follow mode',
    description:
      'Automatically glide the top-edge pill to whichever display currently holds your cursor or focused window, with a one-click lock-to-primary option.',
    category: 'notch-ui',
    status: 'in-progress',
    authorName: 'Atul Jain',
    createdAt: '2026-03-01T10:00:00.000Z',
    initialVotes: 47,
  },
  {
    slug: 'clipboard-winrt-ocr',
    title: 'On-device OCR for copied screenshots',
    description:
      'Use native Windows WinRT OCR locally to extract selectable text directly out of image items stored in Mode 1 Clipboard Vault—zero cloud calls.',
    category: 'clipboard',
    status: 'planned',
    authorName: 'Maya R.',
    createdAt: '2026-03-04T14:20:00.000Z',
    initialVotes: 39,
  },
  {
    slug: 'capture-scroll-annotate',
    title: 'Scrolling capture & matte callout arrows',
    description:
      'Stitch long scrollable windows into a single clean capture and drop subtle terracotta highlight frames or arrows before saving to Pictures/Nook Captures.',
    category: 'capture',
    status: 'exploring',
    authorName: 'Devon K.',
    createdAt: '2026-03-07T09:15:00.000Z',
    initialVotes: 31,
  },
  {
    slug: 'focus-custom-cadence',
    title: 'Custom Pomodoro cadences & gentle chime',
    description:
      'Support 50/10 deep-work intervals, optional low-key acoustic bell cues, and automatic media pause/resume transitions when a focus block finishes.',
    category: 'focus-media',
    status: 'planned',
    authorName: 'Soren V.',
    createdAt: '2026-03-10T18:45:00.000Z',
    initialVotes: 28,
  },
  {
    slug: 'tasks-local-markdown-sync',
    title: 'Local Markdown & Obsidian daily note sync',
    description:
      'Mirror Mode 4 quick checklist items bidirectionally with any local .md file on disk—keeping your tasks 100% offline and owned by you.',
    category: 'tasks',
    status: 'exploring',
    authorName: 'Priya N.',
    createdAt: '2026-03-12T11:30:00.000Z',
    initialVotes: 24,
  },
  {
    slug: 'notch-fullscreen-auto-hide',
    title: 'Smart auto-hide for fullscreen games & decks',
    description:
      'Detect exclusive fullscreen games, video players, and presentation windows automatically so the Notch tucks cleanly out of sight until you exit.',
    category: 'notch-ui',
    status: 'planned',
    authorName: 'Lucas M.',
    createdAt: '2026-03-15T16:10:00.000Z',
    initialVotes: 19,
  },
];

interface WishlistRow {
  id: number;
  title: string;
  description: string;
  category: WishlistCategory;
  status: WishlistStatus;
  authorName: string;
  votes: number;
  voted: boolean;
  createdAt: Date | string;
}

function mapWishlistRow(row: WishlistRow): WishlistItem {
  return {
    id: Number(row.id),
    title: row.title,
    description: row.description,
    category: row.category,
    status: row.status,
    authorName: row.authorName,
    votes: Number(row.votes),
    voted: Boolean(row.voted),
    createdAt:
      row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
  };
}

function resolveSqlPath(filename: 'schema.sql' | 'seed.sql'): string {
  const candidates = [
    resolve(__dirname, 'db', filename),
    resolve(__dirname, filename),
    resolve(process.cwd(), 'dist/server/db', filename),
    resolve(process.cwd(), 'server/db', filename),
  ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(`Unable to locate SQL file "${filename}". Checked: ${candidates.join(', ')}`);
}

export interface NormalizedDatabaseUrl {
  connectionString: string;
  databaseName: string;
  adminConnectionString: string;
}

const VALID_DB_IDENTIFIER = /^[a-zA-Z0-9_]+$/;

export function normalizeDatabaseUrl(
  rawUrl: string,
  defaultDb = 'nook_web',
): NormalizedDatabaseUrl {
  const parsed = new URL(rawUrl.trim());
  const rawPath = parsed.pathname.replace(/^\/+/, '').replace(/\/+$/, '');
  const databaseName = rawPath ? decodeURIComponent(rawPath) : defaultDb;

  parsed.pathname = `/${encodeURIComponent(databaseName)}`;
  const connectionString = parsed.toString();

  const adminUrl = new URL(connectionString);
  adminUrl.pathname = '/postgres';
  const adminConnectionString = adminUrl.toString();

  return {
    connectionString,
    databaseName,
    adminConnectionString,
  };
}

export class PostgresRepository implements Repository {
  public readonly storage = 'postgres' as const;
  private readonly pool: Pool;
  private readonly databaseName: string;
  private readonly adminConnectionString: string;

  constructor(databaseUrl: string) {
    const normalized = normalizeDatabaseUrl(databaseUrl);
    this.databaseName = normalized.databaseName;
    this.adminConnectionString = normalized.adminConnectionString;
    this.pool = new Pool({
      connectionString: normalized.connectionString,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
  }

  private async ensureDatabaseExists(): Promise<void> {
    if (!VALID_DB_IDENTIFIER.test(this.databaseName)) {
      throw new Error(
        `Refusing to auto-create PostgreSQL database "${this.databaseName}": identifier must match /^[a-zA-Z0-9_]+$/.`,
      );
    }

    const adminPool = new Pool({
      connectionString: this.adminConnectionString,
      max: 1,
      idleTimeoutMillis: 5_000,
      connectionTimeoutMillis: 10_000,
    });

    try {
      await adminPool.query(`CREATE DATABASE "${this.databaseName}"`);
      console.log(`[db] Created PostgreSQL database "${this.databaseName}".`);
    } catch (err) {
      const pgErr = err as { code?: string };
      if (pgErr?.code !== '42P04') {
        throw err;
      }
    } finally {
      await adminPool.end();
    }
  }

  async init(): Promise<void> {
    const schemaSql = readFileSync(resolveSqlPath('schema.sql'), 'utf8');
    const seedSql = readFileSync(resolveSqlPath('seed.sql'), 'utf8');

    let client;
    try {
      client = await this.pool.connect();
    } catch (err) {
      const pgErr = err as { code?: string };
      if (pgErr?.code !== '3D000') {
        throw err;
      }
      await this.ensureDatabaseExists();
      client = await this.pool.connect();
    }

    try {
      await client.query(schemaSql);
      await client.query(seedSql);
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async ping(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  async listWishlist(options: {
    category?: WishlistCategory | 'all';
    voterHash: string;
  }): Promise<WishlistItem[]> {
    const filterByCategory = options.category && options.category !== 'all';

    if (filterByCategory) {
      const result = await this.pool.query<WishlistRow>(
        `
        SELECT
          wi.id,
          wi.title,
          wi.description,
          wi.category,
          wi.status,
          wi.author_name AS "authorName",
          wi.created_at AS "createdAt",
          COUNT(wv.voter_hash)::int AS votes,
          COALESCE(BOOL_OR(wv.voter_hash = $1), false) AS voted
        FROM wishlist_items wi
        LEFT JOIN wishlist_votes wv ON wv.item_id = wi.id
        WHERE wi.category = $2
        GROUP BY wi.id
        ORDER BY votes DESC, wi.created_at DESC, wi.id DESC
        `,
        [options.voterHash, options.category],
      );
      return result.rows.map(mapWishlistRow);
    }

    const result = await this.pool.query<WishlistRow>(
      `
      SELECT
        wi.id,
        wi.title,
        wi.description,
        wi.category,
        wi.status,
        wi.author_name AS "authorName",
        wi.created_at AS "createdAt",
        COUNT(wv.voter_hash)::int AS votes,
        COALESCE(BOOL_OR(wv.voter_hash = $1), false) AS voted
      FROM wishlist_items wi
      LEFT JOIN wishlist_votes wv ON wv.item_id = wi.id
      GROUP BY wi.id
      ORDER BY votes DESC, wi.created_at DESC, wi.id DESC
      `,
      [options.voterHash],
    );
    return result.rows.map(mapWishlistRow);
  }

  async createWishlistItem(input: CreateWishlistInput): Promise<WishlistItem> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const inserted = await client.query<{
        id: number;
        title: string;
        description: string;
        category: WishlistCategory;
        status: WishlistStatus;
        authorName: string;
        createdAt: Date;
      }>(
        `
        INSERT INTO wishlist_items (title, description, category, status, author_name)
        VALUES ($1, $2, $3, 'exploring', $4)
        RETURNING
          id,
          title,
          description,
          category,
          status,
          author_name AS "authorName",
          created_at AS "createdAt"
        `,
        [input.title, input.description, input.category, input.authorName],
      );

      const row = inserted.rows[0];

      await client.query(
        `
        INSERT INTO wishlist_votes (item_id, voter_hash)
        VALUES ($1, $2)
        ON CONFLICT (item_id, voter_hash) DO NOTHING
        `,
        [row.id, input.voterHash],
      );

      await client.query('COMMIT');

      return {
        id: Number(row.id),
        title: row.title,
        description: row.description,
        category: row.category,
        status: row.status,
        authorName: row.authorName,
        votes: 1,
        voted: true,
        createdAt: row.createdAt.toISOString(),
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async toggleUpvote(itemId: number, voterHash: string): Promise<ToggleUpvoteResult | null> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const exists = await client.query<{ id: number }>(
        'SELECT id FROM wishlist_items WHERE id = $1',
        [itemId],
      );
      if (exists.rowCount === 0) {
        await client.query('ROLLBACK');
        return null;
      }

      const deleted = await client.query(
        'DELETE FROM wishlist_votes WHERE item_id = $1 AND voter_hash = $2',
        [itemId, voterHash],
      );

      let toggled: 'added' | 'removed';
      if ((deleted.rowCount ?? 0) > 0) {
        toggled = 'removed';
      } else {
        await client.query(
          `
          INSERT INTO wishlist_votes (item_id, voter_hash)
          VALUES ($1, $2)
          ON CONFLICT (item_id, voter_hash) DO NOTHING
          `,
          [itemId, voterHash],
        );
        toggled = 'added';
      }

      const updated = await client.query<WishlistRow>(
        `
        SELECT
          wi.id,
          wi.title,
          wi.description,
          wi.category,
          wi.status,
          wi.author_name AS "authorName",
          wi.created_at AS "createdAt",
          COUNT(wv.voter_hash)::int AS votes,
          COALESCE(BOOL_OR(wv.voter_hash = $1), false) AS voted
        FROM wishlist_items wi
        LEFT JOIN wishlist_votes wv ON wv.item_id = wi.id
        WHERE wi.id = $2
        GROUP BY wi.id
        `,
        [voterHash, itemId],
      );

      await client.query('COMMIT');

      if (updated.rowCount === 0) {
        return null;
      }

      return {
        item: mapWishlistRow(updated.rows[0]),
        toggled,
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async addWaitlistSubscriber(email: string): Promise<WaitlistResult> {
    const normalized = email.trim().toLowerCase();
    const result = await this.pool.query<{ id: number }>(
      `
      INSERT INTO waitlist_subscribers (email)
      VALUES ($1)
      ON CONFLICT (email) DO NOTHING
      RETURNING id
      `,
      [normalized],
    );
    return { alreadySubscribed: result.rowCount === 0 };
  }

  async listWaitlistSubscribers(): Promise<WaitlistSubscriber[]> {
    const result = await this.pool.query<{
      id: number;
      email: string;
      createdAt: Date | string;
    }>(
      `
      SELECT id, email, created_at AS "createdAt"
      FROM waitlist_subscribers
      ORDER BY created_at DESC, id DESC
      LIMIT 1000
      `,
    );
    return result.rows.map((row) => ({
      id: Number(row.id),
      email: row.email,
      createdAt: toIsoDate(row.createdAt),
    }));
  }

  async deleteWaitlistSubscriber(id: number): Promise<boolean> {
    const res = await this.pool.query('DELETE FROM waitlist_subscribers WHERE id = $1', [id]);
    return (res.rowCount ?? 0) > 0;
  }

  async createFeedback(input: CreateFeedbackInput): Promise<{ id: number }> {
    const result = await this.pool.query<{ id: number }>(
      `
      INSERT INTO feedback_entries (name, email, topic, message)
      VALUES ($1, $2, $3, $4)
      RETURNING id
      `,
      [input.name, input.email, input.topic, input.message],
    );
    return { id: Number(result.rows[0].id) };
  }

  async listFeedbackEntries(): Promise<FeedbackEntry[]> {
    const result = await this.pool.query<{
      id: number;
      name: string | null;
      email: string | null;
      topic: FeedbackEntry['topic'];
      message: string;
      createdAt: Date | string;
    }>(
      `
      SELECT id, name, email, topic, message, created_at AS "createdAt"
      FROM feedback_entries
      ORDER BY created_at DESC, id DESC
      LIMIT 500
      `,
    );
    return result.rows.map((row) => ({
      id: Number(row.id),
      name: row.name,
      email: row.email,
      topic: row.topic,
      message: row.message,
      createdAt: toIsoDate(row.createdAt),
    }));
  }

  async deleteFeedbackEntry(id: number): Promise<boolean> {
    const res = await this.pool.query('DELETE FROM feedback_entries WHERE id = $1', [id]);
    return (res.rowCount ?? 0) > 0;
  }

  async updateWishlistStatus(itemId: number, status: WishlistStatus): Promise<WishlistItem | null> {
    const result = await this.pool.query<WishlistRow>(
      `
      WITH updated AS (
        UPDATE wishlist_items
        SET status = $2
        WHERE id = $1
        RETURNING id, title, description, category, status, author_name, created_at
      )
      SELECT
        u.id,
        u.title,
        u.description,
        u.category,
        u.status,
        u.author_name AS "authorName",
        u.created_at AS "createdAt",
        COUNT(wv.voter_hash)::int AS votes,
        false AS voted
      FROM updated u
      LEFT JOIN wishlist_votes wv ON wv.item_id = u.id
      GROUP BY u.id, u.title, u.description, u.category, u.status, u.author_name, u.created_at
      `,
      [itemId, status],
    );
    if (result.rowCount === 0) return null;
    return mapWishlistRow(result.rows[0]);
  }

  async deleteWishlistItem(itemId: number): Promise<boolean> {
    const res = await this.pool.query('DELETE FROM wishlist_items WHERE id = $1', [itemId]);
    return (res.rowCount ?? 0) > 0;
  }

  async recordAnalyticsEvent(input: RecordAnalyticsEventInput): Promise<void> {
    await this.pool.query(
      `
      INSERT INTO analytics_events (
        event_name,
        visitor_hash,
        path,
        referrer_host,
        device_type,
        os_name,
        browser_name,
        country_code,
        meta
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
      `,
      [
        input.eventName,
        input.visitorHash,
        input.path,
        input.referrerHost,
        input.deviceType,
        input.osName,
        input.browserName,
        input.countryCode,
        JSON.stringify(input.meta ?? {}),
      ],
    );
  }

  async getAnalyticsOverview(range: AnalyticsRange): Promise<AdminAnalyticsOverview> {
    const start = rangeStartDate(range);
    const whereClause = start ? 'WHERE created_at >= $1' : '';
    const params = start ? [start] : [];

    const [
      summaryRes,
      last24hRes,
      countsRes,
      dailyRes,
      downloadsRes,
      eventsRes,
      funnelRes,
      referrersRes,
      devicesRes,
      osRes,
      browsersRes,
      recentRes,
    ] = await Promise.all([
      this.pool.query<{
        pageViews: number;
        uniqueVisitors: number;
        downloadClicks: number;
        totalEvents: number;
      }>(
        `
        SELECT
          COUNT(*) FILTER (WHERE event_name = 'page_view')::int AS "pageViews",
          COUNT(DISTINCT visitor_hash)::int AS "uniqueVisitors",
          COUNT(*) FILTER (WHERE event_name = 'download_click')::int AS "downloadClicks",
          COUNT(*)::int AS "totalEvents"
        FROM analytics_events
        ${whereClause}
        `,
        params,
      ),
      this.pool.query<{ viewsLast24h: number }>(
        `
        SELECT COUNT(*)::int AS "viewsLast24h"
        FROM analytics_events
        WHERE event_name = 'page_view'
          AND created_at >= NOW() - INTERVAL '24 hours'
        `,
      ),
      this.pool.query<{
        waitlistCount: number;
        feedbackCount: number;
        wishlistCount: number;
      }>(
        `
        SELECT
          (SELECT COUNT(*)::int FROM waitlist_subscribers) AS "waitlistCount",
          (SELECT COUNT(*)::int FROM feedback_entries) AS "feedbackCount",
          (SELECT COUNT(*)::int FROM wishlist_items) AS "wishlistCount"
        `,
      ),
      this.pool.query<{
        date: string;
        pageViews: number;
        uniqueVisitors: number;
        downloadClicks: number;
      }>(
        `
        SELECT
          TO_CHAR(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS date,
          COUNT(*) FILTER (WHERE event_name = 'page_view')::int AS "pageViews",
          COUNT(DISTINCT visitor_hash)::int AS "uniqueVisitors",
          COUNT(*) FILTER (WHERE event_name = 'download_click')::int AS "downloadClicks"
        FROM analytics_events
        ${whereClause}
        GROUP BY 1
        ORDER BY 1 ASC
        `,
        params,
      ),
      this.pool.query<{ label: string; count: number }>(
        `
        SELECT
          COALESCE(NULLIF(meta->>'location', ''), 'unknown') AS label,
          COUNT(*)::int AS count
        FROM analytics_events
        ${whereClause ? `${whereClause} AND` : 'WHERE'} event_name = 'download_click'
        GROUP BY 1
        ORDER BY count DESC, label ASC
        LIMIT 12
        `,
        params,
      ),
      this.pool.query<{ label: string; count: number }>(
        `
        SELECT event_name AS label, COUNT(*)::int AS count
        FROM analytics_events
        ${whereClause}
        GROUP BY event_name
        ORDER BY count DESC, label ASC
        LIMIT 12
        `,
        params,
      ),
      this.pool.query<{ label: string; count: number }>(
        `
        SELECT
          COALESCE(NULLIF(meta->>'section', ''), 'unknown') AS label,
          COUNT(DISTINCT visitor_hash)::int AS count
        FROM analytics_events
        ${whereClause ? `${whereClause} AND` : 'WHERE'} event_name = 'section_view'
        GROUP BY 1
        `,
        params,
      ),
      this.pool.query<{ label: string; count: number }>(
        `
        SELECT
          COALESCE(NULLIF(referrer_host, ''), 'Direct / None') AS label,
          COUNT(*)::int AS count
        FROM analytics_events
        ${whereClause ? `${whereClause} AND` : 'WHERE'} event_name = 'page_view'
        GROUP BY 1
        ORDER BY count DESC, label ASC
        LIMIT 10
        `,
        params,
      ),
      this.pool.query<{ label: string; count: number }>(
        `
        SELECT device_type AS label, COUNT(DISTINCT visitor_hash)::int AS count
        FROM analytics_events
        ${whereClause}
        GROUP BY device_type
        ORDER BY count DESC, label ASC
        `,
        params,
      ),
      this.pool.query<{ label: string; count: number }>(
        `
        SELECT os_name AS label, COUNT(DISTINCT visitor_hash)::int AS count
        FROM analytics_events
        ${whereClause}
        GROUP BY os_name
        ORDER BY count DESC, label ASC
        LIMIT 8
        `,
        params,
      ),
      this.pool.query<{ label: string; count: number }>(
        `
        SELECT browser_name AS label, COUNT(DISTINCT visitor_hash)::int AS count
        FROM analytics_events
        ${whereClause}
        GROUP BY browser_name
        ORDER BY count DESC, label ASC
        LIMIT 8
        `,
        params,
      ),
      this.pool.query<{
        id: number;
        eventName: string;
        path: string;
        referrerHost: string | null;
        deviceType: AnalyticsRecentEvent['deviceType'];
        osName: string;
        browserName: string;
        countryCode: string | null;
        meta: unknown;
        createdAt: Date | string;
      }>(
        `
        SELECT
          id,
          event_name AS "eventName",
          path,
          referrer_host AS "referrerHost",
          device_type AS "deviceType",
          os_name AS "osName",
          browser_name AS "browserName",
          country_code AS "countryCode",
          meta,
          created_at AS "createdAt"
        FROM analytics_events
        ORDER BY created_at DESC, id DESC
        LIMIT 30
        `,
      ),
    ]);

    const s = summaryRes.rows[0] ?? {
      pageViews: 0,
      uniqueVisitors: 0,
      downloadClicks: 0,
      totalEvents: 0,
    };
    const c = countsRes.rows[0] ?? {
      waitlistCount: 0,
      feedbackCount: 0,
      wishlistCount: 0,
    };
    const viewsLast24h = Number(last24hRes.rows[0]?.viewsLast24h ?? 0);

    const seriesMap = buildEmptyDailySeries(range);
    for (const row of dailyRes.rows) {
      seriesMap.set(row.date, {
        date: row.date,
        pageViews: Number(row.pageViews),
        uniqueVisitors: Number(row.uniqueVisitors),
        downloadClicks: Number(row.downloadClicks),
      });
    }
    const dailySeries = Array.from(seriesMap.values()).sort((a, b) =>
      a.date.localeCompare(b.date),
    );

    const funnelLookup = new Map(funnelRes.rows.map((r) => [r.label, Number(r.count)]));
    const sectionFunnel: AnalyticsBreakdownRow[] = SECTION_FUNNEL_ORDER.map((section) => ({
      label: section,
      count: funnelLookup.get(section) ?? 0,
    }));

    const pageViews = Number(s.pageViews);
    const downloadClicks = Number(s.downloadClicks);
    const conversionRate =
      pageViews > 0 ? Math.round((downloadClicks / pageViews) * 1000) / 10 : 0;

    return {
      range,
      generatedAt: new Date().toISOString(),
      storage: this.storage,
      summary: {
        pageViews,
        uniqueVisitors: Number(s.uniqueVisitors),
        downloadClicks,
        conversionRate,
        totalEvents: Number(s.totalEvents),
        waitlistCount: Number(c.waitlistCount),
        feedbackCount: Number(c.feedbackCount),
        wishlistCount: Number(c.wishlistCount),
        viewsLast24h,
      },
      dailySeries,
      downloadByLocation: downloadsRes.rows.map((r) => ({
        label: r.label,
        count: Number(r.count),
      })),
      topEvents: eventsRes.rows.map((r) => ({ label: r.label, count: Number(r.count) })),
      sectionFunnel,
      topReferrers: referrersRes.rows.map((r) => ({ label: r.label, count: Number(r.count) })),
      devices: devicesRes.rows.map((r) => ({ label: r.label, count: Number(r.count) })),
      operatingSystems: osRes.rows.map((r) => ({ label: r.label, count: Number(r.count) })),
      browsers: browsersRes.rows.map((r) => ({ label: r.label, count: Number(r.count) })),
      recentEvents: recentRes.rows.map((row) => ({
        id: Number(row.id),
        eventName: row.eventName,
        path: row.path,
        referrerHost: row.referrerHost,
        deviceType: row.deviceType,
        osName: row.osName,
        browserName: row.browserName,
        countryCode: row.countryCode,
        meta: sanitizeMetaRecord(row.meta),
        createdAt: toIsoDate(row.createdAt),
      })),
    };
  }
}

interface StoredWishlistRecord {
  id: number;
  slug: string | null;
  title: string;
  description: string;
  category: WishlistCategory;
  status: WishlistStatus;
  authorName: string;
  createdAt: string;
  voters: Set<string>;
}

interface StoredFeedbackRecord extends CreateFeedbackInput {
  id: number;
  createdAt: string;
}

interface StoredWaitlistRecord {
  id: number;
  email: string;
  createdAt: string;
}

interface StoredAnalyticsRecord extends RecordAnalyticsEventInput {
  id: number;
  createdAt: string;
}

export class MemoryRepository implements Repository {
  public readonly storage = 'memory' as const;
  private nextWishlistId = 1;
  private nextFeedbackId = 1;
  private nextWaitlistId = 1;
  private nextAnalyticsId = 1;
  private readonly items: StoredWishlistRecord[] = [];
  private readonly subscribers: StoredWaitlistRecord[] = [];
  private readonly feedback: StoredFeedbackRecord[] = [];
  private readonly analyticsEvents: StoredAnalyticsRecord[] = [];
  private initialized = false;

  constructor() {
    this.seed();
  }

  private seed(): void {
    if (this.initialized) return;
    this.initialized = true;

    for (const def of SEED_ITEMS) {
      const voters = new Set<string>();
      for (let i = 1; i <= def.initialVotes; i++) {
        voters.add(`seed:${def.slug}:${String(i).padStart(3, '0')}`);
      }
      this.items.push({
        id: this.nextWishlistId++,
        slug: def.slug,
        title: def.title,
        description: def.description,
        category: def.category,
        status: def.status,
        authorName: def.authorName,
        createdAt: def.createdAt,
        voters,
      });
    }
  }

  async init(): Promise<void> {
    this.seed();
  }

  async close(): Promise<void> {
    // Nothing to release for in-memory storage.
  }

  async ping(): Promise<boolean> {
    return true;
  }

  private toItem(record: StoredWishlistRecord, voterHash: string): WishlistItem {
    return {
      id: record.id,
      title: record.title,
      description: record.description,
      category: record.category,
      status: record.status,
      authorName: record.authorName,
      votes: record.voters.size,
      voted: record.voters.has(voterHash),
      createdAt: record.createdAt,
    };
  }

  async listWishlist(options: {
    category?: WishlistCategory | 'all';
    voterHash: string;
  }): Promise<WishlistItem[]> {
    const filtered =
      options.category && options.category !== 'all'
        ? this.items.filter((item) => item.category === options.category)
        : this.items;

    return filtered
      .map((record) => this.toItem(record, options.voterHash))
      .sort((a, b) => {
        if (b.votes !== a.votes) return b.votes - a.votes;
        const timeDiff = Date.parse(b.createdAt) - Date.parse(a.createdAt);
        if (timeDiff !== 0) return timeDiff;
        return b.id - a.id;
      });
  }

  async createWishlistItem(input: CreateWishlistInput): Promise<WishlistItem> {
    const record: StoredWishlistRecord = {
      id: this.nextWishlistId++,
      slug: null,
      title: input.title,
      description: input.description,
      category: input.category,
      status: 'exploring',
      authorName: input.authorName,
      createdAt: new Date().toISOString(),
      voters: new Set<string>([input.voterHash]),
    };
    this.items.push(record);
    return this.toItem(record, input.voterHash);
  }

  async toggleUpvote(itemId: number, voterHash: string): Promise<ToggleUpvoteResult | null> {
    const record = this.items.find((entry) => entry.id === itemId);
    if (!record) return null;

    let toggled: 'added' | 'removed';
    if (record.voters.has(voterHash)) {
      record.voters.delete(voterHash);
      toggled = 'removed';
    } else {
      record.voters.add(voterHash);
      toggled = 'added';
    }

    return {
      item: this.toItem(record, voterHash),
      toggled,
    };
  }

  async updateWishlistStatus(itemId: number, status: WishlistStatus): Promise<WishlistItem | null> {
    const record = this.items.find((entry) => entry.id === itemId);
    if (!record) return null;
    record.status = status;
    return this.toItem(record, '');
  }

  async deleteWishlistItem(itemId: number): Promise<boolean> {
    const idx = this.items.findIndex((entry) => entry.id === itemId);
    if (idx < 0) return false;
    this.items.splice(idx, 1);
    return true;
  }

  async addWaitlistSubscriber(email: string): Promise<WaitlistResult> {
    const normalized = email.trim().toLowerCase();
    if (this.subscribers.some((s) => s.email === normalized)) {
      return { alreadySubscribed: true };
    }
    this.subscribers.push({
      id: this.nextWaitlistId++,
      email: normalized,
      createdAt: new Date().toISOString(),
    });
    return { alreadySubscribed: false };
  }

  async listWaitlistSubscribers(): Promise<WaitlistSubscriber[]> {
    return [...this.subscribers].sort((a, b) => b.id - a.id);
  }

  async deleteWaitlistSubscriber(id: number): Promise<boolean> {
    const idx = this.subscribers.findIndex((entry) => entry.id === id);
    if (idx < 0) return false;
    this.subscribers.splice(idx, 1);
    return true;
  }

  async createFeedback(input: CreateFeedbackInput): Promise<{ id: number }> {
    const id = this.nextFeedbackId++;
    this.feedback.push({
      id,
      ...input,
      createdAt: new Date().toISOString(),
    });
    return { id };
  }

  async listFeedbackEntries(): Promise<FeedbackEntry[]> {
    return [...this.feedback].sort((a, b) => b.id - a.id);
  }

  async deleteFeedbackEntry(id: number): Promise<boolean> {
    const idx = this.feedback.findIndex((entry) => entry.id === id);
    if (idx < 0) return false;
    this.feedback.splice(idx, 1);
    return true;
  }

  async recordAnalyticsEvent(input: RecordAnalyticsEventInput): Promise<void> {
    this.analyticsEvents.push({
      ...input,
      meta: sanitizeMetaRecord(input.meta),
      id: this.nextAnalyticsId++,
      createdAt: new Date().toISOString(),
    });
    if (this.analyticsEvents.length > 20_000) {
      this.analyticsEvents.splice(0, this.analyticsEvents.length - 20_000);
    }
  }

  async getAnalyticsOverview(range: AnalyticsRange): Promise<AdminAnalyticsOverview> {
    const nowMs = Date.now();
    const start = rangeStartDate(range, nowMs);
    const startMs = start ? start.getTime() : 0;
    const cutoff24h = nowMs - 24 * 60 * 60 * 1000;

    const filtered = this.analyticsEvents.filter((ev) => Date.parse(ev.createdAt) >= startMs);
    const uniqueVisitorsSet = new Set<string>();
    const dayVisitors = new Map<string, Set<string>>();
    const seriesMap = buildEmptyDailySeries(range, nowMs);
    const downloadsMap = new Map<string, number>();
    const eventsMap = new Map<string, number>();
    const funnelSets = new Map<string, Set<string>>();
    const referrersMap = new Map<string, number>();
    const deviceSets = new Map<string, Set<string>>();
    const osSets = new Map<string, Set<string>>();
    const browserSets = new Map<string, Set<string>>();

    let pageViews = 0;
    let downloadClicks = 0;
    let viewsLast24h = 0;

    for (const ev of this.analyticsEvents) {
      if (ev.eventName === 'page_view' && Date.parse(ev.createdAt) >= cutoff24h) {
        viewsLast24h += 1;
      }
    }

    const addUnique = (map: Map<string, Set<string>>, key: string, visitor: string) => {
      let set = map.get(key);
      if (!set) {
        set = new Set<string>();
        map.set(key, set);
      }
      set.add(visitor);
    };

    for (const ev of filtered) {
      uniqueVisitorsSet.add(ev.visitorHash);
      eventsMap.set(ev.eventName, (eventsMap.get(ev.eventName) ?? 0) + 1);
      addUnique(deviceSets, ev.deviceType, ev.visitorHash);
      addUnique(osSets, ev.osName, ev.visitorHash);
      addUnique(browserSets, ev.browserName, ev.visitorHash);

      const dayKey = ev.createdAt.slice(0, 10);
      let dayPoint = seriesMap.get(dayKey);
      if (!dayPoint) {
        dayPoint = { date: dayKey, pageViews: 0, uniqueVisitors: 0, downloadClicks: 0 };
        seriesMap.set(dayKey, dayPoint);
      }
      addUnique(dayVisitors, dayKey, ev.visitorHash);

      if (ev.eventName === 'page_view') {
        pageViews += 1;
        dayPoint.pageViews += 1;
        const refKey = ev.referrerHost || 'Direct / None';
        referrersMap.set(refKey, (referrersMap.get(refKey) ?? 0) + 1);
      } else if (ev.eventName === 'download_click') {
        downloadClicks += 1;
        dayPoint.downloadClicks += 1;
        const loc = String(ev.meta.location || 'unknown');
        downloadsMap.set(loc, (downloadsMap.get(loc) ?? 0) + 1);
      } else if (ev.eventName === 'section_view') {
        const sec = String(ev.meta.section || 'unknown');
        addUnique(funnelSets, sec, ev.visitorHash);
      }
    }

    for (const [dayKey, set] of dayVisitors) {
      const point = seriesMap.get(dayKey);
      if (point) {
        point.uniqueVisitors = set.size;
      }
    }

    const sortRows = (entries: Iterable<[string, number]>, limit = 12): AnalyticsBreakdownRow[] =>
      Array.from(entries)
        .map(([label, count]) => ({ label, count }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
        .slice(0, limit);

    const sortSetRows = (map: Map<string, Set<string>>, limit = 8): AnalyticsBreakdownRow[] =>
      sortRows(
        Array.from(map.entries()).map(([k, v]) => [k, v.size]),
        limit,
      );

    const dailySeries = Array.from(seriesMap.values()).sort((a, b) =>
      a.date.localeCompare(b.date),
    );
    const sectionFunnel: AnalyticsBreakdownRow[] = SECTION_FUNNEL_ORDER.map((section) => ({
      label: section,
      count: funnelSets.get(section)?.size ?? 0,
    }));
    const conversionRate =
      pageViews > 0 ? Math.round((downloadClicks / pageViews) * 1000) / 10 : 0;

    return {
      range,
      generatedAt: new Date().toISOString(),
      storage: this.storage,
      summary: {
        pageViews,
        uniqueVisitors: uniqueVisitorsSet.size,
        downloadClicks,
        conversionRate,
        totalEvents: filtered.length,
        waitlistCount: this.subscribers.length,
        feedbackCount: this.feedback.length,
        wishlistCount: this.items.length,
        viewsLast24h,
      },
      dailySeries,
      downloadByLocation: sortRows(downloadsMap.entries(), 12),
      topEvents: sortRows(eventsMap.entries(), 12),
      sectionFunnel,
      topReferrers: sortRows(referrersMap.entries(), 10),
      devices: sortSetRows(deviceSets, 6),
      operatingSystems: sortSetRows(osSets, 8),
      browsers: sortSetRows(browserSets, 8),
      recentEvents: [...this.analyticsEvents]
        .slice(-30)
        .reverse()
        .map((row) => ({
          id: row.id,
          eventName: row.eventName,
          path: row.path,
          referrerHost: row.referrerHost,
          deviceType: row.deviceType,
          osName: row.osName,
          browserName: row.browserName,
          countryCode: row.countryCode,
          meta: row.meta,
          createdAt: row.createdAt,
        })),
    };
  }

  /** Test inspection helper. */
  getFeedbackCount(): number {
    return this.feedback.length;
  }
}
