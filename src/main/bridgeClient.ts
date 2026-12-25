import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import {
  DEFAULT_AUDIO_STATE,
  DEFAULT_BRIDGE_STATUS,
  DEFAULT_MEDIA_STATE,
} from '../shared/defaults';
import {
  isBridgeEvent,
  isBridgeResponse,
  type AudioState,
  type BridgeAudioChangedEvent,
  type BridgeClipboardChangeEvent,
  type BridgeCommand,
  type BridgeErrorEvent,
  type BridgeForegroundChangedEvent,
  type BridgeHotkeyEvent,
  type BridgeMediaChangedEvent,
  type BridgeOutsidePointerDownEvent,
  type BridgeReadyEvent,
  type BridgeResponse,
  type BridgeStatus,
  type ClipboardKind,
  type ColorSample,
  type HotkeyConfig,
  type MediaControlAction,
  type MediaSessionState,
  type OpenWindowInfo,
  type OverlayFlatEdge,
  type OverlayHitRectResult,
  type OverlayInputFocusResult,
  type OverlayRegionRect,
  type OverlayWindowConfigResult,
  type StoreUpdateCheckResult,
  type WatchOutsideRectResult,
} from '../shared/types';

export interface BridgeClientOptions {
  executablePath: string;
  pythonScriptPath?: string;
  cacheDir: string;
  ignorePid?: number;
  maxRestartAttempts?: number;
  baseRestartDelayMs?: number;
  commandTimeoutMs?: number;
}

interface PendingRequest {
  resolve: (response: BridgeResponse<unknown>) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
  cmd: string;
}

interface LaunchSpec {
  id: 'exe' | 'python' | 'py-launcher';
  command: string;
  args: string[];
  env?: NodeJS.ProcessEnv;
}

export interface BridgeClientEvents {
  ready: [event: BridgeReadyEvent];
  hotkey: [event: BridgeHotkeyEvent];
  'clipboard-change': [event: BridgeClipboardChangeEvent];
  'foreground-changed': [event: BridgeForegroundChangedEvent];
  'media-changed': [event: BridgeMediaChangedEvent];
  'audio-changed': [event: BridgeAudioChangedEvent];
  'outside-pointer-down': [event: BridgeOutsidePointerDownEvent];
  error: [event: BridgeErrorEvent];
  status: [status: BridgeStatus];
}

export class BridgeClient extends EventEmitter<BridgeClientEvents> {
  private readonly executablePath: string;
  private readonly pythonScriptPath?: string;
  private readonly cacheDir: string;
  private readonly ignorePid: number;
  private readonly maxRestartAttempts: number;
  private readonly baseRestartDelayMs: number;
  private readonly defaultCommandTimeoutMs: number;

  private child: ChildProcessWithoutNullStreams | null = null;
  private stdoutBuffer = '';
  private requestSeq = 0;
  private readonly pending = new Map<string, PendingRequest>();

  private status: BridgeStatus = { ...DEFAULT_BRIDGE_STATUS };
  private disposed = false;
  private stoppingIntentionally = false;
  private restartAttempts = 0;
  private restartTimer: NodeJS.Timeout | null = null;
  private stableResetTimer: NodeJS.Timeout | null = null;

  private exeBlocked = false;
  private activeLaunchIndex = 0;
  private activeLaunchQueue: LaunchSpec[] = [];
  private receivedReadyForCurrentChild = false;

  constructor(options: BridgeClientOptions) {
    super();
    this.executablePath = options.executablePath;
    this.pythonScriptPath = options.pythonScriptPath;
    this.cacheDir = options.cacheDir;
    this.ignorePid = options.ignorePid ?? process.pid;
    this.maxRestartAttempts = options.maxRestartAttempts ?? 5;
    this.baseRestartDelayMs = options.baseRestartDelayMs ?? 500;
    this.defaultCommandTimeoutMs = options.commandTimeoutMs ?? 5000;
  }

  getStatus(): BridgeStatus {
    return { ...this.status };
  }

  isConnected(): boolean {
    return this.status.connected && this.child !== null && !this.child.killed;
  }

