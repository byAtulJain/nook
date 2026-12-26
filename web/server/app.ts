import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import type { Repository } from './db/types';
import { createAdminRouter, type AdminRouterOptions } from './routes/admin';
import { createApiRouter, type ApiRouterOptions } from './routes/api';

export interface CreateAppOptions {
  clientDistDir?: string;
  api?: ApiRouterOptions;
  admin?: AdminRouterOptions;
}

function resolveClientDistDir(customDir?: string): string {
  if (customDir) return customDir;

  const candidates = [
    resolve(__dirname, '../client'),
    resolve(process.cwd(), 'dist/client'),
  ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0];
}

export function createApp(repo: Repository, options: CreateAppOptions = {}): Express {
  const app = express();
  const clientDistDir = resolveClientDistDir(options.clientDistDir);
  const useHttps = process.env.USE_HTTPS === 'true';

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(
    helmet({
      crossOriginEmbedderPolicy: false,
      hsts: useHttps ? undefined : false,
      crossOriginOpenerPolicy: useHttps ? { policy: 'same-origin' } : false,
      originAgentCluster: useHttps,
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: [
            "'self'",
            'https://get.microsoft.com',
            'https://www.googletagmanager.com',
          ],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: [
            "'self'",
            'data:',
            'blob:',
            'https://get.microsoft.com',
            'https://www.google-analytics.com',
            'https://*.google-analytics.com',
            'https://www.googletagmanager.com',
            'https://www.google.com',
          ],
          frameSrc: ['https://get.microsoft.com', 'https://apps.microsoft.com'],
          mediaSrc: ["'self'"],
          connectSrc: [
            "'self'",
            'https://get.microsoft.com',
            'https://apps.microsoft.com',
            'https://www.google-analytics.com',
            'https://*.google-analytics.com',
            'https://*.analytics.google.com',
            'https://www.googletagmanager.com',
            'https://www.google.com',
          ],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          ...(useHttps ? {} : { upgradeInsecureRequests: null }),
        },
      },
    }),
  );

  app.use(express.json({ limit: '64kb' }));

  app.use('/api/admin', createAdminRouter(repo, options.admin));
  app.use('/api', createApiRouter(repo, options.api));

  const assetsDir = resolve(clientDistDir, 'assets');
  const mediaDir = resolve(clientDistDir, 'media');

  if (existsSync(assetsDir)) {
    app.use(
      '/assets',
      express.static(assetsDir, {
        maxAge: 0,
        etag: true,
        lastModified: true,
        setHeaders: (res) => {
          res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
        },
      }),
    );
  }

  if (existsSync(mediaDir)) {
    const publicShareImages = new Set(['/hero-laptop-studio.png', '/nook-mascot.png']);

    app.use('/media', (req: Request, res: Response, next: NextFunction): void => {
      const fetchDest = String(req.headers['sec-fetch-dest'] || '').toLowerCase();
      const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
      const isPublicShareAsset = publicShareImages.has(req.path.toLowerCase());

      if (!isPublicShareAsset) {
        if (fetchDest === 'document' || fetchSite === 'cross-site') {
          res.status(403).type('text/plain').send('Direct access to media assets is disabled.');
          return;
        }
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      }

      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      next();
    });

    app.use(
      '/media',
      express.static(mediaDir, {
        maxAge: '7d',
        etag: true,
        lastModified: true,
      }),
    );
  }

  if (existsSync(clientDistDir)) {
    app.use(
      express.static(clientDistDir, {
        index: false,
        maxAge: '1h',
        etag: true,
      }),
    );
  }

  const indexHtmlPath = resolve(clientDistDir, 'index.html');

  app.get('*', (req: Request, res: Response, next: NextFunction): void => {
    if (req.path.startsWith('/api/') || req.path === '/api') {
      next();
      return;
    }
    if (!existsSync(indexHtmlPath)) {
      res.status(404).type('text/plain').send('Client bundle not built yet. Run npm run build.');
      return;
    }
    if (req.path === '/admin' || req.path.startsWith('/admin/')) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      res.setHeader('Cache-Control', 'no-store');
    } else {
      res.setHeader('Cache-Control', 'no-cache');
    }
    res.sendFile(indexHtmlPath);
  });

  // Error handler (handles malformed JSON payloads and unexpected server errors cleanly).
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    const syntaxErr = err as { status?: number; type?: string; message?: string };
    if (syntaxErr?.type === 'entity.parse.failed' || syntaxErr?.status === 400) {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }

    console.error(`[server] Unhandled error on ${req.method} ${req.originalUrl}:`, err);
    if (res.headersSent) return;
    res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}
