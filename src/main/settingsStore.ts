import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  DEFAULT_HOTKEYS,
  DEFAULT_PINNED_APPS,
  createDefaultSettings,
} from '../shared/defaults';
import type {
  HotkeyConfig,
  NookSettings,
  NookSettingsPatch,
  PinnedApp,
  ThemeMode,
} from '../shared/types';

export interface SettingsStoreOptions {
  filePath: string;
  defaultCaptureDir: string;
  onLoginItemSync?: (openAtLogin: boolean) => void;
}

type SettingsListener = (settings: NookSettings) => void;

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.round(value)));
}

function sanitizeTheme(value: unknown, fallback: ThemeMode): ThemeMode {
  return value === 'dark' || value === 'light' ? value : fallback;
}

function sanitizeHotkeys(raw: unknown, fallback: HotkeyConfig): HotkeyConfig {
  const obj = typeof raw === 'object' && raw !== null ? (raw as Partial<HotkeyConfig>) : {};
  const str = (val: unknown, fb: string): string =>
    typeof val === 'string' && val.trim().length > 0 ? val.trim() : fb;
  return {
    toggleChord: str(obj.toggleChord, fallback.toggleChord),
    mode1: str(obj.mode1, fallback.mode1),
    mode2: str(obj.mode2, fallback.mode2),
    mode3: str(obj.mode3, fallback.mode3),
    mode4: str(obj.mode4, fallback.mode4),
    paste1: str(obj.paste1, fallback.paste1),
    paste2: str(obj.paste2, fallback.paste2),
    paste3: str(obj.paste3, fallback.paste3),
    paused: typeof obj.paused === 'boolean' ? obj.paused : fallback.paused,
  };
}

