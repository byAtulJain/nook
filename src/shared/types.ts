/**
 * Nook shared domain contracts and native bridge NDJSON protocol types.
 */

export type NotchMode = 1 | 2 | 3 | 4;

export type NotchPosition = 'top' | 'left' | 'right';

export type OverlayFlatEdge = 'top' | 'left' | 'right' | 'none';

export type NotchExpandSource = 'mouse' | 'touch' | 'click' | 'hotkey' | 'programmatic';

export interface NotchExpandOptions {
  pinnedOpen?: boolean;
  stickyUntilOutsideClick?: boolean;
  source?: NotchExpandSource;
}

export type ThemeMode = 'light' | 'dark';

export type ToastTone = 'sage' | 'terracotta' | 'ochre' | 'rust';

export type DashboardTab =
  | 'overview'
  | 'clipboard'
  | 'workspace'
  | 'focus'
  | 'tasks'
  | 'hotkeys'
  | 'appearance'
  | 'system';

// ---------------------------------------------------------------------------
// Mode 1: Clipboard Vault
// ---------------------------------------------------------------------------

export type ClipboardKind = 'text' | 'image' | 'files';

export type ClipboardTextSubtype = 'plain' | 'url' | 'code';

export type ClipboardFilter = 'all' | 'text' | 'image' | 'files' | 'pinned';

export interface ClipboardFileItem {
  path: string;
  name: string;
  ext: string;
  size: number;
  isDir: boolean;
}

export interface ClipboardEntry {
  id: string;
  kind: ClipboardKind;
  createdAt: number;
  pinned: boolean;
  hash: string;
  // Text payload
  text?: string;
  subtype?: ClipboardTextSubtype;
  charCount?: number;
  // Image payload
  imagePath?: string;
  thumbnailPath?: string;
  thumbnailDataUrl?: string;
  width?: number;
  height?: number;
  byteSize?: number;
  // File list payload
  files?: ClipboardFileItem[];
  totalSize?: number;
}

// ---------------------------------------------------------------------------
// Mode 2: Workspace & Capture
// ---------------------------------------------------------------------------

export interface OpenWindowInfo {
  hwnd: string;
  title: string;
  processName: string;
  exePath: string;
  iconDataUrl?: string;
}

export interface PinnedApp {
  id: string;
  name: string;
  target: string;
  iconDataUrl?: string;
}

export type CaptureToolMode = 'snip' | 'eyedropper';

export interface CaptureRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ColorSample {
  hex: string;
  r: number;
  g: number;
  b: number;
}

export interface DisplayInfo {
  id: number;
  label: string;
  bounds: CaptureRect;
  workArea: CaptureRect;
  scaleFactor: number;
  isPrimary: boolean;
}

export interface CaptureSessionPayload {
  sessionId: string;
  mode: CaptureToolMode;
  displayId: number;
  bounds: CaptureRect;
  scaleFactor: number;
  screenshotDataUrl: string;
}

export interface CaptureResult {
  ok: boolean;
  mode: CaptureToolMode | 'fullscreen';
  savedPath?: string;
  copiedToClipboard?: boolean;
  color?: ColorSample;
  width?: number;
  height?: number;
  cancelled?: boolean;
  error?: string;
}

// ---------------------------------------------------------------------------
// Mode 3: Focus, Media & Audio Hub
// ---------------------------------------------------------------------------

export type MediaPlaybackStatus = 'playing' | 'paused' | 'stopped';

export type MediaControlAction = 'play-pause' | 'next' | 'previous';

export interface MediaSessionState {
  available: boolean;
  title: string;
  artist: string;
  appName: string;
  status: MediaPlaybackStatus;
  thumbnailDataUrl?: string;
}

export interface AudioState {
  volume: number;
  speakerMuted: boolean;
  micMuted: boolean;
  hasMic: boolean;
}

export type FocusPhase = 'focus' | 'break';

export type FocusTimerStatus = 'idle' | 'running' | 'paused';

export interface FocusTimerState {
  phase: FocusPhase;
  status: FocusTimerStatus;
  remainingSeconds: number;
  totalSeconds: number;
  completedSessions: number;
}

