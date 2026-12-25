import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_INITIAL_CHECK_DELAY_MS,
  DEFAULT_POLL_INTERVAL_MS,
  UpdateService,
  type UpdateNotificationConfig,
  type UpdateNotificationHandle,
} from '../src/main/updateService';
import { MICROSOFT_STORE_URI, MICROSOFT_STORE_WEB_URL } from '../src/shared/defaults';
import type { StoreUpdateCheckResult, UpdateState } from '../src/shared/types';

interface FakeNotificationRecord {
  options: UpdateNotificationConfig;
  shown: boolean;
  clickHandlers: Array<() => void>;
  triggerClick(): void;
}

function createFakeNotificationFactory() {
  const created: FakeNotificationRecord[] = [];
  const factory = vi.fn((options: UpdateNotificationConfig): UpdateNotificationHandle => {
    const record: FakeNotificationRecord = {
      options,
      shown: false,
      clickHandlers: [],
      triggerClick() {
        for (const handler of this.clickHandlers) {
          handler();
        }
      },
    };
    created.push(record);
    return {
      on(event: 'click', listener: () => void) {
        if (event === 'click') {
          record.clickHandlers.push(listener);
        }
      },
      show() {
        record.shown = true;
      },
    };
  });
  return { created, factory };
}

describe('UpdateService', () => {
  const activeServices: UpdateService[] = [];

  function track(service: UpdateService): UpdateService {
    activeServices.push(service);
    return service;
  }

  afterEach(() => {
    while (activeServices.length > 0) {
      activeServices.pop()?.stop();
    }
    vi.useRealTimers();
  });

  it('transitions to available for packaged MSIX updates, fires one notification per session, and opens Store on click', async () => {
    const checkStoreUpdate = vi.fn(async (): Promise<StoreUpdateCheckResult> => ({
      packaged: true,
      updateAvailable: true,
      mandatory: true,
      updateCount: 1,
      packageVersion: '1.0.1.0',
    }));
    const openExternal = vi.fn(async (_url: string) => {});
    const { created, factory } = createFakeNotificationFactory();
    const emitted: UpdateState[] = [];

    const service = track(
      new UpdateService({
        currentVersion: '1.0.1',
        bridgeClient: { checkStoreUpdate },
        openExternal,
        createNotification: factory,
        isNotificationSupported: () => true,
        simulateUpdate: false,
        now: () => new Date('2026-12-26T12:00:00.000Z'),
      })
    );

    service.on('changed', (state) => emitted.push(state));

    const state = await service.checkForUpdates();
    expect(state).toEqual({
      status: 'available',
      currentVersion: '1.0.1',
      packaged: true,
      mandatory: true,
      updateCount: 1,
      lastCheckedAt: '2026-12-26T12:00:00.000Z',
      dismissed: false,
      storeUrl: MICROSOFT_STORE_WEB_URL,
    });
    expect(emitted.map((s) => s.status)).toEqual(['checking', 'available']);

    // Notification fires exactly once with expected copy
    expect(factory).toHaveBeenCalledTimes(1);
    expect(created).toHaveLength(1);
    expect(created[0].shown).toBe(true);
    expect(created[0].options.title).toBe('Nook Notch update available');
    expect(created[0].options.body).toBe(
      'Click to open Microsoft Store and install the latest version.'
    );

    // Clicking notification opens Microsoft Store protocol URI
    created[0].triggerClick();
    await Promise.resolve();
    expect(openExternal).toHaveBeenCalledTimes(1);
    expect(openExternal).toHaveBeenCalledWith(MICROSOFT_STORE_URI);

    // Subsequent check finding the same update must NOT fire a duplicate notification
    await service.checkForUpdates();
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('transitions to up-to-date for packaged MSIX with zero updates and fires no notification', async () => {
    const checkStoreUpdate = vi.fn(async (): Promise<StoreUpdateCheckResult> => ({
      packaged: true,
      updateAvailable: false,
      mandatory: false,
      updateCount: 0,
    }));
    const openExternal = vi.fn(async () => {});
    const { factory } = createFakeNotificationFactory();

    const service = track(
      new UpdateService({
        currentVersion: '1.0.1',
        bridgeClient: { checkStoreUpdate },
        openExternal,
        createNotification: factory,
        simulateUpdate: false,
        now: () => new Date('2026-12-26T12:05:00.000Z'),
      })
    );

    const state = await service.checkForUpdates();
    expect(state.status).toBe('up-to-date');
    expect(state.packaged).toBe(true);
    expect(state.updateCount).toBe(0);
    expect(state.mandatory).toBe(false);
    expect(state.error).toBeUndefined();
    expect(state.lastCheckedAt).toBe('2026-12-26T12:05:00.000Z');
    expect(factory).toHaveBeenCalledTimes(0);
  });

  it('transitions to unpackaged when app is not MSIX-packaged with zero errors and zero notifications', async () => {
    const checkStoreUpdate = vi.fn(async (): Promise<StoreUpdateCheckResult> => ({
      packaged: false,
      updateAvailable: false,
      mandatory: false,
      updateCount: 0,
    }));
    const openExternal = vi.fn(async () => {});
    const { factory } = createFakeNotificationFactory();

    const service = track(
      new UpdateService({
        currentVersion: '1.0.1',
        bridgeClient: { checkStoreUpdate },
        openExternal,
        createNotification: factory,
        simulateUpdate: false,
      })
    );

    const state = await service.checkForUpdates();
    expect(state.status).toBe('unpackaged');
    expect(state.packaged).toBe(false);
    expect(state.updateCount).toBe(0);
    expect(state.error).toBeUndefined();
    expect(factory).toHaveBeenCalledTimes(0);
  });

  it('sets dismissed=true via dismiss(), preserves it on background checks, and resets it on manual checks', async () => {
    const checkStoreUpdate = vi.fn(async (): Promise<StoreUpdateCheckResult> => ({
      packaged: true,
      updateAvailable: true,
      mandatory: false,
      updateCount: 1,
    }));
    const openExternal = vi.fn(async () => {});

    const service = track(
      new UpdateService({
        currentVersion: '1.0.1',
        bridgeClient: { checkStoreUpdate },
        openExternal,
        simulateUpdate: false,
      })
    );

    await service.checkForUpdates();
    expect(service.getState().dismissed).toBe(false);

    const dismissedState = service.dismiss();
    expect(dismissedState.dismissed).toBe(true);
    expect(service.getState().dismissed).toBe(true);

    // Background re-check keeps banner dismissed
    const bgState = await service.checkForUpdates({ manual: false });
    expect(bgState.status).toBe('available');
    expect(bgState.dismissed).toBe(true);

    // Manual re-check clears dismissed so user sees immediate fresh feedback
    const manualState = await service.checkForUpdates({ manual: true });
    expect(manualState.status).toBe('available');
    expect(manualState.dismissed).toBe(false);
  });

  it('falls back to the web Store URL in openStoreUpdate() when ms-windows-store:// protocol throws', async () => {
    const calls: string[] = [];
    const openExternal = vi.fn(async (url: string) => {
      calls.push(url);
      if (url.startsWith('ms-windows-store://')) {
        throw new Error('Protocol handler unavailable');
      }
    });

    const service = track(
      new UpdateService({
        currentVersion: '1.0.1',
        bridgeClient: {
          checkStoreUpdate: async () => ({
            packaged: false,
            updateAvailable: false,
            mandatory: false,
            updateCount: 0,
          }),
        },
        openExternal,
        simulateUpdate: false,
      })
    );

    const res = await service.openStoreUpdate();
    expect(res).toEqual({ ok: true });
    expect(calls).toEqual([MICROSOFT_STORE_URI, MICROSOFT_STORE_WEB_URL]);
  });

  it('handles both bridge result errors and thrown bridge exceptions gracefully as status=error', async () => {
    let mode: 'result-error' | 'throw' = 'result-error';
    const checkStoreUpdate = vi.fn(async (): Promise<StoreUpdateCheckResult> => {
      if (mode === 'result-error') {
        return {
          packaged: true,
          updateAvailable: false,
          mandatory: false,
          updateCount: 0,
          error: 'COM error 0x80070578',
        };
      }
      throw new Error('Bridge disconnected mid-call');
    });
    const { factory } = createFakeNotificationFactory();

    const service = track(
      new UpdateService({
        currentVersion: '1.0.1',
        bridgeClient: { checkStoreUpdate },
        openExternal: async () => {},
        createNotification: factory,
        simulateUpdate: false,
      })
    );

    const first = await service.checkForUpdates();
    expect(first.status).toBe('error');
    expect(first.packaged).toBe(true);
    expect(first.error).toBe('COM error 0x80070578');
    expect(factory).toHaveBeenCalledTimes(0);

    mode = 'throw';
    const second = await service.checkForUpdates({ manual: true });
    expect(second.status).toBe('error');
    expect(second.error).toBe('Bridge disconnected mid-call');
    expect(factory).toHaveBeenCalledTimes(0);
  });

  it('deduplicates concurrent checks cleanly', async () => {
    let resolveBridge: ((value: StoreUpdateCheckResult) => void) | null = null;
    const checkStoreUpdate = vi.fn(
      () =>
        new Promise<StoreUpdateCheckResult>((resolve) => {
          resolveBridge = resolve;
        })
    );

    const service = track(
      new UpdateService({
        currentVersion: '1.0.1',
        bridgeClient: { checkStoreUpdate },
        openExternal: async () => {},
        simulateUpdate: false,
      })
    );

    service.dismiss();
    const p1 = service.checkForUpdates({ manual: false });
    const p2 = service.checkForUpdates({ manual: true });

    expect(checkStoreUpdate).toHaveBeenCalledTimes(1);
    expect(service.getState().status).toBe('checking');
    expect(service.getState().dismissed).toBe(false);

    resolveBridge!({
      packaged: true,
      updateAvailable: true,
      mandatory: false,
      updateCount: 1,
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.status).toBe('available');
    expect(r2.status).toBe('available');
    expect(r2.dismissed).toBe(false);
  });

  it('schedules silent startup check after 15s and recurring checks every 6 hours, and stops cleanly', async () => {
    vi.useFakeTimers();
    const checkStoreUpdate = vi.fn(async (): Promise<StoreUpdateCheckResult> => ({
      packaged: true,
      updateAvailable: false,
      mandatory: false,
      updateCount: 0,
    }));

    const service = track(
      new UpdateService({
        currentVersion: '1.0.1',
        bridgeClient: { checkStoreUpdate },
        openExternal: async () => {},
        simulateUpdate: false,
      })
    );

    service.start();
    expect(checkStoreUpdate).toHaveBeenCalledTimes(0);

    vi.advanceTimersByTime(DEFAULT_INITIAL_CHECK_DELAY_MS - 1);
    expect(checkStoreUpdate).toHaveBeenCalledTimes(0);

    vi.advanceTimersByTime(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(checkStoreUpdate).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(DEFAULT_POLL_INTERVAL_MS);
    await Promise.resolve();
    await Promise.resolve();
    expect(checkStoreUpdate).toHaveBeenCalledTimes(2);

    service.stop();
    vi.advanceTimersByTime(DEFAULT_POLL_INTERVAL_MS * 2);
    await Promise.resolve();
    expect(checkStoreUpdate).toHaveBeenCalledTimes(2);
  });

  it('supports explicit simulateUpdate mode for visual verification without calling bridge', async () => {
    const checkStoreUpdate = vi.fn(async (): Promise<StoreUpdateCheckResult> => ({
      packaged: false,
      updateAvailable: false,
      mandatory: false,
      updateCount: 0,
    }));

    const service = track(
      new UpdateService({
        currentVersion: '1.0.1',
        bridgeClient: { checkStoreUpdate },
        openExternal: async () => {},
        simulateUpdate: true,
        disableNotifications: true,
      })
    );

    const state = await service.checkForUpdates();
    expect(state.status).toBe('available');
    expect(state.packaged).toBe(true);
    expect(state.updateCount).toBe(1);
    expect(checkStoreUpdate).toHaveBeenCalledTimes(0);
  });
});
