import React, { useEffect, useRef, useState } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import { DEFAULT_HOTKEYS } from '@shared/defaults';
import type { HotkeyConfig, NookSettings, NookSettingsPatch } from '@shared/types';
import modeClipboardIcon from '../../../assets/icons/mode-clipboard.png';
import modeWorkspaceIcon from '../../../assets/icons/mode-workspace.png';
import modeFocusIcon from '../../../assets/icons/mode-focus.png';
import modeTasksIcon from '../../../assets/icons/mode-tasks.png';

export type HotkeyField =
  | 'toggleChord'
  | 'mode1'
  | 'mode2'
  | 'mode3'
  | 'mode4'
  | 'paste1'
  | 'paste2'
  | 'paste3'
  | 'positionLeft'
  | 'positionTop'
  | 'positionRight';

const MODIFIER_ORDER = ['Ctrl', 'Alt', 'Shift', 'Win'] as const;
type ModifierToken = (typeof MODIFIER_ORDER)[number];

const KEYCAP_DISPLAY_MAP: Record<string, string> = {
  Left: '←',
  Up: '↑',
  Right: '→',
  Down: '↓',
};

export function splitHotkeyTokens(combo: string): string[] {
  return combo
    .split('+')
    .map((part) => part.trim())
    .filter(Boolean);
}

export const KeycapCombo: React.FC<{ combo: string }> = ({ combo }) => {
  const tokens = splitHotkeyTokens(combo);
  if (tokens.length === 0) {
    return <span className="nook-pill">Unassigned</span>;
  }
  return (
    <span className="nook-kbd-group">
      {tokens.map((token, idx) => {
        const displayToken = KEYCAP_DISPLAY_MAP[token] ?? token;
        return (
          <React.Fragment key={`${token}-${idx}`}>
            {idx > 0 && <span className="nook-kbd-plus">+</span>}
            <kbd className="nook-kbd" title={displayToken !== token ? token : undefined}>
              {displayToken}
            </kbd>
          </React.Fragment>
        );
      })}
    </span>
  );
};

function isModifierKeyEvent(e: KeyboardEvent): boolean {
  return (
    e.key === 'Control' ||
    e.key === 'Alt' ||
    e.key === 'Shift' ||
    e.key === 'Meta' ||
    e.key === 'OS' ||
    e.key === 'AltGraph'
  );
}

function getHeldModifiers(e: KeyboardEvent, phase: 'down' | 'up'): ModifierToken[] {
  const ctrl = phase === 'down' ? e.ctrlKey || e.key === 'Control' : e.ctrlKey && e.key !== 'Control';
  const alt = phase === 'down' ? e.altKey || e.key === 'Alt' : e.altKey && e.key !== 'Alt';
  const shift = phase === 'down' ? e.shiftKey || e.key === 'Shift' : e.shiftKey && e.key !== 'Shift';
  const win =
    phase === 'down'
      ? e.metaKey || e.key === 'Meta' || e.key === 'OS'
      : e.metaKey && e.key !== 'Meta' && e.key !== 'OS';

  const mods: ModifierToken[] = [];
  if (ctrl) mods.push('Ctrl');
  if (alt) mods.push('Alt');
  if (shift) mods.push('Shift');
  if (win) mods.push('Win');
  return mods;
}

function mapCodeToBridgeKey(e: KeyboardEvent): string | null {
  const { code } = e;
  if (/^Key[A-Z]$/.test(code)) {
    return code.slice(3);
  }
  if (/^Digit[0-9]$/.test(code)) {
    return code.slice(5);
  }
  if (/^Numpad[0-9]$/.test(code)) {
    return code;
  }
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) {
    return code;
  }

  const codeMap: Record<string, string> = {
    Space: 'Space',
    Tab: 'Tab',
    Enter: 'Enter',
    Backspace: 'Backspace',
    Delete: 'Delete',
    Insert: 'Insert',
    Home: 'Home',
    End: 'End',
    PageUp: 'PageUp',
    PageDown: 'PageDown',
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    Backquote: '`',
    Minus: '-',
    Equal: '=',
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
  };

  if (code in codeMap) {
    return codeMap[code];
  }

  const keyArrowMap: Record<string, string> = {
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
  };
  if (e.key in keyArrowMap) {
    return keyArrowMap[e.key];
  }

  // Fallback for single ASCII alphanumeric keys
  if (e.key.length === 1 && /^[a-zA-Z0-9]$/.test(e.key)) {
    return e.key.toUpperCase();
  }
  return null;
}

