import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  Check,
  Eye,
  EyeOff,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Pipette,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AudioState,
  ClipboardEntry,
  FocusTimerState,
  MediaSessionState,
  NookSettings,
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
import nookMascotIcon from '../../../assets/icons/nook-mascot.png';
import { KeycapCombo } from './ShortcutsModesView';

interface LiveNotchPreviewProps {
  runtime: NotchRuntimeState;
  settings: NookSettings;
  clipboard: ClipboardEntry[];
  openWindows: OpenWindowInfo[];
  focus: FocusTimerState;
  media: MediaSessionState;
  audio: AudioState;
  tasks: TodoTask[];
  onSetMode: (mode: NotchMode) => void;
  onSetPosition: (position: NotchPosition) => void;
  onSetExpanded: (expanded: boolean) => void;
  onToggleVisibility: () => void;
}

const MODE_OPTIONS: Array<{ mode: NotchMode; label: string; short: string; sideShort: string; icon: string }> = [
  { mode: 1, label: 'Clipboard', short: 'Vault', sideShort: 'Vault', icon: modeClipboardIcon },
  { mode: 2, label: 'Workspace', short: 'Workspace', sideShort: 'Work', icon: modeWorkspaceIcon },
  { mode: 3, label: 'Focus', short: 'Focus', sideShort: 'Focus', icon: modeFocusIcon },
  { mode: 4, label: 'Tasks', short: 'Tasks', sideShort: 'Tasks', icon: modeTasksIcon },
];

const POSITION_OPTIONS: ReadonlyArray<{
  value: NotchPosition;
  label: string;
}> = [
  { value: 'left', label: 'Left' },
  { value: 'top', label: 'Top' },
  { value: 'right', label: 'Right' },
];

