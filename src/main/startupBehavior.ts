export interface StartupFlags {
  startMinimized: boolean;
  showDashboard: boolean;
  skipTutorial: boolean;
}

export interface LoginItemSettingsInput {
  openAtLogin: boolean;
  isPackaged: boolean;
  execPath: string;
  appPath: string;
}

export interface LoginItemSettingsPayload {
  openAtLogin: boolean;
  path?: string;
  args: string[];
}

export interface DashboardOnLaunchInput {
  showDashboard: boolean;
  startMinimized: boolean;
  isHeadlessTest: boolean;
  shouldAutoStartTutorial: boolean;
}

export function parseStartupFlags(argv: readonly string[]): StartupFlags {
  const hasFlag = (flag: string): boolean => argv.includes(flag);
  return {
    startMinimized: hasFlag('--minimized'),
    showDashboard: hasFlag('--show-dashboard'),
    skipTutorial: hasFlag('--skip-tutorial'),
  };
}

/**
 * Builds Electron `app.setLoginItemSettings` options so Windows startup always
 * launches Nook silently into the Notch without popping open the Dashboard.
 */
export function buildLoginItemSettings(
  input: LoginItemSettingsInput
): LoginItemSettingsPayload {
  if (input.isPackaged) {
    return {
      openAtLogin: input.openAtLogin,
      args: ['--minimized'],
    };
  }
  return {
    openAtLogin: input.openAtLogin,
    path: input.execPath,
    args: [input.appPath, '--minimized'],
  };
}

/**
 * Cold launch (including Windows boot, Startup folder, and MSIX launch) shows
 * ONLY the Notch and System Tray by default. Dashboard opens only when the user
 * clicks the Notch Dashboard icon, uses the System Tray, launches a second
 * interactive instance, or explicitly passes `--show-dashboard`.
 */
export function shouldShowDashboardOnLaunch(input: DashboardOnLaunchInput): boolean {
  return (
    input.showDashboard &&
    !input.startMinimized &&
    !input.isHeadlessTest &&
    !input.shouldAutoStartTutorial
  );
}

/**
 * Launching Nook a second time interactively opens the Dashboard, whereas a
 * duplicate `--minimized` startup trigger keeps the Dashboard hidden.
 */
export function shouldShowDashboardOnSecondInstance(
  commandLine: readonly string[]
): boolean {
  return !commandLine.includes('--minimized');
}
