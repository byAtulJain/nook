import {
  Menu,
  Notification,
  app,
  clipboard,
  dialog,
  ipcMain,
  nativeImage,
  screen,
  shell,
} from 'electron';
import { execFile } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  DEFAULT_AUDIO_STATE,
  DEFAULT_CAPTURE_SUBDIR,
  DEFAULT_MEDIA_STATE,
} from '../shared/defaults';
import {
  IPC_CHANNELS,
  type ActionResult,
  type EyedropperCommitPayload,
  type PickedExecutable,
} from '../shared/ipc';
import type {
  AudioState,
  BridgeStatus,
  CaptureRect,
  CaptureResult,
  CaptureSessionPayload,
  CaptureToolMode,
  ClipboardEntry,
  ColorSample,
  DashboardTab,
  DisplayInfo,
  FocusPhase,
  FocusTimerState,
  MediaControlAction,
  MediaSessionState,
  NookSettings,
  NookSettingsPatch,
  NookStateSnapshot,
  NotchExpandOptions,
  NotchMode,
  NotchPosition,
  NotchRuntimeState,
  OpenWindowInfo,
  PinnedApp,
  TodoTask,
  TutorialState,
  TutorialStepId,
  UpdateState,
} from '../shared/types';
import { BridgeClient } from './bridgeClient';
import { CaptureWindowController } from './captureWindow';
import { ClipboardStore } from './clipboardStore';
import { DashboardWindowController } from './dashboardWindow';
import { FocusTimerEngine } from './focusTimer';
import { NotchWindowController } from './notchWindow';
import {
  getAssetPath,
  getBridgeExecutablePath,
  getBridgePythonScriptPath,
  getPreloadPath,
  getRendererTarget,
} from './paths';
import { ScreenshotService } from './screenshotService';
import { SettingsStore } from './settingsStore';
import {
  buildLoginItemSettings,
  parseStartupFlags,
  shouldShowDashboardOnLaunch,
  shouldShowDashboardOnSecondInstance,
} from './startupBehavior';
import { TasksStore } from './tasksStore';
import { TrayController } from './tray';
import { TutorialWindowController } from './tutorialWindow';
import { UpdateService } from './updateService';

// ---------------------------------------------------------------------------
// CLI flags & environment configuration
// ---------------------------------------------------------------------------

