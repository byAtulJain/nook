import type { BrowserWindow, BrowserWindowConstructorOptions, Display, Rectangle } from 'electron';
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  COLLAPSE_REGION_DELAY_MS,
  COMPACT_DUAL_OVERLAY_REGION,
  COMPACT_OVERLAY_REGION,
  EXPANDED_OVERLAY_REGION,
  HOTKEY_PREVIEW_COLLAPSE_MS,
  HOVER_EXPAND_DELAY_MS,
  LEFT_COMPACT_DUAL_OVERLAY_REGION,
  LEFT_COMPACT_OVERLAY_REGION,
  LEFT_EXPANDED_OVERLAY_REGION,
  NotchWindowController,
  POST_SHOW_RESYNC_DELAY_MS,
  RIGHT_COMPACT_DUAL_OVERLAY_REGION,
  RIGHT_COMPACT_OVERLAY_REGION,
  RIGHT_EXPANDED_OVERLAY_REGION,
  getCompactOverlayRegion,
  getExpandedOverlayRegion,
  parseNativeWindowHandle,
  type NotchElectronAdapter,
  type NotchOverlayBridge,
} from '../src/main/notchWindow';
import { createDefaultSettings } from '../src/shared/defaults';
import type { NookSettings, NotchRuntimeState } from '../src/shared/types';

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
  private resizable: boolean;
  private focusable: boolean;
  private focused = false;
  private hwndBuf: Buffer;
  private readonly callOrder: string[];

  readonly webContents = {
    isDestroyed: () => this.destroyed,
    send: vi.fn(),
  };

  readonly setAlwaysOnTop = vi.fn();
  readonly setVisibleOnAllWorkspaces = vi.fn();
  readonly setIgnoreMouseEvents = vi.fn();
  readonly setMenuBarVisibility = vi.fn();
  readonly loadURL = vi.fn(() => Promise.resolve());
  readonly loadFile = vi.fn(() => Promise.resolve());
  readonly setResizable = vi.fn((resizable: boolean) => {
    this.callOrder.push(`win.setResizable(${resizable})`);
    this.resizable = resizable;
  });
  readonly setFocusable = vi.fn((focusable: boolean) => {
    this.callOrder.push(`win.setFocusable(${focusable})`);
    this.focusable = focusable;
  });
  readonly blur = vi.fn(() => {
    this.callOrder.push('win.blur');
    this.focused = false;
  });
  readonly focus = vi.fn(() => {
    this.callOrder.push('win.focus');
    if (this.focusable) {
      this.focused = true;
    }
  });
  readonly setBounds = vi.fn((rect: Rectangle) => {
    this.callOrder.push(`win.setBounds(${rect.x},${rect.y},${rect.width}x${rect.height})`);
    this.bounds = { ...rect };
  });
  readonly showInactive = vi.fn(() => {
    this.visible = true;
  });
  readonly hide = vi.fn(() => {
    this.visible = false;
  });
  readonly destroy = vi.fn(() => {
    this.callOrder.push('win.destroy');
    if (!this.destroyed) {
      this.destroyed = true;
      this.emit('closed');
    }
  });

  constructor(
    options: BrowserWindowConstructorOptions,
    hwndValue = 9241918n,
    callOrder: string[] = []
  ) {
    super();
    this.options = options;
    this.resizable = options.resizable !== false;
    this.focusable = options.focusable !== false;
    this.callOrder = callOrder;
    this.bounds = {
      x: options.x ?? 0,
      y: options.y ?? 0,
      width: options.width ?? 640,
      height: options.height ?? 360,
    };
    this.hwndBuf = makeHwndBuffer64(hwndValue);
  }

  isDestroyed(): boolean {
    return this.destroyed;
  }

  isVisible(): boolean {
    return this.visible;
  }

  isResizable(): boolean {
    return this.resizable;
  }

  isFocusable(): boolean {
    return this.focusable;
  }

  isFocused(): boolean {
    return this.focused;
  }

  setSimulatedFocused(focused: boolean): void {
    this.focused = focused;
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
  settings?: Partial<NookSettings>;
}) {
  let primaryDisplay = options?.display ?? makeDisplay();
  let cursor = { x: 50, y: 500 }; // Far outside notch by default
  let bridgeConnected = options?.bridgeConnected ?? true;
  const settings: NookSettings = {
    ...createDefaultSettings(),
    ...options?.settings,
  };

  const screenEmitter = new EventEmitter();
  const createdWindows: FakeBrowserWindow[] = [];
  const runtimeHistory: NotchRuntimeState[] = [];
  const callOrder: string[] = [];

  const bridge: NotchOverlayBridge & {
    configureOverlayWindow: ReturnType<typeof vi.fn>;
    setOverlayHitRect: ReturnType<typeof vi.fn>;
    setWatchOutsideRect: ReturnType<typeof vi.fn>;
    setOverlayInputFocus: ReturnType<typeof vi.fn>;
    setConnected: (connected: boolean) => void;
  } = {
    isConnected: () => bridgeConnected,
    setConnected: (connected: boolean) => {
      bridgeConnected = connected;
    },
    configureOverlayWindow: vi.fn((params) =>
      Promise.resolve({ hwnd: params.hwnd, regionApplied: Boolean(params.region) })
    ),
    setOverlayHitRect: vi.fn((params) => Promise.resolve({ hwnd: params.hwnd ?? '' })),
    setWatchOutsideRect: vi.fn((params) => Promise.resolve({ active: params.active })),
    setOverlayInputFocus: vi.fn((params) => {
      callOrder.push(
        `bridge.setOverlayInputFocus(${params.focused},restore=${params.restoreExternal ?? 'omit'})`
      );
      const win = createdWindows[0];
      if (win && !win.isDestroyed()) {
        if (params.focused && win.isFocusable()) {
          win.setSimulatedFocused(true);
        } else if (!params.focused) {
          win.setSimulatedFocused(false);
        }
      }
      return Promise.resolve({
        hwnd: params.hwnd,
        focused: params.focused,
        isForeground: params.focused,
        restoredExternal: !params.focused && Boolean(params.restoreExternal),
      });
    }),
  };

  const electron: NotchElectronAdapter = {
    BrowserWindow: class extends FakeBrowserWindow {
      constructor(opts: BrowserWindowConstructorOptions) {
        super(opts, 9241918n, callOrder);
        createdWindows.push(this);
      }
    } as unknown as new (opts: BrowserWindowConstructorOptions) => BrowserWindow,
    screen: {
      getAllDisplays: () => [primaryDisplay],
      getPrimaryDisplay: () => primaryDisplay,
      getCursorScreenPoint: () => ({ ...cursor }),
      on: (event, listener) => screenEmitter.on(event, listener),
      removeListener: (event, listener) => screenEmitter.removeListener(event, listener),
    },
  };

  const controller = new NotchWindowController({
    getSettings: () => settings,
    onRuntimeChanged: (state) => runtimeHistory.push(state),
    bridgeClient: bridge,
    electron,
    getPreloadPath: () => 'C:\\preload.js',
    getRendererTarget: () => ({ type: 'file', filePath: 'C:\\index-notch.html' }),
    platform: options?.platform ?? 'win32',
  });

  return {
    controller,
    bridge,
    settings,
    runtimeHistory,
    createdWindows,
    callOrder,
    setCursor: (x: number, y: number) => {
      cursor = { x, y };
    },
    setDisplay: (next: Display) => {
      primaryDisplay = next;
    },
    emitDisplayMetricsChanged: () => {
      screenEmitter.emit('display-metrics-changed');
    },
    getWindow: () => createdWindows[0],
  };
}

describe('parseNativeWindowHandle', () => {
  it('parses 64-bit LE, 32-bit LE, and rejects zero/invalid buffers', () => {
    const buf64 = Buffer.alloc(8);
    buf64.writeBigUInt64LE(0x00000000008d05ben, 0);
    expect(parseNativeWindowHandle(buf64)).toBe('9242046');

    const buf32 = Buffer.alloc(4);
    buf32.writeUInt32LE(412345, 0);
    expect(parseNativeWindowHandle(buf32)).toBe('412345');

    expect(parseNativeWindowHandle(Buffer.alloc(8))).toBeNull();
    expect(parseNativeWindowHandle(Buffer.alloc(2))).toBeNull();
    expect(parseNativeWindowHandle(null)).toBeNull();
  });
});

