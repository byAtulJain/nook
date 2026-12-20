import type { BrowserWindow, BrowserWindowConstructorOptions, Display, NativeImage, Rectangle } from 'electron';
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  COLLAPSE_REGION_DELAY_MS,
  COMPACT_OVERLAY_REGION,
  EXPANDED_OVERLAY_REGION,
  NotchWindowController,
  POST_SHOW_RESYNC_DELAY_MS,
  type NotchElectronAdapter,
  type NotchOverlayBridge,
} from '../src/main/notchWindow';
import {
  COMPOSITOR_CLEAR_DELAY_MS,
  ScreenshotService,
  type ScreenshotElectronAdapter,
} from '../src/main/screenshotService';
import { createDefaultSettings } from '../src/shared/defaults';
import type { CaptureSessionPayload, NookSettings } from '../src/shared/types';

function makeHwndBuffer64(value: bigint): Buffer {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(value, 0);
  return buf;
}

class FakeBrowserWindow extends EventEmitter {
  private bounds: Rectangle;
  private destroyed = false;
  private visible = false;
  private hwndBuf = makeHwndBuffer64(9241918n);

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
      this.emit('closed');
    }
  });

  constructor(options: BrowserWindowConstructorOptions) {
    super();
    this.bounds = {
      x: options.x ?? 0,
      y: options.y ?? 0,
      width: options.width ?? 640,
      height: options.height ?? 360,
    };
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

function makeFakeNativeImage(width = 1920, height = 1080): NativeImage {
  // Minimal valid PNG header bytes for disk/cache write assertions
  const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
  // Solid Terracotta (#C85A32) BGRA bitmap for eyedropper sampling
  const bitmap = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    bitmap[i * 4] = 0x32; // B
    bitmap[i * 4 + 1] = 0x5a; // G
    bitmap[i * 4 + 2] = 0xc8; // R
    bitmap[i * 4 + 3] = 0xff; // A
  }

  const img = {
    isEmpty: () => false,
    getSize: () => ({ width, height }),
    toDataURL: () => 'data:image/png;base64,iVBORw0KGgo=',
    toPNG: () => fakePng,
    toBitmap: () => bitmap,
    crop: (rect: Rectangle) => makeFakeNativeImage(Math.max(1, rect.width), Math.max(1, rect.height)),
    resize: (opts: { width?: number }) => makeFakeNativeImage(opts.width ?? 240, 135),
  };
  return img as unknown as NativeImage;
}