interface ShortcutRowSpec {
  field: HotkeyField;
  group: 'navigation' | 'paste' | 'position';
  title: string;
  description: string;
  defaultCombo: string;
  allowModifierOnly: boolean;
  icon?: string;
  slotBadge?: '1' | '2' | '3';
  dirBadge?: '←' | '↑' | '→';
}

const SHORTCUT_ROWS: ShortcutRowSpec[] = [
  {
    field: 'toggleChord',
    group: 'navigation',
    title: 'Show / Hide Notch',
    description: 'Press bare Ctrl + Alt (or any modifier + key shortcut).',
    defaultCombo: DEFAULT_HOTKEYS.toggleChord,
    allowModifierOnly: true,
  },
  {
    field: 'mode1',
    group: 'navigation',
    title: 'Mode 1 — Clipboard Vault',
    description: 'Jump directly to your recent text, image, and file vault.',
    defaultCombo: DEFAULT_HOTKEYS.mode1,
    allowModifierOnly: false,
    icon: modeClipboardIcon,
  },
  {
    field: 'mode2',
    group: 'navigation',
    title: 'Mode 2 — Workspace & Capture',
    description: 'Switch open windows, launch pinned apps, or capture screen regions.',
    defaultCombo: DEFAULT_HOTKEYS.mode2,
    allowModifierOnly: false,
    icon: modeWorkspaceIcon,
  },
  {
    field: 'mode3',
    group: 'navigation',
    title: 'Mode 3 — Focus & Media Hub',
    description: 'Open Pomodoro timer, Windows media transport, and audio controls.',
    defaultCombo: DEFAULT_HOTKEYS.mode3,
    allowModifierOnly: false,
    icon: modeFocusIcon,
  },
  {
    field: 'mode4',
    group: 'navigation',
    title: 'Mode 4 — Tasks Checklist',
    description: 'Open your quick to-do checklist persisted locally across restarts.',
    defaultCombo: DEFAULT_HOTKEYS.mode4,
    allowModifierOnly: false,
    icon: modeTasksIcon,
  },
  {
    field: 'paste1',
    group: 'paste',
    title: 'Paste Clip #1 (Latest)',
    description: 'Instantly paste your most recent copied item into any app.',
    defaultCombo: DEFAULT_HOTKEYS.paste1,
    allowModifierOnly: false,
    slotBadge: '1',
  },
  {
    field: 'paste2',
    group: 'paste',
    title: 'Paste Clip #2',
    description: 'Instantly paste your 2nd most recent copied item.',
    defaultCombo: DEFAULT_HOTKEYS.paste2,
    allowModifierOnly: false,
    slotBadge: '2',
  },
  {
    field: 'paste3',
    group: 'paste',
    title: 'Paste Clip #3',
    description: 'Instantly paste your 3rd most recent copied item.',
    defaultCombo: DEFAULT_HOTKEYS.paste3,
    allowModifierOnly: false,
    slotBadge: '3',
  },
  {
    field: 'positionLeft',
    group: 'position',
    title: 'Dock Left',
    description: 'Move the notch vertically to the left edge of your display.',
    defaultCombo: DEFAULT_HOTKEYS.positionLeft,
    allowModifierOnly: false,
    dirBadge: '←',
  },
  {
    field: 'positionTop',
    group: 'position',
    title: 'Dock Top',
    description: 'Move the notch horizontally to the top center of your display.',
    defaultCombo: DEFAULT_HOTKEYS.positionTop,
    allowModifierOnly: false,
    dirBadge: '↑',
  },
  {
    field: 'positionRight',
    group: 'position',
    title: 'Dock Right',
    description: 'Move the notch vertically to the right edge of your display.',
    defaultCombo: DEFAULT_HOTKEYS.positionRight,
    allowModifierOnly: false,
    dirBadge: '→',
  },
];

