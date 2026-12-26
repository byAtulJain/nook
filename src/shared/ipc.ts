import type {
  AudioState,
  BridgeStatus,
  CaptureRect,
  CaptureResult,
  CaptureSessionPayload,
  CaptureToolMode,
  ClipboardEntry,
  ColorSample,
  DashboardTab,
  DisplayInfo,
  FocusTimerState,
  MediaControlAction,
  MediaSessionState,
  NookSettings,
  NookSettingsPatch,
  NookStateSnapshot,
  NotchExpandOptions,
  NotchMode,
  NotchPosition,
  NotchRuntimeState,
  OpenWindowInfo,
  PinnedApp,
  TodoTask,
  TutorialState,
  TutorialStepId,
  UpdateState,
} from './types';

export const IPC_CHANNELS = {
  // Initial state hydration
  GET_SNAPSHOT: 'nook:get-snapshot',

  // Notch shell & visibility
  NOTCH_SET_MODE: 'nook:notch:set-mode',
  NOTCH_SET_POSITION: 'nook:notch:set-position',
  NOTCH_SET_EXPANDED: 'nook:notch:set-expanded',
  NOTCH_SET_PINNED_OPEN: 'nook:notch:set-pinned-open',
  NOTCH_TOGGLE_VISIBILITY: 'nook:notch:toggle-visibility',
  NOTCH_SET_HOVERING: 'nook:notch:set-hovering',
  NOTCH_SET_IGNORE_MOUSE: 'nook:notch:set-ignore-mouse',
  NOTCH_SET_INPUT_FOCUS: 'nook:notch:set-input-focus',
  NOTCH_OPEN_DASHBOARD: 'nook:notch:open-dashboard',
  NOTCH_DISMISS_TOAST: 'nook:notch:dismiss-toast',

  // Mode 1: Clipboard Vault
  CLIPBOARD_LIST: 'nook:clipboard:list',
  CLIPBOARD_PASTE: 'nook:clipboard:paste',
  CLIPBOARD_TOGGLE_PIN: 'nook:clipboard:toggle-pin',
  CLIPBOARD_DELETE: 'nook:clipboard:delete',
  CLIPBOARD_CLEAR: 'nook:clipboard:clear',
  CLIPBOARD_OPEN_FILE: 'nook:clipboard:open-file',

  // Mode 2: Workspace & Capture
  WORKSPACE_LIST_WINDOWS: 'nook:workspace:list-windows',
  WORKSPACE_FOCUS_WINDOW: 'nook:workspace:focus-window',
  WORKSPACE_LAUNCH_APP: 'nook:workspace:launch-app',
  WORKSPACE_ADD_PINNED_APP: 'nook:workspace:add-pinned-app',
  WORKSPACE_REMOVE_PINNED_APP: 'nook:workspace:remove-pinned-app',
  WORKSPACE_REORDER_PINNED_APPS: 'nook:workspace:reorder-pinned-apps',
  WORKSPACE_OPEN_QUICK_FOLDER: 'nook:workspace:open-quick-folder',

  CAPTURE_START: 'nook:capture:start',
  CAPTURE_FULLSCREEN: 'nook:capture:fullscreen',
  CAPTURE_GET_SESSION: 'nook:capture:get-session',
  CAPTURE_COMPLETE_SNIP: 'nook:capture:complete-snip',
  CAPTURE_COMPLETE_EYEDROPPER: 'nook:capture:complete-eyedropper',
  CAPTURE_SAMPLE_PIXEL: 'nook:capture:sample-pixel',
  CAPTURE_CANCEL: 'nook:capture:cancel',

  // Mode 3: Focus, Media & Audio
  MEDIA_GET: 'nook:media:get',
  MEDIA_CONTROL: 'nook:media:control',
  AUDIO_GET: 'nook:audio:get',
  AUDIO_SET_VOLUME: 'nook:audio:set-volume',
  AUDIO_TOGGLE_SPEAKER_MUTE: 'nook:audio:toggle-speaker-mute',
  AUDIO_TOGGLE_MIC_MUTE: 'nook:audio:toggle-mic-mute',

  FOCUS_GET: 'nook:focus:get',
  FOCUS_START: 'nook:focus:start',
  FOCUS_PAUSE: 'nook:focus:pause',
  FOCUS_RESET: 'nook:focus:reset',
  FOCUS_SKIP: 'nook:focus:skip',
  FOCUS_SET_DURATIONS: 'nook:focus:set-durations',

  // Mode 4: Tasks Checklist
  TASKS_GET: 'nook:tasks:get',
  TASKS_ADD: 'nook:tasks:add',
  TASKS_UPDATE: 'nook:tasks:update',
  TASKS_TOGGLE: 'nook:tasks:toggle',
  TASKS_DELETE: 'nook:tasks:delete',
  TASKS_CLEAR_COMPLETED: 'nook:tasks:clear-completed',

  // Hands-on Tutorial
  TUTORIAL_GET: 'nook:tutorial:get',
  TUTORIAL_START: 'nook:tutorial:start',
  TUTORIAL_NEXT: 'nook:tutorial:next',
  TUTORIAL_PREV: 'nook:tutorial:prev',
  TUTORIAL_GOTO: 'nook:tutorial:goto',
  TUTORIAL_FINISH: 'nook:tutorial:finish',
  TUTORIAL_SKIP: 'nook:tutorial:skip',

  // Microsoft Store Updates
  UPDATE_GET: 'nook:update:get',
  UPDATE_CHECK: 'nook:update:check',
  UPDATE_OPEN_STORE: 'nook:update:open-store',
  UPDATE_DISMISS: 'nook:update:dismiss',
  UPDATE_CHANGED: 'nook:update:changed',

  // Settings & System
  SETTINGS_GET: 'nook:settings:get',
  SETTINGS_UPDATE: 'nook:settings:update',
  SETTINGS_RESET: 'nook:settings:reset',
  SYSTEM_LIST_DISPLAYS: 'nook:system:list-displays',
  SYSTEM_PICK_FOLDER: 'nook:system:pick-folder',
  SYSTEM_PICK_EXECUTABLE: 'nook:system:pick-executable',
  SYSTEM_OPEN_PATH: 'nook:system:open-path',
  SYSTEM_LOCK_SCREEN: 'nook:system:lock-screen',
  SYSTEM_GET_BRIDGE_STATUS: 'nook:system:get-bridge-status',
  SYSTEM_RESTART_BRIDGE: 'nook:system:restart-bridge',
  SYSTEM_QUIT: 'nook:system:quit',

  // Main -> Renderer push events
  EVENT_RUNTIME_CHANGED: 'nook:event:runtime-changed',
  EVENT_SETTINGS_CHANGED: 'nook:event:settings-changed',
  EVENT_CLIPBOARD_CHANGED: 'nook:event:clipboard-changed',
  EVENT_WINDOWS_CHANGED: 'nook:event:windows-changed',
  EVENT_MEDIA_CHANGED: 'nook:event:media-changed',
  EVENT_AUDIO_CHANGED: 'nook:event:audio-changed',
  EVENT_FOCUS_CHANGED: 'nook:event:focus-changed',
  EVENT_TASKS_CHANGED: 'nook:event:tasks-changed',
  EVENT_CAPTURE_SESSION: 'nook:event:capture-session',
  EVENT_DASHBOARD_TAB: 'nook:event:dashboard-tab',
  EVENT_TUTORIAL_CHANGED: 'nook:event:tutorial-changed',
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];

