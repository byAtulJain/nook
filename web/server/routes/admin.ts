import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  ANALYTICS_RANGES,
  WISHLIST_STATUSES,
  type AnalyticsRange,
  type Repository,
  type WishlistStatus,
} from '../db/types';
import { AdminAuthService, type AdminAuthConfig } from '../services/adminAuth';
import { Ga4DataService, type Ga4ConfigInput } from '../services/ga4';

export interface AdminRouterOptions {
  auth?: AdminAuthConfig;
  ga4?: Ga4ConfigInput;
  loginRateLimitMax?: number;
  loginRateLimitWindowMs?: number;
}

const loginSchema = z.object({
  username: z
    .string({ required_error: 'Username is required.' })
    .trim()
    .min(1, 'Enter your admin username.')
    .max(120),
  password: z
    .string({ required_error: 'Password is required.' })
    .min(1, 'Enter your admin password.')
    .max(200),
});

const rangeSchema = z.enum(ANALYTICS_RANGES);

const updateStatusSchema = z.object({
  status: z.enum(WISHLIST_STATUSES),
});

interface LoginBucket {
  count: number;
  resetAt: number;
}

function createLoginLimiter(maxAttempts: number, windowMs: number) {
  const buckets = new Map<string, LoginBucket>();
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [k, b] of buckets) {
      if (b.resetAt <= now) buckets.delete(k);
    }
  }, Math.max(windowMs, 60_000));
  timer.unref();

  return (req: Request, res: Response, next: NextFunction): void => {
    if (maxAttempts <= 0) {
      next();
      return;
    }
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    let bucket = buckets.get(ip);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(ip, bucket);
    }
    bucket.count += 1;
    if (bucket.count > maxAttempts) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: 'Too many login attempts. Wait a few minutes before trying again.',
      });
      return;
    }
    next();
  };
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function parsePositiveIntId(raw: string | string[] | undefined): number | null {
  const str = Array.isArray(raw) ? raw[0] : raw;
  if (!str || !/^\d+$/.test(str)) return null;
  const num = Number.parseInt(str, 10);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

export function createAdminRouter(repo: Repository, options: AdminRouterOptions = {}): Router {
  const router = Router();
  const auth = new AdminAuthService(options.auth);
  const ga4 = new Ga4DataService(options.ga4);
  const loginLimiter = createLoginLimiter(
    options.loginRateLimitMax ?? 10,
    options.loginRateLimitWindowMs ?? 15 * 60_000,
  );

  // Never cache or index admin API responses
  router.use((_req: Request, res: Response, next: NextFunction): void => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    next();
  });

  const requireAdmin = (req: Request, res: Response, next: NextFunction): void => {
    if (!auth.isConfigured()) {
      res.status(503).json({
        error:
          'Admin panel is not configured yet. Set ADMIN_USERNAME and ADMIN_PASSWORD in your deployment secrets.',
      });
      return;
    }
    if (!auth.isAuthenticatedRequest(req)) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    next();
  };

  router.get('/session', (req: Request, res: Response): void => {
    const configured = auth.isConfigured();
    const authenticated = configured && auth.isAuthenticatedRequest(req);
    res.status(200).json({
      configured,
      authenticated,
      ...(authenticated ? { username: auth.getUsername() } : {}),
      ga4Configured: ga4.isConfigured(),
      storage: repo.storage,
    });
  });

  router.post('/login', loginLimiter, (req: Request, res: Response): void => {
    if (!auth.isConfigured()) {
      res.status(503).json({
        error:
          'Admin credentials are not configured on this server (set ADMIN_USERNAME and ADMIN_PASSWORD).',
      });
      return;
    }

    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Enter your admin username and password.',
      });
      return;
    }

    if (!auth.verifyCredentials(parsed.data.username, parsed.data.password)) {
      res.status(401).json({ error: 'Incorrect username or password.' });
      return;
    }

    auth.setSessionCookie(res);
    res.status(200).json({
      ok: true,
      authenticated: true,
      username: auth.getUsername(),
      ga4Configured: ga4.isConfigured(),
    });
  });

  router.post('/logout', (_req: Request, res: Response): void => {
    auth.clearSessionCookie(res);
    res.status(200).json({ ok: true, authenticated: false });
  });

  router.get(
    '/overview',
    requireAdmin,
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const rawRange = typeof req.query.range === 'string' ? req.query.range : '30d';
        const parsedRange = rangeSchema.safeParse(rawRange);
        const range: AnalyticsRange = parsedRange.success ? parsedRange.data : '30d';

        const overview = await repo.getAnalyticsOverview(range);
        res.status(200).json({
          ...overview,
          ga4Configured: ga4.isConfigured(),
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/ga4',
    requireAdmin,
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const rawRange = typeof req.query.range === 'string' ? req.query.range : '30d';
        const parsedRange = rangeSchema.safeParse(rawRange);
        const range: AnalyticsRange = parsedRange.success ? parsedRange.data : '30d';

        const report = await ga4.getReport(range);
        res.status(200).json(report);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/waitlist',
    requireAdmin,
    async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const subscribers = await repo.listWaitlistSubscribers();
        res.status(200).json({ subscribers, total: subscribers.length });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/waitlist.csv',
    requireAdmin,
    async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const subscribers = await repo.listWaitlistSubscribers();
        const lines = [
          'id,email,subscribed_at',
          ...subscribers.map(
            (s) =>
              `${s.id},${escapeCsvCell(s.email)},${escapeCsvCell(s.createdAt)}`,
          ),
        ];
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          'attachment; filename="nook-notch-release-alerts.csv"',
        );
        res.status(200).send(`${lines.join('\r\n')}\r\n`);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/waitlist/:id',
    requireAdmin,
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const id = parsePositiveIntId(req.params.id);
        if (!id) {
          res.status(400).json({ error: 'Invalid subscriber id.' });
          return;
        }
        const deleted = await repo.deleteWaitlistSubscriber(id);
        if (!deleted) {
          res.status(404).json({ error: 'Subscriber not found.' });
          return;
        }
        res.status(200).json({ ok: true, id });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/feedback',
    requireAdmin,
    async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const entries = await repo.listFeedbackEntries();
        res.status(200).json({ entries, total: entries.length });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/feedback/:id',
    requireAdmin,
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const id = parsePositiveIntId(req.params.id);
        if (!id) {
          res.status(400).json({ error: 'Invalid feedback id.' });
          return;
        }
        const deleted = await repo.deleteFeedbackEntry(id);
        if (!deleted) {
          res.status(404).json({ error: 'Feedback entry not found.' });
          return;
        }
        res.status(200).json({ ok: true, id });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/wishlist',
    requireAdmin,
    async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const items = await repo.listWishlist({ category: 'all', voterHash: '' });
        res.status(200).json({ items, total: items.length });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/wishlist/:id',
    requireAdmin,
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const id = parsePositiveIntId(req.params.id);
        if (!id) {
          res.status(400).json({ error: 'Invalid wishlist item id.' });
          return;
        }
        const parsed = updateStatusSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Choose a valid roadmap status.' });
          return;
        }
        const updated = await repo.updateWishlistStatus(id, parsed.data.status as WishlistStatus);
        if (!updated) {
          res.status(404).json({ error: 'Wishlist item not found.' });
          return;
        }
        res.status(200).json({ item: updated });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/wishlist/:id',
    requireAdmin,
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const id = parsePositiveIntId(req.params.id);
        if (!id) {
          res.status(400).json({ error: 'Invalid wishlist item id.' });
          return;
        }
        const deleted = await repo.deleteWishlistItem(id);
        if (!deleted) {
          res.status(404).json({ error: 'Wishlist item not found.' });
          return;
        }
        res.status(200).json({ ok: true, id });
      } catch (err) {
        next(err);
      }
    },
  );

  router.use((_req: Request, res: Response): void => {
    res.status(404).json({ error: 'Admin endpoint not found.' });
  });

  return router;
}
