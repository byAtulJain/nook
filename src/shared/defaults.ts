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
} from './types';

export const APP_NAME = 'Nook';
export const CLIPBOARD_MAX_ITEMS = 60;
export const DEFAULT_CAPTURE_SUBDIR = 'Nook Captures';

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

export const TUTORIAL_WINDOW_DIMENSIONS = {
  width: 468,
  height: 224,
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
    defaultHotkey: 'Alt+1',
  },
  2: {
    mode: 2,
    title: 'Workspace & Capture',
    shortLabel: 'Workspace',
    description: 'Open window switcher, pinned apps, region snip, and eyedropper.',
    accent: NOOK_PALETTE.ochre,
    defaultHotkey: 'Alt+2',
  },
  3: {
    mode: 3,
    title: 'Focus & Media Hub',
    shortLabel: 'Focus',
    description: 'Pomodoro timer, Windows media transport, volume, mic mute, and lock.',
    accent: NOOK_PALETTE.sage,
    defaultHotkey: 'Alt+3',
  },
  4: {
    mode: 4,
    title: 'Tasks Checklist',
    shortLabel: 'Tasks',
    description: 'Quick to-do checklist persisted locally across restarts.',
    accent: NOOK_PALETTE.sage,
    defaultHotkey: 'Alt+4',
  },
};

export const DEFAULT_HOTKEYS: HotkeyConfig = {
  toggleChord: 'Ctrl+Alt',
  mode1: 'Alt+1',
  mode2: 'Alt+2',
  mode3: 'Alt+3',
  mode4: 'Alt+4',
  paste1: 'Alt+Shift+1',
  paste2: 'Alt+Shift+2',
  paste3: 'Alt+Shift+3',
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
    bridgeStatus: { ...DEFAULT_BRIDGE_STATUS },
    toast: null,
    tutorialHighlight: null,
  };
}

export function createDefaultTutorialState(): TutorialState {
  return {
    active: false,
    step: 0,
    totalSteps: 6,
    stepCompleted: false,
    stepFeedback: null,
    highlight: null,
    pointerOffsetX: 0,
  };
}
