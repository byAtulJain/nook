import type { BrowserWindow, BrowserWindowConstructorOptions, Display, Rectangle } from 'electron';
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  STEP_0_AUTO_ADVANCE_MS,
  TUTORIAL_ANCHOR_GAP_PX,
  TUTORIAL_POST_SHOW_RESYNC_MS,
  TUTORIAL_TOTAL_STEPS,
  TutorialWindowController,
  type TutorialElectronAdapter,
  type TutorialNotchAdapter,
  type TutorialOverlayBridge,
} from '../src/main/tutorialWindow';
import {
  NOTCH_DIMENSIONS,
  TUTORIAL_WINDOW_DIMENSIONS,
  createDefaultRuntimeState,
} from '../src/shared/defaults';
import { IPC_CHANNELS } from '../src/shared/ipc';
import type {
  NotchMode,
  NotchPosition,
  NotchRuntimeState,
  TutorialHighlightTarget,
  TutorialState,
} from '../src/shared/types';

function makeHwndBuffer64(value: bigint): Buffer {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(value, 0);
  return buf;
}

class FakeBrowserWindow extends EventEmitter {
  readonly options: BrowserWindowConstructorOptions;
  private bounds: Rectangle;
  private destroyed = false;
  private visible = false;
  private hwndBuf: Buffer;

  readonly webContents = Object.assign(new EventEmitter(), {
    isDestroyed: () => this.destroyed,
    send: vi.fn(),
  });

  readonly setAlwaysOnTop = vi.fn();
  readonly setVisibleOnAllWorkspaces = vi.fn();
  readonly setMenuBarVisibility = vi.fn();
  readonly loadURL = vi.fn(() => Promise.resolve());
  readonly loadFile = vi.fn(() => Promise.resolve());
  readonly focus = vi.fn();
  readonly setBounds = vi.fn((rect: Rectangle) => {
    this.bounds = { ...rect };
  });
  readonly showInactive = vi.fn(() => {
    this.visible = true;
  });
  readonly hide = vi.fn(() => {
    this.visible = false;
  });
  readonly destroy = vi.fn(() => {
    if (!this.destroyed) {
      this.destroyed = true;
      this.visible = false;
      this.emit('closed');
    }
  });

  constructor(options: BrowserWindowConstructorOptions, hwndValue = 7731204n) {
    super();
    this.options = options;
    this.bounds = {
      x: options.x ?? 0,
      y: options.y ?? 0,
      width: options.width ?? TUTORIAL_WINDOW_DIMENSIONS.width,
      height: options.height ?? TUTORIAL_WINDOW_DIMENSIONS.height,
    };
    this.hwndBuf = makeHwndBuffer64(hwndValue);
  }

  isDestroyed(): boolean {
    return this.destroyed;
  }

  isVisible(): boolean {
    return this.visible;
  }

  getBounds(): Rectangle {
    return { ...this.bounds };
  }

  getNativeWindowHandle(): Buffer {
    return this.hwndBuf;
  }
}

function makeDisplay(overrides?: Partial<Display>): Display {
  return {
    id: 1,
    bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    workArea: { x: 0, y: 0, width: 1920, height: 1040 },
    scaleFactor: 1.5,
    ...overrides,
  } as Display;
}