export type Unsubscribe = () => void;

export interface ActionResult {
  ok: boolean;
  error?: string;
}

export interface PickedExecutable {
  path: string;
  name: string;
  iconDataUrl?: string;
}

export interface EyedropperCommitPayload {
  x: number;
  y: number;
  color?: ColorSample;
}

/**
 * Typed preload bridge exposed to all renderer windows via `window.nook`.
 */
export interface NookApi {
  // Hydration
  getSnapshot(): Promise<NookStateSnapshot>;

  // Notch shell
  setMode(mode: NotchMode): Promise<NotchRuntimeState>;
  setPosition(position: NotchPosition): Promise<NotchRuntimeState>;
  setExpanded(expanded: boolean, options?: NotchExpandOptions): Promise<NotchRuntimeState>;
  setPinnedOpen(pinnedOpen: boolean): Promise<NotchRuntimeState>;
  toggleVisibility(): Promise<NotchRuntimeState>;
  setHovering(hovering: boolean): Promise<void>;
  setIgnoreMouseEvents(ignore: boolean): Promise<void>;
  setNotchInputFocus(focused: boolean, options?: { restoreExternal?: boolean }): Promise<void>;
  openDashboard(tab?: DashboardTab): Promise<void>;
  dismissToast(): Promise<void>;

  // Mode 1: Clipboard Vault
  getClipboardHistory(): Promise<ClipboardEntry[]>;
  pasteClipboardEntry(id: string, options?: { autoPaste?: boolean }): Promise<ActionResult>;
  togglePinClipboardEntry(id: string): Promise<ClipboardEntry[]>;
  deleteClipboardEntry(id: string): Promise<ClipboardEntry[]>;
  clearClipboardHistory(options?: { includePinned?: boolean }): Promise<ClipboardEntry[]>;
  openClipboardFile(filePath: string): Promise<ActionResult>;