function createCaptureHarness() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nook-screenshot-test-'));
  const captureDir = path.join(tmpDir, 'captures');
  const cacheDir = path.join(tmpDir, 'cache');
  fs.mkdirSync(captureDir, { recursive: true });
  fs.mkdirSync(cacheDir, { recursive: true });

  const display: Display = {
    id: 1,
    bounds: { x: 0, y: 0, width: 1280, height: 720 },
    workArea: { x: 0, y: 0, width: 1280, height: 680 },
    scaleFactor: 1.5,
  } as Display;

  const settings: NookSettings = { ...createDefaultSettings(), captureDir };
  const screenEmitter = new EventEmitter();
  const createdWindows: FakeBrowserWindow[] = [];
  const callOrder: string[] = [];

  const overlayBridge: NotchOverlayBridge & {
    configureOverlayWindow: ReturnType<typeof vi.fn>;
    setOverlayHitRect: ReturnType<typeof vi.fn>;
    setWatchOutsideRect: ReturnType<typeof vi.fn>;
  } = {
    isConnected: () => true,
    configureOverlayWindow: vi.fn((params) => {
      callOrder.push(`bridge.configureOverlayWindow(${params.region?.width ?? 'none'})`);
      return Promise.resolve({ hwnd: params.hwnd, regionApplied: Boolean(params.region), rwhRestored: true });
    }),
    setOverlayHitRect: vi.fn((params) => {
      callOrder.push(`bridge.setOverlayHitRect(${params.width})`);
      return Promise.resolve({ hwnd: params.hwnd ?? '', rwhRestored: false });
    }),
    setWatchOutsideRect: vi.fn((params) => {
      callOrder.push(`bridge.setWatchOutsideRect(${params.active})`);
      return Promise.resolve({ active: params.active });
    }),
  };

  const notchElectron: NotchElectronAdapter = {
    BrowserWindow: class extends FakeBrowserWindow {
      constructor(opts: BrowserWindowConstructorOptions) {
        super(opts);
        createdWindows.push(this);
      }
    } as unknown as new (opts: BrowserWindowConstructorOptions) => BrowserWindow,
    screen: {
      getAllDisplays: () => [display],
      getPrimaryDisplay: () => display,
      getCursorScreenPoint: () => ({ x: 50, y: 500 }),
      on: (event, listener) => screenEmitter.on(event, listener),
      removeListener: (event, listener) => screenEmitter.removeListener(event, listener),
    },
  };

  const notchWindow = new NotchWindowController({
    getSettings: () => settings,
    onRuntimeChanged: () => {},
    bridgeClient: overlayBridge,
    electron: notchElectron,
    getPreloadPath: () => 'C:\\preload.js',
    getRendererTarget: () => ({ type: 'file', filePath: 'C:\\index-notch.html' }),
    platform: 'win32',
  });
  notchWindow.create();
  createdWindows[0].emit('ready-to-show');

  let activeUnexpectedClose: (() => void) | undefined;
  let captureOpen = false;
  const captureWindow = {
    open: vi.fn((_session: CaptureSessionPayload, onUnexpectedClose?: () => void) => {
      callOrder.push('captureWindow.open');
      captureOpen = true;
      activeUnexpectedClose = onUnexpectedClose;
    }),
    close: vi.fn(() => {
      callOrder.push('captureWindow.close');
      captureOpen = false;
      activeUnexpectedClose = undefined;
    }),
  };

  const origSuspend = notchWindow.suspendForCapture.bind(notchWindow);
  const origResume = notchWindow.resumeFromCapture.bind(notchWindow);
  notchWindow.suspendForCapture = () => {
    callOrder.push('notchWindow.suspendForCapture');
    origSuspend();
  };
  notchWindow.resumeFromCapture = () => {
    callOrder.push('notchWindow.resumeFromCapture');
    origResume();
  };

  const addedImages: unknown[] = [];
  const addedTexts: string[] = [];
  const toasts: Array<{ message: string; tone?: string }> = [];

  const screenshotBridge = {
    setClipboard: vi.fn(async () => ({ ok: true })),
    samplePixel: vi.fn(async () => ({ hex: '#112233', r: 17, g: 34, b: 51 })),
  };

  const getSourcesMock = vi.fn(async () => [
    {
      display_id: String(display.id),
      thumbnail: makeFakeNativeImage(320, 180),
    },
  ]);

  const screenshotElectron: ScreenshotElectronAdapter = {
    clipboard: {
      writeText: vi.fn(),
      writeImage: vi.fn(),
    },
    desktopCapturer: {
      getSources: getSourcesMock,
    },
    nativeImage: {
      createFromDataURL: () => makeFakeNativeImage(320, 180),
    },
    screen: {
      getAllDisplays: () => [display],
    },
  };

  const service = new ScreenshotService({
    settingsStore: { ensureCaptureDir: () => captureDir },
    clipboardStore: {
      getCacheDir: () => cacheDir,
      addImage: (img) => {
        addedImages.push(img);
        return {} as never;
      },
      addText: (text) => {
        addedTexts.push(text);
        return {} as never;
      },
    },
    bridgeClient: screenshotBridge,
    notchWindow,
    captureWindow,
    showToast: (message, tone) => toasts.push({ message, tone }),
    electron: screenshotElectron,
  });

  return {
    service,
    notchWindow,
    win: createdWindows[0],
    overlayBridge,
    screenshotBridge,
    captureWindow,
    getSourcesMock,
    callOrder,
    addedImages,
    addedTexts,
    toasts,
    captureDir,
    isCaptureOpen: () => captureOpen,
    triggerUnexpectedCaptureClose: () => {
      captureOpen = false;
      activeUnexpectedClose?.();
    },
    cleanup: () => {
      notchWindow.dispose();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

describe('ScreenshotService + NotchWindowController post-capture recovery', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('closes CaptureWindow BEFORE resuming Notch on completeSnip, restores expanded overlay, and allows immediate interaction & collapse/re-expand', async () => {
    const h = createCaptureHarness();
    try {
      h.notchWindow.setMode(2);
      h.notchWindow.setExpanded(true, { stickyUntilOutsideClick: true, source: 'click' });
      h.callOrder.length = 0;

      const startPromise = h.service.startCapture('snip');
      vi.advanceTimersByTime(COMPOSITOR_CLEAR_DELAY_MS + 10);
      const started = await startPromise;
      expect(started.ok).toBe(true);
      expect(h.win.isVisible()).toBe(false);
      expect(h.isCaptureOpen()).toBe(true);

      h.callOrder.length = 0;
      const result = await h.service.completeSnip({ x: 100, y: 80, width: 240, height: 160 });
      expect(result.ok).toBe(true);
      expect(result.mode).toBe('snip');
      expect(result.copiedToClipboard).toBe(true);
      expect(h.addedImages).toHaveLength(1);
      expect(h.win.isVisible()).toBe(true);
      expect(h.isCaptureOpen()).toBe(false);

      // CaptureWindow must close strictly BEFORE Notch resumes & reconfigures Win32 RWH/overlay
      const closeIdx = h.callOrder.indexOf('captureWindow.close');
      const resumeIdx = h.callOrder.indexOf('notchWindow.resumeFromCapture');
      const configIdx = h.callOrder.indexOf(
        `bridge.configureOverlayWindow(${EXPANDED_OVERLAY_REGION.width})`
      );
      expect(closeIdx).toBeGreaterThanOrEqual(0);
      expect(resumeIdx).toBeGreaterThan(closeIdx);
      expect(configIdx).toBeGreaterThan(resumeIdx);
      expect(h.callOrder).toContain('bridge.setWatchOutsideRect(true)');

      // Follow-up resync timer verifies overlay after focus settle
      vi.advanceTimersByTime(POST_SHOW_RESYNC_DELAY_MS + 10);
      expect(h.overlayBridge.configureOverlayWindow).toHaveBeenCalledWith({
        hwnd: '9241918',
        region: EXPANDED_OVERLAY_REGION,
      });

      // Immediate post-Snip mode switch, collapse, and re-expand cycles stay 100% synced
      h.notchWindow.setMode(1);
      expect(h.notchWindow.getRuntimeState().activeMode).toBe(1);
      h.notchWindow.setExpanded(false);
      expect(h.notchWindow.getRuntimeState().expanded).toBe(false);
      vi.advanceTimersByTime(COLLAPSE_REGION_DELAY_MS + 20);
      expect(h.overlayBridge.setOverlayHitRect).toHaveBeenCalledWith({
        hwnd: '9241918',
        ...COMPACT_OVERLAY_REGION,
      });
      h.notchWindow.setExpanded(true, { stickyUntilOutsideClick: true, source: 'click' });
      expect(h.notchWindow.getRuntimeState().expanded).toBe(true);
    } finally {
      h.cleanup();
    }
  });

  it('closes CaptureWindow BEFORE resuming Notch on completeEyedropper, copies HEX, and stays interactive', async () => {
    const h = createCaptureHarness();
    try {
      h.notchWindow.setMode(2);
      h.notchWindow.setExpanded(true, { stickyUntilOutsideClick: true, source: 'click' });

      const startPromise = h.service.startCapture('eyedropper');
      vi.advanceTimersByTime(COMPOSITOR_CLEAR_DELAY_MS + 10);
      expect((await startPromise).ok).toBe(true);
      expect(h.win.isVisible()).toBe(false);

      h.callOrder.length = 0;
      const result = await h.service.completeEyedropper({
        x: 200,
        y: 200,
        color: { hex: '#c85a32', r: 200, g: 90, b: 50 },
      });

      expect(result.ok).toBe(true);
      expect(result.mode).toBe('eyedropper');
      expect(result.color?.hex).toBe('#C85A32');
      expect(h.addedTexts).toEqual(['#C85A32']);
      expect(h.win.isVisible()).toBe(true);
      expect(h.isCaptureOpen()).toBe(false);

      const closeIdx = h.callOrder.indexOf('captureWindow.close');
      const resumeIdx = h.callOrder.indexOf('notchWindow.resumeFromCapture');
      expect(closeIdx).toBeGreaterThanOrEqual(0);
      expect(resumeIdx).toBeGreaterThan(closeIdx);
      expect(h.callOrder).toContain(
        `bridge.configureOverlayWindow(${EXPANDED_OVERLAY_REGION.width})`
      );

      // Immediate post-Pick-Color interaction
      h.notchWindow.setMode(3);
      expect(h.notchWindow.getRuntimeState().activeMode).toBe(3);
      h.notchWindow.handleOutsidePointerDown({ event: 'outside-pointer-down', x: 50, y: 600 });
      expect(h.notchWindow.getRuntimeState().expanded).toBe(false);
    } finally {
      h.cleanup();
    }
  });

  it('resumes and reconfigures Notch cleanly after captureFullScreen success and failure', async () => {
    const h = createCaptureHarness();
    try {
      h.notchWindow.setMode(2);
      h.notchWindow.setExpanded(true, { stickyUntilOutsideClick: true, source: 'click' });

      const fullPromise = h.service.captureFullScreen();
      expect(h.win.isVisible()).toBe(false);
      vi.advanceTimersByTime(COMPOSITOR_CLEAR_DELAY_MS + 10);
      const res = await fullPromise;

      expect(res.ok).toBe(true);
      expect(res.mode).toBe('fullscreen');
      expect(h.win.isVisible()).toBe(true);
      expect(h.addedImages).toHaveLength(1);
      expect(h.overlayBridge.configureOverlayWindow).toHaveBeenCalledWith({
        hwnd: '9241918',
        region: EXPANDED_OVERLAY_REGION,
      });

      // Error path must still resume Notch cleanly!
      h.getSourcesMock.mockImplementation(async () => []);
      const failPromise = h.service.captureFullScreen();
      expect(h.win.isVisible()).toBe(false);
      vi.advanceTimersByTime(COMPOSITOR_CLEAR_DELAY_MS + 10);
      const failRes = await failPromise;
      expect(failRes.ok).toBe(false);
      expect(h.win.isVisible()).toBe(true);
    } finally {
      h.cleanup();
    }
  });

  it('resumes Notch cleanly on cancelCapture (Esc/right-click), unexpected CaptureWindow close, and cancels in-flight starts', async () => {
    const h = createCaptureHarness();
    try {
      h.notchWindow.setMode(2);
      h.notchWindow.setExpanded(true, { stickyUntilOutsideClick: true, source: 'click' });

      // 1) Normal Esc cancel after CaptureWindow opens
      const start1 = h.service.startCapture('snip');
      vi.advanceTimersByTime(COMPOSITOR_CLEAR_DELAY_MS + 10);
      expect((await start1).ok).toBe(true);
      await h.service.cancelCapture();
      expect(h.win.isVisible()).toBe(true);
      expect(h.isCaptureOpen()).toBe(false);
      expect(h.service.getCaptureSession()).toBeNull();

      // 2) Unexpected CaptureWindow destruction resumes Notch
      const start2 = h.service.startCapture('eyedropper');
      vi.advanceTimersByTime(COMPOSITOR_CLEAR_DELAY_MS + 10);
      expect((await start2).ok).toBe(true);
      expect(h.win.isVisible()).toBe(false);
      h.triggerUnexpectedCaptureClose();
      expect(h.win.isVisible()).toBe(true);
      expect(h.service.getCaptureSession()).toBeNull();

      // 3) Cancel arriving DURING 140ms compositor clear delay aborts stale startCapture
      h.captureWindow.open.mockClear();
      const start3 = h.service.startCapture('snip');
      await h.service.cancelCapture();
      expect(h.win.isVisible()).toBe(true);
      vi.advanceTimersByTime(COMPOSITOR_CLEAR_DELAY_MS + 50);
      const res3 = await start3;
      expect(res3.ok).toBe(false);
      expect(h.captureWindow.open).not.toHaveBeenCalled();
      expect(h.win.isVisible()).toBe(true);
    } finally {
      h.cleanup();
    }
  });
});