function createHarness(options?: {
  platform?: NodeJS.Platform;
  bridgeConnected?: boolean;
  display?: Display;
  initialRuntime?: Partial<NotchRuntimeState>;
}) {
  let targetDisplay = options?.display ?? makeDisplay();
  let bridgeConnected = options?.bridgeConnected ?? true;
  const runtime: NotchRuntimeState = {
    ...createDefaultRuntimeState(),
    ...options?.initialRuntime,
  };

  const createdWindows: FakeBrowserWindow[] = [];
  const stateHistory: TutorialState[] = [];
  let controller!: TutorialWindowController;

  const emitRuntimeToTutorial = () => {
    controller?.notifyNotchRuntime({
      ...runtime,
      bridgeStatus: { ...runtime.bridgeStatus },
      toast: runtime.toast ? { ...runtime.toast } : null,
    });
  };

  const notchWindow: TutorialNotchAdapter & {
    setVisible: ReturnType<typeof vi.fn>;
    setExpanded: ReturnType<typeof vi.fn>;
    setPinnedOpen: ReturnType<typeof vi.fn>;
    setMode: ReturnType<typeof vi.fn>;
    setPosition: ReturnType<typeof vi.fn>;
    setTutorialHighlight: ReturnType<typeof vi.fn>;
    reposition: ReturnType<typeof vi.fn>;
    simulateUserExpand: () => void;
    simulateUserSwitchMode: (mode: NotchMode) => void;
    simulateUserSetPosition: (position: NotchPosition) => void;
    simulateUserToggleVisibility: (visible: boolean) => void;
  } = {
    getRuntimeState: () => ({
      ...runtime,
      bridgeStatus: { ...runtime.bridgeStatus },
      toast: runtime.toast ? { ...runtime.toast } : null,
    }),
    getTargetDisplay: () => targetDisplay,
    setVisible: vi.fn((visible: boolean) => {
      runtime.visible = visible;
      if (!visible) {
        runtime.expanded = false;
        runtime.pinnedOpen = false;
      }
      emitRuntimeToTutorial();
      return notchWindow.getRuntimeState();
    }),
    setExpanded: vi.fn((expanded: boolean) => {
      runtime.expanded = expanded;
      if (!expanded) {
        runtime.pinnedOpen = false;
      }
      emitRuntimeToTutorial();
      return notchWindow.getRuntimeState();
    }),
    setPinnedOpen: vi.fn((pinnedOpen: boolean) => {
      runtime.pinnedOpen = pinnedOpen;
      if (pinnedOpen) {
        runtime.visible = true;
        runtime.expanded = true;
      }
      emitRuntimeToTutorial();
      return notchWindow.getRuntimeState();
    }),
    setMode: vi.fn((mode: NotchMode) => {
      runtime.activeMode = mode;
      emitRuntimeToTutorial();
      return notchWindow.getRuntimeState();
    }),
    setPosition: vi.fn((position: NotchPosition) => {
      runtime.position = position;
      emitRuntimeToTutorial();
      return notchWindow.getRuntimeState();
    }),
    setTutorialHighlight: vi.fn((target: TutorialHighlightTarget) => {
      runtime.tutorialHighlight = target;
      emitRuntimeToTutorial();
      return notchWindow.getRuntimeState();
    }),
    reposition: vi.fn(),
    simulateUserExpand: () => {
      runtime.visible = true;
      runtime.expanded = true;
      emitRuntimeToTutorial();
    },
    simulateUserSwitchMode: (mode: NotchMode) => {
      runtime.visible = true;
      runtime.expanded = true;
      runtime.activeMode = mode;
      emitRuntimeToTutorial();
    },
    simulateUserSetPosition: (position: NotchPosition) => {
      runtime.visible = true;
      runtime.position = position;
      emitRuntimeToTutorial();
    },
    simulateUserToggleVisibility: (visible: boolean) => {
      runtime.visible = visible;
      if (!visible) {
        runtime.expanded = false;
      }
      emitRuntimeToTutorial();
    },
  };

  const bridge: TutorialOverlayBridge & {
    configureOverlayWindow: ReturnType<typeof vi.fn>;
    setConnected: (connected: boolean) => void;
  } = {
    isConnected: () => bridgeConnected,
    setConnected: (connected: boolean) => {
      bridgeConnected = connected;
    },
    configureOverlayWindow: vi.fn((params) => Promise.resolve({ hwnd: params.hwnd })),
  };

  const onCompleteOnboarding = vi.fn();
  const onBeforeStart = vi.fn();

  const electron: TutorialElectronAdapter = {
    BrowserWindow: class extends FakeBrowserWindow {
      constructor(opts: BrowserWindowConstructorOptions) {
        super(opts, 7731204n + BigInt(createdWindows.length));
        createdWindows.push(this);
      }
    } as unknown as new (options: BrowserWindowConstructorOptions) => BrowserWindow,
  };

  controller = new TutorialWindowController({
    notchWindow,
    onStateChanged: (s) => stateHistory.push(s),
    onCompleteOnboarding,
    onBeforeStart,
    bridgeClient: bridge,
    electron,
    getPreloadPath: () => 'C:/fake/preload.js',
    getRendererTarget: () => ({ type: 'file', filePath: 'C:/fake/index-tutorial.html' }),
    platform: options?.platform ?? 'win32',
  });

  return {
    controller,
    notchWindow,
    bridge,
    createdWindows,
    stateHistory,
    onCompleteOnboarding,
    onBeforeStart,
    runtime,
    setDisplay: (display: Display) => {
      targetDisplay = display;
    },
  };
}

