import type {
  AudioState,
  BridgeStatus,
  FocusTimerState,
  HotkeyConfig,
  MediaSessionState,
  NookSettings,
  NotchMode,
  NotchRuntimeState,
  PinnedApp,
  TutorialState,
  UpdateState,
} from './types';

export const APP_NAME = 'Nook';
export const CLIPBOARD_MAX_ITEMS = 60;
export const DEFAULT_CAPTURE_SUBDIR = 'Nook Captures';
export const HOTKEY_DEFAULTS_VERSION = 2;
export const MICROSOFT_STORE_PRODUCT_ID = '9NHWCJW7F17T';
export const MICROSOFT_STORE_URI = `ms-windows-store://pdp/?ProductId=${MICROSOFT_STORE_PRODUCT_ID}`;
export const MICROSOFT_STORE_WEB_URL = `https://apps.microsoft.com/detail/${MICROSOFT_STORE_PRODUCT_ID}`;

/**
 * Notch geometry constants (logical CSS pixels).
 */
export const NOTCH_DIMENSIONS = {
  windowWidth: 640,
  windowHeight: 360,
  collapsedWidth: 236,
  collapsedDualWidth: 384,
  collapsedHeight: 34,
  expandedWidth: 584,
  expandedHeight: 288,
} as const;

export const NOTCH_SIDE_DIMENSIONS = {
  windowWidth: 380,
  windowHeight: 580,
  collapsedWidth: 40,
  collapsedHeight: 156,
  collapsedDualWidth: 44,
  collapsedDualHeight: 228,
  expandedWidth: 336,
  expandedHeight: 528,
} as const;

export const TUTORIAL_WINDOW_DIMENSIONS = {
  width: 468,
  height: 278,
} as const;

/**
 * Warm Obsidian & Alabaster design system tokens.
 * Solid matte surfaces only — zero gradients, zero blue/purple/indigo/cyan hues.
 */
export const NOOK_PALETTE = {
  terracotta: '#C85A32',
  sage: '#3E6B55',
  ochre: '#B87D2E',
  rust: '#A94438',
  light: {
    canvas: '#F6F4EF',
    surface: '#FFFFFF',
    surfaceSubtle: '#ECE9E1',
    ink: '#171716',
    inkMuted: '#65625B',
    border: '#DCD7CC',
  },
  dark: {
    canvas: '#10100F',
    surface: '#1A1918',
    surfaceSubtle: '#242220',
    ink: '#F4F1EA',
    inkMuted: '#A19C91',
    border: '#2E2C29',
  },
} as const;

export const NOTCH_MODE_META: Record<
  NotchMode,
  {
    mode: NotchMode;
    title: string;
    shortLabel: string;
    description: string;
    accent: string;
    defaultHotkey: string;
  }
> = {
  1: {
    mode: 1,
    title: 'Clipboard Vault',
    shortLabel: 'Vault',
    description: 'Text snippets, links, images, and copied files with instant restore.',
    accent: NOOK_PALETTE.terracotta,
    defaultHotkey: 'Ctrl+Alt+1',
  },
  2: {
    mode: 2,
    title: 'Workspace & Capture',
    shortLabel: 'Workspace',
    description: 'Open window switcher, pinned apps, region snip, and eyedropper.',
    accent: NOOK_PALETTE.ochre,
    defaultHotkey: 'Ctrl+Alt+2',
  },
  3: {
    mode: 3,
    title: 'Focus & Media Hub',
    shortLabel: 'Focus',
    description: 'Pomodoro timer, Windows media transport, volume, mic mute, and lock.',
    accent: NOOK_PALETTE.sage,
    defaultHotkey: 'Ctrl+Alt+3',
  },
  4: {
    mode: 4,
    title: 'Tasks Checklist',
    shortLabel: 'Tasks',
    description: 'Quick to-do checklist persisted locally across restarts.',
    accent: NOOK_PALETTE.sage,
    defaultHotkey: 'Ctrl+Alt+4',
  },
};

