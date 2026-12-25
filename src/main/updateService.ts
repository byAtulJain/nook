import { EventEmitter } from 'node:events';
import {
  MICROSOFT_STORE_URI,
  MICROSOFT_STORE_WEB_URL,
  createDefaultUpdateState,
} from '../shared/defaults';
import type { ActionResult } from '../shared/ipc';
import type { StoreUpdateCheckResult, UpdateState } from '../shared/types';

export const DEFAULT_INITIAL_CHECK_DELAY_MS = 15_000;
export const DEFAULT_POLL_INTERVAL_MS = 6 * 60 * 60 * 1000;

export interface UpdateNotificationHandle {
  on(event: 'click', listener: () => void): void;
  show(): void;
}

export interface UpdateNotificationConfig {
  title: string;
  body: string;
  icon?: string;
  silent?: boolean;
}

export interface UpdateBridgeLike {
  checkStoreUpdate(): Promise<StoreUpdateCheckResult>;
}

export interface UpdateServiceOptions {
  currentVersion: string;
  bridgeClient: UpdateBridgeLike;
  openExternal: (url: string) => Promise<void>;
  createNotification?: (options: UpdateNotificationConfig) => UpdateNotificationHandle | null;
  isNotificationSupported?: () => boolean;
  notificationIconPath?: string;
  storeUri?: string;
  storeWebUrl?: string;
  initialDelayMs?: number;
  pollIntervalMs?: number;
  simulateUpdate?: boolean;
  disableNotifications?: boolean;
  now?: () => Date;
}

export interface UpdateServiceEvents {
  changed: [state: UpdateState];
}

function isTruthyEnvFlag(value: string | undefined): boolean {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes';
}

export class UpdateService extends EventEmitter<UpdateServiceEvents> {
  private readonly bridgeClient: UpdateBridgeLike;
  private readonly openExternal: (url: string) => Promise<void>;
  private readonly createNotification?: (
    options: UpdateNotificationConfig
  ) => UpdateNotificationHandle | null;
  private readonly isNotificationSupported: () => boolean;
  private readonly notificationIconPath?: string;
  private readonly storeUri: string;
  private readonly storeWebUrl: string;
  private readonly initialDelayMs: number;
  private readonly pollIntervalMs: number;
  private readonly simulateUpdate: boolean;
  private readonly hasCustomInitialDelay: boolean;
  private readonly disableNotifications: boolean;
  private readonly now: () => Date;

  private state: UpdateState;
  private initialTimer: NodeJS.Timeout | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private inFlightCheck: Promise<UpdateState> | null = null;
  private clearDismissedAfterInFlight = false;
  private notifiedThisSession = false;
  private stopped = false;

  constructor(options: UpdateServiceOptions) {
    super();
    this.bridgeClient = options.bridgeClient;
    this.openExternal = options.openExternal;
    this.createNotification = options.createNotification;
    this.isNotificationSupported = options.isNotificationSupported ?? (() => true);
    this.notificationIconPath = options.notificationIconPath;
    this.storeUri = options.storeUri ?? MICROSOFT_STORE_URI;
    this.storeWebUrl = options.storeWebUrl ?? MICROSOFT_STORE_WEB_URL;
    this.hasCustomInitialDelay = typeof options.initialDelayMs === 'number';
    this.initialDelayMs = options.initialDelayMs ?? DEFAULT_INITIAL_CHECK_DELAY_MS;
    this.pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    this.simulateUpdate =
      typeof options.simulateUpdate === 'boolean'
        ? options.simulateUpdate
        : isTruthyEnvFlag(process.env.NOOK_SIMULATE_UPDATE);
    this.disableNotifications = Boolean(options.disableNotifications);
    this.now = options.now ?? (() => new Date());

    this.state = {
      ...createDefaultUpdateState(options.currentVersion || '0.0.0'),
      storeUrl: this.storeWebUrl,
    };
  }

  getState(): UpdateState {
    return { ...this.state };
  }

  start(): void {
    this.stopped = false;
    this.clearTimers();

    if (this.simulateUpdate && !this.hasCustomInitialDelay) {
      void this.checkForUpdates({ manual: false });
    } else {
      this.initialTimer = setTimeout(() => {
        this.initialTimer = null;
        if (!this.stopped) {
          void this.checkForUpdates({ manual: false });
        }
      }, this.initialDelayMs);
      this.initialTimer.unref?.();
    }

    this.pollTimer = setInterval(() => {
      if (!this.stopped) {
        void this.checkForUpdates({ manual: false });
      }
    }, this.pollIntervalMs);
    this.pollTimer.unref?.();
  }

  stop(): void {
    this.stopped = true;
    this.clearTimers();
  }

  dispose(): void {
    this.stop();
  }

  dismiss(): UpdateState {
    if (!this.state.dismissed) {
      this.setState({
        ...this.state,
        dismissed: true,
      });
    }
    return this.getState();
  }

