import { createApp, type CreateAppOptions } from './app';
import { MemoryRepository, PostgresRepository } from './db/repository';
import type { Repository } from './db/types';

export { createApp, type CreateAppOptions };

export function createRepositoryFromEnv(): Repository {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const isProd = process.env.NODE_ENV === 'production';

  if (databaseUrl) {
    return new PostgresRepository(databaseUrl);
  }

  if (isProd) {
    throw new Error(
      'DATABASE_URL environment variable is required when NODE_ENV=production.',
    );
  }

  console.warn(
    '[server] DATABASE_URL not set — running with in-memory repository (development preview only).',
  );
  return new MemoryRepository();
}

export async function startServer(): Promise<void> {
  const port = Number.parseInt(process.env.PORT || '3000', 10);
  const host = process.env.HOST || '0.0.0.0';

  const repo = createRepositoryFromEnv();
  await repo.init();

  const app = createApp(repo);
  const server = app.listen(port, host, () => {
    console.log(
      `[server] Nook Notch web listening on http://${host}:${port} (storage=${repo.storage})`,
    );
  });

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[server] Received ${signal}, shutting down gracefully...`);

    const forceTimer = setTimeout(() => {
      console.error('[server] Graceful shutdown timed out; forcing exit.');
      process.exit(1);
    }, 10_000);
    forceTimer.unref();

    server.close(async (closeErr) => {
      try {
        await repo.close();
      } catch (dbErr) {
        console.error('[server] Error closing repository:', dbErr);
      }
      if (closeErr) {
        console.error('[server] Error closing HTTP server:', closeErr);
        process.exit(1);
      }
      process.exit(0);
    });
    server.closeIdleConnections();
  };

  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
}

if (require.main === module && process.env.NODE_ENV !== 'test') {
  startServer().catch((err) => {
    console.error('[server] Fatal startup error:', err);
    process.exit(1);
  });
}
