import type {
  BrowserWindow,
  BrowserWindowConstructorOptions,
  Display,
  Rectangle,
} from 'electron';
import * as path from 'node:path';
import { NOTCH_DIMENSIONS, createDefaultRuntimeState } from '../shared/defaults';
import type {
  BridgeOutsidePointerDownEvent,
  BridgeStatus,
  NookSettings,
  NotchExpandOptions,
  NotchMode,
  NotchRuntimeState,
  OverlayHitRectResult,
  OverlayInputFocusResult,
  OverlayRegionRect,
  OverlayWindowConfigResult,
  ToastTone,
  TutorialHighlightTarget,
  WatchOutsideRectResult,
} from '../shared/types';
import type { RendererTarget } from './paths';

const POINTER_POLL_INTERVAL_MS = 33; // ~30 Hz
const COLLAPSED_HIT_PAD_PX = 6;
const EXPANDED_HIT_HALO_PX = 16;
export const HOVER_EXPAND_DELAY_MS = 150; // Dwell prevents 33ms poll from stealing mouse clicks on CompactPill
export const HOTKEY_PREVIEW_COLLAPSE_MS = 3500;
export const COLLAPSE_REGION_DELAY_MS = 260; // Slightly longer than 240ms CSS shrink transition
export const POST_SHOW_RESYNC_DELAY_MS = 120; // Follow-up Win32 RWH/Z-order verification after hide->show
const DEFAULT_TOAST_DURATION_MS = 2600;
const OUTSIDE_WATCH_PADDING_PX = 4;

export const COMPACT_OVERLAY_REGION: OverlayRegionRect = {
  x: Math.round((NOTCH_DIMENSIONS.windowWidth - NOTCH_DIMENSIONS.collapsedWidth) / 2),
  y: 0,
  width: NOTCH_DIMENSIONS.collapsedWidth,
  height: NOTCH_DIMENSIONS.collapsedHeight,
  radius: 18,
  topFlat: true,
};

export const COMPACT_DUAL_OVERLAY_REGION: OverlayRegionRect = {
  x: Math.round((NOTCH_DIMENSIONS.windowWidth - NOTCH_DIMENSIONS.collapsedDualWidth) / 2),
  y: 0,
  width: NOTCH_DIMENSIONS.collapsedDualWidth,
  height: NOTCH_DIMENSIONS.collapsedHeight,
  radius: 18,
  topFlat: true,
};

export const EXPANDED_OVERLAY_REGION: OverlayRegionRect = {
  x: Math.round((NOTCH_DIMENSIONS.windowWidth - NOTCH_DIMENSIONS.expandedWidth) / 2),
  y: 0,
  width: NOTCH_DIMENSIONS.expandedWidth,
  height: NOTCH_DIMENSIONS.expandedHeight,
  radius: 24,
  topFlat: true,
};

type ExpandReason = 'none' | 'hover' | 'sticky' | 'hotkey';

export interface NotchOverlayBridge {
  isConnected(): boolean;
  configureOverlayWindow(params: {
    hwnd: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    coordinateSpace?: 'dip' | 'physical';
    region?: OverlayRegionRect | null;
    clearRegion?: boolean;
  }): Promise<OverlayWindowConfigResult | null>;
  setOverlayHitRect(params: {
    hwnd?: string;
    x: number;
    y: number;
    width: number;
    height: number;
    radius?: number;
    topFlat?: boolean;
  }): Promise<OverlayHitRectResult | null>;
  setWatchOutsideRect(params: {
    active: boolean;
    hwnd?: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    coordinateSpace?: 'dip' | 'physical';
    padding?: number;
  }): Promise<WatchOutsideRectResult | null>;
  setOverlayInputFocus?(params: {
    hwnd: string;
    focused: boolean;
    restoreExternal?: boolean;
  }): Promise<OverlayInputFocusResult | null>;
}

export interface NotchScreenAdapter {
  getAllDisplays(): Display[];
  getPrimaryDisplay(): Display;
  getCursorScreenPoint(): { x: number; y: number };
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  removeListener(event: string, listener: (...args: unknown[]) => void): unknown;
}

export interface NotchElectronAdapter {
  BrowserWindow: new (options: BrowserWindowConstructorOptions) => BrowserWindow;
  screen: NotchScreenAdapter;
}

export interface NotchWindowControllerOptions {
  getSettings: () => NookSettings;
  onRuntimeChanged: (state: NotchRuntimeState) => void;
  onDisplaysChanged?: () => void;
  bridgeClient?: NotchOverlayBridge;
  electron?: NotchElectronAdapter;
  getPreloadPath?: () => string;
  getRendererTarget?: () => RendererTarget;
  platform?: NodeJS.Platform;
}

export function parseNativeWindowHandle(
  handle: Buffer | Uint8Array | null | undefined
): string | null {
  if (!handle || handle.length < 4) {
    return null;
  }
  const buf = Buffer.isBuffer(handle) ? handle : Buffer.from(handle);
  if (buf.length >= 8) {
    const val = buf.readBigUInt64LE(0);
    return val > 0n ? val.toString(10) : null;
  }
  const val = buf.readUInt32LE(0);
  return val > 0 ? String(val) : null;
}