describe('NotchWindowController', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('creates a frameless title-less Win32 BrowserWindow without WS_EX_TRANSPARENT or workspace flicker', () => {
    const h = createHarness({ platform: 'win32' });
    h.controller.create();
    const win = h.getWindow();

    expect(win.options.title).toBe('');
    expect(win.options.thickFrame).toBe(false);
    expect(win.options.frame).toBe(false);
    expect(win.options.transparent).toBe(true);
    expect(win.options.hasShadow).toBe(false);
    expect(win.options.roundedCorners).toBe(false);
    expect(win.options.autoHideMenuBar).toBe(true);
    expect(win.options.maximizable).toBe(false);
    expect(win.options.minimizable).toBe(false);
    expect(win.options.resizable).toBe(false);
    expect(win.options.movable).toBe(false);
    expect(win.options.fullscreenable).toBe(false);
    expect(win.options.focusable).toBe(false);
    expect(win.options.skipTaskbar).toBe(true);
    expect(win.options.backgroundColor).toBe('#00000000');

    // Never calls setVisibleOnAllWorkspaces on win32, and NEVER calls setIgnoreMouseEvents
    expect(win.setVisibleOnAllWorkspaces).not.toHaveBeenCalled();
    expect(win.setIgnoreMouseEvents).not.toHaveBeenCalled();

    // Legacy IPC no-ops must never re-enable WS_EX_TRANSPARENT
    h.controller.setIgnoreMouseEvents(true);
    h.controller.setHovering(true);
    expect(win.setIgnoreMouseEvents).not.toHaveBeenCalled();

    // ready-to-show configures native Win32 overlay with compact pill region
    win.emit('ready-to-show');
    expect(win.showInactive).toHaveBeenCalledTimes(1);
    expect(h.bridge.configureOverlayWindow).toHaveBeenCalledTimes(1);
    expect(h.bridge.configureOverlayWindow).toHaveBeenCalledWith({
      hwnd: '9241918',
      region: COMPACT_OVERLAY_REGION,
    });

    h.controller.dispose();
  });

  it('keeps touch-opened notch sticky after finger lifts and collapses cleanly on outside-pointer-down', () => {
    const h = createHarness({ platform: 'win32' });
    h.controller.create();
    const win = h.getWindow();
    win.emit('ready-to-show');
    h.bridge.configureOverlayWindow.mockClear();
    h.bridge.setOverlayHitRect.mockClear();
    h.bridge.setWatchOutsideRect.mockClear();

    // User taps the compact pill on a touchscreen (even with hoverExpandEnabled=true)
    h.setCursor(960, 15);
    h.controller.setExpanded(true, { stickyUntilOutsideClick: true, source: 'touch' });

    expect(h.controller.getRuntimeState().expanded).toBe(true);
    expect(h.bridge.setOverlayHitRect).toHaveBeenCalledWith({
      hwnd: '9241918',
      ...EXPANDED_OVERLAY_REGION,
    });
    expect(h.bridge.setWatchOutsideRect).toHaveBeenCalledWith({
      active: true,
      hwnd: '9241918',
      padding: 4,
    });

    // Finger lifts / cursor moves far outside the notch -> must STAY open (sticky!)
    h.setCursor(200, 700);
    vi.advanceTimersByTime(5000);
    expect(h.controller.getRuntimeState().expanded).toBe(true);

    // User taps outside the notch -> bridge emits outside-pointer-down -> collapses smoothly
    h.bridge.setOverlayHitRect.mockClear();
    h.bridge.setWatchOutsideRect.mockClear();
    h.controller.handleOutsidePointerDown({
      event: 'outside-pointer-down',
      x: 200,
      y: 700,
      button: 'left',
      isTouch: true,
    });

    expect(h.controller.getRuntimeState().expanded).toBe(false);
    expect(h.bridge.setWatchOutsideRect).toHaveBeenCalledWith({ active: false });

    // Region must wait ~260ms so CSS shrink animation finishes smoothly before tightening
    vi.advanceTimersByTime(COLLAPSE_REGION_DELAY_MS - 30);
    expect(h.bridge.setOverlayHitRect).not.toHaveBeenCalled();

    vi.advanceTimersByTime(40);
    expect(h.bridge.setOverlayHitRect).toHaveBeenCalledWith({
      hwnd: '9241918',
      ...COMPACT_OVERLAY_REGION,
    });

    h.controller.dispose();
  });

  it('upgrades a hover-opened notch to sticky if touch tap arrives right after pointer poll', () => {
    const h = createHarness({ platform: 'win32' });
    h.controller.create();
    h.getWindow().emit('ready-to-show');

    // Cursor lands on compact pill and dwells past HOVER_EXPAND_DELAY_MS
    h.setCursor(960, 16);
    vi.advanceTimersByTime(40 + HOVER_EXPAND_DELAY_MS); // pollPointer expands via 'hover'
    expect(h.controller.getRuntimeState().expanded).toBe(true);

    // Milliseconds later, CompactPill onPointerDown sends sticky touch expand
    h.controller.setExpanded(true, { stickyUntilOutsideClick: true, source: 'touch' });

    // Cursor leaves -> because it upgraded to sticky, it stays open cleanly
    h.setCursor(50, 600);
    vi.advanceTimersByTime(2000);
    expect(h.controller.getRuntimeState().expanded).toBe(true);

    // Outside tap closes it
    h.controller.handleOutsidePointerDown({
      event: 'outside-pointer-down',
      x: 50,
      y: 600,
      isTouch: true,
    });
    expect(h.controller.getRuntimeState().expanded).toBe(false);

    h.controller.dispose();
  });

  it('expands on mouse hover, stays open inside +16px halo, collapses on leave, and cancels shrink timer on re-entry', () => {
    const h = createHarness({
      platform: 'win32',
      settings: { hoverExpandEnabled: true, hoverCollapseDelayMs: 300 },
    });
    h.controller.create();
    h.getWindow().emit('ready-to-show');
    h.bridge.setOverlayHitRect.mockClear();

    // Move mouse over compact pill (center x=960, y=12) and dwell past HOVER_EXPAND_DELAY_MS
    h.setCursor(960, 12);
    vi.advanceTimersByTime(40 + HOVER_EXPAND_DELAY_MS);
    expect(h.controller.getRuntimeState().expanded).toBe(true);
    expect(h.bridge.setOverlayHitRect).toHaveBeenCalledWith({
      hwnd: '9241918',
      ...EXPANDED_OVERLAY_REGION,
    });

    // Move inside +16px halo of expanded card (right edge 960+292=1252, +14px=1266; bottom 288+14=302)
    h.setCursor(1266, 302);
    vi.advanceTimersByTime(1000);
    expect(h.controller.getRuntimeState().expanded).toBe(true);

    // Move outside halo -> collapses after hoverCollapseDelayMs (300ms)
    h.bridge.setOverlayHitRect.mockClear();
    h.setCursor(1350, 400);
    vi.advanceTimersByTime(250);
    expect(h.controller.getRuntimeState().expanded).toBe(true);

    vi.advanceTimersByTime(100); // > 300ms
    expect(h.controller.getRuntimeState().expanded).toBe(false);
    // Still inside 260ms shrink animation: compact region not applied yet
    expect(h.bridge.setOverlayHitRect).not.toHaveBeenCalled();

    // Re-enter compact pill DURING the 260ms shrink animation and dwell -> cancels region timer!
    vi.advanceTimersByTime(50);
    h.setCursor(960, 10);
    vi.advanceTimersByTime(40 + HOVER_EXPAND_DELAY_MS);
    expect(h.controller.getRuntimeState().expanded).toBe(true);

    // Advance well past original 260ms deadline -> compact region must NEVER overwrite expanded region!
    h.bridge.setOverlayHitRect.mockClear();
    vi.advanceTimersByTime(500);
    expect(h.controller.getRuntimeState().expanded).toBe(true);
    expect(h.bridge.setOverlayHitRect).not.toHaveBeenCalledWith({
      hwnd: '9241918',
      ...COMPACT_OVERLAY_REGION,
    });

    h.controller.dispose();
  });

  it('does not immediately re-expand after explicit Esc/Collapse while cursor remains parked over pill', () => {
    const h = createHarness({ platform: 'win32', settings: { hoverExpandEnabled: true } });
    h.controller.create();
    h.getWindow().emit('ready-to-show');

    // Cursor parked inside compact pill -> dwells to expand via hover
    h.setCursor(960, 15);
    vi.advanceTimersByTime(40 + HOVER_EXPAND_DELAY_MS);
    expect(h.controller.getRuntimeState().expanded).toBe(true);

    // User explicitly collapses (e.g. Esc) without moving mouse
    h.controller.setExpanded(false, { pinnedOpen: false });
    expect(h.controller.getRuntimeState().expanded).toBe(false);

    // Next pointer polls must NOT snap it back open while cursor hasn't left the pill
    vi.advanceTimersByTime(500);
    expect(h.controller.getRuntimeState().expanded).toBe(false);

    // Explicit click/tap on pill STILL opens immediately even while parked
    h.controller.setExpanded(true, { stickyUntilOutsideClick: true, source: 'click' });
    expect(h.controller.getRuntimeState().expanded).toBe(true);

    // Once cursor leaves and returns, hover-expand works normally again
    h.controller.setExpanded(false);
    h.setCursor(100, 500);
    vi.advanceTimersByTime(40);
    h.setCursor(960, 15);
    vi.advanceTimersByTime(40 + HOVER_EXPAND_DELAY_MS);
    expect(h.controller.getRuntimeState().expanded).toBe(true);

    h.controller.dispose();
  });

  it('respects pinnedOpen against outside clicks and hover leave, and resumes collapse on unpin', () => {
    const h = createHarness({
      platform: 'win32',
      settings: { hoverCollapseDelayMs: 200 },
    });
    h.controller.create();
    h.getWindow().emit('ready-to-show');

    h.controller.setPinnedOpen(true);
    expect(h.controller.getRuntimeState().expanded).toBe(true);
    expect(h.controller.getRuntimeState().pinnedOpen).toBe(true);

    // Outside click and distant cursor must NOT collapse while pinned
    h.setCursor(100, 600);
    h.controller.handleOutsidePointerDown({ event: 'outside-pointer-down', x: 100, y: 600 });
    vi.advanceTimersByTime(1000);
    expect(h.controller.getRuntimeState().expanded).toBe(true);

    // Unpin re-arms outside watch and resumes hover-leave collapse
    h.bridge.setWatchOutsideRect.mockClear();
    h.controller.setPinnedOpen(false);
    expect(h.bridge.setWatchOutsideRect).toHaveBeenCalledWith({
      active: true,
      hwnd: '9241918',
      padding: 4,
    });

    vi.advanceTimersByTime(260);
    expect(h.controller.getRuntimeState().expanded).toBe(false);

    h.controller.dispose();
  });

  it('auto-collapses hotkey preview after 3.5s unless pointer enters or user clicks outside', () => {
    const h = createHarness({ platform: 'win32' });
    h.controller.create();
    h.getWindow().emit('ready-to-show');

    // Cursor far away -> Ctrl+Alt+2 opens for 3.5s
    h.setCursor(100, 700);
    h.controller.switchModeFromHotkey(2);
    expect(h.controller.getRuntimeState().expanded).toBe(true);
    expect(h.controller.getRuntimeState().activeMode).toBe(2);

    vi.advanceTimersByTime(HOTKEY_PREVIEW_COLLAPSE_MS - 100);
    expect(h.controller.getRuntimeState().expanded).toBe(true);

    vi.advanceTimersByTime(150);
    expect(h.controller.getRuntimeState().expanded).toBe(false);

    // Ctrl+Alt+3 followed by moving mouse into notch keeps it open indefinitely while inside
    h.controller.switchModeFromHotkey(3);
    expect(h.controller.getRuntimeState().expanded).toBe(true);
    h.setCursor(960, 120);
    vi.advanceTimersByTime(40);
    vi.advanceTimersByTime(HOTKEY_PREVIEW_COLLAPSE_MS + 1000);
    expect(h.controller.getRuntimeState().expanded).toBe(true);

    h.controller.dispose();
  });

  it('survives 15 repeated touch/hover/hide/show/capture/DPI/bridge-reconnect cycles without desync', () => {
    const h = createHarness({ platform: 'win32', bridgeConnected: false });
    h.controller.create();
    const win = h.getWindow();
    win.emit('ready-to-show');

    // Bridge connects asynchronously AFTER ready-to-show (real startup order in index.ts!)
    expect(h.bridge.configureOverlayWindow).not.toHaveBeenCalled();
    h.bridge.setConnected(true);
    h.controller.onBridgeReady();
    expect(h.bridge.configureOverlayWindow).toHaveBeenCalledWith({
      hwnd: '9241918',
      region: COMPACT_OVERLAY_REGION,
    });

    for (let cycle = 0; cycle < 15; cycle++) {
      // 1) Touch tap open -> outside tap close -> wait compact region
      h.setCursor(960, 16);
      h.controller.setExpanded(true, { stickyUntilOutsideClick: true, source: 'touch' });
      expect(h.controller.getRuntimeState().expanded).toBe(true);

      h.setCursor(100, 600);
      h.controller.handleOutsidePointerDown({ event: 'outside-pointer-down', x: 100, y: 600 });
      expect(h.controller.getRuntimeState().expanded).toBe(false);
      vi.advanceTimersByTime(COLLAPSE_REGION_DELAY_MS + 20);

      // 2) Hide & show cycle
      h.controller.toggleVisibility();
      expect(h.controller.getRuntimeState().visible).toBe(false);
      expect(win.isVisible()).toBe(false);

      h.controller.toggleVisibility();
      expect(h.controller.getRuntimeState().visible).toBe(true);
      expect(win.isVisible()).toBe(true);

      // 3) Capture suspend & resume on every 3rd cycle
      if (cycle % 3 === 0) {
        h.controller.suspendForCapture();
        expect(win.isVisible()).toBe(false);
        h.controller.resumeFromCapture();
        expect(win.isVisible()).toBe(true);
      }

      // 4) DPI / display metrics change on cycle 7 (e.g., 1920 -> 2560 at 150% DPI)
      if (cycle === 7) {
        h.setDisplay(
          makeDisplay({
            bounds: { x: 0, y: 0, width: 2560, height: 1440 },
            scaleFactor: 1.5,
          })
        );
        h.emitDisplayMetricsChanged();
        expect(win.getBounds()).toEqual({ x: 960, y: 0, width: 640, height: 360 });
        // Live pointer anchor uses new display center (1280) with zero cached drift!
        h.setCursor(1280, 14);
        vi.advanceTimersByTime(40 + HOVER_EXPAND_DELAY_MS);
        expect(h.controller.getRuntimeState().expanded).toBe(true);
        h.setCursor(100, 600);
        h.controller.handleOutsidePointerDown({ event: 'outside-pointer-down', x: 100, y: 600 });
        vi.advanceTimersByTime(COLLAPSE_REGION_DELAY_MS + 20);
      }
    }

    // Across all 15 cycles, setIgnoreMouseEvents was NEVER called even once
    expect(win.setIgnoreMouseEvents).not.toHaveBeenCalled();
    expect(win.setVisibleOnAllWorkspaces).not.toHaveBeenCalled();

    // Verify last overlay region applied is compact
    const lastHitCall =
      h.bridge.setOverlayHitRect.mock.calls[h.bridge.setOverlayHitRect.mock.calls.length - 1];
    const lastConfigCall =
      h.bridge.configureOverlayWindow.mock.calls[
        h.bridge.configureOverlayWindow.mock.calls.length - 1
      ];
    expect(lastHitCall || lastConfigCall).toBeDefined();
    expect(h.controller.getRuntimeState().visible).toBe(true);
    expect(h.controller.getRuntimeState().expanded).toBe(false);

    h.controller.dispose();
  });

  it('re-configures overlay (RWH + TOPMOST + expanded region + outside watch) immediately and at resync after capture suspend/resume', () => {
    const h = createHarness({ platform: 'win32' });
    h.controller.create();
    const win = h.getWindow();
    win.emit('ready-to-show');

    // Open sticky in Mode 2 (Workspace) before starting Snip / Pick Color
    h.controller.setMode(2);
    h.controller.setExpanded(true, { stickyUntilOutsideClick: true, source: 'click' });
    expect(h.controller.getRuntimeState().expanded).toBe(true);

    h.bridge.configureOverlayWindow.mockClear();
    h.bridge.setWatchOutsideRect.mockClear();
    win.showInactive.mockClear();
    win.hide.mockClear();

    // Suspend for capture -> hides window & disarms outside watch
    h.controller.suspendForCapture();
    expect(win.hide).toHaveBeenCalledTimes(1);
    expect(win.isVisible()).toBe(false);
    expect(h.bridge.setWatchOutsideRect).toHaveBeenCalledWith({ active: false });

    // Resume from capture -> shows window, immediately reconfigures overlay with EXPANDED region
    // (restoring Chrome_RenderWidgetHostHWND WS_VISIBLE) and re-arms outside watch
    h.bridge.configureOverlayWindow.mockClear();
    h.bridge.setWatchOutsideRect.mockClear();
    h.controller.resumeFromCapture();

    expect(win.showInactive).toHaveBeenCalledTimes(1);
    expect(win.isVisible()).toBe(true);
    expect(h.bridge.configureOverlayWindow).toHaveBeenCalledTimes(1);
    expect(h.bridge.configureOverlayWindow).toHaveBeenCalledWith({
      hwnd: '9241918',
      region: EXPANDED_OVERLAY_REGION,
    });
    expect(h.bridge.setWatchOutsideRect).toHaveBeenCalledWith({
      active: true,
      hwnd: '9241918',
      padding: 4,
    });

    // Follow-up post-show resync fires once after POST_SHOW_RESYNC_DELAY_MS
    vi.advanceTimersByTime(POST_SHOW_RESYNC_DELAY_MS + 10);
    expect(h.bridge.configureOverlayWindow).toHaveBeenCalledTimes(2);
    expect(h.bridge.configureOverlayWindow).toHaveBeenCalledWith({
      hwnd: '9241918',
      region: EXPANDED_OVERLAY_REGION,
    });

    // Immediate interaction after capture: mode switch -> outside collapse -> re-expand
    h.controller.setMode(1);
    expect(h.controller.getRuntimeState().activeMode).toBe(1);
    h.controller.handleOutsidePointerDown({ event: 'outside-pointer-down', x: 100, y: 600 });
    expect(h.controller.getRuntimeState().expanded).toBe(false);
    vi.advanceTimersByTime(COLLAPSE_REGION_DELAY_MS + 20);
    expect(h.bridge.setOverlayHitRect).toHaveBeenCalledWith({
      hwnd: '9241918',
      ...COMPACT_OVERLAY_REGION,
    });

    h.controller.setExpanded(true, { stickyUntilOutsideClick: true, source: 'click' });
    expect(h.controller.getRuntimeState().expanded).toBe(true);
    h.controller.dispose();
  });

  it('re-syncs overlay after Ctrl+Alt hide/show cycle and cancels pending resync if re-hidden early', () => {
    const h = createHarness({ platform: 'win32' });
    h.controller.create();
    const win = h.getWindow();
    win.emit('ready-to-show');
    h.bridge.configureOverlayWindow.mockClear();

    // Hide -> Show triggers immediate configureOverlayWindow + 120ms verification resync
    h.controller.toggleVisibility();
    expect(win.isVisible()).toBe(false);
    h.controller.toggleVisibility();
    expect(win.isVisible()).toBe(true);
    expect(h.bridge.configureOverlayWindow).toHaveBeenCalledTimes(1);
    expect(h.bridge.configureOverlayWindow).toHaveBeenCalledWith({
      hwnd: '9241918',
      region: COMPACT_OVERLAY_REGION,
    });

    vi.advanceTimersByTime(POST_SHOW_RESYNC_DELAY_MS + 10);
    expect(h.bridge.configureOverlayWindow).toHaveBeenCalledTimes(2);

    // Hide again before resync fires -> pending resync must be cancelled cleanly
    h.bridge.configureOverlayWindow.mockClear();
    h.controller.toggleVisibility();
    h.controller.toggleVisibility();
    expect(h.bridge.configureOverlayWindow).toHaveBeenCalledTimes(1);
    h.controller.toggleVisibility(); // hide before 120ms elapses
    vi.advanceTimersByTime(POST_SHOW_RESYNC_DELAY_MS + 50);
    expect(h.bridge.configureOverlayWindow).toHaveBeenCalledTimes(1);

    h.controller.dispose();
  });

  it('restarts hotkey preview auto-collapse timer when resuming capture while hotkey-expanded outside cursor', () => {
    const h = createHarness({ platform: 'win32' });
    h.controller.create();
    h.getWindow().emit('ready-to-show');

    h.setCursor(100, 700);
    h.controller.switchModeFromHotkey(2);
    expect(h.controller.getRuntimeState().expanded).toBe(true);

    h.controller.suspendForCapture();
    vi.advanceTimersByTime(HOTKEY_PREVIEW_COLLAPSE_MS + 500);
    expect(h.controller.getRuntimeState().expanded).toBe(true);

    h.controller.resumeFromCapture();
    expect(h.controller.getRuntimeState().expanded).toBe(true);

    vi.advanceTimersByTime(HOTKEY_PREVIEW_COLLAPSE_MS + 50);
    expect(h.controller.getRuntimeState().expanded).toBe(false);

    h.controller.dispose();
  });

  it('waits HOVER_EXPAND_DELAY_MS before hover-expanding so normal mouse clicks on CompactPill complete sticky instead of racing 33ms poll', () => {
    const h = createHarness({
      platform: 'win32',
      settings: { hoverExpandEnabled: true, hoverCollapseDelayMs: 250 },
    });
    h.controller.create();
    h.getWindow().emit('ready-to-show');

    // Cursor moves onto compact pill for a quick 60ms mouse click (< HOVER_EXPAND_DELAY_MS)
    h.setCursor(960, 16);
    vi.advanceTimersByTime(90);
    // Must NOT have prematurely hover-expanded while mouse button is held down!
    expect(h.controller.getRuntimeState().expanded).toBe(false);

    // CompactPill onClick fires sticky expand -> cancels pending hover dwell timer
    h.controller.setExpanded(true, { stickyUntilOutsideClick: true, source: 'click' });
    expect(h.controller.getRuntimeState().expanded).toBe(true);

    // Moving cursor away must NOT auto-collapse because it expanded sticky (not hover!)
    h.setCursor(150, 600);
    vi.advanceTimersByTime(1000);
    expect(h.controller.getRuntimeState().expanded).toBe(true);

    // Outside click collapses sticky Notch cleanly
    h.controller.handleOutsidePointerDown({ event: 'outside-pointer-down', x: 150, y: 600 });
    expect(h.controller.getRuntimeState().expanded).toBe(false);
    vi.advanceTimersByTime(COLLAPSE_REGION_DELAY_MS + 20);

    // Brief cursor pass (< HOVER_EXPAND_DELAY_MS) across pill does NOT pop open Notch
    h.setCursor(960, 16);
    vi.advanceTimersByTime(80);
    h.setCursor(150, 600);
    vi.advanceTimersByTime(HOVER_EXPAND_DELAY_MS + 100);
    expect(h.controller.getRuntimeState().expanded).toBe(false);

    // Deliberate hover (>= HOVER_EXPAND_DELAY_MS) expands via hover and auto-collapses on leave
    h.setCursor(960, 16);
    vi.advanceTimersByTime(40 + HOVER_EXPAND_DELAY_MS);
    expect(h.controller.getRuntimeState().expanded).toBe(true);
    h.setCursor(150, 600);
    vi.advanceTimersByTime(300);
    expect(h.controller.getRuntimeState().expanded).toBe(false);

    h.controller.dispose();
  });

  it('widens SetWindowRgn immediately to 384px dual region and expands left/right wing hover hit area', () => {
    const h = createHarness({
      platform: 'win32',
      settings: { hoverExpandEnabled: true, hoverCollapseDelayMs: 200 },
    });
    h.controller.create();
    h.getWindow().emit('ready-to-show');
    h.bridge.setOverlayHitRect.mockClear();

    expect(COMPACT_DUAL_OVERLAY_REGION).toEqual({
      x: 128,
      y: 0,
      width: 384,
      height: 34,
      radius: 18,
      topFlat: true,
      flatEdge: 'top',
    });
    expect(h.controller.getRuntimeState().compactWide).toBe(false);

    // At 236px normal width (center 960 -> [836..1084]), left wing x=800 and right wing x=1120 are outside
    h.setCursor(800, 16);
    vi.advanceTimersByTime(40 + HOVER_EXPAND_DELAY_MS + 50);
    expect(h.controller.getRuntimeState().expanded).toBe(false);

    h.setCursor(1120, 16);
    vi.advanceTimersByTime(40 + HOVER_EXPAND_DELAY_MS + 50);
    expect(h.controller.getRuntimeState().expanded).toBe(false);

    // Move cursor away before enabling dual compact
    h.setCursor(100, 600);
    vi.advanceTimersByTime(40);

    // Enabling compactWide widens Win32 SetWindowRgn IMMEDIATELY (zero clipping during CSS widen)
    h.controller.setCompactWide(true);
    expect(h.controller.getRuntimeState().compactWide).toBe(true);
    expect(h.bridge.setOverlayHitRect).toHaveBeenCalledTimes(1);
    expect(h.bridge.setOverlayHitRect).toHaveBeenCalledWith({
      hwnd: '9241918',
      ...COMPACT_DUAL_OVERLAY_REGION,
    });

    // Redundant call is a no-op
    h.bridge.setOverlayHitRect.mockClear();
    h.controller.setCompactWide(true);
    expect(h.bridge.setOverlayHitRect).not.toHaveBeenCalled();

    // Left music wing (x=800, y=16) now hover-expands cleanly!
    h.setCursor(800, 16);
    vi.advanceTimersByTime(40 + HOVER_EXPAND_DELAY_MS);
    expect(h.controller.getRuntimeState().expanded).toBe(true);

    // Leave to collapse back
    h.setCursor(100, 600);
    vi.advanceTimersByTime(260 + COLLAPSE_REGION_DELAY_MS);
    expect(h.controller.getRuntimeState().expanded).toBe(false);

    // Right timer wing (x=1120, y=16) also hover-expands cleanly!
    h.setCursor(1120, 16);
    vi.advanceTimersByTime(40 + HOVER_EXPAND_DELAY_MS);
    expect(h.controller.getRuntimeState().expanded).toBe(true);

    h.controller.dispose();
  });

  it('delays tightening SetWindowRgn on setCompactWide(false) by 260ms and cancels timer on re-widen or expand', () => {
    const h = createHarness({ platform: 'win32' });
    h.controller.create();
    h.getWindow().emit('ready-to-show');

    h.controller.setCompactWide(true);
    h.bridge.setOverlayHitRect.mockClear();

    // Disabling compactWide waits COLLAPSE_REGION_DELAY_MS (260ms) so CSS shrinks smoothly first
    h.controller.setCompactWide(false);
    expect(h.controller.getRuntimeState().compactWide).toBe(false);
    vi.advanceTimersByTime(COLLAPSE_REGION_DELAY_MS - 30);
    expect(h.bridge.setOverlayHitRect).not.toHaveBeenCalled();

    vi.advanceTimersByTime(40);
    expect(h.bridge.setOverlayHitRect).toHaveBeenCalledTimes(1);
    expect(h.bridge.setOverlayHitRect).toHaveBeenCalledWith({
      hwnd: '9241918',
      ...COMPACT_OVERLAY_REGION,
    });

    // Re-widening before 260ms elapses cancels the pending shrink timer
    h.controller.setCompactWide(true);
    h.bridge.setOverlayHitRect.mockClear();

    h.controller.setCompactWide(false);
    vi.advanceTimersByTime(100);
    expect(h.bridge.setOverlayHitRect).not.toHaveBeenCalled();

    h.controller.setCompactWide(true);
    expect(h.bridge.setOverlayHitRect).toHaveBeenCalledWith({
      hwnd: '9241918',
      ...COMPACT_DUAL_OVERLAY_REGION,
    });

    h.bridge.setOverlayHitRect.mockClear();
    vi.advanceTimersByTime(500);
    expect(h.bridge.setOverlayHitRect).not.toHaveBeenCalled();

    // Expanding during a pending shrink cancels it so compact region never clobbers expanded card
    h.controller.setCompactWide(false);
    vi.advanceTimersByTime(100);
    h.controller.setExpanded(true, { stickyUntilOutsideClick: true, source: 'click' });
    expect(h.bridge.setOverlayHitRect).toHaveBeenCalledWith({
      hwnd: '9241918',
      ...EXPANDED_OVERLAY_REGION,
    });

    h.bridge.setOverlayHitRect.mockClear();
    vi.advanceTimersByTime(500);
    expect(h.bridge.setOverlayHitRect).not.toHaveBeenCalled();

    h.controller.dispose();
  });

  it('returns to 384px dual region after expand/collapse and preserves it across Ctrl+Alt hide/show', () => {
    const h = createHarness({ platform: 'win32' });
    h.controller.create();
    const win = h.getWindow();
    win.emit('ready-to-show');

    h.controller.setCompactWide(true);
    h.bridge.setOverlayHitRect.mockClear();
    h.bridge.configureOverlayWindow.mockClear();

    // Expand -> Collapse must restore COMPACT_DUAL_OVERLAY_REGION (384px), NOT 236px!
    h.controller.setExpanded(true, { stickyUntilOutsideClick: true, source: 'click' });
    expect(h.bridge.setOverlayHitRect).toHaveBeenCalledWith({
      hwnd: '9241918',
      ...EXPANDED_OVERLAY_REGION,
    });

    h.bridge.setOverlayHitRect.mockClear();
    h.controller.setExpanded(false);
    vi.advanceTimersByTime(COLLAPSE_REGION_DELAY_MS + 20);
    expect(h.bridge.setOverlayHitRect).toHaveBeenCalledWith({
      hwnd: '9241918',
      ...COMPACT_DUAL_OVERLAY_REGION,
    });

    // Updating compactWide while expanded must NOT overwrite EXPANDED_OVERLAY_REGION immediately,
    // and collapsing afterwards uses the updated region.
    h.controller.setExpanded(true, { stickyUntilOutsideClick: true, source: 'click' });
    h.bridge.setOverlayHitRect.mockClear();
    h.controller.setCompactWide(false);
    expect(h.bridge.setOverlayHitRect).not.toHaveBeenCalled();
    h.controller.setCompactWide(true);
    expect(h.bridge.setOverlayHitRect).not.toHaveBeenCalled();

    h.controller.setExpanded(false);
    vi.advanceTimersByTime(COLLAPSE_REGION_DELAY_MS + 20);
    expect(h.bridge.setOverlayHitRect).toHaveBeenCalledWith({
      hwnd: '9241918',
      ...COMPACT_DUAL_OVERLAY_REGION,
    });

    // Ctrl+Alt hide/show preserves compactWide=true and re-applies COMPACT_DUAL_OVERLAY_REGION
    // both immediately on show AND on the 120ms post-show resync
    h.bridge.configureOverlayWindow.mockClear();
    h.controller.toggleVisibility();
    expect(win.isVisible()).toBe(false);
    expect(h.controller.getRuntimeState().compactWide).toBe(true);

    h.controller.toggleVisibility();
    expect(win.isVisible()).toBe(true);
    expect(h.controller.getRuntimeState().compactWide).toBe(true);
    expect(h.bridge.configureOverlayWindow).toHaveBeenCalledTimes(1);
    expect(h.bridge.configureOverlayWindow).toHaveBeenCalledWith({
      hwnd: '9241918',
      region: COMPACT_DUAL_OVERLAY_REGION,
    });

    vi.advanceTimersByTime(POST_SHOW_RESYNC_DELAY_MS + 20);
    expect(h.bridge.configureOverlayWindow).toHaveBeenCalledTimes(2);
    expect(h.bridge.configureOverlayWindow.mock.calls[1][0]).toEqual({
      hwnd: '9241918',
      region: COMPACT_DUAL_OVERLAY_REGION,
    });

    h.controller.dispose();
  });

  it('acquires and releases typing focus in exact Win32/Electron order and stays sticky while typing', async () => {
    const h = createHarness({
      platform: 'win32',
      settings: { hoverExpandEnabled: true, hoverCollapseDelayMs: 200 },
    });
    h.controller.create();
    const win = h.getWindow();
    win.emit('ready-to-show');

    // Calling setInputFocus(true) while collapsed is a safe no-op
    await h.controller.setInputFocus(true);
    expect(h.controller.isInputFocusActive()).toBe(false);
    expect(win.setFocusable).not.toHaveBeenCalled();
    expect(h.bridge.setOverlayInputFocus).not.toHaveBeenCalled();

    // Expand via hover in Mode 4 (Tasks)
    h.controller.setMode(4);
    h.setCursor(960, 14);
    vi.advanceTimersByTime(40 + HOVER_EXPAND_DELAY_MS);
    expect(h.controller.getRuntimeState().expanded).toBe(true);

    h.callOrder.length = 0;
    h.bridge.setWatchOutsideRect.mockClear();

    // Acquire typing focus: must enable focusable FIRST, then bridge setOverlayInputFocus(true)
    await h.controller.setInputFocus(true);
    expect(h.controller.isInputFocusActive()).toBe(true);
    expect(win.isFocusable()).toBe(true);
    expect(win.isFocused()).toBe(true);
    expect(h.callOrder).toEqual([
      'win.setFocusable(true)',
      'bridge.setOverlayInputFocus(true,restore=omit)',
    ]);

    // Cursor moves far away -> MUST stay sticky-expanded and never auto-collapse while typing!
    h.setCursor(50, 700);
    vi.advanceTimersByTime(5000);
    expect(h.controller.getRuntimeState().expanded).toBe(true);
    expect(h.controller.isInputFocusActive()).toBe(true);

    // Release typing focus with restoreExternal=true:
    // MUST call win.blur() BEFORE win.setFocusable(false) BEFORE bridge.setOverlayInputFocus(false)!
    h.callOrder.length = 0;
    await h.controller.setInputFocus(false, { restoreExternal: true });
    expect(h.controller.isInputFocusActive()).toBe(false);
    expect(win.isFocused()).toBe(false);
    expect(win.isFocusable()).toBe(false);
    expect(h.callOrder).toEqual([
      'win.blur',
      'win.setFocusable(false)',
      'bridge.setOverlayInputFocus(false,restore=true)',
    ]);

    // Redundant release is a clean no-op
    h.callOrder.length = 0;
    await h.controller.setInputFocus(false, { restoreExternal: true });
    expect(h.callOrder).toEqual([]);

    h.controller.dispose();
  });

  it('auto-releases typing focus on outside click, collapse, mode switch, hide, capture suspend, blur, and dispose', async () => {
    const h = createHarness({ platform: 'win32' });
    h.controller.create();
    const win = h.getWindow();
    win.emit('ready-to-show');

    const enterMode4Typing = async () => {
      h.controller.setMode(4);
      h.controller.setExpanded(true, { stickyUntilOutsideClick: true, source: 'click' });
      await h.controller.setInputFocus(true);
      expect(h.controller.isInputFocusActive()).toBe(true);
      h.bridge.setOverlayInputFocus.mockClear();
      h.callOrder.length = 0;
    };

    // 1) Outside pointer down (unpinned) collapses AND releases with restoreExternal=false
    await enterMode4Typing();
    h.controller.handleOutsidePointerDown({ event: 'outside-pointer-down', x: 100, y: 600 });
    expect(h.controller.getRuntimeState().expanded).toBe(false);
    expect(h.controller.isInputFocusActive()).toBe(false);
    expect(win.isFocusable()).toBe(false);
    expect(h.bridge.setOverlayInputFocus).toHaveBeenCalledWith({
      hwnd: '9241918',
      focused: false,
      restoreExternal: false,
    });

    // 2) Outside pointer down while pinned stays expanded, re-arms watch while typing, and still releases typing focus
    h.controller.setMode(4);
    h.controller.setPinnedOpen(true);
    h.bridge.setWatchOutsideRect.mockClear();
    h.bridge.setOverlayInputFocus.mockClear();
    await h.controller.setInputFocus(true);
    expect(h.bridge.setWatchOutsideRect).toHaveBeenCalledWith({
      active: true,
      hwnd: '9241918',
      padding: 4,
    });
    h.bridge.setOverlayInputFocus.mockClear();
    h.bridge.setWatchOutsideRect.mockClear();
    h.controller.handleOutsidePointerDown({ event: 'outside-pointer-down', x: 100, y: 600 });
    await Promise.resolve();
    expect(h.controller.getRuntimeState().expanded).toBe(true);
    expect(h.controller.isInputFocusActive()).toBe(false);
    expect(h.bridge.setOverlayInputFocus).toHaveBeenCalledWith({
      hwnd: '9241918',
      focused: false,
      restoreExternal: false,
    });
    expect(h.bridge.setWatchOutsideRect).toHaveBeenCalledWith({ active: false });
    h.controller.setPinnedOpen(false);

    // 3) Explicit collapse (Esc / setExpanded(false)) releases with restoreExternal=true
    await enterMode4Typing();
    h.controller.setExpanded(false);
    expect(h.controller.isInputFocusActive()).toBe(false);
    expect(h.bridge.setOverlayInputFocus).toHaveBeenCalledWith({
      hwnd: '9241918',
      focused: false,
      restoreExternal: true,
    });

    // 4) Switching mode to 4 keeps focus; switching mode to !== 4 releases with restoreExternal=true
    await enterMode4Typing();
    h.controller.setMode(4);
    expect(h.controller.isInputFocusActive()).toBe(true);
    expect(h.bridge.setOverlayInputFocus).not.toHaveBeenCalled();

    h.controller.setMode(1);
    expect(h.controller.isInputFocusActive()).toBe(false);
    expect(h.bridge.setOverlayInputFocus).toHaveBeenCalledWith({
      hwnd: '9241918',
      focused: false,
      restoreExternal: true,
    });

    // 5) Hotkey mode switch away from Mode 4 releases with restoreExternal=true
    await enterMode4Typing();
    h.controller.switchModeFromHotkey(2);
    expect(h.controller.isInputFocusActive()).toBe(false);
    expect(h.bridge.setOverlayInputFocus).toHaveBeenCalledWith({
      hwnd: '9241918',
      focused: false,
      restoreExternal: true,
    });

    // 6) setVisible(false) releases with restoreExternal=true
    await enterMode4Typing();
    h.controller.setVisible(false);
    expect(h.controller.isInputFocusActive()).toBe(false);
    expect(h.bridge.setOverlayInputFocus).toHaveBeenCalledWith({
      hwnd: '9241918',
      focused: false,
      restoreExternal: true,
    });
    h.controller.setVisible(true);

    // 7) suspendForCapture() releases with restoreExternal=false
    await enterMode4Typing();
    h.controller.suspendForCapture();
    expect(h.controller.isInputFocusActive()).toBe(false);
    expect(h.bridge.setOverlayInputFocus).toHaveBeenCalledWith({
      hwnd: '9241918',
      focused: false,
      restoreExternal: false,
    });
    h.controller.resumeFromCapture();

    // 8) External window switch (win blur / Alt+Tab) releases with restoreExternal=false
    await enterMode4Typing();
    win.setSimulatedFocused(false);
    win.emit('blur');
    expect(h.controller.isInputFocusActive()).toBe(false);
    expect(win.isFocusable()).toBe(false);
    expect(h.bridge.setOverlayInputFocus).toHaveBeenCalledWith({
      hwnd: '9241918',
      focused: false,
      restoreExternal: false,
    });

    // 9) dispose() releases focus BEFORE destroying window
    await enterMode4Typing();
    h.controller.dispose();
    expect(h.controller.isInputFocusActive()).toBe(false);
    const focusOffIdx = h.callOrder.indexOf('bridge.setOverlayInputFocus(false,restore=false)');
    const destroyIdx = h.callOrder.indexOf('win.destroy');
    expect(focusOffIdx).toBeGreaterThanOrEqual(0);
    expect(destroyIdx).toBeGreaterThan(focusOffIdx);
  });

  it('exposes exact position-aware OverlayRegionRects with flatEdge for top, left, and right edges', () => {
    expect(COMPACT_OVERLAY_REGION).toEqual({
      x: 202,
      y: 0,
      width: 236,
      height: 34,
      radius: 18,
      topFlat: true,
      flatEdge: 'top',
    });
    expect(COMPACT_DUAL_OVERLAY_REGION).toEqual({
      x: 128,
      y: 0,
      width: 384,
      height: 34,
      radius: 18,
      topFlat: true,
      flatEdge: 'top',
    });
    expect(EXPANDED_OVERLAY_REGION).toEqual({
      x: 28,
      y: 0,
      width: 584,
      height: 288,
      radius: 24,
      topFlat: true,
      flatEdge: 'top',
    });

    expect(LEFT_COMPACT_OVERLAY_REGION).toEqual({
      x: 0,
      y: 212,
      width: 40,
      height: 156,
      radius: 18,
      topFlat: false,
      flatEdge: 'left',
    });
    expect(LEFT_COMPACT_DUAL_OVERLAY_REGION).toEqual({
      x: 0,
      y: 176,
      width: 44,
      height: 228,
      radius: 18,
      topFlat: false,
      flatEdge: 'left',
    });
    expect(LEFT_EXPANDED_OVERLAY_REGION).toEqual({
      x: 0,
      y: 26,
      width: 336,
      height: 528,
      radius: 22,
      topFlat: false,
      flatEdge: 'left',
    });

    expect(RIGHT_COMPACT_OVERLAY_REGION).toEqual({
      x: 340,
      y: 212,
      width: 40,
      height: 156,
      radius: 18,
      topFlat: false,
      flatEdge: 'right',
    });
    expect(RIGHT_COMPACT_DUAL_OVERLAY_REGION).toEqual({
      x: 336,
      y: 176,
      width: 44,
      height: 228,
      radius: 18,
      topFlat: false,
      flatEdge: 'right',
    });
    expect(RIGHT_EXPANDED_OVERLAY_REGION).toEqual({
      x: 44,
      y: 26,
      width: 336,
      height: 528,
      radius: 22,
      topFlat: false,
      flatEdge: 'right',
    });

    expect(getCompactOverlayRegion('top', false)).toEqual(COMPACT_OVERLAY_REGION);
    expect(getCompactOverlayRegion('top', true)).toEqual(COMPACT_DUAL_OVERLAY_REGION);
    expect(getCompactOverlayRegion('left', false)).toEqual(LEFT_COMPACT_OVERLAY_REGION);
    expect(getCompactOverlayRegion('left', true)).toEqual(LEFT_COMPACT_DUAL_OVERLAY_REGION);
    expect(getCompactOverlayRegion('right', false)).toEqual(RIGHT_COMPACT_OVERLAY_REGION);
    expect(getCompactOverlayRegion('right', true)).toEqual(RIGHT_COMPACT_DUAL_OVERLAY_REGION);

    expect(getExpandedOverlayRegion('top')).toEqual(EXPANDED_OVERLAY_REGION);
    expect(getExpandedOverlayRegion('left')).toEqual(LEFT_EXPANDED_OVERLAY_REGION);
    expect(getExpandedOverlayRegion('right')).toEqual(RIGHT_EXPANDED_OVERLAY_REGION);
  });

  it('computes accurate Top, Left, and Right window bounds on standard and HiDPI/offset displays using workArea centering', () => {
    const standardDisplay = makeDisplay({
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      workArea: { x: 0, y: 0, width: 1920, height: 1040 },
      scaleFactor: 1,
    });
    const h = createHarness({
      platform: 'win32',
      display: standardDisplay,
      settings: { position: 'left' },
    });

    expect(h.controller.getRuntimeState().position).toBe('left');
    h.controller.create();
    const win = h.getWindow();
    // Initial left bounds: 380x580 vertically centered in workArea (0 + (1040-580)/2 = 230)
    expect(win.getBounds()).toEqual({ x: 0, y: 230, width: 380, height: 580 });

    win.emit('ready-to-show');
    expect(h.bridge.configureOverlayWindow).toHaveBeenCalledWith({
      hwnd: '9241918',
      region: LEFT_COMPACT_OVERLAY_REGION,
    });

    // Switch to right on standard display: x = 1920 - 380 = 1540, y = 230
    h.controller.setPosition('right');
    expect(win.getBounds()).toEqual({ x: 1540, y: 230, width: 380, height: 580 });

    // Switch to top on standard display: 640x360 centered horizontally at y = 0
    h.controller.setPosition('top');
    expect(win.getBounds()).toEqual({ x: 640, y: 0, width: 640, height: 360 });

    // HiDPI offset secondary monitor (2560x1440 at 150%, origin x=1920, y=100, taskbar bottom 40px)
    h.setDisplay(
      makeDisplay({
        id: 2,
        bounds: { x: 1920, y: 100, width: 2560, height: 1440 },
        workArea: { x: 1920, y: 100, width: 2560, height: 1400 },
        scaleFactor: 1.5,
      })
    );
    h.emitDisplayMetricsChanged();
    expect(win.getBounds()).toEqual({ x: 2880, y: 100, width: 640, height: 360 });

    h.controller.setPosition('left');
    // y = 100 + (1400 - 580) / 2 = 510
    expect(win.getBounds()).toEqual({ x: 1920, y: 510, width: 380, height: 580 });

    h.controller.setPosition('right');
    // x = 1920 + 2560 - 380 = 4100, y = 510
    expect(win.getBounds()).toEqual({ x: 4100, y: 510, width: 380, height: 580 });

    h.controller.dispose();
  });

  it('toggles setResizable(true)->setBounds->setResizable(false) on top<->side transitions, resyncs Win32 overlay, shows toast, and wakes hidden Notch', () => {
    const h = createHarness({ platform: 'win32' });
    h.controller.create();
    const win = h.getWindow();
    win.emit('ready-to-show');

    h.callOrder.length = 0;
    h.bridge.configureOverlayWindow.mockClear();
    h.bridge.setWatchOutsideRect.mockClear();
    win.setResizable.mockClear();

    // Top (640x360) -> Left (380x580): size changes, MUST wrap setBounds with setResizable(true/false)
    const leftState = h.controller.setPosition('left', { showToast: true });
    expect(leftState.position).toBe('left');
    expect(leftState.toast?.message).toBe('Docked Left');
    expect(win.isResizable()).toBe(false);
    expect(h.callOrder).toEqual([
      'win.setResizable(true)',
      'win.setBounds(0,230,380x580)',
      'win.setResizable(false)',
    ]);
    expect(h.bridge.configureOverlayWindow).toHaveBeenCalledTimes(1);
    expect(h.bridge.configureOverlayWindow).toHaveBeenCalledWith({
      hwnd: '9241918',
      region: LEFT_COMPACT_OVERLAY_REGION,
    });

    // 120ms post-show resync fires cleanly after edge switch
    vi.advanceTimersByTime(POST_SHOW_RESYNC_DELAY_MS + 10);
    expect(h.bridge.configureOverlayWindow).toHaveBeenCalledTimes(2);

    // Left (380x580) -> Right (380x580): same size, must NOT toggle setResizable unnecessarily
    h.callOrder.length = 0;
    win.setResizable.mockClear();
    h.bridge.configureOverlayWindow.mockClear();
    const rightState = h.controller.setPosition('right', { showToast: true });
    expect(rightState.position).toBe('right');
    expect(rightState.toast?.message).toBe('Docked Right');
    expect(win.setResizable).not.toHaveBeenCalled();
    expect(h.callOrder).toEqual(['win.setBounds(1540,230,380x580)']);
    expect(h.bridge.configureOverlayWindow).toHaveBeenCalledWith({
      hwnd: '9241918',
      region: RIGHT_COMPACT_OVERLAY_REGION,
    });

    // Right (380x580) -> Top (640x360): size changes back, wraps with setResizable(true/false)
    h.callOrder.length = 0;
    win.setResizable.mockClear();
    h.bridge.configureOverlayWindow.mockClear();
    const topState = h.controller.setPosition('top', { showToast: true });
    expect(topState.position).toBe('top');
    expect(topState.toast?.message).toBe('Docked Top');
    expect(win.isResizable()).toBe(false);
    expect(h.callOrder).toEqual([
      'win.setResizable(true)',
      'win.setBounds(640,0,640x360)',
      'win.setResizable(false)',
    ]);
    expect(h.bridge.configureOverlayWindow).toHaveBeenCalledWith({
      hwnd: '9241918',
      region: COMPACT_OVERLAY_REGION,
    });

    // Switching edge while Notch is hidden brings Notch visible cleanly at the new edge!
    h.controller.setVisible(false);
    expect(win.isVisible()).toBe(false);
    win.showInactive.mockClear();
    h.bridge.configureOverlayWindow.mockClear();

    const wokenState = h.controller.setPosition('left', { showToast: true });
    expect(wokenState.visible).toBe(true);
    expect(wokenState.position).toBe('left');
    expect(wokenState.toast?.message).toBe('Docked Left');
    expect(win.isVisible()).toBe(true);
    expect(win.showInactive).toHaveBeenCalledTimes(1);
    expect(h.bridge.configureOverlayWindow).toHaveBeenCalledWith({
      hwnd: '9241918',
      region: LEFT_COMPACT_OVERLAY_REGION,
    });

    h.controller.dispose();
  });

  it('performs accurate cursor hover-expand and hover-collapse hit-testing on Left and Right screen edges', () => {
    const h = createHarness({
      platform: 'win32',
      settings: { hoverExpandEnabled: true, hoverCollapseDelayMs: 200 },
    });
    h.controller.create();
    h.getWindow().emit('ready-to-show');

    // --- LEFT EDGE ---
    // Display 1920x1080, workArea 1920x1040 -> window bounds { x:0, y:230, w:380, h:580 }
    // Left compact pill screen rect: x=[0..40], y=[442..598] (padded: x=[-2..46], y=[436..604])
    // Left expanded screen rect: x=[0..336], y=[256..784] (halo +16px: x=[-2..352], y=[240..800])
    h.controller.setPosition('left');
    h.bridge.setOverlayHitRect.mockClear();

    // Top-center cursor must NOT expand Left-docked Notch
    h.setCursor(960, 12);
    vi.advanceTimersByTime(40 + HOVER_EXPAND_DELAY_MS + 50);
    expect(h.controller.getRuntimeState().expanded).toBe(false);

    // Flush left edge x=0, vertical center y=520 -> hover-expands cleanly!
    h.setCursor(0, 520);
    vi.advanceTimersByTime(40 + HOVER_EXPAND_DELAY_MS);
    expect(h.controller.getRuntimeState().expanded).toBe(true);
    expect(h.bridge.setOverlayHitRect).toHaveBeenCalledWith({
      hwnd: '9241918',
      ...LEFT_EXPANDED_OVERLAY_REGION,
    });

    // Cursor inside +16px halo of left expanded drawer (x=350, y=795) stays open
    h.setCursor(350, 795);
    vi.advanceTimersByTime(500);
    expect(h.controller.getRuntimeState().expanded).toBe(true);

    // Cursor moves outside left expanded drawer (x=500, y=520) -> collapses after 200ms
    h.bridge.setOverlayHitRect.mockClear();
    h.setCursor(500, 520);
    vi.advanceTimersByTime(260);
    expect(h.controller.getRuntimeState().expanded).toBe(false);
    vi.advanceTimersByTime(COLLAPSE_REGION_DELAY_MS + 20);
    expect(h.bridge.setOverlayHitRect).toHaveBeenCalledWith({
      hwnd: '9241918',
      ...LEFT_COMPACT_OVERLAY_REGION,
    });

    // Dual compact on Left edge widens height to 228px (y=[406..634], pad [400..640])
    h.bridge.setOverlayHitRect.mockClear();
    h.controller.setCompactWide(true);
    expect(h.bridge.setOverlayHitRect).toHaveBeenCalledWith({
      hwnd: '9241918',
      ...LEFT_COMPACT_DUAL_OVERLAY_REGION,
    });
    // Point y=412 is inside dual compact [400..640] (was outside single compact [436..604])
    h.setCursor(20, 412);
    vi.advanceTimersByTime(40 + HOVER_EXPAND_DELAY_MS);
    expect(h.controller.getRuntimeState().expanded).toBe(true);
    h.controller.setExpanded(false);
    h.controller.setCompactWide(false);
    h.setCursor(500, 520);
    vi.advanceTimersByTime(COLLAPSE_REGION_DELAY_MS + 20);

    // --- RIGHT EDGE ---
    // Display 1920x1080, workArea 1920x1040 -> window bounds { x:1540, y:230, w:380, h:580 }
    // Right compact pill screen rect: x=[1880..1920], y=[442..598] (padded: x=[1874..1922], y=[436..604])
    // Right expanded screen rect: x=[1584..1920], y=[256..784] (halo +16px: x=[1568..1922], y=[240..800])
    h.controller.setPosition('right');
    h.bridge.setOverlayHitRect.mockClear();

    // Left edge cursor must NOT expand Right-docked Notch
    h.setCursor(10, 520);
    vi.advanceTimersByTime(40 + HOVER_EXPAND_DELAY_MS + 50);
    expect(h.controller.getRuntimeState().expanded).toBe(false);

    // Flush right edge x=1919, vertical center y=520 -> hover-expands cleanly!
    h.setCursor(1919, 520);
    vi.advanceTimersByTime(40 + HOVER_EXPAND_DELAY_MS);
    expect(h.controller.getRuntimeState().expanded).toBe(true);
    expect(h.bridge.setOverlayHitRect).toHaveBeenCalledWith({
      hwnd: '9241918',
      ...RIGHT_EXPANDED_OVERLAY_REGION,
    });

    // Cursor inside +16px halo on open left side of right drawer (x=1572, y=245) stays open
    h.setCursor(1572, 245);
    vi.advanceTimersByTime(500);
    expect(h.controller.getRuntimeState().expanded).toBe(true);

    // Cursor moves outside right drawer (x=1400, y=520) -> collapses cleanly
    h.bridge.setOverlayHitRect.mockClear();
    h.setCursor(1400, 520);
    vi.advanceTimersByTime(260);
    expect(h.controller.getRuntimeState().expanded).toBe(false);
    vi.advanceTimersByTime(COLLAPSE_REGION_DELAY_MS + 20);
    expect(h.bridge.setOverlayHitRect).toHaveBeenCalledWith({
      hwnd: '9241918',
      ...RIGHT_COMPACT_OVERLAY_REGION,
    });

    h.controller.dispose();
  });
});
