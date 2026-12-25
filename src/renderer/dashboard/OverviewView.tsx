import React from 'react';
import { Compass, RefreshCw } from 'lucide-react';
import type {
  AudioState,
  ClipboardEntry,
  FocusTimerState,
  HotkeyConfig,
  MediaSessionState,
  NookSettings,
  NookSettingsPatch,
  NotchMode,
  NotchPosition,
  NotchRuntimeState,
  OpenWindowInfo,
  TodoTask,
} from '@shared/types';
import modeClipboardIcon from '../../../assets/icons/mode-clipboard.png';
import modeWorkspaceIcon from '../../../assets/icons/mode-workspace.png';
import modeFocusIcon from '../../../assets/icons/mode-focus.png';
import modeTasksIcon from '../../../assets/icons/mode-tasks.png';
import { LiveNotchPreview } from './LiveNotchPreview';
import { KeycapCombo } from './ShortcutsModesView';

function formatQuickPasteSummary(hotkeys: HotkeyConfig): {
  combo: string | null;
  fallbackLabel: string;
  tooltip: string;
} {
  const tooltip = `Clip #1: ${hotkeys.paste1} · Clip #2: ${hotkeys.paste2} · Clip #3: ${hotkeys.paste3}`;
  const combos = [hotkeys.paste1, hotkeys.paste2, hotkeys.paste3].map((value) =>
    (value || '')
      .split('+')
      .map((part) => part.trim())
      .filter(Boolean),
  );

  if (combos.every((parts) => parts.length >= 2)) {
    const prefix = combos[0].slice(0, -1).join('+');
    const samePrefix =
      combos[1].slice(0, -1).join('+') === prefix &&
      combos[2].slice(0, -1).join('+') === prefix;

    if (samePrefix) {
      const keys = combos.map((parts) => parts[parts.length - 1]);
      if (keys[0] === '1' && keys[1] === '2' && keys[2] === '3') {
        return { combo: `${prefix}+1–3`, fallbackLabel: '1–3', tooltip };
      }
      if (keys[0] === 'Numpad1' && keys[1] === 'Numpad2' && keys[2] === 'Numpad3') {
        return { combo: `${prefix}+Num 1–3`, fallbackLabel: 'Num 1–3', tooltip };
      }
      if (keys.every((k) => k.length === 1)) {
        return { combo: `${prefix}+${keys.join('/')}`, fallbackLabel: 'Custom', tooltip };
      }
    }
  }

  return { combo: null, fallbackLabel: 'Custom (1–3)', tooltip };
}