  start(): void {
    this.disposed = false;
    this.stoppingIntentionally = false;
    this.clearTimers();

    if (this.child) {
      return;
    }

    try {
      if (!fs.existsSync(this.cacheDir)) {
        fs.mkdirSync(this.cacheDir, { recursive: true });
      }
    } catch {
      // Bridge will also attempt to create cache dir
    }

    this.activeLaunchQueue = this.buildLaunchQueue();
    this.activeLaunchIndex = 0;

    if (this.activeLaunchQueue.length === 0) {
      const message = `No native bridge backend found (checked ${this.executablePath}${
        this.pythonScriptPath ? ` and ${this.pythonScriptPath}` : ''
      })`;
      console.warn(`[BridgeClient] ${message}`);
      this.updateStatus({ ...DEFAULT_BRIDGE_STATUS });
      this.emitError('bridge-client', message, 'ENOENT');
      return;
    }

    this.spawnLaunchCandidate(0);
  }

  private buildLaunchQueue(): LaunchSpec[] {
    const commonArgs = [
      '--cache-dir',
      this.cacheDir,
      '--ignore-pid',
      String(this.ignorePid),
    ];

    const queue: LaunchSpec[] = [];
    const forcePython = process.env.NOOK_BRIDGE_MODE?.trim().toLowerCase() === 'python';

    if (!forcePython && !this.exeBlocked && fs.existsSync(this.executablePath)) {
      queue.push({
        id: 'exe',
        command: this.executablePath,
        args: commonArgs,
      });
    }

    if (this.pythonScriptPath && fs.existsSync(this.pythonScriptPath)) {
      const pyEnv: NodeJS.ProcessEnv = {
        ...process.env,
        PYTHONUTF8: '1',
        PYTHONUNBUFFERED: '1',
        PYTHONDONTWRITEBYTECODE: '1',
      };
      const customPython = process.env.NOOK_PYTHON_PATH?.trim();
      queue.push({
        id: 'python',
        command: customPython && customPython.length > 0 ? customPython : 'python',
        args: [this.pythonScriptPath, ...commonArgs],
        env: pyEnv,
      });
      queue.push({
        id: 'py-launcher',
        command: 'py',
        args: ['-3', this.pythonScriptPath, ...commonArgs],
        env: pyEnv,
      });
    }

    return queue;
  }