export const DEFAULT_HOTKEYS: HotkeyConfig = {
  toggleChord: 'Ctrl+Alt',
  mode1: 'Ctrl+Alt+1',
  mode2: 'Ctrl+Alt+2',
  mode3: 'Ctrl+Alt+3',
  mode4: 'Ctrl+Alt+4',
  paste1: 'Alt+1',
  paste2: 'Alt+2',
  paste3: 'Alt+3',
  positionLeft: 'Ctrl+Alt+Left',
  positionTop: 'Ctrl+Alt+Up',
  positionRight: 'Ctrl+Alt+Right',
  paused: false,
};

export const DEFAULT_PINNED_APPS: PinnedApp[] = [
  {
    id: 'win-explorer',
    name: 'File Explorer',
    target: 'explorer.exe',
  },
  {
    id: 'win-notepad',
    name: 'Notepad',
    target: 'notepad.exe',
  },
  {
    id: 'win-terminal',
    name: 'Terminal',
    target: 'wt.exe',
  },
  {
    id: 'win-settings',
    name: 'Settings',
    target: 'ms-settings:',
  },
];

export const DEFAULT_SETTINGS: NookSettings = {
  theme: 'light',
  position: 'top',
  displayId: null,
  launchAtStartup: false,
  captureDir: '',
  quickFolderDir: '',
  autoPasteMode1: true,
  hoverExpandEnabled: true,
  hoverCollapseDelayMs: 320,
  focusMinutes: 25,
  breakMinutes: 5,
  onboardingCompleted: false,
  hotkeyDefaultsVersion: HOTKEY_DEFAULTS_VERSION,
  hotkeys: { ...DEFAULT_HOTKEYS },
  pinnedApps: DEFAULT_PINNED_APPS.map((app) => ({ ...app })),
};

export const DEFAULT_BRIDGE_STATUS: BridgeStatus = {
  connected: false,
  hookActive: false,
  clipboardActive: false,
  smtcSupported: false,
};

export const DEFAULT_MEDIA_STATE: MediaSessionState = {
  available: false,
  title: '',
  artist: '',
  appName: '',
  status: 'stopped',
};

export const DEFAULT_AUDIO_STATE: AudioState = {
  volume: 50,
  speakerMuted: false,
  micMuted: false,
  hasMic: false,
};

export function createDefaultSettings(): NookSettings {
  return {
    ...DEFAULT_SETTINGS,
    hotkeys: { ...DEFAULT_HOTKEYS },
    pinnedApps: DEFAULT_PINNED_APPS.map((app) => ({ ...app })),
  };
}

export function createDefaultFocusState(focusMinutes = DEFAULT_SETTINGS.focusMinutes): FocusTimerState {
  const safeMinutes = Math.max(1, Math.round(focusMinutes));
  const totalSeconds = safeMinutes * 60;
  return {
    phase: 'focus',
    status: 'idle',
    remainingSeconds: totalSeconds,
    totalSeconds,
    completedSessions: 0,
  };
}

export function createDefaultRuntimeState(): NotchRuntimeState {
  return {
    visible: true,
    expanded: false,
    pinnedOpen: false,
    compactWide: false,
    activeMode: 1,
    position: 'top',
    bridgeStatus: { ...DEFAULT_BRIDGE_STATUS },
    toast: null,
    tutorialHighlight: null,
  };
}

export function createDefaultTutorialState(): TutorialState {
  return {
    active: false,
    step: 0,
    totalSteps: 4,
    stepCompleted: false,
    stepFeedback: null,
    highlight: null,
    pointerOffsetX: 0,
  };
}

export const DEFAULT_UPDATE_STATE: UpdateState = {
  status: 'idle',
  currentVersion: '0.0.0',
  packaged: false,
  mandatory: false,
  updateCount: 0,
  lastCheckedAt: null,
  dismissed: false,
  storeUrl: MICROSOFT_STORE_WEB_URL,
};

export function createDefaultUpdateState(currentVersion = '0.0.0'): UpdateState {
  return {
    ...DEFAULT_UPDATE_STATE,
    currentVersion,
  };
}
