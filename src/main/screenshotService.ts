import type { Display, NativeImage } from 'electron';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ActionResult, EyedropperCommitPayload } from '../shared/ipc';
import type {
  CaptureRect,
  CaptureResult,
  CaptureSessionPayload,
  CaptureToolMode,
  ColorSample,
  ToastTone,
} from '../shared/types';
import type { BridgeClient } from './bridgeClient';
import type { CaptureWindowController } from './captureWindow';
import type { ClipboardStore } from './clipboardStore';
import type { NotchWindowController } from './notchWindow';
import type { SettingsStore } from './settingsStore';

export const COMPOSITOR_CLEAR_DELAY_MS = 140;
const THUMB_MAX_WIDTH = 240;

export interface ScreenshotElectronAdapter {
  clipboard: {
    writeText(text: string): void;
    writeImage(image: NativeImage): void;
  };
  desktopCapturer: {
    getSources(options: Electron.SourcesOptions): Promise<Array<{
      display_id: string;
      thumbnail: NativeImage;
    }>>;
  };
  nativeImage: {
    createFromDataURL(dataUrl: string): NativeImage;
  };
  screen: {
    getAllDisplays(): Display[];
  };
}

function loadDefaultElectron(): ScreenshotElectronAdapter {
  // Lazy require so unit tests can inject a mock adapter without loading Electron runtime.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('electron') as typeof import('electron');
  return {
    clipboard: mod.clipboard,
    desktopCapturer: mod.desktopCapturer,
    nativeImage: mod.nativeImage,
    screen: mod.screen,
  };
}

export interface ScreenshotServiceOptions {
  settingsStore: Pick<SettingsStore, 'ensureCaptureDir'>;
  clipboardStore: Pick<ClipboardStore, 'getCacheDir' | 'addImage' | 'addText'>;
  bridgeClient: Pick<BridgeClient, 'setClipboard' | 'samplePixel'>;
  notchWindow: Pick<
    NotchWindowController,
    'getTargetDisplay' | 'suspendForCapture' | 'resumeFromCapture'
  >;
  captureWindow: Pick<CaptureWindowController, 'open' | 'close'>;
  showToast: (message: string, tone?: ToastTone) => void;
  electron?: ScreenshotElectronAdapter;
}

interface ActiveCaptureSession {
  payload: CaptureSessionPayload;
  nativeImage: NativeImage;
  display: Display;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatCaptureTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `${y}${m}${d}-${hh}${mm}${ss}`;
}

function allocateCaptureFilePath(captureDir: string): string {
  const stamp = formatCaptureTimestamp(new Date());
  let candidate = path.join(captureDir, `nook-${stamp}.png`);
  let suffix = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(captureDir, `nook-${stamp}-${suffix}.png`);
    suffix += 1;
  }
  return candidate;
}

function normalizeHex(hex: string): string | null {
  const trimmed = hex.trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  if (/^[0-9A-Fa-f]{6}$/.test(trimmed)) {
    return `#${trimmed.toUpperCase()}`;
  }
  return null;
}