interface OverviewViewProps {
  runtime: NotchRuntimeState;
  settings: NookSettings;
  clipboard: ClipboardEntry[];
  openWindows: OpenWindowInfo[];
  focus: FocusTimerState;
  media: MediaSessionState;
  audio: AudioState;
  tasks: TodoTask[];
  hasNativeApi: boolean;
  onSetMode: (mode: NotchMode) => void;
  onSetPosition: (position: NotchPosition) => void;
  onSetExpanded: (expanded: boolean) => void;
  onToggleVisibility: () => void;
  onUpdateSettings: (patch: NookSettingsPatch) => void;
  onRestartBridge: () => void;
  onStartTutorial: () => void;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  runtime,
  settings,
  clipboard,
  openWindows,
  focus,
  media,
  audio,
  tasks,
  hasNativeApi,
  onSetMode,
  onSetPosition,
  onSetExpanded,
  onToggleVisibility,
  onUpdateSettings,
  onRestartBridge,
  onStartTutorial,
}) => {
  const { bridgeStatus } = runtime;

  const resolveBridgeTone = (active: boolean): { dot: string; label: string; stateClass: string } => {
    if (!bridgeStatus.connected) {
      return { dot: 'is-rust', label: 'Offline', stateClass: 'is-off' };
    }
    if (active) {
      return { dot: 'is-sage', label: 'Active', stateClass: 'is-ok' };
    }
    return { dot: 'is-ochre', label: 'Standby', stateClass: 'is-warn' };
  };

  const hookIndicator = resolveBridgeTone(bridgeStatus.hookActive);
  const clipIndicator = resolveBridgeTone(bridgeStatus.clipboardActive);
  const mediaIndicator = resolveBridgeTone(bridgeStatus.smtcSupported);

  const modeShortcuts: Array<{ mode: NotchMode; label: string; icon: string; combo: string }> = [
    { mode: 1, label: 'Clipboard', icon: modeClipboardIcon, combo: settings.hotkeys.mode1 },
    { mode: 2, label: 'Workspace', icon: modeWorkspaceIcon, combo: settings.hotkeys.mode2 },
    { mode: 3, label: 'Focus', icon: modeFocusIcon, combo: settings.hotkeys.mode3 },
    { mode: 4, label: 'Tasks', icon: modeTasksIcon, combo: settings.hotkeys.mode4 },
  ];

  const quickPaste = formatQuickPasteSummary(settings.hotkeys);

  return (
    <div className="nook-stack">
      <header className="nook-page-header nook-page-header-row">
        <div className="nook-page-header-text">
          <h1 className="nook-page-title">Overview</h1>
          <p className="nook-page-subtitle">
            Test the live screen-edge notch, switch modes or dock edges, and check the native Windows bridge.
          </p>
        </div>
        <div className="nook-page-header-actions">
          <button
            type="button"
            className="nook-btn"
            onClick={onStartTutorial}
            title="Replay the interactive hands-on guide pointing at your live Notch"
          >
            <Compass size={14} />
            <span>Hands-On Tour</span>
          </button>
        </div>
      </header>

      <LiveNotchPreview
        runtime={runtime}
        settings={settings}
        clipboard={clipboard}
        openWindows={openWindows}
        focus={focus}
        media={media}
        audio={audio}
        tasks={tasks}
        onSetMode={onSetMode}
        onSetPosition={onSetPosition}
        onSetExpanded={onSetExpanded}
        onToggleVisibility={onToggleVisibility}
      />

      {/* Essential Controls Strip — Calm 3-Column Row */}
      <section className="nook-strip" aria-label="Essential Controls">
        {/* Column 1: Show / Hide */}
        <div className="nook-strip-col">
          <div className="nook-strip-heading">Show / Hide</div>
          <div>
            <KeycapCombo combo={settings.hotkeys.toggleChord} />
          </div>
          <div className="nook-row-desc">
            {settings.hotkeys.paused
              ? 'Global shortcuts are paused.'
              : 'Press anywhere on Windows to toggle the notch.'}
          </div>
          <div className="nook-strip-toggle-row">
            <span>{settings.hotkeys.paused ? 'Hotkeys paused' : 'Hotkeys active'}</span>
            <button
              type="button"
              role="switch"
              aria-checked={!settings.hotkeys.paused}
              aria-label="Enable global hotkeys"
              className={`nook-switch is-sage${!settings.hotkeys.paused ? ' is-checked' : ''}`}
              onClick={() =>
                onUpdateSettings({
                  hotkeys: { paused: !settings.hotkeys.paused },
                })
              }
            >
              <span className="nook-switch-thumb" />
            </button>
          </div>
        </div>

        {/* Column 2: Switch Modes */}
        <div className="nook-strip-col">
          <div className="nook-strip-heading">Switch Modes</div>
          <div className="nook-strip-mode-list">
            {modeShortcuts.map((item) => (
              <button
                key={item.mode}
                type="button"
                className={`nook-strip-mode-row${runtime.activeMode === item.mode ? ' is-active' : ''}`}
                onClick={() => onSetMode(item.mode)}
              >
                <span className="nook-strip-mode-left">
                  <img src={item.icon} alt="" className="nook-mode-icon" />
                  <span className="nook-strip-mode-name">{item.label}</span>
                </span>
                <KeycapCombo combo={item.combo} />
              </button>
            ))}
          </div>

          <div className="nook-strip-quick-paste" title={quickPaste.tooltip}>
            <div className="nook-strip-quick-paste-header">
              <span className="nook-strip-quick-paste-label">Quick Paste</span>
              <span className="nook-strip-quick-paste-sub">Clips 1–3</span>
            </div>
            <div className="nook-strip-quick-paste-keys">
              {quickPaste.combo ? (
                <KeycapCombo combo={quickPaste.combo} />
              ) : (
                <span className="nook-pill">{quickPaste.fallbackLabel}</span>
              )}
            </div>
          </div>
        </div>

        {/* Column 3: System Bridge */}
        <div className="nook-strip-col">
          <div className="nook-strip-heading">System Bridge</div>
          <div className="nook-bridge-list">
            <div className="nook-bridge-row">
              <span className="nook-bridge-label">
                <span className={`nook-status-dot ${hookIndicator.dot}`} />
                <span>Keyboard Hook</span>
              </span>
              <span className={`nook-bridge-state ${hookIndicator.stateClass}`}>
                {hookIndicator.label}
              </span>
            </div>

            <div className="nook-bridge-row">
              <span className="nook-bridge-label">
                <span className={`nook-status-dot ${clipIndicator.dot}`} />
                <span>Clipboard Listener</span>
              </span>
              <span className={`nook-bridge-state ${clipIndicator.stateClass}`}>
                {clipIndicator.label}
              </span>
            </div>

            <div className="nook-bridge-row">
              <span className="nook-bridge-label">
                <span className={`nook-status-dot ${mediaIndicator.dot}`} />
                <span>Windows Media/Audio</span>
              </span>
              <span className={`nook-bridge-state ${mediaIndicator.stateClass}`}>
                {mediaIndicator.label}
              </span>
            </div>
          </div>

          {!bridgeStatus.connected && hasNativeApi && (
            <button type="button" className="nook-link-btn" onClick={onRestartBridge}>
              <RefreshCw size={12} />
              <span>Reconnect bridge</span>
            </button>
          )}
        </div>
      </section>
    </div>
  );
};
