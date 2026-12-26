import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { MemoryRepository, normalizeDatabaseUrl } from '../server/db/repository';
import { WISHLIST_CATEGORIES, type WishlistItem } from '../server/db/types';
import { createApp } from '../server/app';

interface TestServer {
  baseUrl: string;
  repo: MemoryRepository;
  close(): Promise<void>;
}

async function startTestServer(options?: { rateLimitMax?: number }): Promise<TestServer> {
  const repo = new MemoryRepository();
  await repo.init();

  const app = createApp(repo, {
    api: {
      rateLimitMax: options?.rateLimitMax ?? 200,
      rateLimitWindowMs: 60_000,
    },
  });

  const server: Server = await new Promise((resolvePromise) => {
    const s = app.listen(0, '127.0.0.1', () => resolvePromise(s));
  });

  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    repo,
    close: async () => {
      await new Promise<void>((res, rej) => {
        server.close((err) => (err ? rej(err) : res()));
        server.closeAllConnections();
      });
      await repo.close();
    },
  };
}

describe('Nook Notch Web REST API', () => {
  let srv: TestServer;

  before(async () => {
    srv = await startTestServer();
  });

  after(async () => {
    await srv.close();
  });

  it('GET /api/health returns healthy service metadata', async () => {
    const res = await fetch(`${srv.baseUrl}/api/health`);
    assert.equal(res.status, 200);

    const body = (await res.json()) as {
      ok: boolean;
      service: string;
      storage: string;
      timestamp: string;
    };
    assert.equal(body.ok, true);
    assert.equal(body.service, 'nook-notch-web');
    assert.equal(body.storage, 'memory');
    assert.ok(!Number.isNaN(Date.parse(body.timestamp)), 'timestamp should be valid ISO date');
  });

  it('CSP header permits official Microsoft Store badge and Google Analytics 4 origins', async () => {
    const res = await fetch(`${srv.baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const csp = res.headers.get('content-security-policy') || '';
    assert.ok(csp.includes('https://get.microsoft.com'), 'CSP should allow get.microsoft.com');
    assert.ok(csp.includes('https://apps.microsoft.com'), 'CSP should allow apps.microsoft.com');
    assert.ok(
      csp.includes('https://www.googletagmanager.com'),
      'CSP should allow googletagmanager.com for GA4',
    );
    assert.ok(
      csp.includes('https://*.google-analytics.com'),
      'CSP should allow regional google-analytics.com endpoints for GA4',
    );
  });

  it('GET /api/wishlist returns 6 seeded roadmap items sorted by votes DESC', async () => {
    const res = await fetch(`${srv.baseUrl}/api/wishlist`, {
      headers: { 'x-nook-voter': 'visitor-initial-read' },
    });
    assert.equal(res.status, 200);

    const body = (await res.json()) as { items: WishlistItem[]; total: number };
    assert.equal(body.total, 6);
    assert.equal(body.items.length, 6);

    const categories = new Set(body.items.map((item) => item.category));
    for (const cat of WISHLIST_CATEGORIES) {
      assert.ok(categories.has(cat), `seeded items should include category "${cat}"`);
    }

    for (let i = 1; i < body.items.length; i++) {
      assert.ok(
        body.items[i - 1].votes >= body.items[i].votes,
        'items should be sorted by votes DESC',
      );
    }

    for (const item of body.items) {
      assert.equal(item.voted, false);
      assert.ok(item.votes > 0);
      assert.ok(item.title.length > 0);
      assert.ok(item.description.length > 0);
    }
  });

  it('GET /api/wishlist filters by category and rejects invalid category', async () => {
    const res = await fetch(`${srv.baseUrl}/api/wishlist?category=clipboard`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { items: WishlistItem[]; total: number };
    assert.ok(body.total >= 1);
    assert.ok(body.items.every((item) => item.category === 'clipboard'));

    const invalidRes = await fetch(`${srv.baseUrl}/api/wishlist?category=unknown-cat`);
    assert.equal(invalidRes.status, 400);
    const errBody = (await invalidRes.json()) as { error: string };
    assert.equal(typeof errBody.error, 'string');
  });

  it('POST /api/wishlist validates input and creates item with initial creator upvote', async () => {
    const badRes = await fetch(`${srv.baseUrl}/api/wishlist`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'Hi',
        description: 'Short',
        category: 'invalid',
      }),
    });
    assert.equal(badRes.status, 400);
    const badBody = (await badRes.json()) as { error: string };
    assert.ok(badBody.error.length > 0);

    const createRes = await fetch(`${srv.baseUrl}/api/wishlist`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-nook-voter': 'creator-token-1234',
      },
      body: JSON.stringify({
        title: 'Quick timer preset badges',
        description: 'Allow pinning 15m, 25m, and 50m Pomodoro presets directly inside Mode 3.',
        category: 'focus-media',
        authorName: '   ',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { item: WishlistItem };
    assert.equal(created.item.title, 'Quick timer preset badges');
    assert.equal(created.item.category, 'focus-media');
    assert.equal(created.item.authorName, 'Community');
    assert.equal(created.item.status, 'exploring');
    assert.equal(created.item.votes, 1);
    assert.equal(created.item.voted, true);

    const creatorList = (await (
      await fetch(`${srv.baseUrl}/api/wishlist?category=focus-media`, {
        headers: { 'x-nook-voter': 'creator-token-1234' },
      })
    ).json()) as { items: WishlistItem[] };
    const foundForCreator = creatorList.items.find((i) => i.id === created.item.id);
    assert.ok(foundForCreator);
    assert.equal(foundForCreator.voted, true);

    const otherList = (await (
      await fetch(`${srv.baseUrl}/api/wishlist?category=focus-media`, {
        headers: { 'x-nook-voter': 'other-visitor-9999' },
      })
    ).json()) as { items: WishlistItem[] };
    const foundForOther = otherList.items.find((i) => i.id === created.item.id);
    assert.ok(foundForOther);
    assert.equal(foundForOther.voted, false);
  });

  it('POST /api/wishlist/:id/upvote toggles add/remove and isolates voters', async () => {
    const listBody = (await (
      await fetch(`${srv.baseUrl}/api/wishlist`, {
        headers: { 'x-nook-voter': 'voter-alpha-0001' },
      })
    ).json()) as { items: WishlistItem[] };
    const target = listBody.items[0];
    const startingVotes = target.votes;

    // Voter A adds vote
    const addA = await fetch(`${srv.baseUrl}/api/wishlist/${target.id}/upvote`, {
      method: 'POST',
      headers: { 'x-nook-voter': 'voter-alpha-0001' },
    });
    assert.equal(addA.status, 200);
    const addABody = (await addA.json()) as { item: WishlistItem; toggled: string };
    assert.equal(addABody.toggled, 'added');
    assert.equal(addABody.item.votes, startingVotes + 1);
    assert.equal(addABody.item.voted, true);

    // Voter B adds vote independently
    const addB = await fetch(`${srv.baseUrl}/api/wishlist/${target.id}/upvote`, {
      method: 'POST',
      headers: { 'x-nook-voter': 'voter-beta-0002' },
    });
    assert.equal(addB.status, 200);
    const addBBody = (await addB.json()) as { item: WishlistItem; toggled: string };
    assert.equal(addBBody.toggled, 'added');
    assert.equal(addBBody.item.votes, startingVotes + 2);
    assert.equal(addBBody.item.voted, true);

    // Voter A toggles vote off; Voter B's vote remains intact
    const removeA = await fetch(`${srv.baseUrl}/api/wishlist/${target.id}/upvote`, {
      method: 'POST',
      headers: { 'x-nook-voter': 'voter-alpha-0001' },
    });
    assert.equal(removeA.status, 200);
    const removeABody = (await removeA.json()) as { item: WishlistItem; toggled: string };
    assert.equal(removeABody.toggled, 'removed');
    assert.equal(removeABody.item.votes, startingVotes + 1);
    assert.equal(removeABody.item.voted, false);

    // Invalid ID & missing ID handling
    const badIdRes = await fetch(`${srv.baseUrl}/api/wishlist/not-a-number/upvote`, {
      method: 'POST',
    });
    assert.equal(badIdRes.status, 400);

    const missingRes = await fetch(`${srv.baseUrl}/api/wishlist/999999/upvote`, {
      method: 'POST',
    });
    assert.equal(missingRes.status, 404);
  });

  it('POST /api/waitlist handles new signups, case-insensitive duplicates, and invalid emails', async () => {
    const first = await fetch(`${srv.baseUrl}/api/waitlist`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'Alex@Example.com' }),
    });
    assert.equal(first.status, 201);
    const firstBody = (await first.json()) as {
      ok: boolean;
      alreadySubscribed: boolean;
      message: string;
    };
    assert.equal(firstBody.ok, true);
    assert.equal(firstBody.alreadySubscribed, false);
    assert.ok(firstBody.message.length > 0);

    const duplicate = await fetch(`${srv.baseUrl}/api/waitlist`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: '  alex@example.com ' }),
    });
    assert.equal(duplicate.status, 201);
    const dupBody = (await duplicate.json()) as {
      ok: boolean;
      alreadySubscribed: boolean;
      message: string;
    };
    assert.equal(dupBody.ok, true);
    assert.equal(dupBody.alreadySubscribed, true);

    const invalid = await fetch(`${srv.baseUrl}/api/waitlist`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email' }),
    });
    assert.equal(invalid.status, 400);
    const invalidBody = (await invalid.json()) as { error: string };
    assert.ok(invalidBody.error.length > 0);
  });

  it('POST /api/feedback persists entries and validates payloads', async () => {
    const okRes = await fetch(`${srv.baseUrl}/api/feedback`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Jordan',
        email: '',
        topic: 'praise',
        message: 'The dual-activity focus + media pill feels effortless on Windows 11.',
      }),
    });
    assert.equal(okRes.status, 201);
    const okBody = (await okRes.json()) as { ok: boolean; id: number; message: string };
    assert.equal(okBody.ok, true);
    assert.equal(okBody.id, 1);
    assert.ok(okBody.message.length > 0);
    assert.equal(srv.repo.getFeedbackCount(), 1);

    const badTopic = await fetch(`${srv.baseUrl}/api/feedback`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        topic: 'unknown',
        message: 'This topic should be rejected cleanly.',
      }),
    });
    assert.equal(badTopic.status, 400);

    const shortMessage = await fetch(`${srv.baseUrl}/api/feedback`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        topic: 'bug',
        message: 'hi',
      }),
    });
    assert.equal(shortMessage.status, 400);

    const badEmail = await fetch(`${srv.baseUrl}/api/feedback`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'bad-email',
        topic: 'general',
        message: 'Valid length message with an invalid optional email.',
      }),
    });
    assert.equal(badEmail.status, 400);
  });

  it('returns clean JSON errors for malformed JSON and unknown /api routes', async () => {
    const badJson = await fetch(`${srv.baseUrl}/api/waitlist`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{invalid-json',
    });
    assert.equal(badJson.status, 400);
    const badJsonBody = (await badJson.json()) as { error: string };
    assert.match(badJsonBody.error, /JSON/i);

    const notFound = await fetch(`${srv.baseUrl}/api/does-not-exist`);
    assert.equal(notFound.status, 404);
    const notFoundBody = (await notFound.json()) as { error: string };
    assert.match(notFoundBody.error, /not found/i);
  });

  it('enforces POST rate limiting cleanly with 429', async () => {
    const limitedSrv = await startTestServer({ rateLimitMax: 2 });
    try {
      const r1 = await fetch(`${limitedSrv.baseUrl}/api/waitlist`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'one@example.com' }),
      });
      assert.equal(r1.status, 201);

      const r2 = await fetch(`${limitedSrv.baseUrl}/api/waitlist`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'two@example.com' }),
      });
      assert.equal(r2.status, 201);

      const r3 = await fetch(`${limitedSrv.baseUrl}/api/waitlist`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'three@example.com' }),
      });
      assert.equal(r3.status, 429);
      const body = (await r3.json()) as { error: string };
      assert.match(body.error, /too many requests/i);
    } finally {
      await limitedSrv.close();
    }
  });

  it('omits HSTS, COOP, Origin-Agent-Cluster, and upgrade-insecure-requests when USE_HTTPS is unset', async () => {
    const prevUseHttps = process.env.USE_HTTPS;
    delete process.env.USE_HTTPS;
    let plainSrv: TestServer | undefined;
    try {
      plainSrv = await startTestServer();
      const res = await fetch(`${plainSrv.baseUrl}/api/health`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('strict-transport-security'), null);
      assert.equal(res.headers.get('cross-origin-opener-policy'), null);
      assert.equal(res.headers.get('origin-agent-cluster'), null);
      const csp = res.headers.get('content-security-policy') || '';
      assert.doesNotMatch(csp, /upgrade-insecure-requests/i);
    } finally {
      if (plainSrv) await plainSrv.close();
      if (prevUseHttps === undefined) {
        delete process.env.USE_HTTPS;
      } else {
        process.env.USE_HTTPS = prevUseHttps;
      }
    }
  });

  it('enables HSTS, COOP, Origin-Agent-Cluster, and upgrade-insecure-requests when USE_HTTPS=true', async () => {
    const prevUseHttps = process.env.USE_HTTPS;
    process.env.USE_HTTPS = 'true';
    let httpsSrv: TestServer | undefined;
    try {
      httpsSrv = await startTestServer();
      const res = await fetch(`${httpsSrv.baseUrl}/api/health`);
      assert.equal(res.status, 200);
      assert.ok(res.headers.get('strict-transport-security'), 'HSTS header should be set');
      assert.equal(res.headers.get('cross-origin-opener-policy'), 'same-origin');
      assert.equal(res.headers.get('origin-agent-cluster'), '?1');
      const csp = res.headers.get('content-security-policy') || '';
      assert.match(csp, /upgrade-insecure-requests/i);
    } finally {
      if (httpsSrv) await httpsSrv.close();
      if (prevUseHttps === undefined) {
        delete process.env.USE_HTTPS;
      } else {
        process.env.USE_HTTPS = prevUseHttps;
      }
    }
  });

  it('sets Helmet CSP media-src self and serves /media/nook-laptop-cinema.webm with video/webm & byte ranges', async () => {
    const webRoot = process.env.NOOK_WEB_ROOT || process.cwd();
    const repo = new MemoryRepository();
    await repo.init();
    const app = createApp(repo, {
      clientDistDir: resolve(webRoot, 'client/public'),
    });
    const server: Server = await new Promise((resolvePromise) => {
      const s = app.listen(0, '127.0.0.1', () => resolvePromise(s));
    });
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const healthRes = await fetch(`${baseUrl}/api/health`);
      const csp = healthRes.headers.get('content-security-policy') || '';
      assert.match(csp, /media-src 'self'/i);

      const headRes = await fetch(`${baseUrl}/media/nook-laptop-cinema.webm`, { method: 'HEAD' });
      assert.equal(headRes.status, 200);
      assert.match(headRes.headers.get('content-type') || '', /video\/webm/i);
      assert.equal(headRes.headers.get('accept-ranges'), 'bytes');
      const totalBytes = Number(headRes.headers.get('content-length'));
      assert.ok(totalBytes > 100_000, 'studio webm should be a valid non-trivial video payload');

      const rangeRes = await fetch(`${baseUrl}/media/nook-laptop-cinema.webm`, {
        headers: { Range: 'bytes=0-1023' },
      });
      assert.equal(rangeRes.status, 206);
      assert.match(rangeRes.headers.get('content-type') || '', /video\/webm/i);
      assert.equal(rangeRes.headers.get('content-range'), `bytes 0-1023/${totalBytes}`);
      const slice = new Uint8Array(await rangeRes.arrayBuffer());
      assert.equal(slice.byteLength, 1024);
      // Verify WebM EBML magic header bytes (0x1A 0x45 0xDF 0xA3)
      assert.deepEqual(Array.from(slice.subarray(0, 4)), [0x1a, 0x45, 0xdf, 0xa3]);

      // Verify media protection headers & direct-open / cross-site hotlink blocking
      assert.equal(rangeRes.headers.get('content-disposition'), 'inline');
      assert.equal(rangeRes.headers.get('cross-origin-resource-policy'), 'same-origin');

      const directTabRes = await fetch(`${baseUrl}/media/nook-laptop-cinema.webm`, {
        headers: {
          'Sec-Fetch-Dest': 'document',
          'Sec-Fetch-Site': 'none',
        },
      });
      assert.equal(directTabRes.status, 403);

      const hotlinkRes = await fetch(`${baseUrl}/media/dashboard-overview.png`, {
        headers: {
          'Sec-Fetch-Dest': 'image',
          'Sec-Fetch-Site': 'cross-site',
        },
      });
      assert.equal(hotlinkRes.status, 403);

      // Public OG/favicon share assets remain reachable for social link previews
      const ogRes = await fetch(`${baseUrl}/media/hero-laptop-studio.png`, {
        headers: {
          'Sec-Fetch-Dest': 'image',
          'Sec-Fetch-Site': 'cross-site',
        },
      });
      assert.equal(ogRes.status, 200);

      // Verify SEO, AEO & GEO crawl assets are served cleanly
      for (const [assetPath, expectedToken] of [
        ['/robots.txt', 'Sitemap: https://nooknotch.site/sitemap.xml'],
        ['/sitemap.xml', 'https://nooknotch.site/'],
        ['/llms.txt', '9NHWCJW7F17T'],
        ['/llms-full.txt', 'Nook Notch'],
        ['/site.webmanifest', '"Nook Notch"'],
      ] as const) {
        const res = await fetch(`${baseUrl}${assetPath}`);
        assert.equal(res.status, 200, `${assetPath} should return 200`);
        const text = await res.text();
        assert.ok(text.includes(expectedToken), `${assetPath} should contain "${expectedToken}"`);
      }

      // Verify index.html GA4 tag & structured JSON-LD parse validly
      const indexHtml = readFileSync(resolve(webRoot, 'client/index.html'), 'utf8');
      assert.ok(
        indexHtml.includes('https://www.googletagmanager.com/gtag/js?id=G-28HFKKCZS6'),
        'index.html should load GA4 gtag.js for G-28HFKKCZS6',
      );
      const ldMatch = indexHtml.match(
        /<script type="application\/ld\+json">([\s\S]*?)<\/script>/,
      );
      assert.ok(ldMatch, 'index.html should contain JSON-LD structured data');
      const ldJson = JSON.parse(ldMatch[1]) as { '@graph': Array<{ '@type': string; mainEntity?: unknown[] }> };
      const types = ldJson['@graph'].map((node) => node['@type']);
      assert.ok(types.includes('Organization'));
      assert.ok(types.includes('WebSite'));
      assert.ok(types.includes('SoftwareApplication'));
      const faqNode = ldJson['@graph'].find((node) => node['@type'] === 'FAQPage');
      assert.ok(faqNode && Array.isArray(faqNode.mainEntity) && faqNode.mainEntity.length === 6);
    } finally {
      await new Promise<void>((res, rej) => {
        server.close((err) => (err ? rej(err) : res()));
        server.closeAllConnections();
      });
      await repo.close();
    }
  });
});

describe('PostgreSQL schema.sql and seed.sql integrity', () => {
  const webRoot = process.env.NOOK_WEB_ROOT || process.cwd();
  const schemaPath = resolve(webRoot, 'server/db/schema.sql');
  const seedPath = resolve(webRoot, 'server/db/seed.sql');

  function assertBalancedSql(sql: string, label: string): void {
    let parenDepth = 0;
    let inSingleQuote = false;
    for (let i = 0; i < sql.length; i++) {
      const ch = sql[i];
      if (ch === "'" && sql[i + 1] === "'") {
        i++; // escaped SQL single quote
        continue;
      }
      if (ch === "'") {
        inSingleQuote = !inSingleQuote;
        continue;
      }
      if (!inSingleQuote) {
        if (ch === '(') parenDepth++;
        if (ch === ')') parenDepth--;
        assert.ok(parenDepth >= 0, `${label}: unmatched closing parenthesis at index ${i}`);
      }
    }
    assert.equal(inSingleQuote, false, `${label}: unclosed single-quoted SQL literal`);
    assert.equal(parenDepth, 0, `${label}: unbalanced parentheses`);
  }

  it('schema.sql defines all 4 idempotent tables, constraints, and indexes', () => {
    const sql = readFileSync(schemaPath, 'utf8');
    assertBalancedSql(sql, 'schema.sql');

    assert.match(sql, /CREATE TABLE IF NOT EXISTS wishlist_items/i);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS wishlist_votes/i);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS waitlist_subscribers/i);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS feedback_entries/i);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS analytics_events/i);
    assert.match(sql, /CREATE INDEX IF NOT EXISTS idx_analytics_events_created_at/i);
    assert.match(sql, /REFERENCES wishlist_items\(id\) ON DELETE CASCADE/i);
    assert.match(sql, /PRIMARY KEY \(item_id, voter_hash\)/i);
    assert.match(sql, /CREATE INDEX IF NOT EXISTS idx_wishlist_votes_item_id/i);
    assert.match(sql, /CREATE INDEX IF NOT EXISTS idx_wishlist_items_created_at/i);

    for (const category of WISHLIST_CATEGORIES) {
      assert.ok(sql.includes(`'${category}'`), `schema.sql CHECK should allow "${category}"`);
    }
  });

  it('seed.sql idempotently seeds 6 curated items across all categories with initial votes', () => {
    const sql = readFileSync(seedPath, 'utf8');
    assertBalancedSql(sql, 'seed.sql');

    assert.match(sql, /INSERT INTO wishlist_items/i);
    assert.match(sql, /ON CONFLICT \(slug\) DO NOTHING/i);
    assert.match(sql, /INSERT INTO wishlist_votes/i);
    assert.match(sql, /ON CONFLICT \(item_id, voter_hash\) DO NOTHING/i);
    assert.match(sql, /generate_series/i);

    for (const category of WISHLIST_CATEGORIES) {
      assert.ok(sql.includes(`'${category}'`), `seed.sql should include category "${category}"`);
    }

    const expectedSlugs = [
      'active-monitor-follow',
      'clipboard-winrt-ocr',
      'capture-scroll-annotate',
      'focus-custom-cadence',
      'tasks-local-markdown-sync',
      'notch-fullscreen-auto-hide',
    ];
    for (const slug of expectedSlugs) {
      assert.ok(sql.includes(`'${slug}'`), `seed.sql should seed slug "${slug}"`);
    }
  });
});

describe('normalizeDatabaseUrl', () => {
  it('defaults empty pathname to /nook_web and builds /postgres adminConnectionString', () => {
    const result = normalizeDatabaseUrl('postgresql://postgres:CHANGE_ME@db.example.com:5432');
    assert.equal(result.databaseName, 'nook_web');
    assert.equal(
      result.connectionString,
      'postgresql://postgres:CHANGE_ME@db.example.com:5432/nook_web',
    );
    assert.equal(
      result.adminConnectionString,
      'postgresql://postgres:CHANGE_ME@db.example.com:5432/postgres',
    );
  });

  it('defaults trailing slash pathname to /nook_web while preserving query parameters', () => {
    const result = normalizeDatabaseUrl(
      'postgresql://postgres:CHANGE_ME@host.docker.internal:5432/?sslmode=disable',
    );
    assert.equal(result.databaseName, 'nook_web');
    assert.equal(
      result.connectionString,
      'postgresql://postgres:CHANGE_ME@host.docker.internal:5432/nook_web?sslmode=disable',
    );
    assert.equal(
      result.adminConnectionString,
      'postgresql://postgres:CHANGE_ME@host.docker.internal:5432/postgres?sslmode=disable',
    );
  });

  it('preserves an explicit database name such as /custom_db while targeting /postgres for admin', () => {
    const result = normalizeDatabaseUrl('postgres://nook:CHANGE_ME@127.0.0.1:5432/custom_db');
    assert.equal(result.databaseName, 'custom_db');
    assert.equal(result.connectionString, 'postgres://nook:CHANGE_ME@127.0.0.1:5432/custom_db');
    assert.equal(
      result.adminConnectionString,
      'postgres://nook:CHANGE_ME@127.0.0.1:5432/postgres',
    );
  });

  it('supports a custom defaultDb fallback when pathname is omitted', () => {
    const result = normalizeDatabaseUrl(
      'postgresql://postgres:CHANGE_ME@db.example.com:5432',
      'staging_web',
    );
    assert.equal(result.databaseName, 'staging_web');
    assert.equal(
      result.connectionString,
      'postgresql://postgres:CHANGE_ME@db.example.com:5432/staging_web',
    );
    assert.equal(
      result.adminConnectionString,
      'postgresql://postgres:CHANGE_ME@db.example.com:5432/postgres',
    );
  });
});

describe('Admin Panel API, First-Party Analytics & Security', () => {
  it('fails closed (503) when ADMIN_USERNAME or ADMIN_PASSWORD is not configured', async () => {
    const repo = new MemoryRepository();
    await repo.init();
    const app = createApp(repo, {
      admin: { auth: { username: '', password: 'super-secret-admin-pass' } },
    });
    const server: Server = await new Promise((res) => {
      const s = app.listen(0, '127.0.0.1', () => res(s));
    });
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const sessionRes = await fetch(`${baseUrl}/api/admin/session`);
      assert.equal(sessionRes.status, 200);
      assert.equal(sessionRes.headers.get('x-robots-tag'), 'noindex, nofollow');
      const sessionBody = (await sessionRes.json()) as {
        configured: boolean;
        authenticated: boolean;
        username?: string;
      };
      assert.equal(sessionBody.configured, false);
      assert.equal(sessionBody.authenticated, false);
      assert.equal(sessionBody.username, undefined);

      const ovRes = await fetch(`${baseUrl}/api/admin/overview`);
      assert.equal(ovRes.status, 503);
    } finally {
      await new Promise<void>((res, rej) => {
        server.close((err) => (err ? rej(err) : res()));
        server.closeAllConnections();
      });
      await repo.close();
    }
  });

  it('authenticates via username + password signed HttpOnly cookie, aggregates first-party analytics, manages waitlist/feedback/roadmap, and returns unconfigured GA4 cleanly', async () => {
    const repo = new MemoryRepository();
    await repo.init();
    const app = createApp(repo, {
      admin: {
        auth: {
          username: 'atuljain',
          password: 'super-secret-admin-pass',
          secureCookie: false,
        },
        ga4: { propertyId: '' },
        loginRateLimitMax: 20,
      },
    });
    const server: Server = await new Promise((res) => {
      const s = app.listen(0, '127.0.0.1', () => res(s));
    });
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      // 1. Record first-party analytics events & public waitlist/feedback
      const pvRes = await fetch(`${baseUrl}/api/analytics/event`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/134.0.0.0',
        },
        body: JSON.stringify({
          eventName: 'page_view',
          path: '/',
          referrer: 'https://www.reddit.com/r/Windows11/',
        }),
      });
      assert.equal(pvRes.status, 202);

      const dlRes = await fetch(`${baseUrl}/api/analytics/event`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/134.0.0.0',
        },
        body: JSON.stringify({
          eventName: 'download_click',
          path: '/',
          meta: { location: 'hero_badge', destination: 'microsoft_store' },
        }),
      });
      assert.equal(dlRes.status, 202);

      // Admin route visits must never pollute analytics
      const ignoredAdminEv = await fetch(`${baseUrl}/api/analytics/event`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventName: 'page_view', path: '/admin' }),
      });
      assert.equal(ignoredAdminEv.status, 204);

      await fetch(`${baseUrl}/api/waitlist`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'LaunchUser@Example.com' }),
      });
      await fetch(`${baseUrl}/api/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Alex',
          email: 'alex@example.com',
          topic: 'praise',
          message: 'Love the redesigned matte obsidian notch!',
        }),
      });

      // 2. Unauthenticated admin access is rejected (401)
      const unauthOv = await fetch(`${baseUrl}/api/admin/overview`);
      assert.equal(unauthOv.status, 401);

      const wrongUser = await fetch(`${baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'wronguser', password: 'super-secret-admin-pass' }),
      });
      assert.equal(wrongUser.status, 401);

      const wrongPass = await fetch(`${baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'atuljain', password: 'wrong-password' }),
      });
      assert.equal(wrongPass.status, 401);

      // 3. Valid login returns HttpOnly SameSite=Strict cookie (username is trimmed & case-insensitive)
      const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: ' AtulJain ', password: 'super-secret-admin-pass' }),
      });
      assert.equal(loginRes.status, 200);
      const loginBody = (await loginRes.json()) as { ok: boolean; username: string };
      assert.equal(loginBody.ok, true);
      assert.equal(loginBody.username, 'atuljain');
      const setCookie = loginRes.headers.get('set-cookie') || '';
      assert.match(setCookie, /nook_admin_session=/);
      assert.match(setCookie, /HttpOnly/i);
      assert.match(setCookie, /SameSite=Strict/i);
      const cookiePair = setCookie.split(';')[0];

      // 4. Overview returns accurate aggregated metrics
      const ovRes = await fetch(`${baseUrl}/api/admin/overview?range=7d`, {
        headers: { Cookie: cookiePair },
      });
      assert.equal(ovRes.status, 200);
      const ov = (await ovRes.json()) as {
        summary: {
          pageViews: number;
          uniqueVisitors: number;
          downloadClicks: number;
          conversionRate: number;
          waitlistCount: number;
          feedbackCount: number;
        };
        downloadByLocation: Array<{ label: string; count: number }>;
        topReferrers: Array<{ label: string; count: number }>;
        operatingSystems: Array<{ label: string; count: number }>;
      };
      assert.equal(ov.summary.pageViews, 1);
      assert.equal(ov.summary.uniqueVisitors, 1);
      assert.equal(ov.summary.downloadClicks, 1);
      assert.equal(ov.summary.conversionRate, 100);
      assert.equal(ov.summary.waitlistCount, 1);
      assert.equal(ov.summary.feedbackCount, 1);
      assert.deepEqual(ov.downloadByLocation, [{ label: 'hero_badge', count: 1 }]);
      assert.deepEqual(ov.topReferrers, [{ label: 'reddit.com', count: 1 }]);
      assert.deepEqual(ov.operatingSystems, [{ label: 'Windows', count: 1 }]);

      // 5. GA4 returns configured: false cleanly when no Service Account is set
      const ga4Res = await fetch(`${baseUrl}/api/admin/ga4?range=30d`, {
        headers: { Cookie: cookiePair },
      });
      assert.equal(ga4Res.status, 200);
      const ga4Body = (await ga4Res.json()) as { configured: boolean };
      assert.equal(ga4Body.configured, false);

      // 6. Waitlist list + CSV export + delete
      const wlRes = await fetch(`${baseUrl}/api/admin/waitlist`, {
        headers: { Cookie: cookiePair },
      });
      const wlBody = (await wlRes.json()) as { subscribers: Array<{ id: number; email: string }> };
      assert.equal(wlBody.subscribers.length, 1);
      assert.equal(wlBody.subscribers[0].email, 'launchuser@example.com');

      const csvRes = await fetch(`${baseUrl}/api/admin/waitlist.csv`, {
        headers: { Cookie: cookiePair },
      });
      assert.equal(csvRes.status, 200);
      assert.match(csvRes.headers.get('content-type') || '', /text\/csv/i);
      const csvText = await csvRes.text();
      assert.ok(csvText.includes('launchuser@example.com'));

      const delWl = await fetch(`${baseUrl}/api/admin/waitlist/${wlBody.subscribers[0].id}`, {
        method: 'DELETE',
        headers: { Cookie: cookiePair },
      });
      assert.equal(delWl.status, 200);

      // 7. Feedback list + delete & Roadmap status update
      const fbRes = await fetch(`${baseUrl}/api/admin/feedback`, {
        headers: { Cookie: cookiePair },
      });
      const fbBody = (await fbRes.json()) as { entries: Array<{ id: number; message: string }> };
      assert.equal(fbBody.entries.length, 1);
      const delFb = await fetch(`${baseUrl}/api/admin/feedback/${fbBody.entries[0].id}`, {
        method: 'DELETE',
        headers: { Cookie: cookiePair },
      });
      assert.equal(delFb.status, 200);

      const patchRm = await fetch(`${baseUrl}/api/admin/wishlist/1`, {
        method: 'PATCH',
        headers: { Cookie: cookiePair, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'shipped' }),
      });
      assert.equal(patchRm.status, 200);
      const patched = (await patchRm.json()) as { item: { status: string } };
      assert.equal(patched.item.status, 'shipped');

      // 8. Logout clears cookie
      const logoutRes = await fetch(`${baseUrl}/api/admin/logout`, {
        method: 'POST',
        headers: { Cookie: cookiePair },
      });
      assert.equal(logoutRes.status, 200);
      assert.match(logoutRes.headers.get('set-cookie') || '', /Max-Age=0/i);
    } finally {
      await new Promise<void>((res, rej) => {
        server.close((err) => (err ? rej(err) : res()));
        server.closeAllConnections();
      });
      await repo.close();
    }
  });
});
