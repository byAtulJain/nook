import type {
  BrowserWindow,
  BrowserWindowConstructorOptions,
  Display,
  Rectangle,
} from 'electron';
import * as path from 'node:path';
import {
  NOTCH_DIMENSIONS,
  TUTORIAL_WINDOW_DIMENSIONS,
  createDefaultTutorialState,
} from '../shared/defaults';
import { IPC_CHANNELS } from '../shared/ipc';
import type {
  NotchExpandOptions,
  NotchMode,
  NotchPosition,
  NotchRuntimeState,
  OverlayRegionRect,
  OverlayWindowConfigResult,
  TutorialHighlightTarget,
  TutorialState,
  TutorialStepId,
} from '../shared/types';
import { parseNativeWindowHandle } from './notchWindow';
import type { RendererTarget } from './paths';

export const TUTORIAL_TOTAL_STEPS = 4;
export const TUTORIAL_ANCHOR_GAP_PX = 8;
export const STEP_0_AUTO_ADVANCE_MS = 900;
export const TUTORIAL_POST_SHOW_RESYNC_MS = 120;

export interface TutorialStepConfig {
  step: TutorialStepId;
  highlight: TutorialHighlightTarget;
  pointerOffsetX: number;
  anchor: 'collapsed' | 'expanded';
}

export const TUTORIAL_STEP_CONFIGS: Record<TutorialStepId, TutorialStepConfig> = {
  0: {
    step: 0,
    highlight: 'compact',
    pointerOffsetX: 0,
    anchor: 'collapsed',
  },
  1: {
    step: 1,
    highlight: 'mode-1',
    pointerOffsetX: -196,
    anchor: 'expanded',
  },
  2: {
    step: 2,
    highlight: 'mode-2',
    pointerOffsetX: -136,
    anchor: 'expanded',
  },
  3: {
    step: 3,
    highlight: 'controls',
    pointerOffsetX: 196,
    anchor: 'expanded',
  },
};

export interface TutorialNotchAdapter {
  getRuntimeState(): NotchRuntimeState;
  getTargetDisplay(): Display;
  setVisible(visible: boolean): NotchRuntimeState;
  setExpanded(expanded: boolean, options?: NotchExpandOptions): NotchRuntimeState;
  setPinnedOpen(pinnedOpen: boolean): NotchRuntimeState;
  setMode(mode: NotchMode): NotchRuntimeState;
  setPosition?(position: NotchPosition, options?: { showToast?: boolean }): NotchRuntimeState;
  setTutorialHighlight(target: TutorialHighlightTarget): NotchRuntimeState;
  reposition(syncOverlay?: boolean): void;
}

export interface TutorialOverlayBridge {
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
}

export interface TutorialElectronAdapter {
  BrowserWindow: new (options: BrowserWindowConstructorOptions) => BrowserWindow;
}

export interface TutorialWindowControllerOptions {
  notchWindow: TutorialNotchAdapter;
  onStateChanged: (state: TutorialState) => void;
  onCompleteOnboarding: () => void;
  onBeforeStart?: () => void;
  bridgeClient?: TutorialOverlayBridge;
  electron?: TutorialElectronAdapter;
  getPreloadPath?: () => string;
  getRendererTarget?: () => RendererTarget;
  platform?: NodeJS.Platform;
}

function loadDefaultElectron(): TutorialElectronAdapter {
  // Lazy require so unit tests can inject a mock adapter without loading Electron runtime.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('electron') as typeof import('electron');
  return {
    BrowserWindow: mod.BrowserWindow,
  };
}

function defaultPreloadPath(): string {
  return path.resolve(__dirname, '../preload/preload.js');
}

function defaultRendererTarget(): RendererTarget {
  const devServerUrl = process.env.VITE_DEV_SERVER_URL?.trim();
  const htmlName = 'index-tutorial.html';
  if (devServerUrl) {
    const normalizedBase = devServerUrl.replace(/\/+$/, '');
    return { type: 'url', url: `${normalizedBase}/${htmlName}` };
  }
  return {
    type: 'file',
    filePath: path.resolve(__dirname, '../renderer', htmlName),
  };
}