  private spawnLaunchCandidate(index: number): void {
    if (this.disposed || this.stoppingIntentionally) {
      return;
    }

    const spec = this.activeLaunchQueue[index];
    if (!spec) {
      this.updateStatus({ ...DEFAULT_BRIDGE_STATUS });
      this.scheduleRestart();
      return;
    }

    this.activeLaunchIndex = index;
    this.receivedReadyForCurrentChild = false;
    this.stdoutBuffer = '';

    let proc: ChildProcessWithoutNullStreams;
    try {
      proc = spawn(spec.command, spec.args, {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        env: spec.env ?? process.env,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[BridgeClient] Spawn threw for ${spec.id} (${spec.command}): ${message}`);
      this.handleLaunchFailure(spec, message);
      return;
    }

    this.child = proc;
    let handledTermination = false;

    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (chunk: string) => {
      if (this.child === proc) {
        this.handleStdoutChunk(chunk);
      }
    });

    proc.stderr.setEncoding('utf8');
    proc.stderr.on('data', (chunk: string) => {
      const trimmed = chunk.trim();
      if (trimmed.length > 0) {
        console.warn(`[nook-bridge:${spec.id} stderr] ${trimmed}`);
      }
    });

    proc.on('error', (err) => {
      if (handledTermination) return;
      handledTermination = true;
      if (this.child === proc) {
        this.child = null;
      }
      console.warn(`[BridgeClient] Process error for ${spec.id} (${spec.command}): ${err.message}`);
      this.rejectAllPending(new Error(`Bridge process error: ${err.message}`));
      this.updateStatus({ ...DEFAULT_BRIDGE_STATUS });

      if (!this.disposed && !this.stoppingIntentionally) {
        if (!this.receivedReadyForCurrentChild) {
          this.handleLaunchFailure(spec, err.message);
        } else {
          this.emitError('bridge-client', err.message);
          this.scheduleRestart();
        }
      }
    });

    proc.on('exit', (code, signal) => {
      if (handledTermination) return;
      handledTermination = true;
      if (this.child === proc) {
        this.child = null;
      }
      if (this.stableResetTimer) {
        clearTimeout(this.stableResetTimer);
        this.stableResetTimer = null;
      }

      const reason = `Bridge (${spec.id}) exited (code=${code ?? 'null'}, signal=${signal ?? 'null'})`;
      this.rejectAllPending(new Error(reason));
      this.updateStatus({ ...DEFAULT_BRIDGE_STATUS });

      if (!this.disposed && !this.stoppingIntentionally) {
        console.warn(`[BridgeClient] ${reason}`);
        if (!this.receivedReadyForCurrentChild) {
          this.handleLaunchFailure(spec, reason);
        } else {
          this.scheduleRestart();
        }
      }
    });
  }

  private handleLaunchFailure(failedSpec: LaunchSpec, reason: string): void {
    if (failedSpec.id === 'exe') {
      // Remember that unsigned nook-bridge.exe cannot execute on this machine (e.g. Smart App Control)
      this.exeBlocked = true;
    }

    const nextIndex = this.activeLaunchIndex + 1;
    if (nextIndex < this.activeLaunchQueue.length) {
      const nextSpec = this.activeLaunchQueue[nextIndex];
      console.warn(
        `[BridgeClient] Falling back from ${failedSpec.id} to ${nextSpec.id} (${reason})`
      );
      this.spawnLaunchCandidate(nextIndex);
      return;
    }

    this.emitError('bridge-client', reason);
    this.scheduleRestart();
  }

  async restart(): Promise<BridgeStatus> {
    await this.stopChildProcess();
    this.disposed = false;
    this.stoppingIntentionally = false;
    this.restartAttempts = 0;

    return new Promise<BridgeStatus>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        this.off('ready', onReady);
        resolve(this.getStatus());
      };

      const onReady = () => {
        done();
      };

      const timeout = setTimeout(() => {
        done();
      }, 4000);

      this.once('ready', onReady);
      this.start();
    });
  }

  async shutdown(): Promise<void> {
    this.disposed = true;
    await this.stopChildProcess();
  }

  private async stopChildProcess(): Promise<void> {
    this.stoppingIntentionally = true;
    this.clearTimers();

    const proc = this.child;
    if (!proc) {
      this.updateStatus({ ...DEFAULT_BRIDGE_STATUS });
      return;
    }

    try {
      if (!proc.killed && proc.stdin.writable) {
        await Promise.race([
          this.sendCommand({ cmd: 'shutdown' }, 800).catch(() => null),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 850)),
        ]);
      }
    } catch {
      // Proceed to cleanup
    }

    try {
      proc.stdin.end();
    } catch {
      // Ignore stdin close error
    }

    if (this.child === proc && !proc.killed && proc.exitCode === null) {
      await new Promise<void>((resolve) => {
        const killTimer = setTimeout(() => {
          try {
            if (proc.exitCode === null) {
              proc.kill();
            }
          } catch {
            // Ignore kill failure
          }
          resolve();
        }, 400);

        proc.once('exit', () => {
          clearTimeout(killTimer);
          resolve();
        });
      });
    }

    if (this.child === proc) {
      this.child = null;
    }
    this.rejectAllPending(new Error('Bridge shut down'));
    this.updateStatus({ ...DEFAULT_BRIDGE_STATUS });
  }

  sendCommand<T = Record<string, unknown>>(
    command: BridgeCommand,
    timeoutMs = this.defaultCommandTimeoutMs
  ): Promise<BridgeResponse<T>> {
    const proc = this.child;
    if (!proc || proc.killed || !proc.stdin.writable) {
      return Promise.reject(new Error(`Bridge not connected (cmd=${command.cmd})`));
    }

    const id = command.id ?? `req-${++this.requestSeq}`;
    const payload = { ...command, id };
    const line = `${JSON.stringify(payload)}\n`;

    return new Promise<BridgeResponse<T>>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Bridge command timed out after ${timeoutMs}ms (cmd=${command.cmd})`));
      }, timeoutMs);