describe('TutorialWindowController (4-Step Redesign)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('creates a Windows 11 hardened non-focus-stealing transparent overlay (468x278) centered beneath the Notch', () => {
    const h = createHarness();
    const state = h.controller.start();

    expect(TUTORIAL_TOTAL_STEPS).toBe(4);
    expect(TUTORIAL_WINDOW_DIMENSIONS).toEqual({ width: 468, height: 278 });
    expect(state).toEqual({
      active: true,
      step: 0,
      totalSteps: 4,
      stepCompleted: false,
      stepFeedback: null,
      highlight: 'compact',
      pointerOffsetX: 0,
    });
    expect(h.onBeforeStart).toHaveBeenCalledTimes(1);
    expect(h.createdWindows).toHaveLength(1);

    const win = h.createdWindows[0];
    expect(win.options.title).toBe('');
    expect(win.options.frame).toBe(false);
    expect(win.options.thickFrame).toBe(false);
    expect(win.options.transparent).toBe(true);
    expect(win.options.hasShadow).toBe(false);
    expect(win.options.roundedCorners).toBe(false);
    expect(win.options.autoHideMenuBar).toBe(true);
    expect(win.options.focusable).toBe(false);
    expect(win.options.skipTaskbar).toBe(true);
    expect(win.options.alwaysOnTop).toBe(true);
    expect(win.options.resizable).toBe(false);
    expect(win.options.movable).toBe(false);
    expect(win.options.minimizable).toBe(false);
    expect(win.options.maximizable).toBe(false);
    expect(win.options.fullscreenable).toBe(false);
    expect(win.options.backgroundColor).toBe('#00000000');
    expect(win.options.width).toBe(468);
    expect(win.options.height).toBe(278);
    expect(win.options.x).toBe(Math.round((1920 - 468) / 2));
    expect(win.options.y).toBe(NOTCH_DIMENSIONS.collapsedHeight + TUTORIAL_ANCHOR_GAP_PX);
    expect(win.setVisibleOnAllWorkspaces).not.toHaveBeenCalled();
    expect(win.setMenuBarVisibility).toHaveBeenCalledWith(false);
    expect(win.loadFile).toHaveBeenCalledWith('C:/fake/index-tutorial.html');

    // ready-to-show shows inactive + configures Win32 overlay styles via bridge
    win.emit('ready-to-show');
    expect(win.showInactive).toHaveBeenCalledTimes(1);
    expect(win.focus).not.toHaveBeenCalled();
    expect(h.bridge.configureOverlayWindow).toHaveBeenCalledWith({ hwnd: '7731204' });

    // 120ms post-show resync re-confirms Win32 overlay styles & topmost
    vi.advanceTimersByTime(TUTORIAL_POST_SHOW_RESYNC_MS);
    expect(h.bridge.configureOverlayWindow).toHaveBeenCalledTimes(2);

    // did-finish-load pushes active state snapshot directly to the tutorial window
    win.webContents.emit('did-finish-load');
    expect(win.webContents.send).toHaveBeenCalledWith(IPC_CHANNELS.EVENT_TUTORIAL_CHANGED, {
      active: true,
      step: 0,
      totalSteps: 4,
      stepCompleted: false,
      stepFeedback: null,
      highlight: 'compact',
      pointerOffsetX: 0,
    });
  });

  it('transitions cleanly across all 4 steps with exact highlights, pointer offsets, and dynamic vertical anchors', () => {
    const h = createHarness();
    h.controller.start();
    const win = h.createdWindows[0];
    win.emit('ready-to-show');

    // Step 0: compact Notch, y = 42, pointerOffsetX = 0
    expect(h.runtime.visible).toBe(true);
    expect(h.runtime.expanded).toBe(false);
    expect(h.runtime.tutorialHighlight).toBe('compact');
    expect(win.getBounds().y).toBe(42);

    // Step 1: expanded & pinned open on Mode 1, y = 296, pointerOffsetX = -196
    const step1 = h.controller.next();
    expect(step1).toEqual({
      active: true,
      step: 1,
      totalSteps: 4,
      stepCompleted: false,
      stepFeedback: null,
      highlight: 'mode-1',
      pointerOffsetX: -196,
    });
    expect(h.runtime.expanded).toBe(true);
    expect(h.runtime.pinnedOpen).toBe(true);
    expect(h.runtime.activeMode).toBe(1);
    expect(h.runtime.tutorialHighlight).toBe('mode-1');
    expect(win.getBounds().y).toBe(296);

    // Step 2: Four Modes highlight ('mode-2'), pointerOffsetX = -136
    const step2 = h.controller.next();
    expect(step2).toEqual({
      active: true,
      step: 2,
      totalSteps: 4,
      stepCompleted: false,
      stepFeedback: null,
      highlight: 'mode-2',
      pointerOffsetX: -136,
    });
    expect(h.runtime.tutorialHighlight).toBe('mode-2');
    expect(win.getBounds().y).toBe(296);

    // Step 3: Controls / Move or Hide highlight ('controls'), pointerOffsetX = 196
    const step3 = h.controller.next();
    expect(step3).toEqual({
      active: true,
      step: 3,
      totalSteps: 4,
      stepCompleted: false,
      stepFeedback: null,
      highlight: 'controls',
      pointerOffsetX: 196,
    });
    expect(h.runtime.tutorialHighlight).toBe('controls');
    expect(win.getBounds().y).toBe(296);

    // Prev walks backward cleanly
    expect(h.controller.prev().step).toBe(2);
    const backTo0 = h.controller.goToStep(0);
    expect(backTo0.step).toBe(0);
    expect(backTo0.highlight).toBe('compact');
    expect(backTo0.pointerOffsetX).toBe(0);
    expect(h.runtime.expanded).toBe(false);
    expect(h.runtime.pinnedOpen).toBe(false);
    expect(win.getBounds().y).toBe(42);
  });

  it('detects Step 0 Notch expansion, celebrates "Opened!", slides underneath without overlapping, and auto-advances after 900ms', () => {
    const h = createHarness();
    h.controller.start();
    const win = h.createdWindows[0];
    win.emit('ready-to-show');

    expect(win.getBounds().y).toBe(42);

    // User hovers/clicks the real Notch
    h.notchWindow.simulateUserExpand();

    expect(h.controller.getState()).toEqual({
      active: true,
      step: 0,
      totalSteps: 4,
      stepCompleted: true,
      stepFeedback: 'Opened!',
      highlight: 'compact',
      pointerOffsetX: 0,
    });
    // Immediately moves underneath expanded Notch so they never overlap during the 900ms delay
    expect(win.getBounds().y).toBe(296);
    expect(h.runtime.pinnedOpen).toBe(true);

    // Before 900ms, still on Step 0
    vi.advanceTimersByTime(STEP_0_AUTO_ADVANCE_MS - 1);
    expect(h.controller.getState().step).toBe(0);

    // At 900ms, auto-advances smoothly to Step 1
    vi.advanceTimersByTime(1);
    expect(h.controller.getState()).toEqual({
      active: true,
      step: 1,
      totalSteps: 4,
      stepCompleted: false,
      stepFeedback: null,
      highlight: 'mode-1',
      pointerOffsetX: -196,
    });
  });

  it('cancels the Step 0 auto-advance timer if user manually navigates or skips', () => {
    const h = createHarness();
    h.controller.start();
    h.createdWindows[0].emit('ready-to-show');

    h.notchWindow.simulateUserExpand();
    expect(h.controller.getState().stepCompleted).toBe(true);

    // User manually jumps to Step 3 before 900ms elapses
    h.controller.goToStep(3);
    expect(h.controller.getState().step).toBe(3);

    vi.advanceTimersByTime(STEP_0_AUTO_ADVANCE_MS + 500);
    // Must stay on Step 3 (auto-advance timer was cancelled!)
    expect(h.controller.getState().step).toBe(3);

    // Also verify skip() cancels pending Step 0 timer
    h.controller.goToStep(0);
    h.notchWindow.simulateUserExpand();
    h.controller.skip();
    expect(h.controller.getState().active).toBe(false);

    vi.advanceTimersByTime(STEP_0_AUTO_ADVANCE_MS + 500);
    expect(h.controller.getState().active).toBe(false);
  });

  it('detects Step 1 clipboard capture and Step 2 mode switches (Modes 2/3/4) plus focus & task hooks', () => {
    const h = createHarness();
    h.controller.start();
    const win = h.createdWindows[0];
    win.emit('ready-to-show');

    // Step 1: clipboard capture detection
    h.controller.goToStep(1);
    h.controller.notifyTaskAdded(); // wrong step -> ignored
    h.controller.notifyFocusStarted(); // wrong step -> ignored
    expect(h.controller.getState().stepCompleted).toBe(false);

    h.controller.notifyClipboardAdded();
    expect(h.controller.getState().step).toBe(1);
    expect(h.controller.getState().stepCompleted).toBe(true);
    expect(h.controller.getState().stepFeedback).toBe('Captured in Slot #1!');

    // Step 2: switching Notch to Modes 2, 3, or 4
    h.controller.next();
    expect(h.controller.getState().step).toBe(2);
    expect(h.controller.getState().stepCompleted).toBe(false);

    h.notchWindow.simulateUserSwitchMode(2);
    expect(h.controller.getState().stepCompleted).toBe(true);
    expect(h.controller.getState().stepFeedback).toBe('Workspace active!');

    h.notchWindow.simulateUserSwitchMode(3);
    expect(h.controller.getState().stepCompleted).toBe(true);
    expect(h.controller.getState().stepFeedback).toBe('Focus & Media ready!');

    h.notchWindow.simulateUserSwitchMode(4);
    expect(h.controller.getState().stepCompleted).toBe(true);
    expect(h.controller.getState().stepFeedback).toBe('Tasks ready!');

    // Step 2 also detects focus start & task add hooks directly without stealing focus
    h.controller.goToStep(2);
    expect(h.controller.getState().stepCompleted).toBe(false);
    h.controller.notifyFocusStarted();
    expect(h.controller.getState().stepCompleted).toBe(true);
    expect(h.controller.getState().stepFeedback).toBe('Focus & Media ready!');

    h.controller.notifyTaskAdded();
    expect(h.controller.getState().stepCompleted).toBe(true);
    expect(h.controller.getState().stepFeedback).toBe('Task added to your Notch!');
    expect(win.focus).not.toHaveBeenCalled();
  });

  it('detects Step 3 edge docking (Left/Right) and Ctrl+Alt hide/show while keeping card calm and preserving user-chosen edge on finish', () => {
    const h = createHarness();
    h.controller.start();
    const win = h.createdWindows[0];
    win.emit('ready-to-show');

    h.controller.goToStep(3);
    const boundsBeforeMove = win.getBounds();
    expect(h.controller.getState().stepCompleted).toBe(false);

    // Docking to Left edge marks Step 3 completed and keeps card calmly centered
    h.notchWindow.simulateUserSetPosition('left');
    expect(h.controller.getState().stepCompleted).toBe(true);
    expect(h.controller.getState().stepFeedback).toBe("Docked to Left edge! You're all set.");
    expect(win.getBounds()).toEqual(boundsBeforeMove);

    // Docking to Right edge updates feedback calmly
    h.notchWindow.simulateUserSetPosition('right');
    expect(h.controller.getState().stepCompleted).toBe(true);
    expect(h.controller.getState().stepFeedback).toBe("Docked to Right edge! You're all set.");
    expect(win.getBounds()).toEqual(boundsBeforeMove);

    // Ctrl+Alt hide & show detection also works cleanly on Step 3
    h.notchWindow.simulateUserToggleVisibility(false);
    expect(h.controller.getState().stepCompleted).toBe(true);
    expect(h.controller.getState().stepFeedback).toBe(
      'Notch hidden — press Ctrl+Alt to show it!',
    );

    h.notchWindow.simulateUserToggleVisibility(true);
    expect(h.controller.getState().stepCompleted).toBe(true);
    expect(h.controller.getState().stepFeedback).toBe("Back in action! You're all set.");

    // Clicking Done (finish) preserves user's chosen 'right' edge instead of forcing 'top'
    h.notchWindow.setPosition.mockClear();
    const finished = h.controller.finish();
    expect(finished.active).toBe(false);
    expect(h.runtime.position).toBe('right');
    expect(h.notchWindow.setPosition).not.toHaveBeenCalled();
    expect(h.onCompleteOnboarding).toHaveBeenCalledTimes(1);
    expect(h.notchWindow.reposition).toHaveBeenCalledWith(true);
  });

  it('tears down cleanly on finish() and skip(), persists onboardingCompleted, clears highlight, and supports replay', () => {
    const h = createHarness();
    h.controller.start();
    const firstWin = h.createdWindows[0];
    firstWin.emit('ready-to-show');

    h.controller.goToStep(3);
    expect(h.runtime.tutorialHighlight).toBe('controls');
    expect(h.runtime.pinnedOpen).toBe(true);

    // Calling next() on Step 3 finishes the tutorial cleanly
    const finished = h.controller.next();
    expect(finished.active).toBe(false);
    expect(finished.highlight).toBeNull();
    expect(finished.totalSteps).toBe(4);
    expect(h.onCompleteOnboarding).toHaveBeenCalledTimes(1);
    expect(h.runtime.tutorialHighlight).toBeNull();
    expect(h.runtime.pinnedOpen).toBe(false);
    expect(h.notchWindow.reposition).toHaveBeenCalledWith(true);
    expect(firstWin.hide).toHaveBeenCalledTimes(1);
    expect(firstWin.destroy).toHaveBeenCalledTimes(1);

    // Re-triggering start() after completion ALWAYS works (e.g. from Dashboard / Tray)
    const replayed = h.controller.start();
    expect(replayed.active).toBe(true);
    expect(replayed.step).toBe(0);
    expect(replayed.totalSteps).toBe(4);
    expect(replayed.highlight).toBe('compact');
    expect(h.onBeforeStart).toHaveBeenCalledTimes(2);
    expect(h.createdWindows).toHaveLength(2);

    // skip() also persists completion & cleans up
    const skipped = h.controller.skip();
    expect(skipped.active).toBe(false);
    expect(h.onCompleteOnboarding).toHaveBeenCalledTimes(2);
    expect(h.runtime.tutorialHighlight).toBeNull();
    expect(h.createdWindows[1].isDestroyed()).toBe(true);
  });

  it('repositions accurately across secondary displays with non-zero origins and cleans up on dispose without completing onboarding', () => {
    const secondaryDisplay = makeDisplay({
      id: 2,
      bounds: { x: 1920, y: 120, width: 2560, height: 1440 },
    });
    const h = createHarness({ display: secondaryDisplay });
    h.controller.start();
    const win = h.createdWindows[0];
    win.emit('ready-to-show');

    expect(win.getBounds()).toEqual({
      x: Math.round(1920 + (2560 - TUTORIAL_WINDOW_DIMENSIONS.width) / 2),
      y: 120 + NOTCH_DIMENSIONS.collapsedHeight + TUTORIAL_ANCHOR_GAP_PX,
      width: TUTORIAL_WINDOW_DIMENSIONS.width,
      height: TUTORIAL_WINDOW_DIMENSIONS.height,
    });

    // Moving to Step 1 anchors below expanded Notch on that same secondary display
    h.controller.next();
    expect(win.getBounds().y).toBe(120 + NOTCH_DIMENSIONS.expandedHeight + TUTORIAL_ANCHOR_GAP_PX);

    // dispose() cleans up window & highlight WITHOUT marking onboarding completed
    h.controller.dispose();
    expect(win.isDestroyed()).toBe(true);
    expect(h.runtime.tutorialHighlight).toBeNull();
    expect(h.onCompleteOnboarding).not.toHaveBeenCalled();
  });

  it('switches Notch back to top edge before starting tutorial when docked left or right', () => {
    const h = createHarness({ initialRuntime: { position: 'left' } });
    expect(h.runtime.position).toBe('left');

    const state = h.controller.start();
    expect(state.active).toBe(true);
    expect(state.step).toBe(0);
    expect(h.notchWindow.setPosition).toHaveBeenCalledWith('top', { showToast: false });
    expect(h.runtime.position).toBe('top');

    h.controller.dispose();
  });
});
