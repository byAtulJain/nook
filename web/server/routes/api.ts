import { createHash } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  FEEDBACK_TOPICS,
  WISHLIST_CATEGORIES,
  type AnalyticsDeviceType,
  type Repository,
  type WishlistCategory,
} from '../db/types';

export interface ApiRouterOptions {
  /** Max POST requests per IP within `rateLimitWindowMs`. Defaults to 60. */
  rateLimitMax?: number;
  /** Rate limit window in milliseconds. Defaults to 60_000 (1 minute). */
  rateLimitWindowMs?: number;
}

const createWishlistSchema = z.object({
  title: z
    .string({ required_error: 'Feature title is required.' })
    .trim()
    .min(4, 'Title must be at least 4 characters.')
    .max(120, 'Title must be at most 120 characters.'),
  description: z
    .string({ required_error: 'Feature description is required.' })
    .trim()
    .min(10, 'Description must be at least 10 characters.')
    .max(600, 'Description must be at most 600 characters.'),
  category: z.enum(WISHLIST_CATEGORIES, {
    errorMap: () => ({ message: 'Choose a valid Nook Notch category.' }),
  }),
  authorName: z
    .string()
    .trim()
    .max(60, 'Author name must be at most 60 characters.')
    .optional(),
});

const waitlistSchema = z.object({
  email: z
    .string({ required_error: 'Email address is required.' })
    .trim()
    .email('Enter a valid email address.')
    .max(254, 'Email address is too long.'),
});

const feedbackSchema = z.object({
  name: z.string().trim().max(80, 'Name must be at most 80 characters.').optional(),
  email: z
    .union([
      z.literal(''),
      z
        .string()
        .trim()
        .email('Enter a valid email address.')
        .max(254, 'Email address is too long.'),
    ])
    .optional(),
  topic: z.enum(FEEDBACK_TOPICS, {
    errorMap: () => ({ message: 'Choose a valid feedback topic.' }),
  }),
  message: z
    .string({ required_error: 'Feedback message is required.' })
    .trim()
    .min(6, 'Message must be at least 6 characters.')
    .max(2000, 'Message must be at most 2000 characters.'),
});

const categoryFilterSchema = z.enum(['all', ...WISHLIST_CATEGORIES]);

const analyticsEventSchema = z.object({
  eventName: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9_]+$/i, 'Invalid event name.'),
  path: z.string().trim().max(160).optional(),
  referrer: z.string().trim().max(400).optional(),
  meta: z
    .record(z.union([z.string().max(120), z.number().finite(), z.boolean()]))
    .optional(),
});

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function parseUserAgent(ua: string): {
  deviceType: AnalyticsDeviceType;
  osName: string;
  browserName: string;
} {
  const lower = ua.toLowerCase();

  let deviceType: AnalyticsDeviceType = 'desktop';
  if (/ipad|tablet|playbook|silk|(android(?!.*mobi))/i.test(ua)) {
    deviceType = 'tablet';
  } else if (/mobi|iphone|ipod|android.*mobile|windows phone/i.test(ua)) {
    deviceType = 'mobile';
  }

  let osName = 'Other';
  if (lower.includes('windows')) osName = 'Windows';
  else if (lower.includes('iphone') || lower.includes('ipad') || lower.includes('ios')) osName = 'iOS';
  else if (lower.includes('android')) osName = 'Android';
  else if (lower.includes('mac os') || lower.includes('macintosh')) osName = 'macOS';
  else if (lower.includes('linux')) osName = 'Linux';

  let browserName = 'Other';
  if (lower.includes('edg/')) browserName = 'Edge';
  else if (lower.includes('opr/') || lower.includes('opera')) browserName = 'Opera';
  else if (lower.includes('firefox/')) browserName = 'Firefox';
  else if (lower.includes('chrome/') || lower.includes('crios/')) browserName = 'Chrome';
  else if (lower.includes('safari/')) browserName = 'Safari';

  return { deviceType, osName, browserName };
}

function parseReferrerHost(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const host = new URL(raw).hostname.toLowerCase().replace(/^www\./, '');
    if (!host || host === 'nooknotch.site' || host === 'localhost' || host === '127.0.0.1') {
      return null;
    }
    return host.slice(0, 120);
  } catch {
    return null;
  }
}

function deriveDailyVisitorHash(req: Request): string {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const ua = req.header('user-agent') || '';
  const day = new Date().toISOString().slice(0, 10);
  return sha256(`visit:${day}|${ip}|${ua}`);
}

export function deriveVoterHash(req: Request): string {
  const headerToken = req.header('x-nook-voter')?.trim();
  if (headerToken && headerToken.length >= 4 && headerToken.length <= 128) {
    return sha256(`voter:${headerToken}`);
  }
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const ua = req.header('user-agent') || '';
  return sha256(`anon:${ip}|${ua}`);
}

interface RateBucket {
  count: number;
  resetAt: number;
}

function createPostRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, RateBucket>();

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) {
        buckets.delete(key);
      }
    }
  }, Math.max(windowMs, 30_000));
  cleanupTimer.unref();

  return (req: Request, res: Response, next: NextFunction): void => {
    if (maxRequests <= 0) {
      next();
      return;
    }

    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${ip}:${req.path}`;
    const now = Date.now();

    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;
    res.setHeader('X-RateLimit-Limit', String(maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, maxRequests - bucket.count)));

    if (bucket.count > maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: 'Too many requests. Please pause a moment and try again.',
      });
      return;
    }

    next();
  };
}

function firstZodError(err: z.ZodError): string {
  return err.issues[0]?.message || 'Invalid request payload.';
}

export function createApiRouter(repo: Repository, options: ApiRouterOptions = {}): Router {
  const router = Router();
  const postLimiter = createPostRateLimiter(
    options.rateLimitMax ?? 60,
    options.rateLimitWindowMs ?? 60_000,
  );
  const analyticsLimiter = createPostRateLimiter(
    Math.max(180, (options.rateLimitMax ?? 60) * 3),
    options.rateLimitWindowMs ?? 60_000,
  );

  router.get('/health', async (_req: Request, res: Response): Promise<void> => {
    const healthy = await repo.ping();
    const payload = {
      ok: healthy,
      service: 'nook-notch-web',
      storage: repo.storage,
      timestamp: new Date().toISOString(),
    };
    if (!healthy) {
      res.status(503).json({ ...payload, error: 'Database connectivity check failed.' });
      return;
    }
    res.status(200).json(payload);
  });

  router.get('/wishlist', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const rawCategory =
        typeof req.query.category === 'string' && req.query.category.trim().length > 0
          ? req.query.category.trim()
          : 'all';

      const parsedCategory = categoryFilterSchema.safeParse(rawCategory);
      if (!parsedCategory.success) {
        res.status(400).json({ error: 'Invalid category filter.' });
        return;
      }

      const voterHash = deriveVoterHash(req);
      const items = await repo.listWishlist({
        category: parsedCategory.data as WishlistCategory | 'all',
        voterHash,
      });

      res.status(200).json({ items, total: items.length });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/wishlist',
    postLimiter,
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const parsed = createWishlistSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: firstZodError(parsed.error) });
          return;
        }

        const voterHash = deriveVoterHash(req);
        const authorName =
          parsed.data.authorName && parsed.data.authorName.length > 0
            ? parsed.data.authorName
            : 'Community';

        const item = await repo.createWishlistItem({
          title: parsed.data.title,
          description: parsed.data.description,
          category: parsed.data.category,
          authorName,
          voterHash,
        });

        res.status(201).json({ item });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/wishlist/:id/upvote',
    postLimiter,
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
        if (!rawId || !/^\d+$/.test(rawId)) {
          res.status(400).json({ error: 'Invalid wishlist item id.' });
          return;
        }

        const itemId = Number.parseInt(rawId, 10);
        if (!Number.isSafeInteger(itemId) || itemId <= 0) {
          res.status(400).json({ error: 'Invalid wishlist item id.' });
          return;
        }

        const voterHash = deriveVoterHash(req);
        const result = await repo.toggleUpvote(itemId, voterHash);
        if (!result) {
          res.status(404).json({ error: 'Wishlist item not found.' });
          return;
        }

        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/waitlist',
    postLimiter,
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const parsed = waitlistSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: firstZodError(parsed.error) });
          return;
        }

        const { alreadySubscribed } = await repo.addWaitlistSubscriber(parsed.data.email);
        const message = alreadySubscribed
          ? "You're already subscribed — we'll notify you when major Nook Notch updates ship."
          : "Subscribed! You'll get quiet release alerts when major Nook Notch updates ship.";

        res.status(201).json({
          ok: true,
          alreadySubscribed,
          message,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/feedback',
    postLimiter,
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const parsed = feedbackSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: firstZodError(parsed.error) });
          return;
        }

        const name = parsed.data.name && parsed.data.name.length > 0 ? parsed.data.name : null;
        const email =
          parsed.data.email && parsed.data.email.length > 0
            ? parsed.data.email.toLowerCase()
            : null;

        const { id } = await repo.createFeedback({
          name,
          email,
          topic: parsed.data.topic,
          message: parsed.data.message,
        });

        res.status(201).json({
          ok: true,
          id,
          message: 'Thank you! Your feedback has been saved for the Nook Notch team.',
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/analytics/event',
    analyticsLimiter,
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const parsed = analyticsEventSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: firstZodError(parsed.error) });
          return;
        }

        const rawPath = parsed.data.path || '/';
        // Never pollute public analytics with admin route visits
        if (rawPath.startsWith('/admin')) {
          res.status(204).end();
          return;
        }

        const ua = req.header('user-agent') || '';
        const { deviceType, osName, browserName } = parseUserAgent(ua);
        const referrerHost = parseReferrerHost(parsed.data.referrer || req.header('referer'));
        const rawCountry =
          req.header('cf-ipcountry') || req.header('x-vercel-ip-country') || '';
        const countryCode = /^[A-Za-z]{2}$/.test(rawCountry.trim())
          ? rawCountry.trim().toUpperCase()
          : null;

        const metaEntries = Object.entries(parsed.data.meta ?? {}).slice(0, 10);
        const meta: Record<string, string | number | boolean> = {};
        for (const [k, v] of metaEntries) {
          if (/^[a-z0-9_]{1,32}$/i.test(k)) {
            meta[k] = v;
          }
        }

        await repo.recordAnalyticsEvent({
          eventName: parsed.data.eventName.toLowerCase(),
          visitorHash: deriveDailyVisitorHash(req),
          path: rawPath.startsWith('/') ? rawPath.slice(0, 160) : '/',
          referrerHost,
          deviceType,
          osName,
          browserName,
          countryCode,
          meta,
        });

        res.status(202).json({ ok: true });
      } catch (err) {
        next(err);
      }
    },
  );

  router.use((_req: Request, res: Response): void => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return router;
}