      this.pending.set(id, {
        resolve: resolve as (response: BridgeResponse<unknown>) => void,
        reject,
        timer,
        cmd: command.cmd,
      });

      try {
        proc.stdin.write(line, 'utf8', (writeErr) => {
          if (writeErr) {
            const pending = this.pending.get(id);
            if (pending) {
              clearTimeout(pending.timer);
              this.pending.delete(id);
              pending.reject(writeErr);
            }
          }
        });
      } catch (err) {
        const pending = this.pending.get(id);
        if (pending) {
          clearTimeout(pending.timer);
          this.pending.delete(id);
          pending.reject(err instanceof Error ? err : new Error(String(err)));
        }
      }
    });
  }

  // -------------------------------------------------------------------------
  // Typed high-level helpers
  // -------------------------------------------------------------------------

  async ping(): Promise<boolean> {
    try {
      const res = await this.sendCommand({ cmd: 'ping' }, 2000);
      return res.ok;
    } catch {
      return false;
    }
  }

  async setHotkeys(config: HotkeyConfig): Promise<boolean> {
    try {
      const res = await this.sendCommand({
        cmd: 'set-hotkeys',
        toggleChord: config.toggleChord,
        mode1: config.mode1,
        mode2: config.mode2,
        mode3: config.mode3,
        mode4: config.mode4,
        paste1: config.paste1,
        paste2: config.paste2,
        paste3: config.paste3,
        positionLeft: config.positionLeft,
        positionTop: config.positionTop,
        positionRight: config.positionRight,
        paused: config.paused,
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async listWindows(): Promise<OpenWindowInfo[]> {
    try {
      const res = await this.sendCommand<OpenWindowInfo[]>({ cmd: 'list-windows' }, 4000);
      if (res.ok && Array.isArray(res.data)) {
        return res.data;
      }
      return [];
    } catch {
      return [];
    }
  }

  async focusWindow(hwnd: string): Promise<{ ok: boolean; error?: string }> {
    try {
      const res = await this.sendCommand<{ focused?: boolean }>({
        cmd: 'focus-window',
        hwnd,
      });
      if (!res.ok) {
        return { ok: false, error: res.error ?? 'Failed to focus window' };
      }
      return { ok: res.data?.focused !== false };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async setClipboard(params: {
    kind: ClipboardKind;
    text?: string;
    imagePath?: string;
    files?: string[];
    autoPaste?: boolean;
    preferCurrentForeground?: boolean;
  }): Promise<{ ok: boolean; error?: string }> {
    try {
      const res = await this.sendCommand({
        cmd: 'set-clipboard',
        kind: params.kind,
        text: params.text,
        imagePath: params.imagePath,
        files: params.files,
        filePaths: params.files,
        autoPaste: Boolean(params.autoPaste),
        ...(typeof params.preferCurrentForeground === 'boolean'
          ? { preferCurrentForeground: params.preferCurrentForeground }
          : {}),
      });
      return res.ok ? { ok: true } : { ok: false, error: res.error ?? 'Clipboard write failed' };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async getMedia(): Promise<MediaSessionState> {
    try {
      const res = await this.sendCommand<MediaSessionState>({ cmd: 'get-media' }, 3500);
      if (res.ok && res.data) {
        return this.normalizeMediaState(res.data);
      }
      return { ...DEFAULT_MEDIA_STATE };
    } catch {
      return { ...DEFAULT_MEDIA_STATE };
    }
  }

  async mediaControl(action: MediaControlAction): Promise<boolean> {
    try {
      const res = await this.sendCommand({ cmd: 'media-control', action }, 3500);
      return res.ok;
    } catch {
      return false;
    }
  }

  async getAudio(): Promise<AudioState> {
    try {
      const res = await this.sendCommand<AudioState>({ cmd: 'get-audio' }, 3000);
      if (res.ok && res.data) {
        return this.normalizeAudioState(res.data);
      }
      return { ...DEFAULT_AUDIO_STATE };
    } catch {
      return { ...DEFAULT_AUDIO_STATE };
    }
  }

  async setVolume(volume: number): Promise<AudioState | null> {
    const clamped = Math.max(0, Math.min(100, Math.round(volume)));
    try {
      const res = await this.sendCommand<AudioState>({
        cmd: 'set-volume',
        volume: clamped,
      });
      return res.ok && res.data ? this.normalizeAudioState(res.data) : null;
    } catch {
      return null;
    }
  }

  async toggleSpeakerMute(): Promise<AudioState | null> {
    try {
      const res = await this.sendCommand<AudioState>({ cmd: 'toggle-speaker-mute' });
      return res.ok && res.data ? this.normalizeAudioState(res.data) : null;
    } catch {
      return null;
    }
  }

  async toggleMicMute(): Promise<AudioState | null> {
    try {
      const res = await this.sendCommand<AudioState>({ cmd: 'toggle-mic-mute' });
      return res.ok && res.data ? this.normalizeAudioState(res.data) : null;
    } catch {
      return null;
    }
  }

  async lockScreen(): Promise<{ ok: boolean; error?: string }> {
    try {
      const res = await this.sendCommand<{ locked?: boolean }>({ cmd: 'lock-screen' });
      return res.ok ? { ok: res.data?.locked !== false } : { ok: false, error: res.error };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async samplePixel(x: number, y: number): Promise<ColorSample | null> {
    try {
      const res = await this.sendCommand<ColorSample>({
        cmd: 'sample-pixel',
        x: Math.round(x),
        y: Math.round(y),
      });
      if (res.ok && res.data && typeof res.data.hex === 'string') {
        return {
          hex: res.data.hex.toUpperCase(),
          r: Number(res.data.r) || 0,
          g: Number(res.data.g) || 0,
          b: Number(res.data.b) || 0,
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  async launchApp(target: string, args?: string): Promise<{ ok: boolean; error?: string }> {
    try {
      const res = await this.sendCommand({ cmd: 'launch-app', target, args });
      return res.ok ? { ok: true } : { ok: false, error: res.error ?? 'Launch failed' };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async checkStoreUpdate(): Promise<StoreUpdateCheckResult> {
    if (!this.isConnected()) {
      return {
        packaged: false,
        updateAvailable: false,
        mandatory: false,
        updateCount: 0,
      };
    }

    try {
      const res = await this.sendCommand<StoreUpdateCheckResult>(
        { cmd: 'check-store-update' },
        15000
      );
      if (res.ok && res.data) {
        const updateCount = Math.max(0, Number(res.data.updateCount) || 0);
        const packageVersion =
          typeof res.data.packageVersion === 'string' && res.data.packageVersion.trim().length > 0
            ? res.data.packageVersion.trim()
            : undefined;
        const error =
          typeof res.data.error === 'string' && res.data.error.trim().length > 0
            ? res.data.error.trim()
            : undefined;

        return {
          packaged: Boolean(res.data.packaged),
          updateAvailable: Boolean(res.data.updateAvailable) || updateCount > 0,
          mandatory: Boolean(res.data.mandatory),
          updateCount,
          ...(packageVersion ? { packageVersion } : {}),
          ...(error ? { error } : {}),
        };
      }
      return {
        packaged: false,
        updateAvailable: false,
        mandatory: false,
        updateCount: 0,
        ...(res.error ? { error: res.error } : {}),
      };
    } catch (err) {
      return {
        packaged: false,
        updateAvailable: false,
        mandatory: false,
        updateCount: 0,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async configureOverlayWindow(params: {
    hwnd: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    coordinateSpace?: 'dip' | 'physical';
    flatEdge?: OverlayFlatEdge;
    region?: OverlayRegionRect | null;
    clearRegion?: boolean;
  }): Promise<OverlayWindowConfigResult | null> {
    try {
      const flatEdge = params.flatEdge ?? params.region?.flatEdge;
      const res = await this.sendCommand<OverlayWindowConfigResult>(
        {
          cmd: 'configure-overlay-window',
          ...params,
          ...(flatEdge !== undefined ? { flatEdge } : {}),
        },
        3000
      );
      return res.ok ? (res.data ?? { hwnd: params.hwnd }) : null;
    } catch {
      return null;
    }
  }

  async setOverlayHitRect(params: {
    hwnd?: string;
    x: number;
    y: number;
    width: number;
    height: number;
    radius?: number;
    topFlat?: boolean;
    flatEdge?: OverlayFlatEdge;
  }): Promise<OverlayHitRectResult | null> {
    try {
      const res = await this.sendCommand<OverlayHitRectResult>(
        {
          cmd: 'set-overlay-hit-rect',
          ...params,
        },
        2000
      );
      return res.ok ? (res.data ?? { hwnd: params.hwnd ?? '' }) : null;
    } catch {
      return null;
    }
  }

  async setWatchOutsideRect(params: {
    active: boolean;
    hwnd?: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    coordinateSpace?: 'dip' | 'physical';
    padding?: number;
  }): Promise<WatchOutsideRectResult | null> {
    try {
      const res = await this.sendCommand<WatchOutsideRectResult>(
        {
          cmd: 'set-watch-outside-rect',
          ...params,
        },
        2000
      );
      return res.ok ? (res.data ?? { active: params.active }) : null;
    } catch {
      return null;
    }
  }

  async setOverlayInputFocus(payload: {
    hwnd: string;
    focused: boolean;
    restoreExternal?: boolean;
  }): Promise<OverlayInputFocusResult | null> {
    try {
      const res = await this.sendCommand<OverlayInputFocusResult>(
        {
          cmd: 'set-overlay-input-focus',
          hwnd: payload.hwnd,
          focused: Boolean(payload.focused),
          ...(typeof payload.restoreExternal === 'boolean'
            ? { restoreExternal: payload.restoreExternal }
            : {}),
        },
        2000
      );
      return res.ok
        ? (res.data ?? { hwnd: payload.hwnd, focused: Boolean(payload.focused) })
        : null;
    } catch {
      return null;
    }
  }

  // -------------------------------------------------------------------------
  // NDJSON parsing & lifecycle helpers
  // -------------------------------------------------------------------------

  private handleStdoutChunk(chunk: string): void {
    this.stdoutBuffer += chunk;

    let newlineIdx = this.stdoutBuffer.indexOf('\n');
    while (newlineIdx >= 0) {
      const rawLine = this.stdoutBuffer
        .slice(0, newlineIdx)
        .replace(/\r$/, '')
        .replace(/^\uFEFF/, '');
      this.stdoutBuffer = this.stdoutBuffer.slice(newlineIdx + 1);
      if (rawLine.trim().length > 0) {
        this.processLine(rawLine);
      }
      newlineIdx = this.stdoutBuffer.indexOf('\n');
    }
  }

  private processLine(line: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      console.warn('[BridgeClient] Ignoring malformed NDJSON line:', line.slice(0, 200));
      return;
    }

    if (isBridgeResponse(parsed)) {
      if (parsed.id !== undefined) {
        const key = String(parsed.id);
        const pending = this.pending.get(key);
        if (pending) {
          clearTimeout(pending.timer);
          this.pending.delete(key);
          pending.resolve(parsed);
        }
      }
      return;
    }

    if (isBridgeEvent(parsed)) {
      switch (parsed.event) {
        case 'ready':
          this.handleReadyEvent(parsed);
          break;
        case 'hotkey':
          this.emit('hotkey', parsed);
          break;
        case 'clipboard-change':
          this.emit('clipboard-change', parsed);
          break;
        case 'foreground-changed':
          this.emit('foreground-changed', parsed);
          break;
        case 'media-changed':
          this.emit('media-changed', {
            ...this.normalizeMediaState(parsed),
            event: 'media-changed',
          });
          break;
        case 'audio-changed':
          this.emit('audio-changed', {
            ...this.normalizeAudioState(parsed),
            event: 'audio-changed',
          });
          break;
        case 'outside-pointer-down':
          this.emit('outside-pointer-down', {
            event: 'outside-pointer-down',
            x: Number(parsed.x) || 0,
            y: Number(parsed.y) || 0,
            ...(typeof parsed.physX === 'number' ? { physX: parsed.physX } : {}),
            ...(typeof parsed.physY === 'number' ? { physY: parsed.physY } : {}),
            ...(typeof parsed.button === 'string' ? { button: parsed.button } : {}),
            ...(typeof parsed.isTouch === 'boolean' ? { isTouch: parsed.isTouch } : {}),
          });
          break;
        case 'error':
          this.emit('error', parsed);
          break;
      }
    }
  }

  private handleReadyEvent(evt: BridgeReadyEvent): void {
    this.receivedReadyForCurrentChild = true;
    this.updateStatus({
      connected: true,
      hookActive: Boolean(evt.hookActive),
      clipboardActive: Boolean(evt.clipboardActive),
      smtcSupported: Boolean(evt.smtcSupported),
    });

    if (this.stableResetTimer) {
      clearTimeout(this.stableResetTimer);
    }
    // Reset backoff counter after bridge stays healthy for 5 seconds
    this.stableResetTimer = setTimeout(() => {
      this.restartAttempts = 0;
      this.stableResetTimer = null;
    }, 5000);

    this.emit('ready', evt);
  }

  private scheduleRestart(): void {
    if (this.disposed || this.stoppingIntentionally) {
      return;
    }
    if (this.restartAttempts >= this.maxRestartAttempts) {
      const msg = `Bridge failed after ${this.maxRestartAttempts} restart attempts; running in degraded mode`;
      console.error(`[BridgeClient] ${msg}`);
      this.emitError('bridge-client', msg, 'MAX_RESTARTS');
      return;
    }

    this.restartAttempts += 1;
    const delayMs = this.baseRestartDelayMs * Math.pow(2, this.restartAttempts - 1);
    console.warn(
      `[BridgeClient] Scheduling bridge restart ${this.restartAttempts}/${this.maxRestartAttempts} in ${delayMs}ms`
    );

    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
    }
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (!this.disposed && !this.stoppingIntentionally) {
        this.start();
      }
    }, delayMs);
  }

  private rejectAllPending(err: Error): void {
    for (const [, req] of this.pending) {
      clearTimeout(req.timer);
      req.reject(err);
    }
    this.pending.clear();
  }

  private clearTimers(): void {
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.stableResetTimer) {
      clearTimeout(this.stableResetTimer);
      this.stableResetTimer = null;
    }
  }

  private updateStatus(next: BridgeStatus): void {
    const changed =
      this.status.connected !== next.connected ||
      this.status.hookActive !== next.hookActive ||
      this.status.clipboardActive !== next.clipboardActive ||
      this.status.smtcSupported !== next.smtcSupported;
    this.status = { ...next };
    if (changed) {
      this.emit('status', this.getStatus());
    }
  }

  private emitError(source: string, message: string, code?: string): void {
    if (this.listenerCount('error') > 0) {
      this.emit('error', { event: 'error', source, message, code });
    }
  }

  private normalizeMediaState(raw: Partial<MediaSessionState>): MediaSessionState {
    const status =
      raw.status === 'playing' || raw.status === 'paused' || raw.status === 'stopped'
        ? raw.status
        : 'stopped';
    const normalized: MediaSessionState = {
      available: Boolean(raw.available),
      title: typeof raw.title === 'string' ? raw.title : '',
      artist: typeof raw.artist === 'string' ? raw.artist : '',
      appName: typeof raw.appName === 'string' ? raw.appName : '',
      status,
    };
    if (typeof raw.thumbnailDataUrl === 'string' && raw.thumbnailDataUrl.length > 0) {
      normalized.thumbnailDataUrl = raw.thumbnailDataUrl;
    }
    return normalized;
  }

  private normalizeAudioState(raw: Partial<AudioState>): AudioState {
    const vol =
      typeof raw.volume === 'number' && Number.isFinite(raw.volume)
        ? Math.max(0, Math.min(100, Math.round(raw.volume)))
        : DEFAULT_AUDIO_STATE.volume;
    return {
      volume: vol,
      speakerMuted: Boolean(raw.speakerMuted),
      micMuted: Boolean(raw.micMuted),
      hasMic: Boolean(raw.hasMic),
    };
  }
}