function rgbToHex(r: number, g: number, b: number): string {
  const hexByte = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${hexByte(r)}${hexByte(g)}${hexByte(b)}`;
}

export class ScreenshotService {
  private readonly settingsStore: ScreenshotServiceOptions['settingsStore'];
  private readonly clipboardStore: ScreenshotServiceOptions['clipboardStore'];
  private readonly bridgeClient: ScreenshotServiceOptions['bridgeClient'];
  private readonly notchWindow: ScreenshotServiceOptions['notchWindow'];
  private readonly captureWindow: ScreenshotServiceOptions['captureWindow'];
  private readonly showToast: (message: string, tone?: ToastTone) => void;
  private readonly electron: ScreenshotElectronAdapter;

  private activeSession: ActiveCaptureSession | null = null;
  private captureGeneration = 0;

  constructor(options: ScreenshotServiceOptions) {
    this.settingsStore = options.settingsStore;
    this.clipboardStore = options.clipboardStore;
    this.bridgeClient = options.bridgeClient;
    this.notchWindow = options.notchWindow;
    this.captureWindow = options.captureWindow;
    this.showToast = options.showToast;
    this.electron = options.electron ?? loadDefaultElectron();
  }

  getCaptureSession(): CaptureSessionPayload | null {
    return this.activeSession ? { ...this.activeSession.payload } : null;
  }

  async captureFullScreen(): Promise<CaptureResult> {
    if (this.activeSession) {
      this.activeSession = null;
      this.captureWindow.close();
    }

    const gen = ++this.captureGeneration;
    const display = this.notchWindow.getTargetDisplay();
    this.notchWindow.suspendForCapture();

    try {
      await sleep(COMPOSITOR_CLEAR_DELAY_MS);
      if (gen !== this.captureGeneration) {
        return { ok: false, mode: 'fullscreen', cancelled: true };
      }
      const captured = await this.captureDisplayImage(display);
      if (gen !== this.captureGeneration) {
        return { ok: false, mode: 'fullscreen', cancelled: true };
      }
      this.notchWindow.resumeFromCapture();

      const saved = await this.saveAndCopyCapturedImage(captured);
      this.showToast('Screenshot saved & copied', 'sage');

      return {
        ok: true,
        mode: 'fullscreen',
        savedPath: saved.savedPath,
        copiedToClipboard: true,
        width: saved.width,
        height: saved.height,
      };
    } catch (err) {
      if (gen === this.captureGeneration) {
        this.notchWindow.resumeFromCapture();
      }
      const message = err instanceof Error ? err.message : String(err);
      this.showToast('Screenshot failed', 'rust');
      return {
        ok: false,
        mode: 'fullscreen',
        error: message,
      };
    }
  }

  async startCapture(mode: CaptureToolMode): Promise<ActionResult> {
    if (this.activeSession) {
      this.activeSession = null;
      this.captureWindow.close();
    }

    const gen = ++this.captureGeneration;
    const display = this.notchWindow.getTargetDisplay();
    this.notchWindow.suspendForCapture();

    try {
      await sleep(COMPOSITOR_CLEAR_DELAY_MS);
      if (gen !== this.captureGeneration) {
        return { ok: false, error: 'Capture cancelled' };
      }
      const image = await this.captureDisplayImage(display);
      if (gen !== this.captureGeneration) {
        return { ok: false, error: 'Capture cancelled' };
      }
      const screenshotDataUrl = image.toDataURL();

      const payload: CaptureSessionPayload = {
        sessionId: crypto.randomUUID(),
        mode,
        displayId: display.id,
        bounds: {
          x: display.bounds.x,
          y: display.bounds.y,
          width: display.bounds.width,
          height: display.bounds.height,
        },
        scaleFactor: display.scaleFactor || 1,
        screenshotDataUrl,
      };

      this.activeSession = {
        payload,
        nativeImage: image,
        display,
      };

      this.captureWindow.open(payload, () => {
        if (this.activeSession && this.activeSession.payload.sessionId === payload.sessionId) {
          this.activeSession = null;
          this.notchWindow.resumeFromCapture();
        }
      });

      return { ok: true };
    } catch (err) {
      if (gen === this.captureGeneration) {
        this.activeSession = null;
        this.captureWindow.close();
        this.notchWindow.resumeFromCapture();
      }
      const message = err instanceof Error ? err.message : String(err);
      this.showToast('Capture failed to start', 'rust');
      return { ok: false, error: message };
    }
  }

  async completeSnip(rect: CaptureRect): Promise<CaptureResult> {
    this.captureGeneration += 1;
    const session = this.activeSession;
    this.activeSession = null;
    this.captureWindow.close();
    this.notchWindow.resumeFromCapture();

    if (!session) {
      return { ok: false, mode: 'snip', error: 'No active capture session' };
    }

    if (!rect || rect.width < 2 || rect.height < 2) {
      return { ok: false, mode: 'snip', cancelled: true };
    }

    try {
      // Crop using nativeImage.createFromDataURL().crop(...) with DPR scaling
      const fullImage = session.nativeImage.isEmpty()
        ? this.electron.nativeImage.createFromDataURL(session.payload.screenshotDataUrl)
        : session.nativeImage;
      const imgSize = fullImage.getSize();
      const boundsW = Math.max(1, session.display.bounds.width);
      const boundsH = Math.max(1, session.display.bounds.height);
      const scaleX = imgSize.width / boundsW;
      const scaleY = imgSize.height / boundsH;

      const rawX = Math.round(rect.x * scaleX);
      const rawY = Math.round(rect.y * scaleY);
      const rawW = Math.round(rect.width * scaleX);
      const rawH = Math.round(rect.height * scaleY);

      const x = Math.max(0, Math.min(imgSize.width - 1, rawX));
      const y = Math.max(0, Math.min(imgSize.height - 1, rawY));
      const width = Math.max(1, Math.min(imgSize.width - x, rawW));
      const height = Math.max(1, Math.min(imgSize.height - y, rawH));

      const cropped = fullImage.crop({ x, y, width, height });
      const saved = await this.saveAndCopyCapturedImage(cropped);
      this.showToast('Screenshot saved & copied', 'sage');

      return {
        ok: true,
        mode: 'snip',
        savedPath: saved.savedPath,
        copiedToClipboard: true,
        width: saved.width,
        height: saved.height,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.showToast('Snip failed', 'rust');
      return { ok: false, mode: 'snip', error: message };
    }
  }

  async completeEyedropper(payload: EyedropperCommitPayload): Promise<CaptureResult> {
    this.captureGeneration += 1;
    const session = this.activeSession;
    this.activeSession = null;
    this.captureWindow.close();
    this.notchWindow.resumeFromCapture();

    try {
      let color: ColorSample | null = null;
      if (payload.color && typeof payload.color.hex === 'string') {
        const cleanHex = normalizeHex(payload.color.hex);
        if (cleanHex) {
          color = {
            hex: cleanHex,
            r: Math.max(0, Math.min(255, Math.round(payload.color.r))),
            g: Math.max(0, Math.min(255, Math.round(payload.color.g))),
            b: Math.max(0, Math.min(255, Math.round(payload.color.b))),
          };
        }
      }

      if (!color && session) {
        color = this.sampleFromSessionImage(session, payload.x, payload.y);
      }

      if (!color) {
        color = await this.bridgeClient.samplePixel(payload.x, payload.y);
      }

      if (!color) {
        return { ok: false, mode: 'eyedropper', error: 'Unable to sample color' };
      }

      const bridgeRes = await this.bridgeClient.setClipboard({
        kind: 'text',
        text: color.hex,
        autoPaste: false,
      });
      if (!bridgeRes.ok) {
        this.electron.clipboard.writeText(color.hex);
      }

      // Add directly so Mode 1 updates immediately even with self-write suppression
      this.clipboardStore.addText(color.hex, 'plain', color.hex.length);
      this.showToast(`Copied ${color.hex}`, 'sage');

      return {
        ok: true,
        mode: 'eyedropper',
        copiedToClipboard: true,
        color,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.showToast('Color pick failed', 'rust');
      return { ok: false, mode: 'eyedropper', error: message };
    }
  }

  async samplePixel(x: number, y: number): Promise<ColorSample | null> {
    if (this.activeSession) {
      const sampled = this.sampleFromSessionImage(this.activeSession, x, y);
      if (sampled) {
        return sampled;
      }
    }
    return this.bridgeClient.samplePixel(x, y);
  }

  async cancelCapture(): Promise<void> {
    this.captureGeneration += 1;
    this.activeSession = null;
    this.captureWindow.close();
    this.notchWindow.resumeFromCapture();
  }

  // -------------------------------------------------------------------------
  // Internal helpers
  // -------------------------------------------------------------------------

  private async captureDisplayImage(display: Display): Promise<NativeImage> {
    const scale = display.scaleFactor || 1;
    const targetWidth = Math.max(1, Math.round(display.bounds.width * scale));
    const targetHeight = Math.max(1, Math.round(display.bounds.height * scale));

    const sources = await this.electron.desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: targetWidth, height: targetHeight },
      fetchWindowIcons: false,
    });

    if (sources.length === 0) {
      throw new Error('No screen capture sources available');
    }

    const displayIdStr = String(display.id);
    let source = sources.find((s) => String(s.display_id) === displayIdStr);

    if (!source) {
      const allDisplays = this.electron.screen.getAllDisplays();
      const displayIndex = allDisplays.findIndex((d) => d.id === display.id);
      if (displayIndex >= 0 && displayIndex < sources.length) {
        source = sources[displayIndex];
      } else {
        source = sources[0];
      }
    }

    if (source.thumbnail.isEmpty()) {
      throw new Error('Captured display frame is empty');
    }

    return source.thumbnail;
  }

  private async saveAndCopyCapturedImage(image: NativeImage): Promise<{
    savedPath: string;
    width: number;
    height: number;
    byteSize: number;
  }> {
    const captureDir = this.settingsStore.ensureCaptureDir();
    const savedPath = allocateCaptureFilePath(captureDir);
    const pngBuffer = image.toPNG();
    fs.writeFileSync(savedPath, pngBuffer);

    const { width, height } = image.getSize();
    const byteSize = pngBuffer.length;

    // Persist dedicated cache + thumbnail copy so clipboardStore can manage cache cleanup safely
    // without ever touching the permanent user screenshot inside captureDir.
    const cacheDir = this.clipboardStore.getCacheDir();
    const token = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const cacheImagePath = path.join(cacheDir, `clip-${token}.png`);
    const cacheThumbPath = path.join(cacheDir, `thumb-${token}.png`);

    fs.writeFileSync(cacheImagePath, pngBuffer);
    const thumbImage =
      width > THUMB_MAX_WIDTH
        ? image.resize({ width: THUMB_MAX_WIDTH, quality: 'good' })
        : image;
    fs.writeFileSync(cacheThumbPath, thumbImage.toPNG());

    // Push to Windows clipboard via bridge (autoPaste: false), falling back to Electron clipboard
    const bridgeRes = await this.bridgeClient.setClipboard({
      kind: 'image',
      imagePath: savedPath,
      autoPaste: false,
    });
    if (!bridgeRes.ok) {
      this.electron.clipboard.writeImage(image);
    }

    // Add directly to clipboardStore so Mode 1 shows it immediately even under self-write suppression
    this.clipboardStore.addImage({
      imagePath: cacheImagePath,
      thumbnailPath: cacheThumbPath,
      width,
      height,
      byteSize,
    });

    return { savedPath, width, height, byteSize };
  }

  private sampleFromSessionImage(
    session: ActiveCaptureSession,
    rawX: number,
    rawY: number
  ): ColorSample | null {
    try {
      const img = session.nativeImage;
      const { width, height } = img.getSize();
      if (width <= 0 || height <= 0) return null;

      // Support both display-local coordinates and absolute virtual screen coordinates
      let localX = rawX;
      let localY = rawY;
      if (
        rawX >= session.display.bounds.x &&
        rawX < session.display.bounds.x + session.display.bounds.width &&
        rawY >= session.display.bounds.y &&
        rawY < session.display.bounds.y + session.display.bounds.height &&
        (session.display.bounds.x !== 0 || session.display.bounds.y !== 0)
      ) {
        localX = rawX - session.display.bounds.x;
        localY = rawY - session.display.bounds.y;
      }

      const scaleX = width / Math.max(1, session.display.bounds.width);
      const scaleY = height / Math.max(1, session.display.bounds.height);
      const px = Math.max(0, Math.min(width - 1, Math.round(localX * scaleX)));
      const py = Math.max(0, Math.min(height - 1, Math.round(localY * scaleY)));

      const bitmap = img.toBitmap();
      const offset = (py * width + px) * 4;
      if (offset < 0 || offset + 3 >= bitmap.length) {
        return null;
      }

      // Electron NativeImage.toBitmap() uses BGRA byte order on Windows
      const b = bitmap[offset];
      const g = bitmap[offset + 1];
      const r = bitmap[offset + 2];
      return {
        hex: rgbToHex(r, g, b),
        r,
        g,
        b,
      };
    } catch {
      return null;
    }
  }
}
