import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tscBin = resolve(rootDir, 'node_modules/typescript/bin/tsc');

if (!existsSync(tscBin)) {
  console.error('[typecheck] TypeScript compiler not found. Run npm install in web/ first.');
  process.exit(1);
}

const args = new Set(process.argv.slice(2));
const runClient = args.size === 0 || args.has('--client');
const runServer = args.size === 0 || args.has('--server');

function checkProject(configName) {
  console.log(`[typecheck] Checking ${configName}...`);
  execFileSync(process.execPath, [tscBin, '-p', configName, '--noEmit'], {
    cwd: rootDir,
    stdio: 'inherit',
  });
}

try {
  if (runClient) checkProject('tsconfig.json');
  if (runServer) checkProject('tsconfig.server.json');
  console.log('[typecheck] Passed with 0 errors.');
} catch (err) {
  process.exit(typeof err?.status === 'number' ? err.status : 1);
}
