import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import {
  IPC_CHANNELS,
  type ActionResult,
  type EyedropperCommitPayload,
  type NookApi,
  type PickedExecutable,
  type Unsubscribe,
} from '../shared/ipc';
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
} from '../shared/types';

function subscribe<T>(channel: string, listener: (payload: T) => void): Unsubscribe {
  const wrapped = (_event: IpcRendererEvent, payload: T) => {
    listener(payload);
  };
  ipcRenderer.on(channel, wrapped);
  return () => {
    ipcRenderer.removeListener(channel, wrapped);
  };
}

const api: NookApi = {
  // Hydration
  getSnapshot: (): Promise<NookStateSnapshot> =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_SNAPSHOT),

  // Notch shell
  setMode: (mode: NotchMode): Promise<NotchRuntimeState> =>
    ipcRenderer.invoke(IPC_CHANNELS.NOTCH_SET_MODE, mode),
  setPosition: (position: NotchPosition): Promise<NotchRuntimeState> =>
    ipcRenderer.invoke(IPC_CHANNELS.NOTCH_SET_POSITION, position),
  setExpanded: (
    expanded: boolean,
    options?: NotchExpandOptions
  ): Promise<NotchRuntimeState> =>
    ipcRenderer.invoke(IPC_CHANNELS.NOTCH_SET_EXPANDED, expanded, options),
  setPinnedOpen: (pinnedOpen: boolean): Promise<NotchRuntimeState> =>
    ipcRenderer.invoke(IPC_CHANNELS.NOTCH_SET_PINNED_OPEN, pinnedOpen),
  toggleVisibility: (): Promise<NotchRuntimeState> =>
    ipcRenderer.invoke(IPC_CHANNELS.NOTCH_TOGGLE_VISIBILITY),
  setHovering: (hovering: boolean): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.NOTCH_SET_HOVERING, hovering),
  setIgnoreMouseEvents: (ignore: boolean): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.NOTCH_SET_IGNORE_MOUSE, ignore),
  setNotchInputFocus: (
    focused: boolean,
    options?: { restoreExternal?: boolean }
  ): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.NOTCH_SET_INPUT_FOCUS, focused, options),
  openDashboard: (tab?: DashboardTab): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.NOTCH_OPEN_DASHBOARD, tab),
  dismissToast: (): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.NOTCH_DISMISS_TOAST),

  // Mode 1: Clipboard Vault
  getClipboardHistory: (): Promise<ClipboardEntry[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.CLIPBOARD_LIST),
  pasteClipboardEntry: (
    id: string,
    options?: { autoPaste?: boolean }
  ): Promise<ActionResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.CLIPBOARD_PASTE, id, options),
  togglePinClipboardEntry: (id: string): Promise<ClipboardEntry[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.CLIPBOARD_TOGGLE_PIN, id),
  deleteClipboardEntry: (id: string): Promise<ClipboardEntry[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.CLIPBOARD_DELETE, id),
  clearClipboardHistory: (options?: { includePinned?: boolean }): Promise<ClipboardEntry[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.CLIPBOARD_CLEAR, options),
  openClipboardFile: (filePath: string): Promise<ActionResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.CLIPBOARD_OPEN_FILE, filePath),

  // Mode 2: Workspace & Capture
  listOpenWindows: (): Promise<OpenWindowInfo[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_LIST_WINDOWS),
  focusWindow: (hwnd: string): Promise<ActionResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_FOCUS_WINDOW, hwnd),
  launchApp: (target: string): Promise<ActionResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_LAUNCH_APP, target),
  addPinnedApp: (app: Omit<PinnedApp, 'id'> & { id?: string }): Promise<PinnedApp[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_ADD_PINNED_APP, app),
  removePinnedApp: (id: string): Promise<PinnedApp[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_REMOVE_PINNED_APP, id),
  reorderPinnedApps: (ids: string[]): Promise<PinnedApp[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_REORDER_PINNED_APPS, ids),
  openQuickFolder: (): Promise<ActionResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_OPEN_QUICK_FOLDER),

  startCapture: (mode: CaptureToolMode): Promise<ActionResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.CAPTURE_START, mode),
  captureFullScreen: (): Promise<CaptureResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.CAPTURE_FULLSCREEN),
  getCaptureSession: (): Promise<CaptureSessionPayload | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.CAPTURE_GET_SESSION),
  completeSnip: (rect: CaptureRect): Promise<CaptureResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.CAPTURE_COMPLETE_SNIP, rect),
  completeEyedropper: (payload: EyedropperCommitPayload): Promise<CaptureResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.CAPTURE_COMPLETE_EYEDROPPER, payload),
  samplePixel: (x: number, y: number): Promise<ColorSample | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.CAPTURE_SAMPLE_PIXEL, x, y),
  cancelCapture: (): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.CAPTURE_CANCEL),

  // Mode 3: Focus, Media & Audio
  getMedia: (): Promise<MediaSessionState> =>
    ipcRenderer.invoke(IPC_CHANNELS.MEDIA_GET),
  controlMedia: (action: MediaControlAction): Promise<MediaSessionState> =>
    ipcRenderer.invoke(IPC_CHANNELS.MEDIA_CONTROL, action),
  getAudio: (): Promise<AudioState> =>
    ipcRenderer.invoke(IPC_CHANNELS.AUDIO_GET),
  setVolume: (volume: number): Promise<AudioState> =>
    ipcRenderer.invoke(IPC_CHANNELS.AUDIO_SET_VOLUME, volume),
  toggleSpeakerMute: (): Promise<AudioState> =>
    ipcRenderer.invoke(IPC_CHANNELS.AUDIO_TOGGLE_SPEAKER_MUTE),
  toggleMicMute: (): Promise<AudioState> =>
    ipcRenderer.invoke(IPC_CHANNELS.AUDIO_TOGGLE_MIC_MUTE),

  getFocusState: (): Promise<FocusTimerState> =>
    ipcRenderer.invoke(IPC_CHANNELS.FOCUS_GET),
  startFocus: (): Promise<FocusTimerState> =>
    ipcRenderer.invoke(IPC_CHANNELS.FOCUS_START),
  pauseFocus: (): Promise<FocusTimerState> =>
    ipcRenderer.invoke(IPC_CHANNELS.FOCUS_PAUSE),
  resetFocus: (): Promise<FocusTimerState> =>
    ipcRenderer.invoke(IPC_CHANNELS.FOCUS_RESET),
  skipFocusPhase: (): Promise<FocusTimerState> =>
    ipcRenderer.invoke(IPC_CHANNELS.FOCUS_SKIP),
  setFocusDurations: (focusMinutes: number, breakMinutes: number): Promise<FocusTimerState> =>
    ipcRenderer.invoke(IPC_CHANNELS.FOCUS_SET_DURATIONS, focusMinutes, breakMinutes),

  // Mode 4: Tasks Checklist
  getTasks: (): Promise<TodoTask[]> => ipcRenderer.invoke(IPC_CHANNELS.TASKS_GET),
  addTask: (text: string): Promise<TodoTask | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.TASKS_ADD, text),
  updateTask: (id: string, text: string): Promise<TodoTask[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.TASKS_UPDATE, id, text),
  toggleTask: (id: string): Promise<TodoTask[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.TASKS_TOGGLE, id),
  deleteTask: (id: string): Promise<TodoTask[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.TASKS_DELETE, id),
  clearCompletedTasks: (): Promise<TodoTask[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.TASKS_CLEAR_COMPLETED),

  // Hands-on Tutorial
  getTutorial: (): Promise<TutorialState> => ipcRenderer.invoke(IPC_CHANNELS.TUTORIAL_GET),
  startTutorial: (): Promise<TutorialState> => ipcRenderer.invoke(IPC_CHANNELS.TUTORIAL_START),
  nextTutorialStep: (): Promise<TutorialState> => ipcRenderer.invoke(IPC_CHANNELS.TUTORIAL_NEXT),
  prevTutorialStep: (): Promise<TutorialState> => ipcRenderer.invoke(IPC_CHANNELS.TUTORIAL_PREV),
  goToTutorialStep: (step: TutorialStepId): Promise<TutorialState> =>
    ipcRenderer.invoke(IPC_CHANNELS.TUTORIAL_GOTO, step),
  finishTutorial: (): Promise<TutorialState> => ipcRenderer.invoke(IPC_CHANNELS.TUTORIAL_FINISH),
  skipTutorial: (): Promise<TutorialState> => ipcRenderer.invoke(IPC_CHANNELS.TUTORIAL_SKIP),

  // Microsoft Store Updates
  getUpdateState: (): Promise<UpdateState> => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_GET),
  checkForUpdates: (): Promise<UpdateState> => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_CHECK),
  openStoreUpdate: (): Promise<ActionResult> => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_OPEN_STORE),
  dismissUpdate: (): Promise<UpdateState> => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_DISMISS),

  // Settings & System
  getSettings: (): Promise<NookSettings> =>
    ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET),
  updateSettings: (patch: NookSettingsPatch): Promise<NookSettings> =>
    ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_UPDATE, patch),
  resetSettings: (): Promise<NookSettings> =>
    ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_RESET),
  listDisplays: (): Promise<DisplayInfo[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_LIST_DISPLAYS),
  pickFolder: (initialPath?: string): Promise<string | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_PICK_FOLDER, initialPath),
  pickExecutable: (): Promise<PickedExecutable | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_PICK_EXECUTABLE),
  openPath: (targetPath: string): Promise<ActionResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_OPEN_PATH, targetPath),
  lockScreen: (): Promise<ActionResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_LOCK_SCREEN),
  getBridgeStatus: (): Promise<BridgeStatus> =>
    ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_GET_BRIDGE_STATUS),
  restartBridge: (): Promise<BridgeStatus> =>
    ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_RESTART_BRIDGE),
  quitApp: (): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_QUIT),

  // Event subscriptions
  onRuntimeChanged: (listener: (state: NotchRuntimeState) => void): Unsubscribe =>
    subscribe<NotchRuntimeState>(IPC_CHANNELS.EVENT_RUNTIME_CHANGED, listener),
  onSettingsChanged: (listener: (settings: NookSettings) => void): Unsubscribe =>
    subscribe<NookSettings>(IPC_CHANNELS.EVENT_SETTINGS_CHANGED, listener),
  onClipboardChanged: (listener: (entries: ClipboardEntry[]) => void): Unsubscribe =>
    subscribe<ClipboardEntry[]>(IPC_CHANNELS.EVENT_CLIPBOARD_CHANGED, listener),
  onOpenWindowsChanged: (listener: (windows: OpenWindowInfo[]) => void): Unsubscribe =>
    subscribe<OpenWindowInfo[]>(IPC_CHANNELS.EVENT_WINDOWS_CHANGED, listener),
  onMediaChanged: (listener: (media: MediaSessionState) => void): Unsubscribe =>
    subscribe<MediaSessionState>(IPC_CHANNELS.EVENT_MEDIA_CHANGED, listener),
  onAudioChanged: (listener: (audio: AudioState) => void): Unsubscribe =>
    subscribe<AudioState>(IPC_CHANNELS.EVENT_AUDIO_CHANGED, listener),
  onFocusChanged: (listener: (focus: FocusTimerState) => void): Unsubscribe =>
    subscribe<FocusTimerState>(IPC_CHANNELS.EVENT_FOCUS_CHANGED, listener),
  onTasksChanged: (listener: (tasks: TodoTask[]) => void): Unsubscribe =>
    subscribe<TodoTask[]>(IPC_CHANNELS.EVENT_TASKS_CHANGED, listener),
  onCaptureSession: (listener: (session: CaptureSessionPayload) => void): Unsubscribe =>
    subscribe<CaptureSessionPayload>(IPC_CHANNELS.EVENT_CAPTURE_SESSION, listener),
  onDashboardTab: (listener: (tab: DashboardTab) => void): Unsubscribe =>
    subscribe<DashboardTab>(IPC_CHANNELS.EVENT_DASHBOARD_TAB, listener),
  onTutorialChanged: (listener: (state: TutorialState) => void): Unsubscribe =>
    subscribe<TutorialState>(IPC_CHANNELS.EVENT_TUTORIAL_CHANGED, listener),
  onUpdateChanged: (listener: (state: UpdateState) => void): Unsubscribe =>
    subscribe<UpdateState>(IPC_CHANNELS.UPDATE_CHANGED, listener),
};

contextBridge.exposeInMainWorld('nook', api);