  async openStoreUpdate(): Promise<ActionResult> {
    try {
      await this.openExternal(this.storeUri);
      return { ok: true };
    } catch {
      try {
        await this.openExternal(this.storeWebUrl);
        return { ok: true };
      } catch (fallbackErr) {
        return {
          ok: false,
          error: fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr),
        };
      }
    }
  }

  async checkForUpdates(options?: { manual?: boolean }): Promise<UpdateState> {
    const manual = Boolean(options?.manual);

    if (this.inFlightCheck) {
      if (manual) {
        this.clearDismissedAfterInFlight = true;
        if (this.state.dismissed) {
          this.setState({
            ...this.state,
            dismissed: false,
          });
        }
      }
      return this.inFlightCheck;
    }

    this.clearDismissedAfterInFlight = manual;

    const checkingState: UpdateState = {
      ...this.state,
      status: 'checking',
      dismissed: manual ? false : this.state.dismissed,
    };
    delete checkingState.error;
    this.setState(checkingState);

    const run = this.executeCheck(manual);
    this.inFlightCheck = run;
    try {
      return await run;
    } finally {
      if (this.inFlightCheck === run) {
        this.inFlightCheck = null;
      }
    }
  }

  private async executeCheck(manual: boolean): Promise<UpdateState> {
    let result: StoreUpdateCheckResult;
    try {
      if (this.simulateUpdate) {
        result = {
          packaged: true,
          updateAvailable: true,
          mandatory: false,
          updateCount: 1,
        };
      } else {
        result = await this.bridgeClient.checkStoreUpdate();
      }
    } catch (err) {
      const checkedAt = this.now().toISOString();
      const errorMessage = err instanceof Error ? err.message : String(err);
      const nextState: UpdateState = {
        ...this.state,
        status: 'error',
        lastCheckedAt: checkedAt,
        dismissed: manual || this.clearDismissedAfterInFlight ? false : this.state.dismissed,
        error: errorMessage,
      };
      if (!this.stopped) {
        this.setState(nextState);
      }
      return this.getState();
    }

    const checkedAt = this.now().toISOString();
    const shouldClearDismissed = manual || this.clearDismissedAfterInFlight;
    const nextDismissed = shouldClearDismissed ? false : this.state.dismissed;

    const errorMessage =
      typeof result.error === 'string' && result.error.trim().length > 0
        ? result.error.trim()
        : undefined;

    let nextState: UpdateState;
    let shouldNotify = false;

    if (errorMessage) {
      nextState = {
        status: 'error',
        currentVersion: this.state.currentVersion,
        packaged: Boolean(result.packaged),
        mandatory: false,
        updateCount: 0,
        lastCheckedAt: checkedAt,
        dismissed: nextDismissed,
        storeUrl: this.storeWebUrl,
        error: errorMessage,
      };
    } else if (!result.packaged) {
      nextState = {
        status: 'unpackaged',
        currentVersion: this.state.currentVersion,
        packaged: false,
        mandatory: false,
        updateCount: 0,
        lastCheckedAt: checkedAt,
        dismissed: nextDismissed,
        storeUrl: this.storeWebUrl,
      };
    } else if (result.updateAvailable || result.updateCount > 0) {
      const count = Math.max(1, Number(result.updateCount) || 0);
      nextState = {
        status: 'available',
        currentVersion: this.state.currentVersion,
        packaged: true,
        mandatory: Boolean(result.mandatory),
        updateCount: count,
        lastCheckedAt: checkedAt,
        dismissed: nextDismissed,
        storeUrl: this.storeWebUrl,
      };
      if (!this.notifiedThisSession) {
        shouldNotify = true;
      }
    } else {
      nextState = {
        status: 'up-to-date',
        currentVersion: this.state.currentVersion,
        packaged: true,
        mandatory: false,
        updateCount: 0,
        lastCheckedAt: checkedAt,
        dismissed: nextDismissed,
        storeUrl: this.storeWebUrl,
      };
    }

    if (!this.stopped) {
      this.setState(nextState);
      if (shouldNotify) {
        this.notifiedThisSession = true;
        this.showUpdateNotification();
      }
    }

    return this.getState();
  }

  private showUpdateNotification(): void {
    if (this.disableNotifications || !this.createNotification) {
      return;
    }

    try {
      if (!this.isNotificationSupported()) {
        return;
      }
      const notification = this.createNotification({
        title: 'Nook Notch update available',
        body: 'Click to open Microsoft Store and install the latest version.',
        ...(this.notificationIconPath ? { icon: this.notificationIconPath } : {}),
        silent: false,
      });
      if (!notification) {
        return;
      }
      notification.on('click', () => {
        void this.openStoreUpdate();
      });
      notification.show();
    } catch (err) {
      console.warn('[UpdateService] Failed to show update notification:', err);
    }
  }

  private setState(next: UpdateState): void {
    this.state = { ...next };
    this.emit('changed', this.getState());
  }

  private clearTimers(): void {
    if (this.initialTimer) {
      clearTimeout(this.initialTimer);
      this.initialTimer = null;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }
}