function loadDefaultElectron(): NotchElectronAdapter {
  // Lazy require so unit tests can inject a mock adapter without loading Electron runtime.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('electron') as typeof import('electron');
  return {
    BrowserWindow: mod.BrowserWindow,
    screen: mod.screen,
  };
}

function defaultPreloadPath(): string {
  return path.resolve(__dirname, '../preload/preload.js');
}

function defaultRendererTarget(): RendererTarget {
  const devServerUrl = process.env.VITE_DEV_SERVER_URL?.trim();
  const htmlName = 'index-notch.html';
  if (devServerUrl) {
    const normalizedBase = devServerUrl.replace(/\/+$/, '');
    return { type: 'url', url: `${normalizedBase}/${htmlName}` };
  }
  return {
    type: 'file',
    filePath: path.resolve(__dirname, '../renderer', htmlName),
  };
}

export class NotchWindowController {
  private readonly getSettings: () => NookSettings;
  private readonly onRuntimeChanged: (state: NotchRuntimeState) => void;
  private readonly onDisplaysChanged?: () => void;
  private readonly bridgeClient?: NotchOverlayBridge;
  private readonly electron: NotchElectronAdapter;
  private readonly getPreloadPathFn: () => string;
  private readonly getRendererTargetFn: () => RendererTarget;
  private readonly platform: NodeJS.Platform;

  private win: BrowserWindow | null = null;
  private runtime: NotchRuntimeState = createDefaultRuntimeState();
  private windowBounds: Rectangle = {
    x: 0,
    y: 0,
    width: NOTCH_DIMENSIONS.windowWidth,
    height: NOTCH_DIMENSIONS.windowHeight,
  };

  private expandReason: ExpandReason = 'none';
  private requireCursorExitBeforeHoverExpand = false;
  private overlayConfiguredForCurrentWindow = false;
  private outsideWatchActive = false;
  private inputFocusActive = false;
  private inputFocusSettled = false;
  private inputFocusSeq = 0;
  private suspendedForCapture = false;
  private wasVisibleBeforeSuspend = false;
  private hadBeenHidden = false;

  private pollTimer: NodeJS.Timeout | null = null;
  private hoverExpandTimer: NodeJS.Timeout | null = null;
  private hoverCollapseTimer: NodeJS.Timeout | null = null;
  private hotkeyPreviewTimer: NodeJS.Timeout | null = null;
  private collapseRegionTimer: NodeJS.Timeout | null = null;
  private pendingCollapseFromRegion: OverlayRegionRect | null = null;
  private postShowResyncTimer: NodeJS.Timeout | null = null;
  private toastTimer: NodeJS.Timeout | null = null;
  private toastSeq = 0;

  private readonly handleDisplayChange = () => {
    this.reposition();
    if (this.onDisplaysChanged) {
      this.onDisplaysChanged();
    }
  };

  constructor(options: NotchWindowControllerOptions) {
    this.getSettings = options.getSettings;
    this.onRuntimeChanged = options.onRuntimeChanged;
    this.onDisplaysChanged = options.onDisplaysChanged;
    this.bridgeClient = options.bridgeClient;
    this.electron = options.electron ?? loadDefaultElectron();
    this.getPreloadPathFn = options.getPreloadPath ?? defaultPreloadPath;
    this.getRendererTargetFn = options.getRendererTarget ?? defaultRendererTarget;
    this.platform = options.platform ?? process.platform;
  }

  create(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) {
      return this.win;
    }

    const display = this.getTargetDisplay();
    const bounds = this.computeBoundsForDisplay(display);
    this.windowBounds = bounds;