function clampStep(step: number): TutorialStepId {
  if (!Number.isFinite(step)) {
    return 0;
  }
  const rounded = Math.round(step);
  if (rounded <= 0) return 0;
  if (rounded >= TUTORIAL_TOTAL_STEPS - 1) {
    return (TUTORIAL_TOTAL_STEPS - 1) as TutorialStepId;
  }
  return rounded as TutorialStepId;
}

export class TutorialWindowController {
  private readonly notch: TutorialNotchAdapter;
  private readonly onStateChanged: (state: TutorialState) => void;
  private readonly onCompleteOnboarding: () => void;
  private readonly onBeforeStart?: () => void;
  private readonly bridgeClient?: TutorialOverlayBridge;
  private readonly electron: TutorialElectronAdapter;
  private readonly getPreloadPathFn: () => string;
  private readonly getRendererTargetFn: () => RendererTarget;
  private readonly platform: NodeJS.Platform;

  private win: BrowserWindow | null = null;
  private state: TutorialState = createDefaultTutorialState();
  private isReadyToShow = false;
  private isShown = false;
  private isSyncingNotch = false;
  private notchExpandedDuringStep0 = false;
  private step3HiddenOnce = false;
  private step3InitialPosition: NotchPosition = 'top';
  private step3LastPosition: NotchPosition = 'top';
  private step3MovedPosition = false;

  private autoAdvanceTimer: NodeJS.Timeout | null = null;
  private postShowResyncTimer: NodeJS.Timeout | null = null;

  constructor(options: TutorialWindowControllerOptions) {
    this.notch = options.notchWindow;
    this.onStateChanged = options.onStateChanged;
    this.onCompleteOnboarding = options.onCompleteOnboarding;
    this.onBeforeStart = options.onBeforeStart;
    this.bridgeClient = options.bridgeClient;
    this.electron = options.electron ?? loadDefaultElectron();
    this.getPreloadPathFn = options.getPreloadPath ?? defaultPreloadPath;
    this.getRendererTargetFn = options.getRendererTarget ?? defaultRendererTarget;
    this.platform = options.platform ?? process.platform;
  }

  getState(): TutorialState {
    return { ...this.state };
  }

  start(): TutorialState {
    this.clearAutoAdvanceTimer();
    this.clearPostShowResyncTimer();
    this.onBeforeStart?.();
    if (
      this.notch.getRuntimeState().position !== 'top' &&
      typeof this.notch.setPosition === 'function'
    ) {
      this.syncNotch(() => {
        this.notch.setPosition?.('top', { showToast: false });
      });
    }
    this.ensureWindow();
    this.applyStep(0);
    return this.getState();
  }

  next(): TutorialState {
    if (!this.state.active) {
      return this.getState();
    }
    if (this.state.step >= TUTORIAL_TOTAL_STEPS - 1) {
      return this.finish();
    }
    return this.goToStep((this.state.step + 1) as TutorialStepId);
  }

  prev(): TutorialState {
    if (!this.state.active) {
      return this.getState();
    }
    if (this.state.step <= 0) {
      return this.getState();
    }
    return this.goToStep((this.state.step - 1) as TutorialStepId);
  }

  goToStep(step: TutorialStepId): TutorialState {
    if (!this.state.active) {
      return this.getState();
    }
    this.clearAutoAdvanceTimer();
    const targetStep = clampStep(step);
    this.applyStep(targetStep);
    return this.getState();
  }

  finish(): TutorialState {
    return this.completeAndClose();
  }

  skip(): TutorialState {
    return this.completeAndClose();
  }

  onBridgeReady(): void {
    if (!this.state.active || !this.win || this.win.isDestroyed()) {
      return;
    }
    this.configureNativeOverlay();
  }

  reposition(syncOverlay = true): void {
    const win = this.win;
    if (!win || win.isDestroyed()) {
      return;
    }
    const display = this.notch.getTargetDisplay();
    const bounds = this.computeBoundsForDisplay(display);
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
      if (this.state.active) {
        win.setAlwaysOnTop(true, 'screen-saver');
      }
    } catch {
      // Ignore transient Win32 display transition errors
    }