// ---------------------------------------------------------------------------
// Mode 4: Tasks Checklist
// ---------------------------------------------------------------------------

export interface TodoTask {
  id: string;
  text: string;
  completed: boolean;
  createdAt: number;
  completedAt?: number;
}

// ---------------------------------------------------------------------------
// Settings & Runtime State
// ---------------------------------------------------------------------------

export interface HotkeyConfig {
  toggleChord: string;
  mode1: string;
  mode2: string;
  mode3: string;
  mode4: string;
  paste1: string;
  paste2: string;
  paste3: string;
  positionLeft: string;
  positionTop: string;
  positionRight: string;
  paused: boolean;
}

export type HotkeyAction =
  | 'toggle-notch'
  | 'mode-1'
  | 'mode-2'
  | 'mode-3'
  | 'mode-4'
  | 'paste-1'
  | 'paste-2'
  | 'paste-3'
  | 'position-left'
  | 'position-top'
  | 'position-right';

export interface NookSettings {
  theme: ThemeMode;
  position: NotchPosition;
  displayId: number | null;
  launchAtStartup: boolean;
  captureDir: string;
  quickFolderDir: string;
  autoPasteMode1: boolean;
  hoverExpandEnabled: boolean;
  hoverCollapseDelayMs: number;
  focusMinutes: number;
  breakMinutes: number;
  onboardingCompleted: boolean;
  hotkeyDefaultsVersion?: number;
  hotkeys: HotkeyConfig;
  pinnedApps: PinnedApp[];
}

export type NookSettingsPatch = Partial<Omit<NookSettings, 'hotkeys'>> & {
  hotkeys?: Partial<HotkeyConfig>;
};

export interface BridgeStatus {
  connected: boolean;
  hookActive: boolean;
  clipboardActive: boolean;
  smtcSupported: boolean;
}

export interface NotchToast {
  id: number;
  message: string;
  tone: ToastTone;
}

export type TutorialStepId = 0 | 1 | 2 | 3;

export type TutorialHighlightTarget =
  | 'compact'
  | 'mode-1'
  | 'mode-2'
  | 'mode-3'
  | 'mode-4'
  | 'controls'
  | null;

export interface TutorialState {
  active: boolean;
  step: TutorialStepId;
  totalSteps: number;
  stepCompleted: boolean;
  stepFeedback: string | null;
  highlight: TutorialHighlightTarget;
  pointerOffsetX: number;
}

// ---------------------------------------------------------------------------
// Microsoft Store Updates
// ---------------------------------------------------------------------------

export type UpdateCheckStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'up-to-date'
  | 'unpackaged'
  | 'error';

export interface StoreUpdateCheckResult {
  packaged: boolean;
  updateAvailable: boolean;
  mandatory: boolean;
  updateCount: number;
  packageVersion?: string;
  error?: string;
}

export interface UpdateState {
  status: UpdateCheckStatus;
  currentVersion: string;
  packaged: boolean;
  mandatory: boolean;
  updateCount: number;
  lastCheckedAt: string | null;
  dismissed: boolean;
  storeUrl: string;
  error?: string;
}

export interface NotchRuntimeState {
  visible: boolean;
  expanded: boolean;
  pinnedOpen: boolean;
  compactWide: boolean;
  activeMode: NotchMode;
  position: NotchPosition;
  bridgeStatus: BridgeStatus;
  toast: NotchToast | null;
  tutorialHighlight: TutorialHighlightTarget;
}

export interface NookStateSnapshot {
  runtime: NotchRuntimeState;
  settings: NookSettings;
  clipboard: ClipboardEntry[];
  openWindows: OpenWindowInfo[];
  media: MediaSessionState;
  audio: AudioState;
  focus: FocusTimerState;
  tasks: TodoTask[];
  displays: DisplayInfo[];
  tutorial: TutorialState;
  update?: UpdateState;
}

// ---------------------------------------------------------------------------
// Native nook-bridge.exe NDJSON Protocol
// ---------------------------------------------------------------------------

export interface OverlayRegionRect {
  x: number;
  y: number;
  width: number;
  height: number;
  radius?: number;
  topFlat?: boolean;
  flatEdge?: OverlayFlatEdge;
}

