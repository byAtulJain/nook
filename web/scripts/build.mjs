import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(scriptsDir, '..');

function runScript(filename) {
  execFileSync(process.execPath, [resolve(scriptsDir, filename), ...process.argv.slice(2)], {
    cwd: rootDir,
    stdio: 'inherit',
  });
}

try {
  runScript('build-client.mjs');
  runScript('build-server.mjs');
} catch (err) {
  process.exit(typeof err?.status === 'number' ? err.status : 1);
}