    if (syncOverlay && this.state.active) {
      this.configureNativeOverlay();
    }
  }

  // -------------------------------------------------------------------------
  // Live Hands-On Action Detection
  // -------------------------------------------------------------------------

  notifyNotchRuntime(runtime: NotchRuntimeState): void {
    if (!this.state.active || this.isSyncingNotch) {
      return;
    }

    if (this.state.step === 0) {
      if (runtime.visible && runtime.expanded && !this.state.stepCompleted) {
        this.notchExpandedDuringStep0 = true;
        this.state.stepCompleted = true;
        this.state.stepFeedback = 'Opened!';

        // Pin Notch open during the 900ms celebration so pointer movement toward
        // the tutorial card cannot hover-collapse it right before Step 1.
        this.syncNotch(() => {
          if (!this.notch.getRuntimeState().pinnedOpen) {
            this.notch.setPinnedOpen(true);
          }
        });

        // Immediately slide the tutorial card underneath the expanded Notch so they never overlap.
        this.reposition(true);
        this.emitState();

        this.clearAutoAdvanceTimer();
        this.autoAdvanceTimer = setTimeout(() => {
          this.autoAdvanceTimer = null;
          if (this.state.active && this.state.step === 0) {
            this.goToStep(1);
          }
        }, STEP_0_AUTO_ADVANCE_MS);
      }
      return;
    }

    if (this.state.step === 2) {
      if (
        runtime.expanded &&
        (runtime.activeMode === 2 || runtime.activeMode === 3 || runtime.activeMode === 4)
      ) {
        const feedback =
          runtime.activeMode === 2
            ? 'Workspace active!'
            : runtime.activeMode === 3
              ? 'Focus & Media ready!'
              : 'Tasks ready!';
        if (!this.state.stepCompleted || this.state.stepFeedback !== feedback) {
          this.state.stepCompleted = true;
          this.state.stepFeedback = feedback;
          this.emitState();
        }
      }
      return;
    }

    if (this.state.step === 3) {
      if (!runtime.visible) {
        this.step3HiddenOnce = true;
        const feedback = 'Notch hidden — press Ctrl+Alt to show it!';
        if (!this.state.stepCompleted || this.state.stepFeedback !== feedback) {
          this.state.stepCompleted = true;
          this.state.stepFeedback = feedback;
          this.emitState();
        }
        return;
      }

      if (runtime.position !== this.step3LastPosition) {
        this.step3LastPosition = runtime.position;
        if (
          runtime.position === 'left' ||
          runtime.position === 'right' ||
          runtime.position !== this.step3InitialPosition ||
          this.step3MovedPosition
        ) {
          this.step3MovedPosition = true;
          const edgeLabel =
            runtime.position === 'left'
              ? 'Left'
              : runtime.position === 'right'
                ? 'Right'
                : 'Top';
          const feedback = `Docked to ${edgeLabel} edge! You're all set.`;
          if (!this.state.stepCompleted || this.state.stepFeedback !== feedback) {
            this.state.stepCompleted = true;
            this.state.stepFeedback = feedback;
            this.emitState();
          }
          return;
        }
      }

      if (runtime.visible && this.step3HiddenOnce) {
        this.step3HiddenOnce = false;
        const feedback = "Back in action! You're all set.";
        if (!this.state.stepCompleted || this.state.stepFeedback !== feedback) {
          this.state.stepCompleted = true;
          this.state.stepFeedback = feedback;
          this.emitState();
        }
      }
    }
  }

  notifyClipboardAdded(): void {
    if (!this.state.active || this.state.step !== 1) {
      return;
    }
    const feedback = 'Captured in Slot #1!';
    if (this.state.stepCompleted && this.state.stepFeedback === feedback) {
      return;
    }
    this.state.stepCompleted = true;
    this.state.stepFeedback = feedback;
    this.emitState();
  }

  notifyFocusStarted(): void {
    if (!this.state.active || this.state.step !== 2) {
      return;
    }
    const feedback = 'Focus & Media ready!';
    if (this.state.stepCompleted && this.state.stepFeedback === feedback) {
      return;
    }
    this.state.stepCompleted = true;
    this.state.stepFeedback = feedback;
    this.emitState();
  }

  notifyTaskAdded(): void {
    if (!this.state.active || this.state.step !== 2) {
      return;
    }
    const feedback = 'Task added to your Notch!';
    if (this.state.stepCompleted && this.state.stepFeedback === feedback) {
      return;
    }
    this.state.stepCompleted = true;
    this.state.stepFeedback = feedback;
    this.emitState();
  }

  send(channel: string, payload: unknown): void {
    if (this.win && !this.win.isDestroyed() && !this.win.webContents.isDestroyed()) {
      this.win.webContents.send(channel, payload);
    }
  }

  dispose(): void {
    this.clearAutoAdvanceTimer();
    this.clearPostShowResyncTimer();
    const wasActive = this.state.active;
    this.state = createDefaultTutorialState();
    this.notchExpandedDuringStep0 = false;
    this.step3HiddenOnce = false;
    this.step3InitialPosition = 'top';
    this.step3LastPosition = 'top';
    this.step3MovedPosition = false;
    if (wasActive) {
      this.syncNotch(() => {
        this.notch.setTutorialHighlight(null);
      });
    }
    this.destroyWindow();
  }

  // -------------------------------------------------------------------------
  // Internal state transitions & hardened Windows 11 overlay window
  // -------------------------------------------------------------------------

  private completeAndClose(): TutorialState {
    this.clearAutoAdvanceTimer();
    this.clearPostShowResyncTimer();
    const wasActive = this.state.active;
    this.state = createDefaultTutorialState();
    this.notchExpandedDuringStep0 = false;
    this.step3HiddenOnce = false;
    this.step3InitialPosition = 'top';
    this.step3LastPosition = 'top';
    this.step3MovedPosition = false;

    this.onCompleteOnboarding();

    // Preserve whatever edge (Left / Top / Right) the user chose during Step 3.
    this.syncNotch(() => {
      this.notch.setTutorialHighlight(null);
      this.notch.setPinnedOpen(false);
    });

    this.destroyWindow();

    if (wasActive) {
      // Re-assert Notch as the native bridge's active overlay HWND & refresh its watch rect.
      this.notch.reposition(true);
    }

    this.emitState();
    return this.getState();
  }

  private applyStep(step: TutorialStepId): void {
    const cfg = TUTORIAL_STEP_CONFIGS[step];
    this.notchExpandedDuringStep0 = false;
    this.step3HiddenOnce = false;
    this.step3MovedPosition = false;

    this.state = {
      active: true,
      step,
      totalSteps: TUTORIAL_TOTAL_STEPS,
      stepCompleted: false,
      stepFeedback: null,
      highlight: cfg.highlight,
      pointerOffsetX: cfg.pointerOffsetX,
    };

    this.syncNotch(() => {
      const runtime = this.notch.getRuntimeState();
      if (!runtime.visible) {
        this.notch.setVisible(true);
      }

      if (step === 0) {
        if (this.notch.getRuntimeState().pinnedOpen) {
          this.notch.setPinnedOpen(false);
        }
        if (this.notch.getRuntimeState().expanded) {
          this.notch.setExpanded(false);
        }
      } else if (step === 1) {
        this.notch.setPinnedOpen(true);
        this.notch.setMode(1);
      } else {
        const cur = this.notch.getRuntimeState();
        if (!cur.expanded || !cur.pinnedOpen) {
          this.notch.setPinnedOpen(true);
        }
      }

      this.notch.setTutorialHighlight(cfg.highlight);
    });

    if (step === 3) {
      const currentPos = this.notch.getRuntimeState().position;
      this.step3InitialPosition = currentPos;
      this.step3LastPosition = currentPos;
    }

    if (this.win && !this.win.isDestroyed()) {
      if (this.isReadyToShow) {
        if (!this.isShown) {
          this.reposition(false);
          this.showWindowInactive();
        } else {
          this.reposition(true);
        }
      } else {
        this.reposition(false);
      }
    }

    this.emitState();
  }

  private ensureWindow(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) {
      return this.win;
    }

    const display = this.notch.getTargetDisplay();
    const bounds = this.computeBoundsForDisplay(display);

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
    this.isReadyToShow = false;
    this.isShown = false;

    if (typeof win.removeMenu === 'function') {
      win.removeMenu();
    }
    if (typeof win.setMenuBarVisibility === 'function') {
      win.setMenuBarVisibility(false);
    }
    win.setAlwaysOnTop(true, 'screen-saver');

    // On Windows 11, setVisibleOnAllWorkspaces can mutate Win32 frame/DWM state and
    // trigger a ghost native titlebar strip behind transparent frameless windows.
    if (this.platform !== 'win32' && typeof win.setVisibleOnAllWorkspaces === 'function') {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    }

    const target = this.getRendererTargetFn();
    if (target.type === 'url') {
      void win.loadURL(target.url);
    } else {
      void win.loadFile(target.filePath);
    }

    win.once('ready-to-show', () => {
      if (win.isDestroyed() || this.win !== win) return;
      this.isReadyToShow = true;
      if (this.state.active) {
        this.reposition(false);
        this.showWindowInactive();
      }
    });

    if (typeof win.webContents?.once === 'function') {
      win.webContents.once('did-finish-load', () => {
        if (win.isDestroyed() || this.win !== win) return;
        if (this.state.active) {
          this.send(IPC_CHANNELS.EVENT_TUTORIAL_CHANGED, this.getState());
        }
      });
    }

    win.on('closed', () => {
      if (this.win === win) {
        this.win = null;
        this.isReadyToShow = false;
        this.isShown = false;
      }
    });

    return win;
  }

  private showWindowInactive(): void {
    const win = this.win;
    if (!win || win.isDestroyed()) {
      return;
    }
    this.isShown = true;
    win.showInactive();
    win.setAlwaysOnTop(true, 'screen-saver');
    this.configureNativeOverlay();
    this.schedulePostShowResync();
  }

  private schedulePostShowResync(): void {
    this.clearPostShowResyncTimer();
    this.postShowResyncTimer = setTimeout(() => {
      this.postShowResyncTimer = null;
      const win = this.win;
      if (!win || win.isDestroyed() || !this.state.active) {
        return;
      }
      try {
        win.setAlwaysOnTop(true, 'screen-saver');
      } catch {
        // Ignore transient Win32 transition errors
      }
      this.configureNativeOverlay();
    }, TUTORIAL_POST_SHOW_RESYNC_MS);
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
    void this.bridgeClient.configureOverlayWindow({ hwnd });
  }

  private computeBoundsForDisplay(display: Display): Rectangle {
    const width = TUTORIAL_WINDOW_DIMENSIONS.width;
    const height = TUTORIAL_WINDOW_DIMENSIONS.height;
    const x = Math.round(display.bounds.x + (display.bounds.width - width) / 2);

    const useExpandedAnchor =
      this.state.step > 0 ||
      this.notchExpandedDuringStep0 ||
      this.notch.getRuntimeState().expanded;

    const notchHeight = useExpandedAnchor
      ? NOTCH_DIMENSIONS.expandedHeight
      : NOTCH_DIMENSIONS.collapsedHeight;

    const desiredY = Math.round(display.bounds.y + notchHeight + TUTORIAL_ANCHOR_GAP_PX);
    const maxY = Math.round(display.bounds.y + display.bounds.height - height - TUTORIAL_ANCHOR_GAP_PX);
    const y = Math.min(desiredY, Math.max(Math.round(display.bounds.y), maxY));

    return { x, y, width, height };
  }

  private destroyWindow(): void {
    const win = this.win;
    this.win = null;
    this.isReadyToShow = false;
    this.isShown = false;
    if (win && !win.isDestroyed()) {
      try {
        win.hide();
      } catch {
        // Ignore hide errors during teardown
      }
      win.destroy();
    }
  }

  private syncNotch(fn: () => void): void {
    this.isSyncingNotch = true;
    try {
      fn();
    } finally {
      this.isSyncingNotch = false;
    }
  }

  private clearAutoAdvanceTimer(): void {
    if (this.autoAdvanceTimer) {
      clearTimeout(this.autoAdvanceTimer);
      this.autoAdvanceTimer = null;
    }
  }

  private clearPostShowResyncTimer(): void {
    if (this.postShowResyncTimer) {
      clearTimeout(this.postShowResyncTimer);
      this.postShowResyncTimer = null;
    }
  }

  private emitState(): void {
    const snapshot = this.getState();
    this.onStateChanged(snapshot);
  }
}