function formatTimer(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function summarizeClipboardEntry(entry: ClipboardEntry): { kindLabel: string; preview: string; meta: string } {
  if (entry.kind === 'image') {
    const dims = entry.width && entry.height ? `${entry.width}×${entry.height}` : 'Image';
    return { kindLabel: 'IMG', preview: 'Captured image', meta: dims };
  }
  if (entry.kind === 'files') {
    const files = entry.files ?? [];
    const first = files[0]?.name ?? 'Copied files';
    const extra = files.length > 1 ? ` +${files.length - 1}` : '';
    return { kindLabel: 'FILE', preview: `${first}${extra}`, meta: `${files.length} item${files.length === 1 ? '' : 's'}` };
  }
  const singleLine = (entry.text ?? '').replace(/\s+/g, ' ').trim();
  const kindLabel = entry.subtype === 'url' ? 'URL' : entry.subtype === 'code' ? 'CODE' : 'TXT';
  return {
    kindLabel,
    preview: singleLine || 'Empty text snippet',
    meta: entry.charCount ? `${entry.charCount}c` : '',
  };
}

export const LiveNotchPreview: React.FC<LiveNotchPreviewProps> = ({
  runtime,
  settings,
  clipboard,
  openWindows,
  focus,
  media,
  audio,
  tasks,
  onSetMode,
  onSetPosition,
  onSetExpanded,
  onToggleVisibility,
}) => {
  const [brokenPosterUrl, setBrokenPosterUrl] = useState<string | null>(null);

  const position: NotchPosition = runtime.position ?? settings.position ?? 'top';
  const isSide = position === 'left' || position === 'right';

  const topThree = clipboard.slice(0, 3);
  const openTasksCount = tasks.filter((t) => !t.completed).length;
  const previewTasks = [
    ...tasks.filter((t) => !t.completed),
    ...tasks.filter((t) => t.completed),
  ].slice(0, 3);
  const currentModeInfo = MODE_OPTIONS.find((m) => m.mode === runtime.activeMode) ?? MODE_OPTIONS[0];

  const isFocusRunning = focus.status === 'running';
  const isMediaPlaying = media.available && media.status === 'playing';
  const isDualLive = isFocusRunning && isMediaPlaying;
  const posterUrl = media.thumbnailDataUrl;
  const hasMediaPoster = media.available && Boolean(posterUrl) && brokenPosterUrl !== posterUrl;
  const hasPoster = isMediaPlaying && Boolean(posterUrl) && brokenPosterUrl !== posterUrl;
  const trackLabel = media.title || media.appName || 'Playing';
  const phaseLabel = focus.phase === 'focus' ? 'Focus' : 'Break';
  const timerLabel = formatTimer(focus.remainingSeconds);

  const getCollapsedSummary = (): { text: string; tag: string } => {
    if (runtime.activeMode === 1) {
      if (topThree.length === 0) {
        return { text: 'Clipboard Vault empty', tag: 'Mode 1' };
      }
      const latest = summarizeClipboardEntry(topThree[0]);
      return { text: latest.preview, tag: `${topThree.length}/3` };
    }
    if (runtime.activeMode === 2) {
      const appCount = settings.pinnedApps.length;
      const winCount = openWindows.length;
      return {
        text: winCount > 0 ? `${winCount} open · ${appCount} pinned` : `${appCount} pinned apps`,
        tag: 'Mode 2',
      };
    }
    if (runtime.activeMode === 4) {
      return {
        text:
          openTasksCount === 0
            ? 'All tasks clear'
            : `${openTasksCount} open ${openTasksCount === 1 ? 'task' : 'tasks'}`,
        tag: 'Mode 4',
      };
    }
    if (media.available && media.title) {
      return {
        text: media.artist ? `${media.title} — ${media.artist}` : media.title,
        tag: media.status === 'playing' ? 'PLAY' : 'PAUSED',
      };
    }
    return { text: `${formatTimer(focus.remainingSeconds)} ready`, tag: 'Mode 3' };
  };

  const collapsedSummary = getCollapsedSummary();
  const [timerMins, timerSecs] = timerLabel.split(':');

  const edgeLabel =
    position === 'left'
      ? 'LEFT SCREEN EDGE'
      : position === 'right'
        ? 'RIGHT SCREEN EDGE'
        : 'TOP SCREEN EDGE';

  const stageCaption =
    position === 'left'
      ? 'Changes here control the live Nook notch docked to the left edge of your display in real time.'
      : position === 'right'
        ? 'Changes here control the live Nook notch docked to the right edge of your display in real time.'
        : 'Changes here control the live Nook notch at the top of your display in real time.';

  const activePositionHotkey =
    position === 'left'
      ? settings.hotkeys.positionLeft
      : position === 'right'
        ? settings.hotkeys.positionRight
        : settings.hotkeys.positionTop;

  const renderPosIcon = (pos: NotchPosition) => {
    if (pos === 'left') return <ArrowLeft size={12} />;
    if (pos === 'right') return <ArrowRight size={12} />;
    return <ArrowUp size={12} />;
  };

  return (
    <section className="nook-stage-card" aria-label="Live Notch Preview">
      <div className={`nook-stage-viewport is-pos-${position}`} data-position={position}>
        <div className={`nook-stage-mount is-pos-${position}`} data-position={position}>
          {!runtime.visible ? (
            <button
              type="button"
              className={`nook-mini-hidden${isSide ? ` is-side is-pos-${position}` : ''}`}
              onClick={onToggleVisibility}
              title="Click to show the notch"
            >
              <EyeOff size={13} />
              <span>{isSide ? 'Show' : 'Notch hidden — click to show'}</span>
            </button>
          ) : !runtime.expanded ? (
            isSide ? (
              <button
                type="button"
                className={`nook-mini-notch is-collapsed is-side is-pos-${position}${
                  isDualLive ? ' is-dual' : ''
                }`}
                onClick={() => onSetExpanded(true)}
                title={
                  isDualLive
                    ? `${trackLabel} · ${phaseLabel} ${timerLabel} — click to expand`
                    : 'Click to expand live notch'
                }
              >
                <div className="nook-mini-v-pill">
                  {isDualLive ? (
                    <>
                      <span className="nook-mini-v-media">
                        {hasPoster ? (
                          <img
                            src={posterUrl}
                            alt=""
                            className="nook-mini-v-poster"
                            onError={() => setBrokenPosterUrl(posterUrl ?? null)}
                            draggable={false}
                          />
                        ) : (
                          <img
                            src={nookMascotIcon}
                            alt=""
                            className="nook-mini-v-mascot"
                            draggable={false}
                          />
                        )}
                        <span className="nook-mini-eq-bars" aria-hidden="true">
                          <span className="nook-mini-eq-bar" />
                          <span className="nook-mini-eq-bar" />
                          <span className="nook-mini-eq-bar" />
                        </span>
                      </span>
                      <span className="nook-mini-v-divider" aria-hidden="true" />
                      <span className={`nook-mini-v-timer phase-${focus.phase}`}>
                        <span>{timerMins}</span>
                        <span>{timerSecs}</span>
                      </span>
                    </>
                  ) : isFocusRunning ? (
                    <>
                      <img
                        src={nookMascotIcon}
                        alt=""
                        className="nook-mini-v-mascot"
                        draggable={false}
                      />
                      <span className={`nook-mini-v-timer phase-${focus.phase}`}>
                        <span>{timerMins}</span>
                        <span>{timerSecs}</span>
                      </span>
                    </>
                  ) : isMediaPlaying ? (
                    <>
                      {hasPoster ? (
                        <img
                          src={posterUrl}
                          alt=""
                          className="nook-mini-v-poster"
                          onError={() => setBrokenPosterUrl(posterUrl ?? null)}
                          draggable={false}
                        />
                      ) : (
                        <img
                          src={nookMascotIcon}
                          alt=""
                          className="nook-mini-v-mascot"
                          draggable={false}
                        />
                      )}
                      <span className="nook-mini-eq-bars" aria-hidden="true">
                        <span className="nook-mini-eq-bar" />
                        <span className="nook-mini-eq-bar" />
                        <span className="nook-mini-eq-bar" />
                      </span>
                      <img
                        src={currentModeInfo.icon}
                        alt=""
                        className="nook-mini-mode-img"
                        draggable={false}
                      />
                    </>
                  ) : (
                    <>
                      <img
                        src={nookMascotIcon}
                        alt=""
                        className="nook-mini-v-mascot"
                        draggable={false}
                      />
                      <span className={`nook-mini-dot nook-mini-dot-${runtime.activeMode}`} />
                      <img
                        src={currentModeInfo.icon}
                        alt=""
                        className="nook-mini-mode-img"
                        draggable={false}
                      />
                    </>
                  )}
                </div>
              </button>
            ) : (
              <button
                type="button"
                className={`nook-mini-notch is-collapsed${isDualLive ? ' is-dual' : ''}`}
                onClick={() => onSetExpanded(true)}
                title={
                  isDualLive
                    ? `${trackLabel} · ${phaseLabel} ${timerLabel} — click to expand`
                    : 'Click to expand live notch'
                }
              >
                {isDualLive ? (
                  <div className="nook-mini-pill-bar is-dual">
                    <span className="nook-mini-dual-media">
                      {hasPoster ? (
                        <img
                          src={posterUrl}
                          alt=""
                          className="nook-mini-poster"
                          onError={() => setBrokenPosterUrl(posterUrl ?? null)}
                          draggable={false}
                        />
                      ) : (
                        <img src={nookMascotIcon} alt="" className="nook-mini-mode-img" draggable={false} />
                      )}
                      <span className="nook-mini-eq-bars" aria-hidden="true">
                        <span className="nook-mini-eq-bar" />
                        <span className="nook-mini-eq-bar" />
                        <span className="nook-mini-eq-bar" />
                      </span>
                      <span className="nook-mini-pill-summary">{trackLabel}</span>
                    </span>
                    <span className="nook-mini-dual-divider" aria-hidden="true" />
                    <span className={`nook-mini-timer-pill phase-${focus.phase}`}>
                      <span className="nook-mini-timer-tag">{phaseLabel}</span>
                      <span>{timerLabel}</span>
                    </span>
                  </div>
                ) : isFocusRunning ? (
                  <div className="nook-mini-pill-bar">
                    <span className="nook-mini-pill-left">
                      <img src={nookMascotIcon} alt="" className="nook-mini-mode-img" draggable={false} />
                      <span className="nook-mini-pill-summary">{currentModeInfo.label}</span>
                    </span>
                    <span className={`nook-mini-timer-pill phase-${focus.phase}`}>
                      <span className="nook-mini-timer-tag">{phaseLabel}</span>
                      <span>{timerLabel}</span>
                    </span>
                  </div>
                ) : isMediaPlaying ? (
                  <div className="nook-mini-pill-bar">
                    <span className="nook-mini-pill-left">
                      {hasPoster ? (
                        <img
                          src={posterUrl}
                          alt=""
                          className="nook-mini-poster"
                          onError={() => setBrokenPosterUrl(posterUrl ?? null)}
                          draggable={false}
                        />
                      ) : (
                        <img src={nookMascotIcon} alt="" className="nook-mini-mode-img" draggable={false} />
                      )}
                      <span className="nook-mini-eq-bars" aria-hidden="true">
                        <span className="nook-mini-eq-bar" />
                        <span className="nook-mini-eq-bar" />
                        <span className="nook-mini-eq-bar" />
                      </span>
                      <span className="nook-mini-pill-summary">{trackLabel}</span>
                    </span>
                    <span className="nook-mini-pill-tag">PLAY</span>
                  </div>
                ) : (
                  <div className="nook-mini-pill-bar">
                    <span className="nook-mini-pill-left">
                      <img src={currentModeInfo.icon} alt="" className="nook-mini-mode-img" />
                      <span className="nook-mini-pill-summary">{collapsedSummary.text}</span>
                    </span>
                    <span className="nook-mini-pill-tag">{collapsedSummary.tag}</span>
                  </div>
                )}
              </button>
            )
          ) : (
            <div
              className={`nook-mini-notch is-expanded${
                isSide ? ` is-side is-pos-${position}` : ''
              }`}
            >
              <div className={`nook-mini-header${isSide ? ' is-side' : ''}`}>
                <div className="nook-mini-tabs" role="tablist" aria-label="Notch preview modes">
                  {MODE_OPTIONS.map((item) => (
                    <button
                      key={item.mode}
                      type="button"
                      role="tab"
                      aria-selected={runtime.activeMode === item.mode}
                      className={`nook-mini-tab${runtime.activeMode === item.mode ? ' is-active' : ''}`}
                      onClick={() => onSetMode(item.mode)}
                    >
                      <span className={`nook-mini-dot nook-mini-dot-${item.mode}`} />
                      <span>{isSide ? item.sideShort : item.short}</span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="nook-mini-collapse-btn"
                  onClick={() => onSetExpanded(false)}
                >
                  Collapse
                </button>
              </div>

              <div className={`nook-mini-body${isSide ? ' is-side' : ''}`}>
                {runtime.activeMode === 1 && (
                  topThree.length > 0 ? (
                    <div className="nook-mini-clip-list">
                      {topThree.map((entry) => {
                        const info = summarizeClipboardEntry(entry);
                        return (
                          <div key={entry.id} className="nook-mini-clip-item">
                            <span className="nook-mini-clip-kind">{info.kindLabel}</span>
                            <span className="nook-mini-clip-text">{info.preview}</span>
                            {info.meta && <span className="nook-mini-clip-meta">{info.meta}</span>}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="nook-mini-empty">
                      Copy any text, image, or file to surface the latest 3 items here.
                    </div>
                  )
                )}

                {runtime.activeMode === 2 && (
                  <div className={`nook-mini-workspace-grid${isSide ? ' is-side' : ''}`}>
                    <div className="nook-mini-panel">
                      <span className="nook-mini-panel-label">Capture Tools</span>
                      <div className="nook-mini-chip-row">
                        <span className="nook-mini-chip">
                          <Camera size={11} />
                          Region Snip
                        </span>
                        <span className="nook-mini-chip">
                          <Pipette size={11} />
                          Color Pick
                        </span>
                      </div>
                      <span className="nook-mini-timer-sub">
                        {openWindows.length > 0
                          ? `${openWindows.length} open window${openWindows.length === 1 ? '' : 's'} tracked`
                          : 'Instant window switcher ready'}
                      </span>
                    </div>

                    <div className="nook-mini-panel">
                      <span className="nook-mini-panel-label">Pinned Apps</span>
                      <div className="nook-mini-chip-row">
                        {settings.pinnedApps.slice(0, 4).map((app) => (
                          <span key={app.id} className="nook-mini-chip">
                            {app.name}
                          </span>
                        ))}
                        {settings.pinnedApps.length === 0 && (
                          <span className="nook-mini-timer-sub">No pinned apps</span>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {runtime.activeMode === 3 && (
                  <div className={`nook-mini-focus-grid${isSide ? ' is-side' : ''}`}>
                    <div className="nook-mini-panel">
                      <span className="nook-mini-panel-label">
                        {focus.phase === 'focus' ? 'Focus Session' : 'Break'} · {focus.status}
                      </span>
                      <div className="nook-mini-timer-readout">{formatTimer(focus.remainingSeconds)}</div>
                      <span className="nook-mini-timer-sub">
                        {focus.completedSessions} completed today
                      </span>
                    </div>

                    <div className="nook-mini-panel">
                      <span className="nook-mini-panel-label">
                        {media.available ? media.appName || 'Now Playing' : 'Media & Audio'}
                      </span>
                      <div className="nook-mini-media-row">
                        {hasMediaPoster && (
                          <img
                            src={posterUrl}
                            alt=""
                            className="nook-mini-media-poster"
                            onError={() => setBrokenPosterUrl(posterUrl ?? null)}
                            draggable={false}
                          />
                        )}
                        <div className="nook-mini-media-meta">
                          <div className="nook-mini-media-title">
                            {media.available && media.title ? media.title : 'Nothing playing'}
                          </div>
                          <div className="nook-mini-media-artist">
                            {media.available && media.artist ? media.artist : 'Windows media session idle'}
                          </div>
                        </div>
                      </div>
                      <div className="nook-mini-audio-bar">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          {audio.speakerMuted ? <VolumeX size={11} /> : <Volume2 size={11} />}
                          {audio.speakerMuted ? 'Muted' : `${Math.round(audio.volume)}%`}
                        </span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          {audio.micMuted ? <MicOff size={11} /> : <Mic size={11} />}
                          {audio.hasMic ? (audio.micMuted ? 'Mic off' : 'Mic on') : 'No mic'}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {runtime.activeMode === 4 && (
                  previewTasks.length > 0 ? (
                    <div className="nook-mini-task-list">
                      {previewTasks.map((task) => (
                        <div
                          key={task.id}
                          className={`nook-mini-task-item${task.completed ? ' is-completed' : ''}`}
                        >
                          <span
                            className={`nook-mini-task-check${task.completed ? ' is-checked' : ''}`}
                            aria-hidden="true"
                          >
                            {task.completed && <Check size={9} strokeWidth={3} />}
                          </span>
                          <span className="nook-mini-task-text">{task.text}</span>
                          <span className="nook-mini-clip-meta">
                            {task.completed ? 'Done' : 'Open'}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="nook-mini-empty">
                      No tasks yet — add quick checklist items in Mode 4 or the Tasks tab.
                    </div>
                  )
                )}
              </div>
            </div>
          )}
        </div>

        <p className="nook-stage-caption">{stageCaption}</p>

        <div className="nook-stage-chrome" aria-hidden="true">
          <span className="nook-stage-meta">{edgeLabel}</span>
          <span className="nook-stage-meta">
            {runtime.visible
              ? runtime.expanded
                ? 'EXPANDED'
                : isDualLive
                  ? 'COMPACT · DUAL'
                  : 'COMPACT'
              : 'HIDDEN'}
          </span>
        </div>
      </div>

      <div className="nook-stage-controls">
        <div className="nook-stage-mode-group" role="group" aria-label="Switch notch mode">
          {MODE_OPTIONS.map((item) => (
            <button
              key={item.mode}
              type="button"
              className={`nook-stage-mode-btn${runtime.activeMode === item.mode ? ' is-active' : ''}`}
              onClick={() => onSetMode(item.mode)}
            >
              <img src={item.icon} alt="" className="nook-mini-mode-img" />
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        <div className="nook-stage-actions">
          <button
            type="button"
            className="nook-btn nook-btn-sm"
            onClick={() => onSetExpanded(!runtime.expanded)}
            disabled={!runtime.visible}
          >
            {runtime.expanded ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            <span>{runtime.expanded ? 'Collapse' : 'Expand'}</span>
          </button>
          <button
            type="button"
            className={`nook-btn nook-btn-sm${runtime.visible ? '' : ' nook-btn-primary'}`}
            onClick={onToggleVisibility}
          >
            {runtime.visible ? <EyeOff size={13} /> : <Eye size={13} />}
            <span>{runtime.visible ? 'Hide' : 'Show'}</span>
          </button>
        </div>
      </div>

      <div className="nook-stage-position-bar">
        <div className="nook-stage-position-left">
          <span className="nook-stage-position-label">Dock Position</span>
          <div
            className="nook-pos-segmented"
            role="radiogroup"
            aria-label="Notch screen edge position"
          >
            {POSITION_OPTIONS.map((opt) => {
              const active = position === opt.value;
              const combo =
                opt.value === 'left'
                  ? settings.hotkeys.positionLeft
                  : opt.value === 'right'
                    ? settings.hotkeys.positionRight
                    : settings.hotkeys.positionTop;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`nook-pos-segmented-btn${active ? ' is-active' : ''}`}
                  onClick={() => onSetPosition(opt.value)}
                  title={`Dock ${opt.label} (${combo})`}
                >
                  {renderPosIcon(opt.value)}
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="nook-stage-position-shortcut" title="Current edge shortcut">
          <KeycapCombo combo={activePositionHotkey} />
        </div>
      </div>
    </section>
  );
};
