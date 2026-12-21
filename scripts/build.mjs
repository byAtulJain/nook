import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const skipBridge = args.has('--skip-bridge');
const buildDir = args.has('--dir');
const buildNsis = args.has('--nsis');
const buildPortable = args.has('--portable');
const buildAppx = args.has('--appx');

function runStep(label, command, cmdArgs) {
  console.log(`\n[build] === ${label} ===`);
  const result = spawnSync(command, cmdArgs, {
    cwd: rootDir,
    stdio: 'inherit',
    shell: false,
  });
  if (result.error) {
    console.error(`[build] ${label} failed to spawn:`, result.error);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(`[build] ${label} exited with code ${result.status}`);
    process.exit(result.status ?? 1);
  }
}

function resolvePackageBin(pkgName, binName = pkgName) {
  const pkgJsonPath = resolve(rootDir, 'node_modules', pkgName, 'package.json');
  if (!existsSync(pkgJsonPath)) {
    throw new Error(`Package ${pkgName} not installed at ${pkgJsonPath}`);
  }
  const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
  const relBin = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.[binName];
  if (!relBin) {
    throw new Error(`No bin entry "${binName}" found in ${pkgJsonPath}`);
  }
  return resolve(dirname(pkgJsonPath), relBin);
}

if (!skipBridge) {
  runStep('build:bridge', 'powershell.exe', [
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    resolve(rootDir, 'native/nook-bridge/build-bridge.ps1'),
  ]);
}

runStep('build:main', process.execPath, [resolve(rootDir, 'scripts/build-main.mjs')]);
runStep('build:renderer', process.execPath, [resolve(rootDir, 'scripts/build-renderer.mjs')]);

if (buildDir) {
  runStep('electron-builder (dir)', process.execPath, [
    resolvePackageBin('electron-builder'),
    '--win',
    '--dir',
    '--publish',
    'never',
  ]);
}

if (buildNsis) {
  runStep('electron-builder (nsis)', process.execPath, [
    resolvePackageBin('electron-builder'),
    '--win',
    'nsis',
    '--publish',
    'never',
  ]);
}

if (buildPortable) {
  runStep('electron-builder (portable)', process.execPath, [
    resolvePackageBin('electron-builder'),
    '--win',
    'portable',
    '--publish',
    'never',
  ]);
}

if (buildAppx) {
  runStep('electron-builder (appx)', process.execPath, [
    resolvePackageBin('electron-builder'),
    '--win',
    'appx',
    '--publish',
    'never',
  ]);
}

console.log('\n[build] Complete.');
