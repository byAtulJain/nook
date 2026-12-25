import { build } from 'esbuild';
import { copyFileSync, cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const clientDir = resolve(rootDir, 'client');
const publicDir = resolve(clientDir, 'public');
const outDir = resolve(rootDir, 'dist/client');
const assetsOutDir = resolve(outDir, 'assets');

const isDev = process.argv.includes('--dev') || process.env.NODE_ENV === 'development';
const wantSourcemap = isDev || process.argv.includes('--sourcemap');

async function main() {
  const entryFile = resolve(clientDir, 'main.tsx');
  const htmlFile = resolve(clientDir, 'index.html');

  if (!existsSync(entryFile)) {
    throw new Error(`Client entry not found: ${entryFile}`);
  }
  if (!existsSync(htmlFile)) {
    throw new Error(`Client HTML template not found: ${htmlFile}`);
  }

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(assetsOutDir, { recursive: true });

  await build({
    entryPoints: [entryFile],
    outfile: resolve(assetsOutDir, 'app.js'),
    bundle: true,
    platform: 'browser',
    format: 'esm',
    jsx: 'automatic',
    target: ['es2022', 'chrome115', 'safari16', 'firefox115'],
    minify: !isDev,
    sourcemap: wantSourcemap,
    legalComments: 'none',
    logLevel: 'info',
    define: {
      'process.env.NODE_ENV': JSON.stringify(isDev ? 'development' : 'production'),
    },
    publicPath: '/assets',
    assetNames: '[name]-[hash]',
    loader: {
      '.png': 'file',
      '.jpg': 'file',
      '.jpeg': 'file',
      '.webp': 'file',
      '.svg': 'dataurl',
      '.ico': 'file',
      '.woff': 'file',
      '.woff2': 'file',
    },
  });

  // Ensure app.css always exists even if styles were not imported via JS.
  const cssOut = resolve(assetsOutDir, 'app.css');
  if (!existsSync(cssOut)) {
    writeFileSync(cssOut, '', 'utf8');
  }

  copyFileSync(htmlFile, resolve(outDir, 'index.html'));

  if (existsSync(publicDir)) {
    cpSync(publicDir, outDir, { recursive: true, force: true });
  }

  console.log('[build-client] Built dist/client/assets/app.{js,css}, index.html, and public assets');
}

main().catch((err) => {
  console.error('[build-client] Failed:', err);
  process.exit(1);
});
