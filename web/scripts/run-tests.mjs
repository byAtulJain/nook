import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const testsDir = resolve(rootDir, 'tests');

async function main() {
  const testFiles = readdirSync(testsDir)
    .filter((file) => /\.test\.(ts|js|mjs)$/.test(file))
    .sort();

  if (testFiles.length === 0) {
    console.error('[test] No test files found in web/tests/');
    process.exit(1);
  }

  const bundleDir = join(tmpdir(), `nook-web-tests-${process.pid}-${Date.now()}`);
  mkdirSync(bundleDir, { recursive: true });

  try {
    const builtFiles = [];
    for (const file of testFiles) {
      const entry = resolve(testsDir, file);
      const outFile = join(bundleDir, `${file.replace(/\.[^.]+$/, '')}.cjs`);

      await build({
        entryPoints: [entry],
        outfile: outFile,
        bundle: true,
        platform: 'node',
        target: 'node22',
        format: 'cjs',
        packages: 'external',
        sourcemap: 'inline',
        logLevel: 'silent',
      });

      builtFiles.push(outFile);
    }

    const nodeModulesPath = resolve(rootDir, 'node_modules');
    const existingNodePath = process.env.NODE_PATH ? `${delimiter}${process.env.NODE_PATH}` : '';

    execFileSync(process.execPath, ['--test', '--test-reporter=spec', ...builtFiles], {
      cwd: rootDir,
      stdio: 'inherit',
      env: {
        ...process.env,
        NODE_ENV: 'test',
        NOOK_WEB_ROOT: rootDir,
        NODE_PATH: `${nodeModulesPath}${existingNodePath}`,
      },
    });
  } finally {
    rmSync(bundleDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  if (typeof err?.status === 'number') {
    process.exit(err.status);
  }
  console.error('[test] Runner failed:', err);
  process.exit(1);
});
