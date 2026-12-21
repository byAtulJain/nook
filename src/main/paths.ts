import { app } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';

export type RendererPage = 'notch' | 'dashboard' | 'capture' | 'tutorial';

export type RendererTarget =
  | { type: 'url'; url: string }
  | { type: 'file'; filePath: string };

export function getPreloadPath(): string {
  return path.resolve(__dirname, '../preload/preload.js');
}

export function getRendererTarget(page: RendererPage): RendererTarget {
  const devServerUrl = process.env.VITE_DEV_SERVER_URL?.trim();
  const htmlName = `index-${page}.html`;
  if (devServerUrl) {
    const normalizedBase = devServerUrl.replace(/\/+$/, '');
    return { type: 'url', url: `${normalizedBase}/${htmlName}` };
  }
  return {
    type: 'file',
    filePath: path.resolve(__dirname, '../renderer', htmlName),
  };
}

export function getAssetPath(...segments: string[]): string {
  const candidates = [
    path.resolve(__dirname, '../../assets', ...segments),
    path.join(app.getAppPath(), 'assets', ...segments),
    path.join(process.resourcesPath, 'assets', ...segments),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0];
}

export function getBridgeExecutablePath(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'bridge', 'nook-bridge.exe');
  }
  const candidates = [
    path.resolve(__dirname, '../../native/nook-bridge/bin/nook-bridge.exe'),
    path.resolve(app.getAppPath(), 'native/nook-bridge/bin/nook-bridge.exe'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0];
}

export function getBridgePythonScriptPath(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'bridge', 'bridge.py');
  }
  const candidates = [
    path.resolve(__dirname, '../../native/nook-bridge/bridge.py'),
    path.resolve(app.getAppPath(), 'native/nook-bridge/bridge.py'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0];
}
