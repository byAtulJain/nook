import { build } from 'esbuild';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const sharedOptions = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  external: ['electron'],
  sourcemap: true,
  logLevel: 'info',
  alias: {
    '@shared': resolve(rootDir, 'src/shared'),
  },
};

async function main() {
  await Promise.all([
    build({
      ...sharedOptions,
      entryPoints: [resolve(rootDir, 'src/main/index.ts')],
      outfile: resolve(rootDir, 'dist/main/index.js'),
    }),
    build({
      ...sharedOptions,
      entryPoints: [resolve(rootDir, 'src/preload/preload.ts')],
      outfile: resolve(rootDir, 'dist/preload/preload.js'),
    }),
  ]);
}

main().catch((err) => {
  console.error('[build-main] Failed:', err);
  process.exit(1);
});
