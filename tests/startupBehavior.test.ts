import { describe, expect, it } from 'vitest';
import {
  buildLoginItemSettings,
  parseStartupFlags,
  shouldShowDashboardOnLaunch,
  shouldShowDashboardOnSecondInstance,
} from '../src/main/startupBehavior';

describe('startupBehavior', () => {
  it('parses startup CLI flags accurately', () => {
    expect(parseStartupFlags([])).toEqual({
      startMinimized: false,
      showDashboard: false,
      skipTutorial: false,
    });

    expect(parseStartupFlags(['--minimized', '--skip-tutorial'])).toEqual({
      startMinimized: true,
      showDashboard: false,
      skipTutorial: true,
    });

    expect(parseStartupFlags(['--show-dashboard'])).toEqual({
      startMinimized: false,
      showDashboard: true,
      skipTutorial: false,
    });
  });

  it('always includes --minimized in Windows login-item settings for packaged and unpacked builds', () => {
    expect(
      buildLoginItemSettings({
        openAtLogin: true,
        isPackaged: true,
        execPath: 'C:\\Program Files\\Nook\\Nook.exe',
        appPath: 'C:\\Program Files\\Nook\\resources\\app.asar',
      })
    ).toEqual({
      openAtLogin: true,
      args: ['--minimized'],
    });

    expect(
      buildLoginItemSettings({
        openAtLogin: true,
        isPackaged: false,
        execPath: 'C:\\Nook\\node_modules\\electron\\dist\\electron.exe',
        appPath: 'C:\\Nook\\dist\\main\\index.js',
      })
    ).toEqual({
      openAtLogin: true,
      path: 'C:\\Nook\\node_modules\\electron\\dist\\electron.exe',
      args: ['C:\\Nook\\dist\\main\\index.js', '--minimized'],
    });
  });

  it('keeps Dashboard closed on normal startup and Windows boot (Notch-only by default)', () => {
    // Normal launch / Windows boot without flags: Notch only, NO Dashboard
    expect(
      shouldShowDashboardOnLaunch({
        showDashboard: false,
        startMinimized: false,
        isHeadlessTest: false,
        shouldAutoStartTutorial: false,
      })
    ).toBe(false);

    // Silent startup with --minimized: Notch only, NO Dashboard
    expect(
      shouldShowDashboardOnLaunch({
        showDashboard: false,
        startMinimized: true,
        isHeadlessTest: false,
        shouldAutoStartTutorial: false,
      })
    ).toBe(false);

    // Explicit --show-dashboard still opens Dashboard when not suppressed
    expect(
      shouldShowDashboardOnLaunch({
        showDashboard: true,
        startMinimized: false,
        isHeadlessTest: false,
        shouldAutoStartTutorial: false,
      })
    ).toBe(true);

    // --minimized or first-run tutorial always overrides --show-dashboard
    expect(
      shouldShowDashboardOnLaunch({
        showDashboard: true,
        startMinimized: true,
        isHeadlessTest: false,
        shouldAutoStartTutorial: false,
      })
    ).toBe(false);
    expect(
      shouldShowDashboardOnLaunch({
        showDashboard: true,
        startMinimized: false,
        isHeadlessTest: false,
        shouldAutoStartTutorial: true,
      })
    ).toBe(false);
  });

  it('opens Dashboard on interactive second-instance launch, but suppresses it on --minimized startup triggers', () => {
    expect(shouldShowDashboardOnSecondInstance(['C:\\Nook\\Nook.exe'])).toBe(true);
    expect(
      shouldShowDashboardOnSecondInstance(['C:\\Nook\\Nook.exe', '--minimized'])
    ).toBe(false);
  });
});