  // Mode 2: Workspace & Capture
  listOpenWindows(): Promise<OpenWindowInfo[]>;
  focusWindow(hwnd: string): Promise<ActionResult>;
  launchApp(target: string): Promise<ActionResult>;
  addPinnedApp(app: Omit<PinnedApp, 'id'> & { id?: string }): Promise<PinnedApp[]>;
  removePinnedApp(id: string): Promise<PinnedApp[]>;
  reorderPinnedApps(ids: string[]): Promise<PinnedApp[]>;
  openQuickFolder(): Promise<ActionResult>;

  startCapture(mode: CaptureToolMode): Promise<ActionResult>;
  captureFullScreen(): Promise<CaptureResult>;
  getCaptureSession(): Promise<CaptureSessionPayload | null>;
  completeSnip(rect: CaptureRect): Promise<CaptureResult>;
  completeEyedropper(payload: EyedropperCommitPayload): Promise<CaptureResult>;
  samplePixel(x: number, y: number): Promise<ColorSample | null>;
  cancelCapture(): Promise<void>;

  // Mode 3: Focus, Media & Audio
  getMedia(): Promise<MediaSessionState>;
  controlMedia(action: MediaControlAction): Promise<MediaSessionState>;
  getAudio(): Promise<AudioState>;
  setVolume(volume: number): Promise<AudioState>;
  toggleSpeakerMute(): Promise<AudioState>;
  toggleMicMute(): Promise<AudioState>;

  getFocusState(): Promise<FocusTimerState>;
  startFocus(): Promise<FocusTimerState>;
  pauseFocus(): Promise<FocusTimerState>;
  resetFocus(): Promise<FocusTimerState>;
  skipFocusPhase(): Promise<FocusTimerState>;
  setFocusDurations(focusMinutes: number, breakMinutes: number): Promise<FocusTimerState>;

  // Mode 4: Tasks Checklist
  getTasks(): Promise<TodoTask[]>;
  addTask(text: string): Promise<TodoTask | null>;
  updateTask(id: string, text: string): Promise<TodoTask[]>;
  toggleTask(id: string): Promise<TodoTask[]>;
  deleteTask(id: string): Promise<TodoTask[]>;
  clearCompletedTasks(): Promise<TodoTask[]>;

  // Hands-on Tutorial
  getTutorial(): Promise<TutorialState>;
  startTutorial(): Promise<TutorialState>;
  nextTutorialStep(): Promise<TutorialState>;
  prevTutorialStep(): Promise<TutorialState>;
  goToTutorialStep(step: TutorialStepId): Promise<TutorialState>;
  finishTutorial(): Promise<TutorialState>;
  skipTutorial(): Promise<TutorialState>;

  // Microsoft Store Updates
  getUpdateState(): Promise<UpdateState>;
  checkForUpdates(): Promise<UpdateState>;
  openStoreUpdate(): Promise<ActionResult>;
  dismissUpdate(): Promise<UpdateState>;

  // Settings & System
  getSettings(): Promise<NookSettings>;
  updateSettings(patch: NookSettingsPatch): Promise<NookSettings>;
  resetSettings(): Promise<NookSettings>;
  listDisplays(): Promise<DisplayInfo[]>;
  pickFolder(initialPath?: string): Promise<string | null>;
  pickExecutable(): Promise<PickedExecutable | null>;
  openPath(targetPath: string): Promise<ActionResult>;
  lockScreen(): Promise<ActionResult>;
  getBridgeStatus(): Promise<BridgeStatus>;
  restartBridge(): Promise<BridgeStatus>;
  quitApp(): Promise<void>;

  // Event subscriptions (each returns an unsubscribe function)
  onRuntimeChanged(listener: (state: NotchRuntimeState) => void): Unsubscribe;
  onSettingsChanged(listener: (settings: NookSettings) => void): Unsubscribe;
  onClipboardChanged(listener: (entries: ClipboardEntry[]) => void): Unsubscribe;
  onOpenWindowsChanged(listener: (windows: OpenWindowInfo[]) => void): Unsubscribe;
  onMediaChanged(listener: (media: MediaSessionState) => void): Unsubscribe;
  onAudioChanged(listener: (audio: AudioState) => void): Unsubscribe;
  onFocusChanged(listener: (focus: FocusTimerState) => void): Unsubscribe;
  onTasksChanged(listener: (tasks: TodoTask[]) => void): Unsubscribe;
  onCaptureSession(listener: (session: CaptureSessionPayload) => void): Unsubscribe;
  onDashboardTab(listener: (tab: DashboardTab) => void): Unsubscribe;
  onTutorialChanged(listener: (state: TutorialState) => void): Unsubscribe;
  onUpdateChanged(listener: (state: UpdateState) => void): Unsubscribe;
}

declare global {
  interface Window {
    nook: NookApi;
  }
}
