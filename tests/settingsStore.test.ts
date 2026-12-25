import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsStore } from '../src/main/settingsStore';
import {
  DEFAULT_HOTKEYS,
  DEFAULT_PINNED_APPS,
  HOTKEY_DEFAULTS_VERSION,
} from '../src/shared/defaults';

describe('SettingsStore', () => {
  let tmpDir: string;
  let settingsFilePath: string;
  let defaultCaptureDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nook-settings-test-'));
    settingsFilePath = path.join(tmpDir, 'settings.json');
    defaultCaptureDir = path.join(tmpDir, 'Pictures', 'Nook Captures');
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('resolves default settings and default capture/quick folder directories when no file exists', () => {
    const store = new SettingsStore({
      filePath: settingsFilePath,
      defaultCaptureDir,
    });

    const settings = store.get();
    expect(settings.theme).toBe('light');
    expect(settings.position).toBe('top');
    expect(settings.captureDir).toBe(defaultCaptureDir);
    expect(settings.quickFolderDir).toBe(defaultCaptureDir);
    expect(settings.hotkeys).toEqual(DEFAULT_HOTKEYS);
    expect(settings.hotkeys).toEqual({
      toggleChord: 'Ctrl+Alt',
      mode1: 'Ctrl+Alt+1',
      mode2: 'Ctrl+Alt+2',
      mode3: 'Ctrl+Alt+3',
      mode4: 'Ctrl+Alt+4',
      paste1: 'Alt+1',
      paste2: 'Alt+2',
      paste3: 'Alt+3',
      positionLeft: 'Ctrl+Alt+Left',
      positionTop: 'Ctrl+Alt+Up',
      positionRight: 'Ctrl+Alt+Right',
      paused: false,
    });
    expect(settings.hotkeyDefaultsVersion).toBe(HOTKEY_DEFAULTS_VERSION);
    expect(settings.pinnedApps).toEqual(DEFAULT_PINNED_APPS);
    expect(settings.focusMinutes).toBe(25);
    expect(settings.breakMinutes).toBe(5);
    expect(settings.onboardingCompleted).toBe(false);
  });

  it('merges partial persisted settings with defaults and sanitizes invalid values', () => {
    fs.writeFileSync(
      settingsFilePath,
      JSON.stringify({
        theme: 'invalid-theme',
        focusMinutes: 999,
        breakMinutes: -5,
        hoverCollapseDelayMs: 10,
        hotkeys: {
          mode1: 'Ctrl+Shift+1',
        },
        captureDir: '',
      }),
      'utf8'
    );

    const store = new SettingsStore({
      filePath: settingsFilePath,
      defaultCaptureDir,
    });

    const settings = store.get();
    expect(settings.theme).toBe('light');
    expect(settings.focusMinutes).toBe(180);
    expect(settings.breakMinutes).toBe(1);
    expect(settings.hoverCollapseDelayMs).toBe(50);
    expect(settings.captureDir).toBe(defaultCaptureDir);
    expect(settings.hotkeys).toEqual({
      ...DEFAULT_HOTKEYS,
      mode1: 'Ctrl+Shift+1',
    });
  });

  it('recovers cleanly from corrupt JSON on disk', () => {
    fs.writeFileSync(settingsFilePath, '{not-valid-json', 'utf8');

    const store = new SettingsStore({
      filePath: settingsFilePath,
      defaultCaptureDir,
    });

    expect(store.get().theme).toBe('light');
    expect(store.get().captureDir).toBe(defaultCaptureDir);
  });

  it('persists updates atomically, merges hotkey patches, and invokes login item sync safely', () => {
    const syncSpy = vi.fn((openAtLogin: boolean) => {
      if (openAtLogin) {
        throw new Error('Simulated dev login-item restriction');
      }
    });

    const store = new SettingsStore({
      filePath: settingsFilePath,
      defaultCaptureDir,
      onLoginItemSync: syncSpy,
    });

    const updated = store.update({
      theme: 'dark',
      launchAtStartup: true,
      autoPasteMode1: false,
      hotkeys: {
        paused: true,
        toggleChord: 'Ctrl+Alt+Space',
      },
    });

    expect(updated.theme).toBe('dark');
    expect(updated.launchAtStartup).toBe(true);
    expect(updated.autoPasteMode1).toBe(false);
    expect(updated.hotkeys).toEqual({
      toggleChord: 'Ctrl+Alt+Space',
      mode1: DEFAULT_HOTKEYS.mode1,
      mode2: DEFAULT_HOTKEYS.mode2,
      mode3: DEFAULT_HOTKEYS.mode3,
      mode4: DEFAULT_HOTKEYS.mode4,
      paste1: DEFAULT_HOTKEYS.paste1,
      paste2: DEFAULT_HOTKEYS.paste2,
      paste3: DEFAULT_HOTKEYS.paste3,
      positionLeft: DEFAULT_HOTKEYS.positionLeft,
      positionTop: DEFAULT_HOTKEYS.positionTop,
      positionRight: DEFAULT_HOTKEYS.positionRight,
      paused: true,
    });
    expect(syncSpy).toHaveBeenCalledTimes(1);
    expect(syncSpy).toHaveBeenCalledWith(true);

    // Reload from disk in a fresh instance
    const reloaded = new SettingsStore({
      filePath: settingsFilePath,
      defaultCaptureDir,
    });
    expect(reloaded.get()).toEqual(updated);

    // Reset restores defaults and persists
    const reset = reloaded.reset();
    expect(reset.theme).toBe('light');
    expect(reset.launchAtStartup).toBe(false);
    expect(reset.hotkeys).toEqual(DEFAULT_HOTKEYS);
  });

  it('creates capture and quick folder directories on demand', () => {
    const store = new SettingsStore({
      filePath: settingsFilePath,
      defaultCaptureDir,
    });

    expect(fs.existsSync(defaultCaptureDir)).toBe(false);
    const createdCaptureDir = store.ensureCaptureDir();
    expect(createdCaptureDir).toBe(defaultCaptureDir);
    expect(fs.existsSync(defaultCaptureDir)).toBe(true);

    const customQuickDir = path.join(tmpDir, 'CustomQuick');
    store.update({ quickFolderDir: customQuickDir });
    const createdQuickDir = store.ensureQuickFolderDir();
    expect(createdQuickDir).toBe(customQuickDir);
    expect(fs.existsSync(customQuickDir)).toBe(true);
  });

  it('migrates legacy settings.json without paste1..3 to v2 defaults and persists custom paste shortcuts across reloads', () => {
    fs.writeFileSync(
      settingsFilePath,
      JSON.stringify({
        theme: 'dark',
        autoPasteMode1: false,
        focusMinutes: 40,
        hotkeys: {
          toggleChord: 'Ctrl+Alt',
          mode1: 'Alt+1',
          mode2: 'Alt+2',
          mode3: 'Alt+3',
          paused: false,
        },
      }),
      'utf8'
    );

    const store = new SettingsStore({
      filePath: settingsFilePath,
      defaultCaptureDir,
    });

    const migrated = store.get();
    expect(migrated.theme).toBe('dark');
    expect(migrated.autoPasteMode1).toBe(false);
    expect(migrated.focusMinutes).toBe(40);
    expect(migrated.hotkeyDefaultsVersion).toBe(2);
    expect(migrated.hotkeys).toEqual({
      toggleChord: 'Ctrl+Alt',
      mode1: 'Ctrl+Alt+1',
      mode2: 'Ctrl+Alt+2',
      mode3: 'Ctrl+Alt+3',
      mode4: 'Ctrl+Alt+4',
      paste1: 'Alt+1',
      paste2: 'Alt+2',
      paste3: 'Alt+3',
      positionLeft: 'Ctrl+Alt+Left',
      positionTop: 'Ctrl+Alt+Up',
      positionRight: 'Ctrl+Alt+Right',
      paused: false,
    });

    const updated = store.update({
      hotkeys: {
        paste1: ' Alt+Numpad1 ',
        paste2: 'Ctrl+Shift+2',
        paste3: 'Alt+Shift+9',
      },
    });
    expect(updated.hotkeys.paste1).toBe('Alt+Numpad1');
    expect(updated.hotkeys.paste2).toBe('Ctrl+Shift+2');
    expect(updated.hotkeys.paste3).toBe('Alt+Shift+9');

    // Blank update should preserve previous valid binding rather than writing empty string
    const sanitized = store.update({
      hotkeys: {
        paste2: '   ',
      },
    });
    expect(sanitized.hotkeys.paste2).toBe('Ctrl+Shift+2');

    const reloaded = new SettingsStore({
      filePath: settingsFilePath,
      defaultCaptureDir,
    });
    expect(reloaded.get().hotkeys).toEqual({
      toggleChord: 'Ctrl+Alt',
      mode1: 'Ctrl+Alt+1',
      mode2: 'Ctrl+Alt+2',
      mode3: 'Ctrl+Alt+3',
      mode4: 'Ctrl+Alt+4',
      paste1: 'Alt+Numpad1',
      paste2: 'Ctrl+Shift+2',
      paste3: 'Alt+Shift+9',
      positionLeft: 'Ctrl+Alt+Left',
      positionTop: 'Ctrl+Alt+Up',
      positionRight: 'Ctrl+Alt+Right',
      paused: false,
    });

    const reset = reloaded.reset();
    expect(reset.hotkeys.paste1).toBe('Alt+1');
    expect(reset.hotkeys.paste2).toBe('Alt+2');
    expect(reset.hotkeys.paste3).toBe('Alt+3');
  });

  it('migrates existing settings.json without mode4 to Ctrl+Alt+4 and persists custom mode4 shortcuts', () => {
    fs.writeFileSync(
      settingsFilePath,
      JSON.stringify({
        theme: 'light',
        hotkeys: {
          toggleChord: 'Ctrl+Alt',
          mode1: 'Alt+1',
          mode2: 'Alt+2',
          mode3: 'Alt+3',
          paste1: 'Alt+Shift+1',
          paste2: 'Alt+Shift+2',
          paste3: 'Alt+Shift+3',
          paused: false,
        },
      }),
      'utf8'
    );

    const store = new SettingsStore({
      filePath: settingsFilePath,
      defaultCaptureDir,
    });
    expect(store.get().hotkeys.mode4).toBe('Ctrl+Alt+4');

    const updated = store.update({
      hotkeys: {
        mode4: '  Alt+Shift+4  ',
      },
    });
    expect(updated.hotkeys.mode4).toBe('Alt+Shift+4');

    // Blank mode4 preserves previous valid binding
    const sanitized = store.update({
      hotkeys: {
        mode4: '   ',
      },
    });
    expect(sanitized.hotkeys.mode4).toBe('Alt+Shift+4');

    const reloaded = new SettingsStore({
      filePath: settingsFilePath,
      defaultCaptureDir,
    });
    expect(reloaded.get().hotkeys.mode4).toBe('Alt+Shift+4');

    const reset = reloaded.reset();
    expect(reset.hotkeys.mode4).toBe('Ctrl+Alt+4');
  });

  it('migrates untouched v1 settings.json (Alt+1..4 / Alt+Shift+1..3) to v2 defaults and persists hotkeyDefaultsVersion=2', () => {
    fs.writeFileSync(
      settingsFilePath,
      JSON.stringify({
        theme: 'dark',
        position: 'right',
        hotkeys: {
          toggleChord: 'Ctrl+Alt',
          mode1: 'Alt+1',
          mode2: 'Alt+2',
          mode3: 'Alt+3',
          mode4: 'Alt+4',
          paste1: 'Alt+Shift+1',
          paste2: 'Alt+Shift+2',
          paste3: 'Alt+Shift+3',
          positionLeft: 'Ctrl+Alt+Left',
          positionTop: 'Ctrl+Alt+Up',
          positionRight: 'Ctrl+Alt+Right',
          paused: false,
        },
      }),
      'utf8'
    );

    const store = new SettingsStore({
      filePath: settingsFilePath,
      defaultCaptureDir,
    });

    const migrated = store.get();
    expect(migrated.hotkeyDefaultsVersion).toBe(2);
    expect(migrated.theme).toBe('dark');
    expect(migrated.position).toBe('right');
    expect(migrated.hotkeys).toEqual({
      toggleChord: 'Ctrl+Alt',
      mode1: 'Ctrl+Alt+1',
      mode2: 'Ctrl+Alt+2',
      mode3: 'Ctrl+Alt+3',
      mode4: 'Ctrl+Alt+4',
      paste1: 'Alt+1',
      paste2: 'Alt+2',
      paste3: 'Alt+3',
      positionLeft: 'Ctrl+Alt+Left',
      positionTop: 'Ctrl+Alt+Up',
      positionRight: 'Ctrl+Alt+Right',
      paused: false,
    });

    // Verify migration was persisted immediately to settings.json on disk
    const persistedOnDisk = JSON.parse(fs.readFileSync(settingsFilePath, 'utf8')) as {
      hotkeyDefaultsVersion?: number;
      hotkeys?: Record<string, unknown>;
    };
    expect(persistedOnDisk.hotkeyDefaultsVersion).toBe(2);
    expect(persistedOnDisk.hotkeys?.mode1).toBe('Ctrl+Alt+1');
    expect(persistedOnDisk.hotkeys?.mode4).toBe('Ctrl+Alt+4');
    expect(persistedOnDisk.hotkeys?.paste1).toBe('Alt+1');
    expect(persistedOnDisk.hotkeys?.paste3).toBe('Alt+3');
  });

  it('preserves customized v1 settings.json hotkeys untouched and marks hotkeyDefaultsVersion=2', () => {
    fs.writeFileSync(
      settingsFilePath,
      JSON.stringify({
        theme: 'light',
        hotkeys: {
          toggleChord: 'Ctrl+Alt',
          mode1: 'Alt+1',
          mode2: 'Alt+2',
          mode3: 'Alt+3',
          mode4: 'Alt+4',
          paste1: 'Alt+Q',
          paste2: 'Alt+Shift+2',
          paste3: 'Alt+Shift+3',
          positionLeft: 'Ctrl+Alt+Left',
          positionTop: 'Ctrl+Alt+Up',
          positionRight: 'Ctrl+Alt+Right',
          paused: false,
        },
      }),
      'utf8'
    );

    const store = new SettingsStore({
      filePath: settingsFilePath,
      defaultCaptureDir,
    });

    const loaded = store.get();
    expect(loaded.hotkeyDefaultsVersion).toBe(2);
    expect(loaded.hotkeys).toEqual({
      toggleChord: 'Ctrl+Alt',
      mode1: 'Alt+1',
      mode2: 'Alt+2',
      mode3: 'Alt+3',
      mode4: 'Alt+4',
      paste1: 'Alt+Q',
      paste2: 'Alt+Shift+2',
      paste3: 'Alt+Shift+3',
      positionLeft: 'Ctrl+Alt+Left',
      positionTop: 'Ctrl+Alt+Up',
      positionRight: 'Ctrl+Alt+Right',
      paused: false,
    });

    // Verify disk file records hotkeyDefaultsVersion=2 while keeping custom hotkeys intact
    const persistedOnDisk = JSON.parse(fs.readFileSync(settingsFilePath, 'utf8')) as {
      hotkeyDefaultsVersion?: number;
      hotkeys?: Record<string, unknown>;
    };
    expect(persistedOnDisk.hotkeyDefaultsVersion).toBe(2);
    expect(persistedOnDisk.hotkeys?.paste1).toBe('Alt+Q');
    expect(persistedOnDisk.hotkeys?.mode1).toBe('Alt+1');
  });

  it('does not re-migrate v2 settings.json even if user intentionally sets old v1 combos', () => {
    fs.writeFileSync(
      settingsFilePath,
      JSON.stringify({
        hotkeyDefaultsVersion: 2,
        hotkeys: {
          toggleChord: 'Ctrl+Alt',
          mode1: 'Alt+1',
          mode2: 'Alt+2',
          mode3: 'Alt+3',
          mode4: 'Alt+4',
          paste1: 'Alt+Shift+1',
          paste2: 'Alt+Shift+2',
          paste3: 'Alt+Shift+3',
          positionLeft: 'Ctrl+Alt+Left',
          positionTop: 'Ctrl+Alt+Up',
          positionRight: 'Ctrl+Alt+Right',
          paused: false,
        },
      }),
      'utf8'
    );

    const store = new SettingsStore({
      filePath: settingsFilePath,
      defaultCaptureDir,
    });

    const loaded = store.get();
    expect(loaded.hotkeyDefaultsVersion).toBe(2);
    expect(loaded.hotkeys.mode1).toBe('Alt+1');
    expect(loaded.hotkeys.paste1).toBe('Alt+Shift+1');
  });

  it('defaults onboardingCompleted to false, persists completion across reloads, and resets cleanly', () => {
    fs.writeFileSync(
      settingsFilePath,
      JSON.stringify({
        theme: 'dark',
        onboardingCompleted: 'not-a-boolean',
      }),
      'utf8'
    );

    const store = new SettingsStore({
      filePath: settingsFilePath,
      defaultCaptureDir,
    });
    expect(store.get().onboardingCompleted).toBe(false);

    const completed = store.update({ onboardingCompleted: true });
    expect(completed.onboardingCompleted).toBe(true);

    const reloaded = new SettingsStore({
      filePath: settingsFilePath,
      defaultCaptureDir,
    });
    expect(reloaded.get().onboardingCompleted).toBe(true);

    const reset = reloaded.reset();
    expect(reset.onboardingCompleted).toBe(false);
  });

  it('defaults position to top, sanitizes invalid values, upgrades legacy settings.json, and persists position + positionLeft/Top/Right hotkeys', () => {
    fs.writeFileSync(
      settingsFilePath,
      JSON.stringify({
        theme: 'dark',
        position: 'bottom',
        hotkeys: {
          toggleChord: 'Ctrl+Alt',
          mode1: 'Alt+1',
          mode2: 'Alt+2',
          mode3: 'Alt+3',
          mode4: 'Alt+4',
          paste1: 'Alt+Shift+1',
          paste2: 'Alt+Shift+2',
          paste3: 'Alt+Shift+3',
          paused: false,
        },
      }),
      'utf8'
    );

    const store = new SettingsStore({
      filePath: settingsFilePath,
      defaultCaptureDir,
    });

    const initial = store.get();
    expect(initial.position).toBe('top');
    expect(initial.hotkeys.positionLeft).toBe('Ctrl+Alt+Left');
    expect(initial.hotkeys.positionTop).toBe('Ctrl+Alt+Up');
    expect(initial.hotkeys.positionRight).toBe('Ctrl+Alt+Right');

    const dockedLeft = store.update({
      position: 'left',
      hotkeys: {
        positionLeft: ' Ctrl+Shift+Left ',
        positionTop: 'Ctrl+Shift+Up',
        positionRight: 'Ctrl+Shift+Right',
      },
    });
    expect(dockedLeft.position).toBe('left');
    expect(dockedLeft.hotkeys.positionLeft).toBe('Ctrl+Shift+Left');
    expect(dockedLeft.hotkeys.positionTop).toBe('Ctrl+Shift+Up');
    expect(dockedLeft.hotkeys.positionRight).toBe('Ctrl+Shift+Right');

    // Invalid position / blank hotkey updates preserve previous valid settings
    const sanitized = store.update({
      position: 'invalid-edge' as unknown as 'top',
      hotkeys: {
        positionLeft: '   ',
      },
    });
    expect(sanitized.position).toBe('left');
    expect(sanitized.hotkeys.positionLeft).toBe('Ctrl+Shift+Left');

    const dockedRight = store.update({ position: 'right' });
    expect(dockedRight.position).toBe('right');

    const reloaded = new SettingsStore({
      filePath: settingsFilePath,
      defaultCaptureDir,
    });
    expect(reloaded.get().position).toBe('right');
    expect(reloaded.get().hotkeys.positionLeft).toBe('Ctrl+Shift+Left');
    expect(reloaded.get().hotkeys.positionTop).toBe('Ctrl+Shift+Up');
    expect(reloaded.get().hotkeys.positionRight).toBe('Ctrl+Shift+Right');

    const reset = reloaded.reset();
    expect(reset.position).toBe('top');
    expect(reset.hotkeys.positionLeft).toBe('Ctrl+Alt+Left');
    expect(reset.hotkeys.positionTop).toBe('Ctrl+Alt+Up');
    expect(reset.hotkeys.positionRight).toBe('Ctrl+Alt+Right');
  });
});
