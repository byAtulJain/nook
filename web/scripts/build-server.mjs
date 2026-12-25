import { build } from 'esbuild';
import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const serverDir = resolve(rootDir, 'server');
const outDir = resolve(rootDir, 'dist/server');
const outDbDir = resolve(outDir, 'db');

async function main() {
  const entryFile = resolve(serverDir, 'index.ts');
  if (!existsSync(entryFile)) {
    throw new Error(`Server entry not found: ${entryFile}`);
  }

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDbDir, { recursive: true });

  await build({
    entryPoints: [entryFile],
    outfile: resolve(outDir, 'index.js'),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    packages: 'external',
    sourcemap: true,
    logLevel: 'info',
  });

  for (const sqlFile of ['schema.sql', 'seed.sql']) {
    const src = resolve(serverDir, 'db', sqlFile);
    if (!existsSync(src)) {
      throw new Error(`Required SQL file missing: ${src}`);
    }
    copyFileSync(src, resolve(outDbDir, sqlFile));
  }

  console.log('[build-server] Built dist/server/index.js and copied db/{schema,seed}.sql');
}

main().catch((err) => {
  console.error('[build-server] Failed:', err);
  process.exit(1);
});
