import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Pool } from 'pg';
import type {
  CreateFeedbackInput,
  CreateWishlistInput,
  Repository,
  ToggleUpvoteResult,
  WaitlistResult,
  WishlistCategory,
  WishlistItem,
  WishlistStatus,
} from './types';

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

export class MemoryRepository implements Repository {
  public readonly storage = 'memory' as const;
  private nextWishlistId = 1;
  private nextFeedbackId = 1;
  private readonly items: StoredWishlistRecord[] = [];
  private readonly subscribers = new Set<string>();
  private readonly feedback: StoredFeedbackRecord[] = [];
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

  async addWaitlistSubscriber(email: string): Promise<WaitlistResult> {
    const normalized = email.trim().toLowerCase();
    if (this.subscribers.has(normalized)) {
      return { alreadySubscribed: true };
    }
    this.subscribers.add(normalized);
    return { alreadySubscribed: false };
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

  /** Test inspection helper. */
  getFeedbackCount(): number {
    return this.feedback.length;
  }
}