export interface OverlayWindowConfigResult {
  hwnd: string;
  dpi?: number;
  scale?: number;
  style?: string;
  exStyle?: string;
  regionApplied?: boolean;
  rwhRestored?: boolean;
}

export interface OverlayHitRectResult {
  hwnd: string;
  dpi?: number;
  scale?: number;
  rwhRestored?: boolean;
  physRegion?: {
    x: number;
    y: number;
    width: number;
    height: number;
    radius?: number;
    flatEdge?: OverlayFlatEdge;
  };
}

export interface WatchOutsideRectResult {
  active: boolean;
  hookActive?: boolean;
  physRect?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

export interface OverlayInputFocusResult {
  hwnd: string;
  focused: boolean;
  isForeground?: boolean;
  restoredExternal?: boolean;
  style?: string;
  exStyle?: string;
  rwhRestored?: boolean;
}

export type BridgeCommandName =
  | 'ping'
  | 'set-hotkeys'
  | 'list-windows'
  | 'focus-window'
  | 'set-clipboard'
  | 'get-media'
  | 'media-control'
  | 'get-audio'
  | 'set-volume'
  | 'toggle-speaker-mute'
  | 'toggle-mic-mute'
  | 'lock-screen'
  | 'sample-pixel'
  | 'launch-app'
  | 'configure-overlay-window'
  | 'set-overlay-hit-rect'
  | 'set-watch-outside-rect'
  | 'set-overlay-input-focus'
  | 'check-store-update'
  | 'shutdown';

export interface BridgePingCommand {
  id?: string;
  cmd: 'ping';
}

export interface BridgeSetHotkeysCommand {
  id?: string;
  cmd: 'set-hotkeys';
  toggleChord: string;
  mode1: string;
  mode2: string;
  mode3: string;
  mode4?: string;
  paste1?: string;
  paste2?: string;
  paste3?: string;
  positionLeft?: string;
  positionTop?: string;
  positionRight?: string;
  paused: boolean;
}

export interface BridgeListWindowsCommand {
  id?: string;
  cmd: 'list-windows';
}

export interface BridgeFocusWindowCommand {
  id?: string;
  cmd: 'focus-window';
  hwnd: string;
}

export interface BridgeSetClipboardCommand {
  id?: string;
  cmd: 'set-clipboard';
  kind: ClipboardKind;
  text?: string;
  imagePath?: string;
  files?: string[];
  filePaths?: string[];
  autoPaste?: boolean;
  preferCurrentForeground?: boolean;
}

export interface BridgeGetMediaCommand {
  id?: string;
  cmd: 'get-media';
}

export interface BridgeMediaControlCommand {
  id?: string;
  cmd: 'media-control';
  action: MediaControlAction;
}

export interface BridgeGetAudioCommand {
  id?: string;
  cmd: 'get-audio';
}

export interface BridgeSetVolumeCommand {
  id?: string;
  cmd: 'set-volume';
  volume: number;
}

export interface BridgeToggleSpeakerMuteCommand {
  id?: string;
  cmd: 'toggle-speaker-mute';
}

export interface BridgeToggleMicMuteCommand {
  id?: string;
  cmd: 'toggle-mic-mute';
}

export interface BridgeLockScreenCommand {
  id?: string;
  cmd: 'lock-screen';
}

export interface BridgeSamplePixelCommand {
  id?: string;
  cmd: 'sample-pixel';
  x: number;
  y: number;
}

export interface BridgeLaunchAppCommand {
  id?: string;
  cmd: 'launch-app';
  target: string;
  args?: string;
}

export interface BridgeConfigureOverlayWindowCommand {
  id?: string;
  cmd: 'configure-overlay-window';
  hwnd: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  coordinateSpace?: 'dip' | 'physical';
  flatEdge?: OverlayFlatEdge;
  region?: OverlayRegionRect | null;
  clearRegion?: boolean;
}

export interface BridgeSetOverlayHitRectCommand {
  id?: string;
  cmd: 'set-overlay-hit-rect';
  hwnd?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  radius?: number;
  topFlat?: boolean;
  flatEdge?: OverlayFlatEdge;
  region?: OverlayRegionRect | null;
  clearRegion?: boolean;
}

export interface BridgeSetWatchOutsideRectCommand {
  id?: string;
  cmd: 'set-watch-outside-rect';
  active: boolean;
  hwnd?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  coordinateSpace?: 'dip' | 'physical';
  padding?: number;
}

export interface BridgeSetOverlayInputFocusCommand {
  id?: string;
  cmd: 'set-overlay-input-focus';
  hwnd: string;
  focused: boolean;
  restoreExternal?: boolean;
}

export interface BridgeCheckStoreUpdateCommand {
  id?: string;
  cmd: 'check-store-update';
}

export interface BridgeShutdownCommand {
  id?: string;
  cmd: 'shutdown';
}

export type BridgeCommand =
  | BridgePingCommand
  | BridgeSetHotkeysCommand
  | BridgeListWindowsCommand
  | BridgeFocusWindowCommand
  | BridgeSetClipboardCommand
  | BridgeGetMediaCommand
  | BridgeMediaControlCommand
  | BridgeGetAudioCommand
  | BridgeSetVolumeCommand
  | BridgeToggleSpeakerMuteCommand
  | BridgeToggleMicMuteCommand
  | BridgeLockScreenCommand
  | BridgeSamplePixelCommand
  | BridgeLaunchAppCommand
  | BridgeConfigureOverlayWindowCommand
  | BridgeSetOverlayHitRectCommand
  | BridgeSetWatchOutsideRectCommand
  | BridgeSetOverlayInputFocusCommand
  | BridgeCheckStoreUpdateCommand
  | BridgeShutdownCommand;

export interface BridgeResponse<T = Record<string, unknown>> {
  id?: string;
  ok: boolean;
  cmd?: BridgeCommandName;
  data?: T;
  error?: string;
}

export interface BridgeReadyEvent {
  event: 'ready';
  pid: number;
  hookActive: boolean;
  clipboardActive: boolean;
  smtcSupported: boolean;
}

export interface BridgeHotkeyEvent {
  event: 'hotkey';
  action: HotkeyAction;
}

export interface BridgeClipboardTextEvent {
  event: 'clipboard-change';
  kind: 'text';
  text: string;
  subtype: ClipboardTextSubtype;
  charCount: number;
}

export interface BridgeClipboardImageEvent {
  event: 'clipboard-change';
  kind: 'image';
  imagePath: string;
  thumbnailPath: string;
  width: number;
  height: number;
  byteSize: number;
}

export interface BridgeClipboardFilesEvent {
  event: 'clipboard-change';
  kind: 'files';
  files: ClipboardFileItem[];
  totalSize: number;
}

export type BridgeClipboardChangeEvent =
  | BridgeClipboardTextEvent
  | BridgeClipboardImageEvent
  | BridgeClipboardFilesEvent;

export interface BridgeForegroundChangedEvent {
  event: 'foreground-changed';
  hwnd: string;
  title?: string;
  processName?: string;
  exePath?: string;
}

export interface BridgeMediaChangedEvent extends MediaSessionState {
  event: 'media-changed';
}

export interface BridgeAudioChangedEvent extends AudioState {
  event: 'audio-changed';
}

export interface BridgeOutsidePointerDownEvent {
  event: 'outside-pointer-down';
  x: number;
  y: number;
  physX?: number;
  physY?: number;
  button?: 'left' | 'right' | string;
  isTouch?: boolean;
}

export interface BridgeErrorEvent {
  event: 'error';
  message: string;
  source?: string;
  code?: string;
}

export type BridgeEvent =
  | BridgeReadyEvent
  | BridgeHotkeyEvent
  | BridgeClipboardChangeEvent
  | BridgeForegroundChangedEvent
  | BridgeMediaChangedEvent
  | BridgeAudioChangedEvent
  | BridgeOutsidePointerDownEvent
  | BridgeErrorEvent;

export type BridgeMessage = BridgeEvent | BridgeResponse;

export function isBridgeEvent(msg: unknown): msg is BridgeEvent {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    'event' in msg &&
    typeof (msg as { event?: unknown }).event === 'string'
  );
}

export function isBridgeResponse(msg: unknown): msg is BridgeResponse {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    'ok' in msg &&
    typeof (msg as { ok?: unknown }).ok === 'boolean'
  );
}