function parseSmokeExitMs(argv: string[]): number | null {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--smoke-exit-ms' && i + 1 < argv.length) {
      const parsed = Number.parseInt(argv[i + 1], 10);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    } else if (arg.startsWith('--smoke-exit-ms=')) {
      const parsed = Number.parseInt(arg.slice('--smoke-exit-ms='.length), 10);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }
  const envVal = process.env.NOOK_SMOKE_EXIT_MS;
  if (envVal) {
    const parsed = Number.parseInt(envVal, 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

const cliArgs = process.argv.slice(1);
const startupFlags = parseStartupFlags(cliArgs);
const startMinimized = startupFlags.startMinimized;
const smokeExitMs = parseSmokeExitMs(cliArgs);
const isHeadlessTest =
  process.env.NOOK_HEADLESS_TEST === '1' || process.env.NOOK_HEADLESS_TEST === 'true';

// ---------------------------------------------------------------------------
// Single-instance lock
// ---------------------------------------------------------------------------

const isPackagedStoreApp =
  Boolean(process.windowsStore) ||
  (app.isPackaged && /\\WindowsApps\\/i.test(process.execPath));

if (!isPackagedStoreApp) {
  app.setAppUserModelId('com.nook.notch');
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

// ---------------------------------------------------------------------------
// Module-scoped controllers & runtime caches
// ---------------------------------------------------------------------------

let isQuitting = false;
let cleanupCompleted = false;

let settingsStore: SettingsStore;
let clipboardStore: ClipboardStore;
let tasksStore: TasksStore;
let bridgeClient: BridgeClient;
let notchWindow: NotchWindowController;
let captureWindow: CaptureWindowController;
let dashboardWindow: DashboardWindowController;
let tutorialWindow: TutorialWindowController;
let focusTimer: FocusTimerEngine;
let screenshotService: ScreenshotService;
let updateService: UpdateService;
let trayController: TrayController;

let cachedOpenWindows: OpenWindowInfo[] = [];
let cachedMedia: MediaSessionState = { ...DEFAULT_MEDIA_STATE };
let cachedAudio: AudioState = { ...DEFAULT_AUDIO_STATE };

let foregroundRefreshTimer: NodeJS.Timeout | null = null;
let smokeExitTimer: NodeJS.Timeout | null = null;
let tutorialAutoStartTimer: NodeJS.Timeout | null = null;

function broadcast(channel: string, payload: unknown): void {
  notchWindow?.send(channel, payload);
  dashboardWindow?.send(channel, payload);
  tutorialWindow?.send(channel, payload);
}

function syncCompactDualActivity(): void {
  const bothActive =
    Boolean(focusTimer && focusTimer.getState().status === 'running') &&
    cachedMedia.available &&
    cachedMedia.status === 'playing';
  notchWindow?.setCompactWide(bothActive);
}

function listDisplays(): DisplayInfo[] {
  const primaryId = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, index) => {
    const isPrimary = d.id === primaryId;
    const rawLabel = (d as { label?: string }).label?.trim();
    const dims = `${d.bounds.width}×${d.bounds.height}`;
    const label = rawLabel
      ? `${rawLabel} (${dims})${isPrimary ? ' — Primary' : ''}`
      : isPrimary
        ? `Primary Display (${dims})`
        : `Display ${index + 1} (${dims})`;

    return {
      id: d.id,
      label,
      bounds: {
        x: d.bounds.x,
        y: d.bounds.y,
        width: d.bounds.width,
        height: d.bounds.height,
      },
      workArea: {
        x: d.workArea.x,
        y: d.workArea.y,
        width: d.workArea.width,
        height: d.workArea.height,
      },
      scaleFactor: d.scaleFactor || 1,
      isPrimary,
    };
  });
}

async function refreshOpenWindows(): Promise<OpenWindowInfo[]> {
  if (!bridgeClient.isConnected()) {
    return cachedOpenWindows;
  }
  const windows = await bridgeClient.listWindows();
  cachedOpenWindows = windows;
  broadcast(IPC_CHANNELS.EVENT_WINDOWS_CHANGED, cachedOpenWindows);
  return cachedOpenWindows;
}

async function refreshMedia(): Promise<MediaSessionState> {
  if (!bridgeClient.isConnected()) {
    return { ...cachedMedia };
  }
  const media = await bridgeClient.getMedia();
  cachedMedia = media;
  broadcast(IPC_CHANNELS.EVENT_MEDIA_CHANGED, cachedMedia);
  syncCompactDualActivity();
  return { ...cachedMedia };
}

async function refreshAudio(): Promise<AudioState> {
  if (!bridgeClient.isConnected()) {
    return { ...cachedAudio };
  }
  const audio = await bridgeClient.getAudio();
  cachedAudio = audio;
  broadcast(IPC_CHANNELS.EVENT_AUDIO_CHANGED, cachedAudio);
  return { ...cachedAudio };
}

function scheduleForegroundWindowRefresh(): void {
  if (foregroundRefreshTimer) {
    clearTimeout(foregroundRefreshTimer);
  }
  foregroundRefreshTimer = setTimeout(() => {
    foregroundRefreshTimer = null;
    void refreshOpenWindows();
  }, 250);
}

function showPhaseNotification(completedPhase: FocusPhase): void {
  const isFocusDone = completedPhase === 'focus';
  const title = isFocusDone ? 'Focus session complete' : 'Break complete';
  const body = isFocusDone
    ? 'Nice work! Time for a short break.'
    : 'Break finished — ready for your next focus session.';

  notchWindow.showToast(
    isFocusDone ? 'Focus complete — take a break' : 'Break over — back to focus',
    isFocusDone ? 'sage' : 'terracotta',
    3500
  );

  if (isHeadlessTest) return;
  try {
    if (Notification.isSupported()) {
      const iconPath = getAssetPath('icons', 'nook-mascot.png');
      const notification = new Notification({
        title,
        body,
        icon: fs.existsSync(iconPath) ? iconPath : undefined,
        silent: false,
      });
      notification.show();
    }
  } catch (err) {
    console.warn('[Nook] Failed to display phase Notification:', err);
  }
}

async function extractFileIconDataUrl(filePath: string): Promise<string | undefined> {
  try {
    if (!fs.existsSync(filePath)) return undefined;
    const icon = await app.getFileIcon(filePath, { size: 'normal' });
    if (icon.isEmpty()) return undefined;
    return icon.toDataURL();
  } catch {
    return undefined;
  }
}

async function launchAppWithFallback(target: string): Promise<ActionResult> {
  const cleaned = target.trim();
  if (!cleaned) {
    return { ok: false, error: 'Application target is empty' };
  }

  if (bridgeClient.isConnected()) {
    const res = await bridgeClient.launchApp(cleaned);
    if (res.ok) {
      return { ok: true };
    }
  }

  try {
    // URI schemes such as ms-settings:
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(cleaned) && !/^[a-zA-Z]:[\\/]/.test(cleaned)) {
      await shell.openExternal(cleaned);
      return { ok: true };
    }

    if (fs.existsSync(cleaned)) {
      const errMsg = await shell.openPath(cleaned);
      return errMsg ? { ok: false, error: errMsg } : { ok: true };
    }

    // Standard PATH executables like notepad.exe / explorer.exe / wt.exe
    execFile(cleaned, { windowsHide: false }, () => {
      // Detached launch fallback
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

interface PasteClipboardEntryOptions {
  preferCurrentForeground?: boolean;
  slotNumber?: 1 | 2 | 3;
  collapseIfExpanded?: boolean;
}

async function pasteClipboardEntry(
  entryId: string,
  autoPasteArg?: { autoPaste?: boolean } | boolean,
  options?: PasteClipboardEntryOptions
): Promise<ActionResult> {
  const entry = clipboardStore.getById(entryId);
  if (!entry) {
    return { ok: false, error: 'Clipboard entry not found' };
  }

  const autoPaste =
    typeof autoPasteArg === 'boolean'
      ? autoPasteArg
      : typeof autoPasteArg?.autoPaste === 'boolean'
        ? autoPasteArg.autoPaste
        : settingsStore.get().autoPasteMode1;

  let wrote = false;
  let errorMsg: string | undefined;

  if (bridgeClient.isConnected()) {
    const res = await bridgeClient.setClipboard({
      kind: entry.kind,
      text: entry.text,
      imagePath: entry.imagePath,
      files: entry.files?.map((f) => f.path),
      autoPaste,
      ...(typeof options?.preferCurrentForeground === 'boolean'
        ? { preferCurrentForeground: options.preferCurrentForeground }
        : {}),
    });
    wrote = res.ok;
    errorMsg = res.error;
  }

  // Graceful Electron clipboard fallback when native bridge is unavailable
  if (!wrote) {
    try {
      if (entry.kind === 'text' && typeof entry.text === 'string') {
        clipboard.writeText(entry.text);
        wrote = true;
      } else if (entry.kind === 'image' && entry.imagePath && fs.existsSync(entry.imagePath)) {
        const img = nativeImage.createFromPath(entry.imagePath);
        if (!img.isEmpty()) {
          clipboard.writeImage(img);
          wrote = true;
        }
      }
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : String(err);
    }
  }

  if (!wrote) {
    notchWindow.showToast('Copy failed', 'rust');
    return { ok: false, error: errorMsg ?? 'Failed to restore clipboard entry' };
  }

  const toastMessage = options?.slotNumber
    ? autoPaste
      ? `Pasted #${options.slotNumber}`
      : `Copied #${options.slotNumber}`
    : autoPaste
      ? 'Pasted'
      : 'Copied';

  notchWindow.showToast(toastMessage, 'sage');
  if (
    autoPaste &&
    options?.collapseIfExpanded !== false &&
    !notchWindow.getRuntimeState().pinnedOpen
  ) {
    notchWindow.setExpanded(false);
  }
  return { ok: true };
}

async function pasteClipboardSlot(slotIndex: 0 | 1 | 2): Promise<ActionResult> {
  const top3 = clipboardStore.getTop3();
  const entry = top3[slotIndex];
  const slotNumber = (slotIndex + 1) as 1 | 2 | 3;
  if (!entry) {
    notchWindow.showToast(`Slot #${slotNumber} empty`, 'ochre', 1800);
    return { ok: false, error: 'Slot empty' };
  }
  return pasteClipboardEntry(entry.id, true, {
    preferCurrentForeground: true,
    slotNumber,
    collapseIfExpanded: false,
  });
}

function applySettingsSideEffects(prev: NookSettings, next: NookSettings): void {
  const hotkeysChanged =
    prev.hotkeys.toggleChord !== next.hotkeys.toggleChord ||
    prev.hotkeys.mode1 !== next.hotkeys.mode1 ||
    prev.hotkeys.mode2 !== next.hotkeys.mode2 ||
    prev.hotkeys.mode3 !== next.hotkeys.mode3 ||
    prev.hotkeys.mode4 !== next.hotkeys.mode4 ||
    prev.hotkeys.paste1 !== next.hotkeys.paste1 ||
    prev.hotkeys.paste2 !== next.hotkeys.paste2 ||
    prev.hotkeys.paste3 !== next.hotkeys.paste3 ||
    prev.hotkeys.positionLeft !== next.hotkeys.positionLeft ||
    prev.hotkeys.positionTop !== next.hotkeys.positionTop ||
    prev.hotkeys.positionRight !== next.hotkeys.positionRight ||
    prev.hotkeys.paused !== next.hotkeys.paused;

  if (hotkeysChanged && bridgeClient.isConnected()) {
    void bridgeClient.setHotkeys(next.hotkeys);
  }

  if (prev.focusMinutes !== next.focusMinutes || prev.breakMinutes !== next.breakMinutes) {
    focusTimer.setDurations(next.focusMinutes, next.breakMinutes);
  }

  if (notchWindow.getRuntimeState().position !== next.position) {
    notchWindow.setPosition(next.position, { showToast: false });
  }

  if (prev.displayId !== next.displayId) {
    notchWindow.reposition();
    tutorialWindow?.reposition();
  }

  if (prev.theme !== next.theme) {
    dashboardWindow.updateTheme(next.theme);
  }

  trayController.refreshMenu();
  broadcast(IPC_CHANNELS.EVENT_SETTINGS_CHANGED, next);
}

function setNotchPosition(
  position: NotchPosition,
  options?: { showToast?: boolean }
): NotchRuntimeState {
  const prev = settingsStore.get();
  const state = notchWindow.setPosition(position, options);
  if (prev.position !== state.position) {
    const next = settingsStore.update({ position: state.position });
    applySettingsSideEffects(prev, next);
  } else {
    trayController.refreshMenu();
  }
  return state;
}

// ---------------------------------------------------------------------------
// IPC registration
// ---------------------------------------------------------------------------

function registerIpcHandlers(): void {
  // Hydration
  ipcMain.handle(IPC_CHANNELS.GET_SNAPSHOT, async (): Promise<NookStateSnapshot> => {
    return {
      runtime: notchWindow.getRuntimeState(),
      settings: settingsStore.get(),
      clipboard: clipboardStore.getAll(),
      openWindows: cachedOpenWindows,
      media: { ...cachedMedia },
      audio: { ...cachedAudio },
      focus: focusTimer.getState(),
      tasks: tasksStore.getAll(),
      displays: listDisplays(),
      tutorial: tutorialWindow.getState(),
      update: updateService.getState(),
    };
  });

  // Notch shell
  ipcMain.handle(
    IPC_CHANNELS.NOTCH_SET_MODE,
    async (_event, mode: NotchMode): Promise<NotchRuntimeState> => {
      const state = notchWindow.setMode(mode);
      tutorialWindow?.notifyNotchRuntime(state);
      if (mode === 2) {
        void refreshOpenWindows();
      } else if (mode === 3) {
        void refreshMedia();
        void refreshAudio();
      }
      trayController.refreshMenu();
      return state;
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.NOTCH_SET_POSITION,
    async (_event, position: NotchPosition): Promise<NotchRuntimeState> => {
      return setNotchPosition(position, { showToast: false });
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.NOTCH_SET_EXPANDED,
    async (
      _event,
      expanded: boolean,
      options?: NotchExpandOptions
    ): Promise<NotchRuntimeState> => {
      const state = notchWindow.setExpanded(Boolean(expanded), options);
      if (expanded && state.activeMode === 2) {
        void refreshOpenWindows();
      }
      return state;
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.NOTCH_SET_PINNED_OPEN,
    async (_event, pinnedOpen: boolean): Promise<NotchRuntimeState> => {
      return notchWindow.setPinnedOpen(Boolean(pinnedOpen));
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.NOTCH_TOGGLE_VISIBILITY,
    async (): Promise<NotchRuntimeState> => {
      const state = notchWindow.toggleVisibility();
      trayController.refreshMenu();
      return state;
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.NOTCH_SET_HOVERING,
    async (_event, hovering: boolean): Promise<void> => {
      notchWindow.setHovering(Boolean(hovering));
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.NOTCH_SET_IGNORE_MOUSE,
    async (_event, ignore: boolean): Promise<void> => {
      notchWindow.setIgnoreMouseEvents(Boolean(ignore));
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.NOTCH_SET_INPUT_FOCUS,
    async (
      _event,
      focused: boolean,
      options?: { restoreExternal?: boolean }
    ): Promise<void> => {
      await notchWindow.setInputFocus(Boolean(focused), options);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.NOTCH_OPEN_DASHBOARD,
    async (_event, tab?: DashboardTab): Promise<void> => {
      dashboardWindow.show(tab);
    }
  );

  ipcMain.handle(IPC_CHANNELS.NOTCH_DISMISS_TOAST, async (): Promise<void> => {
    notchWindow.dismissToast();
  });

  // Mode 1: Clipboard Vault
  ipcMain.handle(IPC_CHANNELS.CLIPBOARD_LIST, async (): Promise<ClipboardEntry[]> => {
    return clipboardStore.getAll();
  });

  ipcMain.handle(
    IPC_CHANNELS.CLIPBOARD_PASTE,
    async (
      _event,
      id: string,
      options?: { autoPaste?: boolean } | boolean
    ): Promise<ActionResult> => {
      return pasteClipboardEntry(id, options);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.CLIPBOARD_TOGGLE_PIN,
    async (_event, id: string): Promise<ClipboardEntry[]> => {
      return clipboardStore.togglePin(id);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.CLIPBOARD_DELETE,
    async (_event, id: string): Promise<ClipboardEntry[]> => {
      return clipboardStore.deleteItem(id);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.CLIPBOARD_CLEAR,
    async (_event, options?: { includePinned?: boolean }): Promise<ClipboardEntry[]> => {
      return clipboardStore.clear(Boolean(options?.includePinned));
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.CLIPBOARD_OPEN_FILE,
    async (_event, filePath: string): Promise<ActionResult> => {
      if (!filePath || !fs.existsSync(filePath)) {
        return { ok: false, error: 'File no longer exists on disk' };
      }
      const err = await shell.openPath(filePath);
      return err ? { ok: false, error: err } : { ok: true };
    }
  );

  // Mode 2: Workspace & Capture
  ipcMain.handle(IPC_CHANNELS.WORKSPACE_LIST_WINDOWS, async (): Promise<OpenWindowInfo[]> => {
    return refreshOpenWindows();
  });

  ipcMain.handle(
    IPC_CHANNELS.WORKSPACE_FOCUS_WINDOW,
    async (_event, hwnd: string): Promise<ActionResult> => {
      if (!bridgeClient.isConnected()) {
        return { ok: false, error: 'Native bridge unavailable' };
      }
      const res = await bridgeClient.focusWindow(hwnd);
      if (res.ok && !notchWindow.getRuntimeState().pinnedOpen) {
        notchWindow.setExpanded(false);
      }
      return res;
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.WORKSPACE_LAUNCH_APP,
    async (_event, target: string): Promise<ActionResult> => {
      const res = await launchAppWithFallback(target);
      if (res.ok) {
        notchWindow.showToast('Launched', 'sage');
      } else {
        notchWindow.showToast('Launch failed', 'rust');
      }
      return res;
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.WORKSPACE_ADD_PINNED_APP,
    async (_event, appInput: Omit<PinnedApp, 'id'> & { id?: string }): Promise<PinnedApp[]> => {
      const prev = settingsStore.get();
      const target = appInput.target.trim();
      const name = appInput.name.trim() || path.basename(target, path.extname(target));
      const iconDataUrl =
        appInput.iconDataUrl ?? (await extractFileIconDataUrl(target));

      const nextApp: PinnedApp = {
        id: appInput.id?.trim() || `app-${crypto.randomUUID().slice(0, 8)}`,
        name,
        target,
        ...(iconDataUrl ? { iconDataUrl } : {}),
      };

      const next = settingsStore.update({
        pinnedApps: [...prev.pinnedApps, nextApp],
      });
      applySettingsSideEffects(prev, next);
      return next.pinnedApps;
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.WORKSPACE_REMOVE_PINNED_APP,
    async (_event, id: string): Promise<PinnedApp[]> => {
      const prev = settingsStore.get();
      const filtered = prev.pinnedApps.filter((a) => a.id !== id);
      const next = settingsStore.update({ pinnedApps: filtered });
      applySettingsSideEffects(prev, next);
      return next.pinnedApps;
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.WORKSPACE_REORDER_PINNED_APPS,
    async (_event, ids: string[]): Promise<PinnedApp[]> => {
      const prev = settingsStore.get();
      const byId = new Map(prev.pinnedApps.map((a) => [a.id, a]));
      const reordered: PinnedApp[] = [];
      for (const id of ids) {
        const match = byId.get(id);
        if (match) {
          reordered.push(match);
          byId.delete(id);
        }
      }
      for (const leftover of byId.values()) {
        reordered.push(leftover);
      }
      const next = settingsStore.update({ pinnedApps: reordered });
      applySettingsSideEffects(prev, next);
      return next.pinnedApps;
    }
  );

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_OPEN_QUICK_FOLDER, async (): Promise<ActionResult> => {
    try {
      const folder = settingsStore.ensureQuickFolderDir();
      const err = await shell.openPath(folder);
      return err ? { ok: false, error: err } : { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(
    IPC_CHANNELS.CAPTURE_START,
    async (_event, mode: CaptureToolMode): Promise<ActionResult> => {
      return screenshotService.startCapture(mode);
    }
  );

  ipcMain.handle(IPC_CHANNELS.CAPTURE_FULLSCREEN, async (): Promise<CaptureResult> => {
    return screenshotService.captureFullScreen();
  });

  ipcMain.handle(
    IPC_CHANNELS.CAPTURE_GET_SESSION,
    async (): Promise<CaptureSessionPayload | null> => {
      return screenshotService.getCaptureSession();
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.CAPTURE_COMPLETE_SNIP,
    async (_event, rect: CaptureRect): Promise<CaptureResult> => {
      return screenshotService.completeSnip(rect);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.CAPTURE_COMPLETE_EYEDROPPER,
    async (_event, payload: EyedropperCommitPayload): Promise<CaptureResult> => {
      return screenshotService.completeEyedropper(payload);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.CAPTURE_SAMPLE_PIXEL,
    async (_event, x: number, y: number): Promise<ColorSample | null> => {
      return screenshotService.samplePixel(x, y);
    }
  );

  ipcMain.handle(IPC_CHANNELS.CAPTURE_CANCEL, async (): Promise<void> => {
    await screenshotService.cancelCapture();
  });

  // Mode 3: Focus, Media & Audio
  ipcMain.handle(IPC_CHANNELS.MEDIA_GET, async (): Promise<MediaSessionState> => {
    return refreshMedia();
  });

  ipcMain.handle(
    IPC_CHANNELS.MEDIA_CONTROL,
    async (_event, action: MediaControlAction): Promise<MediaSessionState> => {
      if (bridgeClient.isConnected()) {
        await bridgeClient.mediaControl(action);
        await new Promise((resolve) => setTimeout(resolve, 140));
        return refreshMedia();
      }
      return { ...cachedMedia };
    }
  );

  ipcMain.handle(IPC_CHANNELS.AUDIO_GET, async (): Promise<AudioState> => {
    return refreshAudio();
  });

  ipcMain.handle(
    IPC_CHANNELS.AUDIO_SET_VOLUME,
    async (_event, volume: number): Promise<AudioState> => {
      if (bridgeClient.isConnected()) {
        const updated = await bridgeClient.setVolume(volume);
        if (updated) {
          cachedAudio = updated;
          broadcast(IPC_CHANNELS.EVENT_AUDIO_CHANGED, cachedAudio);
          return { ...cachedAudio };
        }
      }
      return { ...cachedAudio };
    }
  );

  ipcMain.handle(IPC_CHANNELS.AUDIO_TOGGLE_SPEAKER_MUTE, async (): Promise<AudioState> => {
    if (bridgeClient.isConnected()) {
      const updated = await bridgeClient.toggleSpeakerMute();
      if (updated) {
        cachedAudio = updated;
        broadcast(IPC_CHANNELS.EVENT_AUDIO_CHANGED, cachedAudio);
        return { ...cachedAudio };
      }
    }
    return { ...cachedAudio };
  });

  ipcMain.handle(IPC_CHANNELS.AUDIO_TOGGLE_MIC_MUTE, async (): Promise<AudioState> => {
    if (bridgeClient.isConnected()) {
      const updated = await bridgeClient.toggleMicMute();
      if (updated) {
        cachedAudio = updated;
        broadcast(IPC_CHANNELS.EVENT_AUDIO_CHANGED, cachedAudio);
        return { ...cachedAudio };
      }
    }
    return { ...cachedAudio };
  });

  ipcMain.handle(IPC_CHANNELS.FOCUS_GET, async (): Promise<FocusTimerState> => {
    return focusTimer.getState();
  });

  ipcMain.handle(IPC_CHANNELS.FOCUS_START, async (): Promise<FocusTimerState> => {
    const state = focusTimer.start();
    tutorialWindow?.notifyFocusStarted();
    return state;
  });

  ipcMain.handle(IPC_CHANNELS.FOCUS_PAUSE, async (): Promise<FocusTimerState> => {
    return focusTimer.pause();
  });

  ipcMain.handle(IPC_CHANNELS.FOCUS_RESET, async (): Promise<FocusTimerState> => {
    return focusTimer.reset();
  });

  ipcMain.handle(IPC_CHANNELS.FOCUS_SKIP, async (): Promise<FocusTimerState> => {
    return focusTimer.skipPhase();
  });

  ipcMain.handle(
    IPC_CHANNELS.FOCUS_SET_DURATIONS,
    async (_event, focusMinutes: number, breakMinutes: number): Promise<FocusTimerState> => {
      const prev = settingsStore.get();
      const state = focusTimer.setDurations(focusMinutes, breakMinutes);
      const durations = focusTimer.getDurations();
      const next = settingsStore.update({
        focusMinutes: durations.focusMinutes,
        breakMinutes: durations.breakMinutes,
      });
      applySettingsSideEffects(prev, next);
      return state;
    }
  );

  // Mode 4: Tasks Checklist
  ipcMain.handle(IPC_CHANNELS.TASKS_GET, async (): Promise<TodoTask[]> => {
    return tasksStore.getAll();
  });

  ipcMain.handle(
    IPC_CHANNELS.TASKS_ADD,
    async (_event, text: string): Promise<TodoTask | null> => {
      const added = tasksStore.add(text);
      if (added) {
        tutorialWindow?.notifyTaskAdded();
      }
      return added;
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.TASKS_UPDATE,
    async (_event, id: string, text: string): Promise<TodoTask[]> => {
      return tasksStore.update(id, text);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.TASKS_TOGGLE,
    async (_event, id: string): Promise<TodoTask[]> => {
      return tasksStore.toggle(id);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.TASKS_DELETE,
    async (_event, id: string): Promise<TodoTask[]> => {
      return tasksStore.delete(id);
    }
  );

  ipcMain.handle(IPC_CHANNELS.TASKS_CLEAR_COMPLETED, async (): Promise<TodoTask[]> => {
    return tasksStore.clearCompleted();
  });

  // Hands-on Tutorial
  ipcMain.handle(IPC_CHANNELS.TUTORIAL_GET, async (): Promise<TutorialState> => {
    return tutorialWindow.getState();
  });

  ipcMain.handle(IPC_CHANNELS.TUTORIAL_START, async (): Promise<TutorialState> => {
    return tutorialWindow.start();
  });

  ipcMain.handle(IPC_CHANNELS.TUTORIAL_NEXT, async (): Promise<TutorialState> => {
    return tutorialWindow.next();
  });

  ipcMain.handle(IPC_CHANNELS.TUTORIAL_PREV, async (): Promise<TutorialState> => {
    return tutorialWindow.prev();
  });

  ipcMain.handle(
    IPC_CHANNELS.TUTORIAL_GOTO,
    async (_event, step: TutorialStepId): Promise<TutorialState> => {
      return tutorialWindow.goToStep(step);
    }
  );

  ipcMain.handle(IPC_CHANNELS.TUTORIAL_FINISH, async (): Promise<TutorialState> => {
    return tutorialWindow.finish();
  });

  ipcMain.handle(IPC_CHANNELS.TUTORIAL_SKIP, async (): Promise<TutorialState> => {
    return tutorialWindow.skip();
  });

  // Microsoft Store Updates
  ipcMain.handle(IPC_CHANNELS.UPDATE_GET, async (): Promise<UpdateState> => {
    return updateService.getState();
  });

  ipcMain.handle(IPC_CHANNELS.UPDATE_CHECK, async (): Promise<UpdateState> => {
    return updateService.checkForUpdates({ manual: true });
  });

  ipcMain.handle(IPC_CHANNELS.UPDATE_OPEN_STORE, async (): Promise<ActionResult> => {
    return updateService.openStoreUpdate();
  });

  ipcMain.handle(IPC_CHANNELS.UPDATE_DISMISS, async (): Promise<UpdateState> => {
    return updateService.dismiss();
  });

  // Settings & System
  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, async (): Promise<NookSettings> => {
    return settingsStore.get();
  });

  ipcMain.handle(
    IPC_CHANNELS.SETTINGS_UPDATE,
    async (_event, patch: NookSettingsPatch): Promise<NookSettings> => {
      const prev = settingsStore.get();
      const next = settingsStore.update(patch);
      applySettingsSideEffects(prev, next);
      return next;
    }
  );

  ipcMain.handle(IPC_CHANNELS.SETTINGS_RESET, async (): Promise<NookSettings> => {
    const prev = settingsStore.get();
    const next = settingsStore.reset();
    applySettingsSideEffects(prev, next);
    return next;
  });

  ipcMain.handle(IPC_CHANNELS.SYSTEM_LIST_DISPLAYS, async (): Promise<DisplayInfo[]> => {
    return listDisplays();
  });

  ipcMain.handle(
    IPC_CHANNELS.SYSTEM_PICK_FOLDER,
    async (_event, initialPath?: string): Promise<string | null> => {
      const parent = dashboardWindow.getBrowserWindow() ?? undefined;
      const defaultPath =
        initialPath && fs.existsSync(initialPath)
          ? initialPath
          : settingsStore.get().captureDir;
      const options: Electron.OpenDialogOptions = {
        title: 'Choose Folder',
        defaultPath,
        properties: ['openDirectory', 'createDirectory'],
      };
      const result = parent
        ? await dialog.showOpenDialog(parent, options)
        : await dialog.showOpenDialog(options);
      if (result.canceled || result.filePaths.length === 0) {
        return null;
      }
      return result.filePaths[0];
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.SYSTEM_PICK_EXECUTABLE,
    async (): Promise<PickedExecutable | null> => {
      const parent = dashboardWindow.getBrowserWindow() ?? undefined;
      const options: Electron.OpenDialogOptions = {
        title: 'Select Application',
        properties: ['openFile'],
        filters: [
          { name: 'Applications', extensions: ['exe', 'lnk', 'bat', 'cmd'] },
          { name: 'All Files', extensions: ['*'] },
        ],
      };
      const result = parent
        ? await dialog.showOpenDialog(parent, options)
        : await dialog.showOpenDialog(options);
      if (result.canceled || result.filePaths.length === 0) {
        return null;
      }
      const filePath = result.filePaths[0];
      const name = path.basename(filePath, path.extname(filePath));
      const iconDataUrl = await extractFileIconDataUrl(filePath);
      return {
        path: filePath,
        name,
        ...(iconDataUrl ? { iconDataUrl } : {}),
      };
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.SYSTEM_OPEN_PATH,
    async (_event, targetPath: string): Promise<ActionResult> => {
      if (!targetPath) {
        return { ok: false, error: 'Path is required' };
      }
      const err = await shell.openPath(targetPath);
      return err ? { ok: false, error: err } : { ok: true };
    }
  );

  ipcMain.handle(IPC_CHANNELS.SYSTEM_LOCK_SCREEN, async (): Promise<ActionResult> => {
    if (bridgeClient.isConnected()) {
      const res = await bridgeClient.lockScreen();
      if (res.ok) return { ok: true };
    }
    try {
      execFile('rundll32.exe', ['user32.dll,LockWorkStation']);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(IPC_CHANNELS.SYSTEM_GET_BRIDGE_STATUS, async (): Promise<BridgeStatus> => {
    return bridgeClient.getStatus();
  });

  ipcMain.handle(IPC_CHANNELS.SYSTEM_RESTART_BRIDGE, async (): Promise<BridgeStatus> => {
    const status = await bridgeClient.restart();
    if (status.connected) {
      void bridgeClient.setHotkeys(settingsStore.get().hotkeys);
    }
    return status;
  });

  ipcMain.handle(IPC_CHANNELS.SYSTEM_QUIT, async (): Promise<void> => {
    isQuitting = true;
    app.quit();
  });
}

// ---------------------------------------------------------------------------
// App bootstrap & shutdown lifecycle
// ---------------------------------------------------------------------------

async function performCleanup(): Promise<void> {
  if (cleanupCompleted) return;
  cleanupCompleted = true;

  if (smokeExitTimer) {
    clearTimeout(smokeExitTimer);
    smokeExitTimer = null;
  }
  if (foregroundRefreshTimer) {
    clearTimeout(foregroundRefreshTimer);
    foregroundRefreshTimer = null;
  }
  if (tutorialAutoStartTimer) {
    clearTimeout(tutorialAutoStartTimer);
    tutorialAutoStartTimer = null;
  }

  updateService?.stop();
  focusTimer?.dispose();
  tutorialWindow?.dispose();
  captureWindow?.dispose();
  notchWindow?.dispose();
  dashboardWindow?.dispose();
  trayController?.dispose();

  if (bridgeClient) {
    await bridgeClient.shutdown();
  }
}

if (gotSingleInstanceLock) {
  app.on('second-instance', (_event, commandLine) => {
    if (shouldShowDashboardOnSecondInstance(commandLine)) {
      dashboardWindow?.show();
    } else {
      notchWindow?.setVisible(true);
    }
  });

  app.on('window-all-closed', () => {
    // Keep Nook alive in the Windows System Tray until explicitly quit
  });

  app.on('before-quit', (event) => {
    isQuitting = true;
    if (!cleanupCompleted) {
      event.preventDefault();
      void performCleanup().finally(() => {
        app.quit();
      });
    }
  });

  void app.whenReady().then(() => {
    // Remove default Electron File/Edit/View/Window/Help menu bar across all windows
    // so pressing Alt never reveals a hidden native menu strip on Windows.
    Menu.setApplicationMenu(null);

    const userDataDir = app.getPath('userData');
    const defaultCaptureDir = path.join(app.getPath('pictures'), DEFAULT_CAPTURE_SUBDIR);

    const syncLoginItem = (openAtLogin: boolean): void => {
      if (isHeadlessTest) return;
      try {
        app.setLoginItemSettings(
          buildLoginItemSettings({
            openAtLogin,
            isPackaged: app.isPackaged,
            execPath: process.execPath,
            appPath: app.getAppPath(),
          })
        );
      } catch (err) {
        console.warn('[Nook] setLoginItemSettings skipped:', err);
      }
    };

    settingsStore = new SettingsStore({
      filePath: path.join(userDataDir, 'settings.json'),
      defaultCaptureDir,
      onLoginItemSync: syncLoginItem,
    });

    // Upgrade any existing Windows login-item entry to include `--minimized`.
    if (settingsStore.get().launchAtStartup) {
      syncLoginItem(true);
    }

    clipboardStore = new ClipboardStore({
      historyFilePath: path.join(userDataDir, 'clipboard-history.json'),
      cacheDir: path.join(userDataDir, 'clipboard-cache'),
    });

    clipboardStore.subscribe((entries) => {
      broadcast(IPC_CHANNELS.EVENT_CLIPBOARD_CHANGED, entries);
    });

    tasksStore = new TasksStore({
      filePath: path.join(userDataDir, 'tasks.json'),
    });

    tasksStore.subscribe((tasks) => {
      broadcast(IPC_CHANNELS.EVENT_TASKS_CHANGED, tasks);
    });

    bridgeClient = new BridgeClient({
      executablePath: getBridgeExecutablePath(),
      pythonScriptPath: getBridgePythonScriptPath(),
      cacheDir: clipboardStore.getCacheDir(),
      ignorePid: process.pid,
    });

    notchWindow = new NotchWindowController({
      getSettings: () => settingsStore.get(),
      onRuntimeChanged: (state) => {
        broadcast(IPC_CHANNELS.EVENT_RUNTIME_CHANGED, state);
        tutorialWindow?.notifyNotchRuntime(state);
      },
      onDisplaysChanged: () => {
        tutorialWindow?.reposition();
      },
      bridgeClient,
      getPreloadPath,
      getRendererTarget: () => getRendererTarget('notch'),
    });

    captureWindow = new CaptureWindowController();

    dashboardWindow = new DashboardWindowController({
      getSettings: () => settingsStore.get(),
      isQuitting: () => isQuitting,
    });

    tutorialWindow = new TutorialWindowController({
      notchWindow,
      onStateChanged: (state) => {
        broadcast(IPC_CHANNELS.EVENT_TUTORIAL_CHANGED, state);
      },
      onCompleteOnboarding: () => {
        const prev = settingsStore.get();
        if (!prev.onboardingCompleted) {
          const next = settingsStore.update({ onboardingCompleted: true });
          applySettingsSideEffects(prev, next);
        }
      },
      onBeforeStart: () => {
        if (tutorialAutoStartTimer) {
          clearTimeout(tutorialAutoStartTimer);
          tutorialAutoStartTimer = null;
        }
        if (notchWindow.getRuntimeState().position !== 'top') {
          setNotchPosition('top', { showToast: false });
        }
        const dashWin = dashboardWindow?.getBrowserWindow();
        if (dashWin && !dashWin.isDestroyed() && dashWin.isVisible() && !dashWin.isMinimized()) {
          dashWin.minimize();
        }
      },
      bridgeClient,
      getPreloadPath,
      getRendererTarget: () => getRendererTarget('tutorial'),
    });

    const initialSettings = settingsStore.get();
    focusTimer = new FocusTimerEngine({
      focusMinutes: initialSettings.focusMinutes,
      breakMinutes: initialSettings.breakMinutes,
      onChange: (state) => {
        broadcast(IPC_CHANNELS.EVENT_FOCUS_CHANGED, state);
        syncCompactDualActivity();
      },
      onPhaseComplete: (completedPhase) => {
        showPhaseNotification(completedPhase);
      },
    });

    screenshotService = new ScreenshotService({
      settingsStore,
      clipboardStore,
      bridgeClient,
      notchWindow,
      captureWindow,
      showToast: (message, tone) => notchWindow.showToast(message, tone),
    });

    const notificationIconPath = getAssetPath('icons', 'nook-mascot.png');
    updateService = new UpdateService({
      currentVersion: app.getVersion(),
      bridgeClient,
      openExternal: (url) => shell.openExternal(url),
      isNotificationSupported: () => Notification.isSupported(),
      createNotification: (opts) => new Notification(opts),
      notificationIconPath: fs.existsSync(notificationIconPath) ? notificationIconPath : undefined,
      disableNotifications: isHeadlessTest,
    });

    updateService.on('changed', (state) => {
      broadcast(IPC_CHANNELS.UPDATE_CHANGED, state);
      trayController?.refreshMenu();
    });

    trayController = new TrayController({
      getRuntime: () => notchWindow.getRuntimeState(),
      getSettings: () => settingsStore.get(),
      getUpdateState: () => updateService.getState(),
      onToggleVisibility: () => {
        notchWindow.toggleVisibility();
        trayController.refreshMenu();
      },
      onSetPosition: (position) => {
        setNotchPosition(position, { showToast: true });
      },
      onSelectMode: (mode) => {
        notchWindow.switchModeFromHotkey(mode);
        if (mode === 2) {
          void refreshOpenWindows();
        } else if (mode === 3) {
          void refreshMedia();
          void refreshAudio();
        }
        trayController.refreshMenu();
      },
      onOpenDashboard: () => {
        dashboardWindow.show();
      },
      onStartTutorial: () => {
        tutorialWindow.start();
      },
      onCheckForUpdates: () => {
        void updateService.checkForUpdates({ manual: true }).then((state) => {
          if (state.status === 'available') {
            notchWindow.showToast('Update available on Microsoft Store', 'terracotta', 3500);
          } else if (state.status === 'up-to-date') {
            notchWindow.showToast('Nook is up to date', 'sage', 2400);
          } else if (state.status === 'unpackaged') {
            notchWindow.showToast('Install via Microsoft Store for auto-updates', 'ochre', 3000);
          } else if (state.status === 'error') {
            notchWindow.showToast('Could not check Microsoft Store', 'rust', 2800);
          }
        });
      },
      onOpenStoreUpdate: () => {
        void updateService.openStoreUpdate();
      },
      onTogglePauseHotkeys: () => {
        const prev = settingsStore.get();
        const next = settingsStore.update({
          hotkeys: { paused: !prev.hotkeys.paused },
        });
        applySettingsSideEffects(prev, next);
      },
      onQuit: () => {
        isQuitting = true;
        app.quit();
      },
    });

    // Wire native bridge events
    bridgeClient.on('status', (status) => {
      notchWindow.setBridgeStatus(status);
      if (!status.connected && (cachedMedia.available || cachedMedia.status !== 'stopped')) {
        cachedMedia = { ...DEFAULT_MEDIA_STATE };
        broadcast(IPC_CHANNELS.EVENT_MEDIA_CHANGED, cachedMedia);
        syncCompactDualActivity();
      }
    });

    bridgeClient.on('ready', () => {
      const currentSettings = settingsStore.get();
      void bridgeClient.setHotkeys(currentSettings.hotkeys);
      notchWindow.onBridgeReady();
      tutorialWindow?.onBridgeReady();
      void refreshOpenWindows();
      void refreshMedia();
      void refreshAudio();
    });

    bridgeClient.on('outside-pointer-down', (evt) => {
      notchWindow.handleOutsidePointerDown(evt);
    });

    bridgeClient.on('hotkey', (evt) => {
      if (evt.action === 'toggle-notch') {
        notchWindow.toggleVisibility();
        trayController.refreshMenu();
      } else if (evt.action === 'mode-1') {
        notchWindow.switchModeFromHotkey(1);
        trayController.refreshMenu();
      } else if (evt.action === 'mode-2') {
        notchWindow.switchModeFromHotkey(2);
        void refreshOpenWindows();
        trayController.refreshMenu();
      } else if (evt.action === 'mode-3') {
        notchWindow.switchModeFromHotkey(3);
        void refreshMedia();
        void refreshAudio();
        trayController.refreshMenu();
      } else if (evt.action === 'mode-4') {
        notchWindow.switchModeFromHotkey(4);
        trayController.refreshMenu();
      } else if (evt.action === 'paste-1') {
        void pasteClipboardSlot(0);
      } else if (evt.action === 'paste-2') {
        void pasteClipboardSlot(1);
      } else if (evt.action === 'paste-3') {
        void pasteClipboardSlot(2);
      } else if (evt.action === 'position-left') {
        setNotchPosition('left', { showToast: true });
      } else if (evt.action === 'position-top') {
        setNotchPosition('top', { showToast: true });
      } else if (evt.action === 'position-right') {
        setNotchPosition('right', { showToast: true });
      }
    });

    bridgeClient.on('clipboard-change', (evt) => {
      const added = clipboardStore.addFromBridgeEvent(evt);
      if (added) {
        tutorialWindow?.notifyClipboardAdded();
      }
    });

    bridgeClient.on('foreground-changed', () => {
      scheduleForegroundWindowRefresh();
    });

    bridgeClient.on('media-changed', (evt) => {
      cachedMedia = {
        available: evt.available,
        title: evt.title,
        artist: evt.artist,
        appName: evt.appName,
        status: evt.status,
        ...(evt.thumbnailDataUrl ? { thumbnailDataUrl: evt.thumbnailDataUrl } : {}),
      };
      broadcast(IPC_CHANNELS.EVENT_MEDIA_CHANGED, cachedMedia);
      syncCompactDualActivity();
    });

    bridgeClient.on('audio-changed', (evt) => {
      cachedAudio = {
        volume: evt.volume,
        speakerMuted: evt.speakerMuted,
        micMuted: evt.micMuted,
        hasMic: evt.hasMic,
      };
      broadcast(IPC_CHANNELS.EVENT_AUDIO_CHANGED, cachedAudio);
    });

    bridgeClient.on('error', (evt) => {
      console.warn(`[Nook Bridge:${evt.source ?? 'bridge'}] ${evt.message}`);
    });

    registerIpcHandlers();

    // Launch core UI & native helper
    const shouldAutoStartTutorial =
      !settingsStore.get().onboardingCompleted &&
      !isHeadlessTest &&
      !startMinimized &&
      !startupFlags.skipTutorial;

    const notchWin = notchWindow.create();
    trayController.create();

    if (
      shouldShowDashboardOnLaunch({
        showDashboard: startupFlags.showDashboard,
        startMinimized,
        isHeadlessTest,
        shouldAutoStartTutorial,
      })
    ) {
      dashboardWindow.show();
    }

    if (shouldAutoStartTutorial) {
      notchWin.once('ready-to-show', () => {
        if (isQuitting || cleanupCompleted) return;
        tutorialAutoStartTimer = setTimeout(() => {
          tutorialAutoStartTimer = null;
          if (isQuitting || cleanupCompleted) return;
          if (!settingsStore.get().onboardingCompleted && !tutorialWindow.getState().active) {
            tutorialWindow.start();
          }
        }, 850);
      });
    }

    bridgeClient.start();
    updateService.start();

    if (smokeExitMs !== null) {
      smokeExitTimer = setTimeout(() => {
        isQuitting = true;
        app.quit();
      }, smokeExitMs);
    }
  });
}