    const win = new this.electron.BrowserWindow({
      title: '',
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      transparent: true,
      frame: false,
      thickFrame: false,
      roundedCorners: false,
      autoHideMenuBar: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      focusable: false,
      hasShadow: false,
      show: false,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: this.getPreloadPathFn(),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false,
      },
    });

    this.win = win;
    this.overlayConfiguredForCurrentWindow = false;
    this.outsideWatchActive = false;
    this.inputFocusActive = false;
    this.inputFocusSettled = false;

    if (typeof win.setMenuBarVisibility === 'function') {
      win.setMenuBarVisibility(false);
    }
    win.setAlwaysOnTop(true, 'screen-saver');

    // On Windows 11, setVisibleOnAllWorkspaces can mutate Win32 frame/DWM state and
    // trigger a ghost native titlebar strip behind transparent frameless windows.
    if (this.platform !== 'win32') {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    }

    // NEVER call win.setIgnoreMouseEvents(true, { forward: true }) / WS_EX_TRANSPARENT:
    // Win32 SetWindowRgn clips hit-testing to the exact pill/card so both touchscreens
    // and mice hit the visible surface directly on the first tap across unlimited cycles.

    const target = this.getRendererTargetFn();
    if (target.type === 'url') {
      void win.loadURL(target.url);
    } else {
      void win.loadFile(target.filePath);
    }

    win.once('ready-to-show', () => {
      if (win.isDestroyed()) return;
      this.reposition(false);
      if (this.runtime.visible && !this.suspendedForCapture) {
        this.showWindowInactive();
      } else {
        this.configureNativeOverlay();
      }
    });

    win.on('blur', () => {
      if (this.win === win && this.inputFocusActive && this.inputFocusSettled) {
        void this.setInputFocus(false, { restoreExternal: false });
      }
    });

    win.on('closed', () => {
      if (this.win === win) {
        this.win = null;
        this.overlayConfiguredForCurrentWindow = false;
        this.outsideWatchActive = false;
        this.inputFocusActive = false;
        this.inputFocusSettled = false;
      }
    });

    this.electron.screen.on('display-metrics-changed', this.handleDisplayChange);
    this.electron.screen.on('display-added', this.handleDisplayChange);
    this.electron.screen.on('display-removed', this.handleDisplayChange);

    this.startPointerPolling();
    return win;
  }

  onBridgeReady(): void {
    this.overlayConfiguredForCurrentWindow = false;
    this.outsideWatchActive = false;
    if (!this.win || this.win.isDestroyed()) {
      return;
    }
    if (this.inputFocusActive) {
      void this.setInputFocus(false, { restoreExternal: false });
    }
    this.configureNativeOverlay();
    this.syncOutsideWatch(true);
  }

  handleOutsidePointerDown(_event?: BridgeOutsidePointerDownEvent): void {
    if (!this.runtime.visible || !this.runtime.expanded || this.suspendedForCapture) {
      return;
    }
    if (this.runtime.pinnedOpen) {
      if (this.inputFocusActive) {
        void this.setInputFocus(false, { restoreExternal: false });
      }
      return;
    }
    this.enterCollapsed({
      suppressHoverIfInsidePill: true,
      restoreExternalFocus: false,
    });
  }

  isInputFocusActive(): boolean {
    return this.inputFocusActive;
  }

  async setInputFocus(
    focused: boolean,
    options?: { restoreExternal?: boolean }
  ): Promise<void> {
    if (focused) {
      const win = this.win;
      if (
        !win ||
        win.isDestroyed() ||
        !this.runtime.visible ||
        !this.runtime.expanded ||
        this.suspendedForCapture
      ) {
        return;
      }

      const seq = ++this.inputFocusSeq;
      this.inputFocusActive = true;
      this.inputFocusSettled = false;

      // Keep Notch sticky-expanded while typing (never hover/preview auto-collapse)
      // and ensure outside-pointer-down watch is armed so outside clicks release immediately.
      this.clearHoverCollapseTimer();
      this.clearHotkeyPreviewTimer();
      if (this.expandReason !== 'sticky') {
        this.expandReason = 'sticky';
      }
      this.syncOutsideWatch();

      // Proven Windows 11 sequence:
      // 1. Enable Electron focusable FIRST so Chromium Aura WidgetDelegate::CanActivate() is true.
      try {
        if (typeof win.setFocusable === 'function') {
          win.setFocusable(true);
        }
      } catch {
        // Ignore transient Win32 transition errors
      }

      // 2. Ask native bridge to strip WS_EX_NOACTIVATE, keep WS_POPUP/empty title/DWM clean,
      //    and focus Chrome_RenderWidgetHostHWND without overwriting last_external_hwnd.
      if (
        this.platform === 'win32' &&
        this.bridgeClient?.isConnected() &&
        typeof this.bridgeClient.setOverlayInputFocus === 'function'
      ) {
        const hwnd = this.getNativeHwnd();
        if (hwnd) {
          await this.bridgeClient.setOverlayInputFocus({
            hwnd,
            focused: true,
          });
        }
      } else if (this.platform !== 'win32') {
        try {
          if (typeof win.focus === 'function') {
            win.focus();
          }
        } catch {
          // Ignore focus errors on non-win32 platforms
        }
      }

      if (
        seq !== this.inputFocusSeq ||
        !this.inputFocusActive ||
        this.win !== win ||
        win.isDestroyed() ||
        !this.runtime.visible ||
        !this.runtime.expanded ||
        this.suspendedForCapture
      ) {
        if (seq === this.inputFocusSeq && this.inputFocusActive) {
          await this.setInputFocus(false, { restoreExternal: false });
        }
        return;
      }

      this.inputFocusSettled = true;
      return;
    }

    if (!this.inputFocusActive) {
      return;
    }

    const restoreExternal = options?.restoreExternal === true;
    this.inputFocusSeq += 1;
    this.inputFocusActive = false;
    this.inputFocusSettled = false;

    const win = this.win;
    const hwnd = this.getNativeHwnd();
    if (win && !win.isDestroyed()) {
      // Proven Windows 11 release order:
      // 1. Blur BEFORE setFocusable(false) so Chromium dispatches win:blur / input:blur cleanly
      //    and clears document.hasFocus() + text caret.
      try {
        const shouldBlur = typeof win.isFocused === 'function' ? win.isFocused() : true;
        if (shouldBlur && typeof win.blur === 'function') {
          win.blur();
        }
      } catch {
        // Ignore transient Win32 transition errors
      }

      // 2. Restore Electron focusable=false AFTER blur.
      try {
        if (typeof win.setFocusable === 'function') {
          win.setFocusable(false);
        }
      } catch {
        // Ignore transient Win32 transition errors
      }
    }

    // 3. Re-add WS_EX_NOACTIVATE, keep styles/DWM clean, optionally restore last_external_hwnd.
    if (
      hwnd &&
      this.platform === 'win32' &&
      this.bridgeClient?.isConnected() &&
      typeof this.bridgeClient.setOverlayInputFocus === 'function'
    ) {
      await this.bridgeClient.setOverlayInputFocus({
        hwnd,
        focused: false,
        restoreExternal,
      });
    }

    this.syncOutsideWatch();
  }

  getRuntimeState(): NotchRuntimeState {
    return {
      ...this.runtime,
      bridgeStatus: { ...this.runtime.bridgeStatus },
      toast: this.runtime.toast ? { ...this.runtime.toast } : null,
    };
  }

  getTargetDisplay(): Display {
    const settings = this.getSettings();
    const displays = this.electron.screen.getAllDisplays();
    if (settings.displayId !== null) {
      const matched = displays.find((d) => d.id === settings.displayId);
      if (matched) {
        return matched;
      }
    }
    return this.electron.screen.getPrimaryDisplay();
  }

  reposition(syncOverlay = true): void {
    const win = this.win;
    if (!win || win.isDestroyed()) return;
    const display = this.getTargetDisplay();
    const bounds = this.computeBoundsForDisplay(display);
    this.windowBounds = bounds;
    try {
      const current = typeof win.getBounds === 'function' ? win.getBounds() : null;
      const changed =
        !current ||
        current.x !== bounds.x ||
        current.y !== bounds.y ||
        current.width !== bounds.width ||
        current.height !== bounds.height;
      if (changed) {
        win.setBounds(bounds, false);
      }
      if (this.runtime.visible && !this.suspendedForCapture) {
        win.setAlwaysOnTop(true, 'screen-saver');
      }
    } catch {
      // Ignore transient Win32 display transition errors
    }

    if (syncOverlay) {
      this.configureNativeOverlay();
      this.syncOutsideWatch(true);
    }
  }

  setMode(mode: NotchMode): NotchRuntimeState {
    if (mode !== 4 && this.inputFocusActive) {
      void this.setInputFocus(false, { restoreExternal: true });
    }
    if (this.runtime.activeMode !== mode) {
      this.runtime.activeMode = mode;
      this.emitRuntime();
    }
    if (this.runtime.expanded && this.expandReason === 'hotkey') {
      this.clearHotkeyPreviewTimer();
      if (!this.runtime.pinnedOpen && !this.isCursorInsideExpandedRect()) {
        this.startHotkeyPreviewCollapseTimer();
      }
    }
    return this.getRuntimeState();
  }

  switchModeFromHotkey(mode: NotchMode): NotchRuntimeState {
    if (mode !== 4 && this.inputFocusActive) {
      void this.setInputFocus(false, { restoreExternal: true });
    }
    this.runtime.activeMode = mode;
    this.enterExpanded('hotkey', { showIfHidden: true });
    return this.getRuntimeState();
  }

  setExpanded(expanded: boolean, options?: NotchExpandOptions): NotchRuntimeState {
    if (expanded) {
      const reason = this.resolveExpandReason(options);
      this.enterExpanded(reason, {
        pinnedOpen: options?.pinnedOpen,
        showIfHidden: true,
      });
    } else {
      this.enterCollapsed({ suppressHoverIfInsidePill: true });
    }
    return this.getRuntimeState();
  }

  setPinnedOpen(pinnedOpen: boolean): NotchRuntimeState {
    if (pinnedOpen) {
      this.enterExpanded('sticky', { pinnedOpen: true, showIfHidden: true });
      return this.getRuntimeState();
    }

    this.clearHoverCollapseTimer();
    this.clearHotkeyPreviewTimer();
    this.runtime.pinnedOpen = false;
    if (this.runtime.expanded) {
      // Unpinning returns to auto-collapse on pointer leave AND enables outside-click collapse
      // (unless actively typing in Tasks input, which stays sticky until blur/outside-click).
      this.expandReason = this.inputFocusActive ? 'sticky' : 'hover';
      this.syncOutsideWatch();
    }
    this.emitRuntime();
    return this.getRuntimeState();
  }

  toggleVisibility(): NotchRuntimeState {
    return this.setVisible(!this.runtime.visible);
  }

  setVisible(visible: boolean): NotchRuntimeState {
    this.clearHoverExpandTimer();
    this.clearHoverCollapseTimer();
    this.clearHotkeyPreviewTimer();
    this.clearCollapseRegionTimer();
    this.clearPostShowResyncTimer();

    this.runtime.visible = visible;
    if (!visible) {
      if (this.inputFocusActive) {
        void this.setInputFocus(false, { restoreExternal: true });
      }
      this.runtime.expanded = false;
      this.runtime.pinnedOpen = false;
      this.expandReason = 'none';
      this.requireCursorExitBeforeHoverExpand = false;
      this.hadBeenHidden = true;
      this.syncOutsideWatch();
      if (this.win && !this.win.isDestroyed()) {
        this.win.hide();
      }
    } else if (!this.suspendedForCapture) {
      this.reposition(false);
      this.showWindowInactive();
    }

    this.emitRuntime();
    return this.getRuntimeState();
  }

  // Legacy IPC no-op: pointer tracking lives exclusively in the main process + native SetWindowRgn.
  setHovering(_hovering: boolean): void {
    // Intentionally empty — prevents stale renderer hover latches from deadlocking collapse cycles.
  }

  // Legacy IPC no-op: NEVER apply WS_EX_TRANSPARENT / setIgnoreMouseEvents on the Notch window.
  setIgnoreMouseEvents(_ignore: boolean): void {
    // Intentionally empty — Win32 SetWindowRgn keeps the visible pill 100% touch & click interactive.
  }

  setBridgeStatus(status: BridgeStatus): void {
    this.runtime.bridgeStatus = { ...status };
    this.emitRuntime();
  }

  setTutorialHighlight(target: TutorialHighlightTarget): NotchRuntimeState {
    if (this.runtime.tutorialHighlight !== target) {
      this.runtime.tutorialHighlight = target;
      this.emitRuntime();
    }
    return this.getRuntimeState();
  }

  setCompactWide(wide: boolean): void {
    const nextWide = Boolean(wide);
    if (this.runtime.compactWide === nextWide) {
      return;
    }

    this.runtime.compactWide = nextWide;
    this.emitRuntime();

    if (!this.runtime.visible || this.suspendedForCapture || this.runtime.expanded) {
      return;
    }

    if (nextWide) {
      this.clearCollapseRegionTimer();
      this.applyOverlayRegion(COMPACT_DUAL_OVERLAY_REGION);
      return;
    }

    const previousPending = this.pendingCollapseFromRegion;
    this.clearCollapseRegionTimer();
    this.pendingCollapseFromRegion = previousPending ?? COMPACT_DUAL_OVERLAY_REGION;
    this.collapseRegionTimer = setTimeout(() => {
      this.collapseRegionTimer = null;
      this.pendingCollapseFromRegion = null;
      if (!this.runtime.expanded && this.runtime.visible && !this.suspendedForCapture) {
        this.applyOverlayRegion(this.getCompactRegion());
      }
    }, COLLAPSE_REGION_DELAY_MS);
  }

  showToast(
    message: string,
    tone: ToastTone = 'sage',
    durationMs = DEFAULT_TOAST_DURATION_MS
  ): void {
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }

    this.runtime.toast = {
      id: ++this.toastSeq,
      message,
      tone,
    };
    this.emitRuntime();

    const activeId = this.toastSeq;
    this.toastTimer = setTimeout(() => {
      this.toastTimer = null;
      if (this.runtime.toast && this.runtime.toast.id === activeId) {
        this.runtime.toast = null;
        this.emitRuntime();
      }
    }, durationMs);
  }

  dismissToast(): void {
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    if (this.runtime.toast !== null) {
      this.runtime.toast = null;
      this.emitRuntime();
    }
  }

  suspendForCapture(): void {
    if (this.suspendedForCapture) return;
    this.suspendedForCapture = true;
    this.wasVisibleBeforeSuspend = this.runtime.visible;
    this.hadBeenHidden = true;
    this.clearHoverExpandTimer();
    this.clearHoverCollapseTimer();
    this.clearHotkeyPreviewTimer();
    this.clearCollapseRegionTimer();
    this.clearPostShowResyncTimer();
    if (this.inputFocusActive) {
      void this.setInputFocus(false, { restoreExternal: false });
    }
    this.syncOutsideWatch();
    if (this.win && !this.win.isDestroyed()) {
      this.win.hide();
    }
  }

  resumeFromCapture(): void {
    if (!this.suspendedForCapture) return;
    this.suspendedForCapture = false;
    if (this.wasVisibleBeforeSuspend && this.runtime.visible) {
      this.reposition(false);
      this.showWindowInactive();
      if (
        this.runtime.expanded &&
        this.expandReason === 'hotkey' &&
        !this.runtime.pinnedOpen &&
        !this.isCursorInsideExpandedRect()
      ) {
        this.startHotkeyPreviewCollapseTimer();
      }
    }
  }

  send(channel: string, payload: unknown): void {
    if (this.win && !this.win.isDestroyed() && !this.win.webContents.isDestroyed()) {
      this.win.webContents.send(channel, payload);
    }
  }

  dispose(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.clearHoverExpandTimer();
    this.clearHoverCollapseTimer();
    this.clearHotkeyPreviewTimer();
    this.clearCollapseRegionTimer();
    this.clearPostShowResyncTimer();
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }

    if (this.inputFocusActive) {
      void this.setInputFocus(false, { restoreExternal: false });
    }

    if (this.outsideWatchActive && this.bridgeClient?.isConnected() && this.platform === 'win32') {
      this.outsideWatchActive = false;
      void this.bridgeClient.setWatchOutsideRect({ active: false });
    }

    this.electron.screen.removeListener('display-metrics-changed', this.handleDisplayChange);
    this.electron.screen.removeListener('display-added', this.handleDisplayChange);
    this.electron.screen.removeListener('display-removed', this.handleDisplayChange);

    if (this.win && !this.win.isDestroyed()) {
      this.win.destroy();
    }
    this.win = null;
    this.overlayConfiguredForCurrentWindow = false;
  }

  // -------------------------------------------------------------------------
  // State transitions & native Win32 overlay synchronization
  // -------------------------------------------------------------------------

  private resolveExpandReason(options?: NotchExpandOptions): Exclude<ExpandReason, 'none'> {
    if (
      options?.stickyUntilOutsideClick === true ||
      options?.source === 'touch' ||
      options?.source === 'click'
    ) {
      return 'sticky';
    }
    if (options?.source === 'mouse') {
      return 'hover';
    }
    if (options?.source === 'hotkey' || options?.stickyUntilOutsideClick === false) {
      return 'hotkey';
    }
    return 'sticky';
  }

  private enterExpanded(
    reason: Exclude<ExpandReason, 'none'>,
    options?: { pinnedOpen?: boolean; showIfHidden?: boolean }
  ): void {
    this.clearHoverExpandTimer();
    this.clearHoverCollapseTimer();
    this.clearHotkeyPreviewTimer();
    this.clearCollapseRegionTimer();
    this.requireCursorExitBeforeHoverExpand = false;

    const wasHidden = !this.runtime.visible;
    const wasExpanded = this.runtime.expanded;

    if (
      wasExpanded &&
      this.expandReason === 'sticky' &&
      (reason === 'hover' || this.inputFocusActive)
    ) {
      // Never downgrade an explicit touch/click-sticky or active typing open.
      this.expandReason = 'sticky';
    } else {
      this.expandReason = reason;
    }

    this.runtime.expanded = true;
    if (typeof options?.pinnedOpen === 'boolean') {
      this.runtime.pinnedOpen = options.pinnedOpen;
    }

    if (wasHidden && options?.showIfHidden !== false) {
      this.runtime.visible = true;
      if (!this.suspendedForCapture) {
        this.reposition(false);
        this.showWindowInactive();
      }
    } else if (!this.suspendedForCapture && this.win && !this.win.isDestroyed()) {
      this.win.setAlwaysOnTop(true, 'screen-saver');
      // Apply expanded SetWindowRgn FIRST so FIFO bridge watch-rect reads expanded bounds.
      this.applyOverlayRegion(EXPANDED_OVERLAY_REGION);
      this.syncOutsideWatch();
    }

    if (
      this.expandReason === 'hotkey' &&
      !this.runtime.pinnedOpen &&
      !this.isCursorInsideExpandedRect()
    ) {
      this.startHotkeyPreviewCollapseTimer();
    }

    this.emitRuntime();
  }

  private enterCollapsed(options?: {
    immediateRegion?: boolean;
    suppressHoverIfInsidePill?: boolean;
    restoreExternalFocus?: boolean;
  }): void {
    this.clearHoverExpandTimer();
    this.clearHoverCollapseTimer();
    this.clearHotkeyPreviewTimer();
    this.clearCollapseRegionTimer();

    if (this.inputFocusActive) {
      void this.setInputFocus(false, {
        restoreExternal: options?.restoreExternalFocus ?? true,
      });
    }

    const wasExpanded = this.runtime.expanded;
    this.runtime.expanded = false;
    this.runtime.pinnedOpen = false;
    this.expandReason = 'none';

    if (options?.suppressHoverIfInsidePill && this.isCursorInsideCompactRect()) {
      this.requireCursorExitBeforeHoverExpand = true;
    }

    // Disarm outside-pointer-down hook immediately when collapsing.
    this.syncOutsideWatch();
    this.emitRuntime();

    if (!this.runtime.visible || this.suspendedForCapture) {
      return;
    }

    if (options?.immediateRegion || !wasExpanded) {
      this.applyOverlayRegion(this.getCompactRegion());
      return;
    }

    // Let CSS shrink smoothly (~240ms) before tightening Win32 SetWindowRgn back to compact pill.
    // Re-entering or tapping during this window cancels the timer in enterExpanded().
    this.pendingCollapseFromRegion = EXPANDED_OVERLAY_REGION;
    this.collapseRegionTimer = setTimeout(() => {
      this.collapseRegionTimer = null;
      this.pendingCollapseFromRegion = null;
      if (!this.runtime.expanded && this.runtime.visible && !this.suspendedForCapture) {
        this.applyOverlayRegion(this.getCompactRegion());
      }
    }, COLLAPSE_REGION_DELAY_MS);
  }

  private getCompactRegion(): OverlayRegionRect {
    return this.runtime.compactWide ? COMPACT_DUAL_OVERLAY_REGION : COMPACT_OVERLAY_REGION;
  }

  private getActiveRegion(): OverlayRegionRect {
    if (this.runtime.expanded) {
      return EXPANDED_OVERLAY_REGION;
    }
    if (this.collapseRegionTimer !== null) {
      return this.pendingCollapseFromRegion ?? EXPANDED_OVERLAY_REGION;
    }
    return this.getCompactRegion();
  }

  private getNativeHwnd(): string | null {
    const win = this.win;
    if (!win || win.isDestroyed() || typeof win.getNativeWindowHandle !== 'function') {
      return null;
    }
    try {
      return parseNativeWindowHandle(win.getNativeWindowHandle());
    } catch {
      return null;
    }
  }

  private configureNativeOverlay(): void {
    if (this.platform !== 'win32' || !this.bridgeClient?.isConnected()) {
      return;
    }
    const hwnd = this.getNativeHwnd();
    if (!hwnd) {
      return;
    }
    const region = this.getActiveRegion();
    this.overlayConfiguredForCurrentWindow = true;
    void this.bridgeClient.configureOverlayWindow({
      hwnd,
      region: { ...region },
    });
  }

  private applyOverlayRegion(region: OverlayRegionRect): void {
    if (this.platform !== 'win32' || !this.bridgeClient?.isConnected()) {
      return;
    }
    const hwnd = this.getNativeHwnd();
    if (!hwnd) {
      return;
    }
    if (!this.overlayConfiguredForCurrentWindow) {
      this.overlayConfiguredForCurrentWindow = true;
      void this.bridgeClient.configureOverlayWindow({
        hwnd,
        region: { ...region },
      });
      return;
    }
    void this.bridgeClient.setOverlayHitRect({
      hwnd,
      x: region.x,
      y: region.y,
      width: region.width,
      height: region.height,
      radius: region.radius,
      topFlat: region.topFlat,
    });
  }

  private syncOutsideWatch(force = false): void {
    const hasWindow = Boolean(this.win && !this.win.isDestroyed());
    const shouldWatch =
      hasWindow &&
      this.runtime.visible &&
      this.runtime.expanded &&
      (!this.runtime.pinnedOpen || this.inputFocusActive) &&
      !this.suspendedForCapture;

    if (this.platform !== 'win32' || !this.bridgeClient?.isConnected()) {
      this.outsideWatchActive = false;
      return;
    }

    if (!shouldWatch && !this.outsideWatchActive) {
      return;
    }

    if (!force && this.outsideWatchActive === shouldWatch) {
      return;
    }

    if (shouldWatch) {
      const hwnd = this.getNativeHwnd();
      if (!hwnd) {
        return;
      }
      this.outsideWatchActive = true;
      void this.bridgeClient.setWatchOutsideRect({
        active: true,
        hwnd,
        padding: OUTSIDE_WATCH_PADDING_PX,
      });
    } else {
      this.outsideWatchActive = false;
      void this.bridgeClient.setWatchOutsideRect({
        active: false,
      });
    }
  }

  // -------------------------------------------------------------------------
  // Hit-testing & window geometry
  // -------------------------------------------------------------------------

  private computeBoundsForDisplay(display: Display): Rectangle {
    const width = NOTCH_DIMENSIONS.windowWidth;
    const height = NOTCH_DIMENSIONS.windowHeight;
    const x = Math.round(display.bounds.x + (display.bounds.width - width) / 2);
    const y = Math.round(display.bounds.y);
    return { x, y, width, height };
  }

  private showWindowInactive(): void {
    const win = this.win;
    if (!win || win.isDestroyed()) return;
    const recoveringFromHide = this.hadBeenHidden;
    this.hadBeenHidden = false;
    win.showInactive();
    win.setAlwaysOnTop(true, 'screen-saver');
    this.configureNativeOverlay();
    this.syncOutsideWatch(true);
    if (recoveringFromHide) {
      this.schedulePostShowResync();
    }
  }

  private schedulePostShowResync(): void {
    this.clearPostShowResyncTimer();
    this.postShowResyncTimer = setTimeout(() => {
      this.postShowResyncTimer = null;
      const win = this.win;
      if (!win || win.isDestroyed() || !this.runtime.visible || this.suspendedForCapture) {
        return;
      }
      try {
        win.setAlwaysOnTop(true, 'screen-saver');
      } catch {
        // Ignore transient Win32 transition error
      }
      this.configureNativeOverlay();
      this.syncOutsideWatch(true);
    }, POST_SHOW_RESYNC_DELAY_MS);
  }

  private startPointerPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
    }
    this.pollTimer = setInterval(() => {
      this.pollPointer();
    }, POINTER_POLL_INTERVAL_MS);
  }

  private getLiveAnchor(): { centerX: number; topY: number } {
    try {
      const display = this.getTargetDisplay();
      return {
        centerX: display.bounds.x + display.bounds.width / 2,
        topY: display.bounds.y,
      };
    } catch {
      return {
        centerX: this.windowBounds.x + this.windowBounds.width / 2,
        topY: this.windowBounds.y,
      };
    }
  }

  private isPointInsideCompactRect(
    point: { x: number; y: number },
    centerX: number,
    topY: number
  ): boolean {
    const compactWidth = this.runtime.compactWide
      ? NOTCH_DIMENSIONS.collapsedDualWidth
      : NOTCH_DIMENSIONS.collapsedWidth;
    const halfW = compactWidth / 2 + COLLAPSED_HIT_PAD_PX;
    return (
      point.x >= centerX - halfW &&
      point.x <= centerX + halfW &&
      point.y >= topY - 2 &&
      point.y <= topY + NOTCH_DIMENSIONS.collapsedHeight + COLLAPSED_HIT_PAD_PX
    );
  }

  private isPointInsideExpandedRect(
    point: { x: number; y: number },
    centerX: number,
    topY: number
  ): boolean {
    const halfW = NOTCH_DIMENSIONS.expandedWidth / 2 + EXPANDED_HIT_HALO_PX;
    return (
      point.x >= centerX - halfW &&
      point.x <= centerX + halfW &&
      point.y >= topY - 2 &&
      point.y <= topY + NOTCH_DIMENSIONS.expandedHeight + EXPANDED_HIT_HALO_PX
    );
  }

  private isCursorInsideCompactRect(): boolean {
    try {
      const cursor = this.electron.screen.getCursorScreenPoint();
      const { centerX, topY } = this.getLiveAnchor();
      return this.isPointInsideCompactRect(cursor, centerX, topY);
    } catch {
      return false;
    }
  }

  private isCursorInsideExpandedRect(): boolean {
    try {
      const cursor = this.electron.screen.getCursorScreenPoint();
      const { centerX, topY } = this.getLiveAnchor();
      return this.isPointInsideExpandedRect(cursor, centerX, topY);
    } catch {
      return false;
    }
  }

  private pollPointer(): void {
    const win = this.win;
    if (!win || win.isDestroyed() || !this.runtime.visible || this.suspendedForCapture) {
      return;
    }

    let cursor: { x: number; y: number };
    try {
      cursor = this.electron.screen.getCursorScreenPoint();
    } catch {
      return;
    }

    const settings = this.getSettings();
    const { centerX, topY } = this.getLiveAnchor();

    if (!this.runtime.expanded) {
      const insidePill = this.isPointInsideCompactRect(cursor, centerX, topY);
      if (!insidePill) {
        this.clearHoverExpandTimer();
        this.requireCursorExitBeforeHoverExpand = false;
        return;
      }

      if (
        settings.hoverExpandEnabled &&
        !this.requireCursorExitBeforeHoverExpand &&
        !this.hoverExpandTimer
      ) {
        this.hoverExpandTimer = setTimeout(() => {
          this.hoverExpandTimer = null;
          if (
            !this.runtime.expanded &&
            this.runtime.visible &&
            !this.suspendedForCapture &&
            this.getSettings().hoverExpandEnabled &&
            !this.requireCursorExitBeforeHoverExpand &&
            this.isCursorInsideCompactRect()
          ) {
            this.enterExpanded('hover');
          }
        }, HOVER_EXPAND_DELAY_MS);
      }
      return;
    }

    const insideExpanded = this.isPointInsideExpandedRect(cursor, centerX, topY);

    if (insideExpanded) {
      this.clearHoverCollapseTimer();
      if (this.expandReason === 'hotkey') {
        this.clearHotkeyPreviewTimer();
        this.expandReason = 'hover';
      }
      return;
    }

    if (
      !this.runtime.pinnedOpen &&
      !this.inputFocusActive &&
      this.expandReason === 'hover' &&
      !this.hoverCollapseTimer
    ) {
      const delayMs = Math.max(50, settings.hoverCollapseDelayMs);
      this.hoverCollapseTimer = setTimeout(() => {
        this.hoverCollapseTimer = null;
        if (
          this.runtime.expanded &&
          !this.runtime.pinnedOpen &&
          !this.inputFocusActive &&
          this.expandReason === 'hover' &&
          !this.isCursorInsideExpandedRect()
        ) {
          this.enterCollapsed();
        }
      }, delayMs);
    }
  }

  private startHotkeyPreviewCollapseTimer(): void {
    this.clearHotkeyPreviewTimer();
    this.hotkeyPreviewTimer = setTimeout(() => {
      this.hotkeyPreviewTimer = null;
      if (
        this.runtime.expanded &&
        !this.runtime.pinnedOpen &&
        !this.inputFocusActive &&
        this.expandReason === 'hotkey' &&
        !this.isCursorInsideExpandedRect()
      ) {
        this.enterCollapsed();
      }
    }, HOTKEY_PREVIEW_COLLAPSE_MS);
  }

  private clearHoverExpandTimer(): void {
    if (this.hoverExpandTimer) {
      clearTimeout(this.hoverExpandTimer);
      this.hoverExpandTimer = null;
    }
  }

  private clearHoverCollapseTimer(): void {
    if (this.hoverCollapseTimer) {
      clearTimeout(this.hoverCollapseTimer);
      this.hoverCollapseTimer = null;
    }
  }

  private clearHotkeyPreviewTimer(): void {
    if (this.hotkeyPreviewTimer) {
      clearTimeout(this.hotkeyPreviewTimer);
      this.hotkeyPreviewTimer = null;
    }
  }

  private clearCollapseRegionTimer(): void {
    if (this.collapseRegionTimer) {
      clearTimeout(this.collapseRegionTimer);
      this.collapseRegionTimer = null;
    }
    this.pendingCollapseFromRegion = null;
  }

  private clearPostShowResyncTimer(): void {
    if (this.postShowResyncTimer) {
      clearTimeout(this.postShowResyncTimer);
      this.postShowResyncTimer = null;
    }
  }

  private emitRuntime(): void {
    this.onRuntimeChanged(this.getRuntimeState());
  }
}