const NAVIGATION_SHORTCUT_ROWS = SHORTCUT_ROWS.filter((row) => row.group === 'navigation');
const PASTE_SHORTCUT_ROWS = SHORTCUT_ROWS.filter((row) => row.group === 'paste');
const POSITION_SHORTCUT_ROWS = SHORTCUT_ROWS.filter((row) => row.group === 'position');

interface ShortcutsModesViewProps {
  settings: NookSettings;
  onUpdateSettings: (patch: NookSettingsPatch) => void;
  onSetFocusDurations: (focusMinutes: number, breakMinutes: number) => void;
}

export const ShortcutsModesView: React.FC<ShortcutsModesViewProps> = ({
  settings,
  onUpdateSettings,
  onSetFocusDurations,
}) => {
  const [recordingField, setRecordingField] = useState<HotkeyField | null>(null);
  const [livePreviewMods, setLivePreviewMods] = useState<ModifierToken[]>([]);
  const [recorderMessage, setRecorderMessage] = useState<{ field: HotkeyField; text: string } | null>(null);

  const preRecordPausedRef = useRef<boolean>(false);
  const peakModifiersRef = useRef<ModifierToken[]>([]);
  const sawNonModifierRef = useRef<boolean>(false);
  const activeRecordingRef = useRef<HotkeyField | null>(null);
  const updateSettingsRef = useRef(onUpdateSettings);
  updateSettingsRef.current = onUpdateSettings;

  const restorePauseIfNeeded = (nextHotkeysPatch?: Partial<HotkeyConfig>) => {
    const restorePaused = preRecordPausedRef.current;
    activeRecordingRef.current = null;
    setRecordingField(null);
    setLivePreviewMods([]);
    peakModifiersRef.current = [];
    sawNonModifierRef.current = false;

    if (nextHotkeysPatch) {
      onUpdateSettings({
        hotkeys: {
          ...nextHotkeysPatch,
          paused: restorePaused,
        },
      });
    } else if (!restorePaused) {
      onUpdateSettings({ hotkeys: { paused: false } });
    }
  };

  const startRecording = (field: HotkeyField) => {
    if (recordingField === field) {
      restorePauseIfNeeded();
      return;
    }

    setRecorderMessage(null);
    peakModifiersRef.current = [];
    sawNonModifierRef.current = false;
    setLivePreviewMods([]);

    if (recordingField === null) {
      preRecordPausedRef.current = settings.hotkeys.paused;
      if (!settings.hotkeys.paused) {
        onUpdateSettings({ hotkeys: { paused: true } });
      }
    }

    activeRecordingRef.current = field;
    setRecordingField(field);
  };

  // Restore pause state if component unmounts while recording
  useEffect(() => {
    return () => {
      if (activeRecordingRef.current !== null && !preRecordPausedRef.current) {
        updateSettingsRef.current({ hotkeys: { paused: false } });
      }
    };
  }, []);

  useEffect(() => {
    if (!recordingField) return;

    const spec = SHORTCUT_ROWS.find((row) => row.field === recordingField)!;

    const findConflict = (combo: string): string | null => {
      const normalized = combo.toLowerCase();
      for (const row of SHORTCUT_ROWS) {
        if (row.field === recordingField) continue;
        if ((settings.hotkeys[row.field] ?? '').toLowerCase() === normalized) {
          return row.title;
        }
      }
      return null;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
        setRecorderMessage(null);
        restorePauseIfNeeded();
        return;
      }

      const held = getHeldModifiers(e, 'down');
      setLivePreviewMods(held);

      if (isModifierKeyEvent(e)) {
        if (!sawNonModifierRef.current && held.length > peakModifiersRef.current.length) {
          peakModifiersRef.current = held;
        }
        return;
      }

      sawNonModifierRef.current = true;
      const keyToken = mapCodeToBridgeKey(e);
      if (!keyToken) {
        setRecorderMessage({
          field: recordingField,
          text: 'That key is not supported. Try letters, numbers, Numpad keys, function keys, or Space.',
        });
        return;
      }

      if (held.length === 0) {
        setRecorderMessage({
          field: recordingField,
          text: 'Include at least one modifier key (Ctrl, Alt, Shift, or Win).',
        });
        return;
      }

      const combo = [...held, keyToken].join('+');
      const conflict = findConflict(combo);
      if (conflict) {
        setRecorderMessage({
          field: recordingField,
          text: `${combo} is already assigned to ${conflict}.`,
        });
        return;
      }

      setRecorderMessage(null);
      restorePauseIfNeeded({ [recordingField]: combo });
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      const held = getHeldModifiers(e, 'up');
      setLivePreviewMods(held);

      if (held.length === 0) {
        if (!sawNonModifierRef.current) {
          const peak = peakModifiersRef.current;
          if (spec.allowModifierOnly && peak.length >= 2) {
            const combo = peak.join('+');
            const conflict = findConflict(combo);
            if (conflict) {
              setRecorderMessage({
                field: recordingField,
                text: `${combo} is already assigned to ${conflict}.`,
              });
            } else {
              setRecorderMessage(null);
              restorePauseIfNeeded({ [recordingField]: combo });
              return;
            }
          } else if (!spec.allowModifierOnly && peak.length > 0) {
            setRecorderMessage({
              field: recordingField,
              text:
                spec.group === 'paste'
                  ? 'Hold a modifier and press a key (for example Alt + 1).'
                  : spec.group === 'position'
                    ? 'Hold a modifier and press a key (for example Ctrl + Alt + ←).'
                    : 'Hold a modifier and press a key (for example Ctrl + Alt + 1).',
            });
          }
        }
        sawNonModifierRef.current = false;
        peakModifiersRef.current = [];
      }
    };

    const handleBlur = () => {
      restorePauseIfNeeded();
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp, true);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp, true);
      window.removeEventListener('blur', handleBlur);
    };
  }, [recordingField, settings.hotkeys]);

  const effectivePaused = recordingField !== null ? preRecordPausedRef.current : settings.hotkeys.paused;

  const isAllDefault =
    settings.hotkeys.toggleChord === DEFAULT_HOTKEYS.toggleChord &&
    settings.hotkeys.mode1 === DEFAULT_HOTKEYS.mode1 &&
    settings.hotkeys.mode2 === DEFAULT_HOTKEYS.mode2 &&
    settings.hotkeys.mode3 === DEFAULT_HOTKEYS.mode3 &&
    settings.hotkeys.mode4 === DEFAULT_HOTKEYS.mode4 &&
    settings.hotkeys.paste1 === DEFAULT_HOTKEYS.paste1 &&
    settings.hotkeys.paste2 === DEFAULT_HOTKEYS.paste2 &&
    settings.hotkeys.paste3 === DEFAULT_HOTKEYS.paste3 &&
    settings.hotkeys.positionLeft === DEFAULT_HOTKEYS.positionLeft &&
    settings.hotkeys.positionTop === DEFAULT_HOTKEYS.positionTop &&
    settings.hotkeys.positionRight === DEFAULT_HOTKEYS.positionRight &&
    !effectivePaused;

  const handleTogglePaused = () => {
    if (recordingField !== null) {
      activeRecordingRef.current = null;
      setRecordingField(null);
      setLivePreviewMods([]);
    }
    onUpdateSettings({ hotkeys: { paused: !effectivePaused } });
  };

  const handleResetAllDefaults = () => {
    if (recordingField !== null) {
      activeRecordingRef.current = null;
      setRecordingField(null);
      setLivePreviewMods([]);
    }
    setRecorderMessage(null);
    onUpdateSettings({ hotkeys: { ...DEFAULT_HOTKEYS } });
  };

  const handleResetToggleChord = () => {
    setRecorderMessage(null);
    if (recordingField === 'toggleChord') {
      restorePauseIfNeeded({ toggleChord: DEFAULT_HOTKEYS.toggleChord });
    } else {
      onUpdateSettings({ hotkeys: { toggleChord: DEFAULT_HOTKEYS.toggleChord } });
    }
  };

  const adjustFocusMinutes = (delta: number) => {
    const next = Math.min(120, Math.max(1, settings.focusMinutes + delta));
    if (next !== settings.focusMinutes) {
      onSetFocusDurations(next, settings.breakMinutes);
    }
  };

  const adjustBreakMinutes = (delta: number) => {
    const next = Math.min(60, Math.max(1, settings.breakMinutes + delta));
    if (next !== settings.breakMinutes) {
      onSetFocusDurations(settings.focusMinutes, next);
    }
  };

  const renderShortcutRow = (row: ShortcutRowSpec) => {
    const isRecording = recordingField === row.field;
    const currentCombo = settings.hotkeys[row.field];
    const showResetToggleChip =
      row.field === 'toggleChord' && (currentCombo !== DEFAULT_HOTKEYS.toggleChord || isRecording);

    return (
      <div key={row.field} className="nook-row">
        <div className="nook-row-info">
          <div className="nook-row-title-line">
            {row.icon && <img src={row.icon} alt="" className="nook-mode-icon" />}
            {row.slotBadge && (
              <span
                className={`nook-slot-badge${row.slotBadge === '1' ? ' is-primary' : ''}`}
                aria-hidden="true"
              >
                {row.slotBadge}
              </span>
            )}
            {row.dirBadge && (
              <span className="nook-slot-badge" aria-hidden="true">
                {row.dirBadge}
              </span>
            )}
            <span className="nook-row-title">{row.title}</span>
          </div>
          <div className="nook-row-desc">{row.description}</div>
          {recorderMessage && recorderMessage.field === row.field && (
            <div className="nook-shortcut-error">{recorderMessage.text}</div>
          )}
        </div>

        <div className="nook-row-control">
          {showResetToggleChip && (
            <button
              type="button"
              className="nook-btn nook-btn-subtle nook-btn-sm"
              onClick={handleResetToggleChord}
            >
              Reset to Ctrl+Alt
            </button>
          )}

          <button
            type="button"
            className={`nook-recorder-btn${isRecording ? ' is-recording' : ''}`}
            onClick={() => startRecording(row.field)}
            title={isRecording ? 'Press Esc to cancel' : 'Click to record new shortcut'}
          >
            {isRecording ? (
              livePreviewMods.length > 0 ? (
                <KeycapCombo combo={livePreviewMods.join('+')} />
              ) : (
                <span className="nook-recorder-prompt">Press shortcut… (Esc to cancel)</span>
              )
            ) : (
              <KeycapCombo combo={currentCombo} />
            )}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="nook-stack">
      <header className="nook-page-header">
        <h1 className="nook-page-title">Shortcuts &amp; Modes</h1>
        <p className="nook-page-subtitle">
          Click any shortcut to rebind it, pause global listeners, or tune mode behavior.
        </p>
      </header>

      {/* Global Shortcuts Card */}
      <section className="nook-card" aria-label="Global Shortcuts">
        <div className="nook-card-header">
          <div className="nook-card-header-text">
            <h2 className="nook-card-title">Global Shortcuts</h2>
            <p className="nook-card-desc">System-wide hotkeys captured by the native Windows hook.</p>
          </div>
          <div className="nook-card-header-actions">
            <button
              type="button"
              className="nook-btn nook-btn-sm"
              onClick={handleResetAllDefaults}
              disabled={isAllDefault}
            >
              <RotateCcw size={12} />
              <span>Reset all defaults</span>
            </button>
          </div>
        </div>

        {effectivePaused && (
          <div className="nook-paused-note">
            <span>Global shortcuts are currently paused.</span>
            <button type="button" className="nook-btn nook-btn-sm" onClick={handleTogglePaused}>
              Resume
            </button>
          </div>
        )}

        <div className="nook-row">
          <div className="nook-row-info">
            <div className="nook-row-title">Pause all global shortcuts</div>
            <div className="nook-row-desc">
              Temporarily disable system hotkeys while gaming or recording screencasts.
            </div>
          </div>
          <div className="nook-row-control">
            <button
              type="button"
              role="switch"
              aria-checked={effectivePaused}
              aria-label="Pause all global shortcuts"
              className={`nook-switch${effectivePaused ? ' is-checked' : ''}`}
              onClick={handleTogglePaused}
            >
              <span className="nook-switch-thumb" />
            </button>
          </div>
        </div>

        {NAVIGATION_SHORTCUT_ROWS.map(renderShortcutRow)}

        <div className="nook-row-divider">Instant Numbered Paste</div>

        {PASTE_SHORTCUT_ROWS.map(renderShortcutRow)}

        <div className="nook-row-divider">Notch Dock Position</div>

        {POSITION_SHORTCUT_ROWS.map(renderShortcutRow)}
      </section>

      {/* Behaviour Settings Card */}
      <section className="nook-card" aria-label="Behaviour Settings">
        <div className="nook-card-header">
          <div className="nook-card-header-text">
            <h2 className="nook-card-title">Behaviour Settings</h2>
            <p className="nook-card-desc">Fine-tune Mode 1 pasting, pointer hover, and Mode 3 Pomodoro timing.</p>
          </div>
        </div>

        <div className="nook-row">
          <div className="nook-row-info">
            <div className="nook-row-title">Mode 1 one-click auto-paste</div>
            <div className="nook-row-desc">
              Clicking an item in the notch copies and pastes directly into your previous window. Turn off to copy only.
            </div>
          </div>
          <div className="nook-row-control">
            <button
              type="button"
              role="switch"
              aria-checked={settings.autoPasteMode1}
              aria-label="Mode 1 one-click auto-paste"
              className={`nook-switch${settings.autoPasteMode1 ? ' is-checked' : ''}`}
              onClick={() => onUpdateSettings({ autoPasteMode1: !settings.autoPasteMode1 })}
            >
              <span className="nook-switch-thumb" />
            </button>
          </div>
        </div>

        <div className="nook-row">
          <div className="nook-row-info">
            <div className="nook-row-title">Expand on hover</div>
            <div className="nook-row-desc">
              Smoothly open the notch when your cursor rests on the docked screen-edge pill.
            </div>
          </div>
          <div className="nook-row-control">
            <button
              type="button"
              role="switch"
              aria-checked={settings.hoverExpandEnabled}
              aria-label="Expand on hover"
              className={`nook-switch${settings.hoverExpandEnabled ? ' is-checked' : ''}`}
              onClick={() => onUpdateSettings({ hoverExpandEnabled: !settings.hoverExpandEnabled })}
            >
              <span className="nook-switch-thumb" />
            </button>
          </div>
        </div>

        <div className="nook-row">
          <div className="nook-row-info">
            <div className="nook-row-title">Focus duration</div>
            <div className="nook-row-desc">Length of each Mode 3 Pomodoro work interval (1–120 minutes).</div>
          </div>
          <div className="nook-row-control">
            <div className="nook-stepper" aria-label="Focus duration in minutes">
              <button
                type="button"
                className="nook-stepper-btn"
                onClick={() => adjustFocusMinutes(-1)}
                disabled={settings.focusMinutes <= 1}
                aria-label="Decrease focus duration"
              >
                <Minus size={13} />
              </button>
              <span className="nook-stepper-value">{settings.focusMinutes} m</span>
              <button
                type="button"
                className="nook-stepper-btn"
                onClick={() => adjustFocusMinutes(1)}
                disabled={settings.focusMinutes >= 120}
                aria-label="Increase focus duration"
              >
                <Plus size={13} />
              </button>
            </div>
          </div>
        </div>

        <div className="nook-row">
          <div className="nook-row-info">
            <div className="nook-row-title">Break duration</div>
            <div className="nook-row-desc">Rest period between completed focus intervals (1–60 minutes).</div>
          </div>
          <div className="nook-row-control">
            <div className="nook-stepper" aria-label="Break duration in minutes">
              <button
                type="button"
                className="nook-stepper-btn"
                onClick={() => adjustBreakMinutes(-1)}
                disabled={settings.breakMinutes <= 1}
                aria-label="Decrease break duration"
              >
                <Minus size={13} />
              </button>
              <span className="nook-stepper-value">{settings.breakMinutes} m</span>
              <button
                type="button"
                className="nook-stepper-btn"
                onClick={() => adjustBreakMinutes(1)}
                disabled={settings.breakMinutes >= 60}
                aria-label="Increase break duration"
              >
                <Plus size={13} />
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