function sanitizePinnedApps(raw: unknown, fallback: PinnedApp[]): PinnedApp[] {
  if (!Array.isArray(raw)) {
    return fallback.map((item) => ({ ...item }));
  }
  const seen = new Set<string>();
  const cleaned: PinnedApp[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<PinnedApp>;
    const target = typeof rec.target === 'string' ? rec.target.trim() : '';
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    if (!target || !name) continue;
    const id =
      typeof rec.id === 'string' && rec.id.trim().length > 0
        ? rec.id.trim()
        : `app-${cleaned.length + 1}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const entry: PinnedApp = { id, name, target };
    if (typeof rec.iconDataUrl === 'string' && rec.iconDataUrl.length > 0) {
      entry.iconDataUrl = rec.iconDataUrl;
    }
    cleaned.push(entry);
  }
  return cleaned;
}

export function writeFileAtomicSync(filePath: string, content: string): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tempPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
  fs.writeFileSync(tempPath, content, 'utf8');
  try {
    fs.renameSync(tempPath, filePath);
  } catch {
    // Windows antivirus / indexer can transiently hold target file during rename
    fs.copyFileSync(tempPath, filePath);
    try {
      fs.unlinkSync(tempPath);
    } catch {
      // Ignore temp cleanup errors
    }
  }
}

export class SettingsStore {
  private readonly filePath: string;
  private readonly defaultCaptureDir: string;
  private readonly onLoginItemSync?: (openAtLogin: boolean) => void;
  private readonly listeners = new Set<SettingsListener>();
  private settings: NookSettings;

  constructor(options: SettingsStoreOptions) {
    this.filePath = options.filePath;
    this.defaultCaptureDir = options.defaultCaptureDir;
    this.onLoginItemSync = options.onLoginItemSync;
    this.settings = this.loadFromDisk();
  }

  private buildDefaults(): NookSettings {
    const base = createDefaultSettings();
    return {
      ...base,
      captureDir: this.defaultCaptureDir,
      quickFolderDir: this.defaultCaptureDir,
      hotkeys: { ...DEFAULT_HOTKEYS },
      pinnedApps: DEFAULT_PINNED_APPS.map((app) => ({ ...app })),
    };
  }

  private mergeSettings(base: NookSettings, raw: unknown): NookSettings {
    const obj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
    const captureDir =
      typeof obj.captureDir === 'string' && obj.captureDir.trim().length > 0
        ? obj.captureDir.trim()
        : base.captureDir || this.defaultCaptureDir;
    const quickFolderDir =
      typeof obj.quickFolderDir === 'string' && obj.quickFolderDir.trim().length > 0
        ? obj.quickFolderDir.trim()
        : base.quickFolderDir || this.defaultCaptureDir;
    const displayId =
      obj.displayId === null
        ? null
        : typeof obj.displayId === 'number' && Number.isFinite(obj.displayId)
          ? obj.displayId
          : base.displayId;

    return {
      theme: sanitizeTheme(obj.theme, base.theme),
      displayId,
      launchAtStartup:
        typeof obj.launchAtStartup === 'boolean' ? obj.launchAtStartup : base.launchAtStartup,
      captureDir,
      quickFolderDir,
      autoPasteMode1:
        typeof obj.autoPasteMode1 === 'boolean' ? obj.autoPasteMode1 : base.autoPasteMode1,
      hoverExpandEnabled:
        typeof obj.hoverExpandEnabled === 'boolean'
          ? obj.hoverExpandEnabled
          : base.hoverExpandEnabled,
      hoverCollapseDelayMs: clampInt(obj.hoverCollapseDelayMs, base.hoverCollapseDelayMs, 50, 3000),
      focusMinutes: clampInt(obj.focusMinutes, base.focusMinutes, 1, 180),
      breakMinutes: clampInt(obj.breakMinutes, base.breakMinutes, 1, 60),
      onboardingCompleted:
        typeof obj.onboardingCompleted === 'boolean'
          ? obj.onboardingCompleted
          : base.onboardingCompleted,
      hotkeys: sanitizeHotkeys(obj.hotkeys, base.hotkeys),
      pinnedApps: sanitizePinnedApps(obj.pinnedApps, base.pinnedApps),
    };
  }

  private loadFromDisk(): NookSettings {
    const defaults = this.buildDefaults();
    try {
      if (!fs.existsSync(this.filePath)) {
        return defaults;
      }
      const rawText = fs.readFileSync(this.filePath, 'utf8');
      const parsed: unknown = JSON.parse(rawText);
      return this.mergeSettings(defaults, parsed);
    } catch {
      return defaults;
    }
  }

  private clone(src: NookSettings): NookSettings {
    return {
      ...src,
      hotkeys: { ...src.hotkeys },
      pinnedApps: src.pinnedApps.map((app) => ({ ...app })),
    };
  }

  private persist(): void {
    try {
      writeFileAtomicSync(this.filePath, JSON.stringify(this.settings, null, 2));
    } catch (err) {
      console.error('[SettingsStore] Failed to persist settings:', err);
    }
  }

  private notify(): void {
    const snapshot = this.get();
    for (const listener of this.listeners) {
      try {
        listener(snapshot);
      } catch (err) {
        console.error('[SettingsStore] Listener error:', err);
      }
    }
  }

  private syncLoginItem(openAtLogin: boolean): void {
    if (!this.onLoginItemSync) return;
    try {
      this.onLoginItemSync(openAtLogin);
    } catch (err) {
      console.warn('[SettingsStore] Login item sync skipped:', err);
    }
  }

  get(): NookSettings {
    return this.clone(this.settings);
  }

  update(patch: NookSettingsPatch): NookSettings {
    const prevLaunchAtStartup = this.settings.launchAtStartup;
    const mergedRaw: Record<string, unknown> = {
      ...this.settings,
      ...patch,
      hotkeys: patch.hotkeys
        ? { ...this.settings.hotkeys, ...patch.hotkeys }
        : { ...this.settings.hotkeys },
    };
    // Allow clearing captureDir/quickFolderDir back to default by passing empty string
    if (patch.captureDir === '') {
      mergedRaw.captureDir = this.defaultCaptureDir;
    }
    if (patch.quickFolderDir === '') {
      mergedRaw.quickFolderDir = this.defaultCaptureDir;
    }

    this.settings = this.mergeSettings(this.settings, mergedRaw);
    this.persist();

    if (this.settings.launchAtStartup !== prevLaunchAtStartup) {
      this.syncLoginItem(this.settings.launchAtStartup);
    }

    this.notify();
    return this.get();
  }

  reset(): NookSettings {
    this.settings = this.buildDefaults();
    this.persist();
    this.syncLoginItem(this.settings.launchAtStartup);
    this.notify();
    return this.get();
  }

  ensureCaptureDir(): string {
    const dir = this.settings.captureDir || this.defaultCaptureDir;
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return dir;
  }

  ensureQuickFolderDir(): string {
    const dir = this.settings.quickFolderDir || this.settings.captureDir || this.defaultCaptureDir;
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return dir;
  }

  subscribe(listener: SettingsListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
