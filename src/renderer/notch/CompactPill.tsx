import React, { useRef, useState } from 'react';
import type {
  FocusTimerState,
  HotkeyConfig,
  MediaSessionState,
  NotchExpandOptions,
  NotchMode,
  NotchPosition,
  NotchToast,
} from '@shared/types';
import modeClipboardIcon from '../../../assets/icons/mode-clipboard.png';
import modeFocusIcon from '../../../assets/icons/mode-focus.png';
import modeTasksIcon from '../../../assets/icons/mode-tasks.png';
import modeWorkspaceIcon from '../../../assets/icons/mode-workspace.png';
import nookMascotIcon from '../../../assets/icons/nook-mascot.png';
import { formatTimer, getModeCompactLabel, getModeTone } from './utils';

const MODE_ICONS: Record<NotchMode, string> = {
  1: modeClipboardIcon,
  2: modeWorkspaceIcon,
  3: modeFocusIcon,
  4: modeTasksIcon,
};

export interface CompactPillProps {
  position?: NotchPosition;
  activeMode: NotchMode;
  toast: NotchToast | null;
  focus: FocusTimerState;
  media: MediaSessionState;
  hotkeys: HotkeyConfig;
  tutorialHighlight?: boolean;
  onExpand: (options?: NotchExpandOptions) => void;
}

export const CompactPill: React.FC<CompactPillProps> = ({
  position = 'top',
  activeMode,
  toast,
  focus,
  media,
  hotkeys,
  tutorialHighlight = false,
  onExpand,
}) => {
  const handledTouchPointerDownRef = useRef(false);
  const [brokenPosterUrl, setBrokenPosterUrl] = useState<string | null>(null);
  const isSide = position === 'left' || position === 'right';

  const activeHotkey =
    activeMode === 1
      ? hotkeys.mode1
      : activeMode === 2
        ? hotkeys.mode2
        : activeMode === 3
          ? hotkeys.mode3
          : hotkeys.mode4;

  const isFocusRunning = focus.status === 'running';
  const isMediaPlaying = media.available && media.status === 'playing';
  const isDualLive = isFocusRunning && isMediaPlaying;
  const posterUrl = media.thumbnailDataUrl;
  const hasPoster = isMediaPlaying && Boolean(posterUrl) && brokenPosterUrl !== posterUrl;
  const showDualLayout = !toast && isDualLive;
  const showSingleMediaPoster = !toast && !isFocusRunning && hasPoster;

  const trackLabel = media.title || media.appName || 'Playing';
  const phaseLabel = focus.phase === 'focus' ? 'Focus' : 'Break';
  const timerLabel = formatTimer(focus.remainingSeconds);

  const dotTone = toast
    ? toast.tone
    : isFocusRunning
      ? focus.phase === 'focus'
        ? 'terracotta'
        : 'sage'
      : isMediaPlaying
        ? 'sage'
        : getModeTone(activeMode);

  const tooltipText = isDualLive
    ? `Nook · ${trackLabel} · ${phaseLabel} ${timerLabel}`
    : isFocusRunning
      ? `Nook · ${phaseLabel} ${timerLabel} (${activeHotkey})`
      : isMediaPlaying
        ? `Nook · ${trackLabel} (${activeHotkey})`
        : `Nook · ${getModeCompactLabel(activeMode)} (${activeHotkey})`;

  const ariaLabel = isDualLive
    ? `Expand Nook Notch (${trackLabel}, ${phaseLabel} ${timerLabel})`
    : isFocusRunning
      ? `Expand Nook Notch (${phaseLabel} ${timerLabel})`
      : isMediaPlaying
        ? `Expand Nook Notch (Playing ${trackLabel})`
        : `Expand Nook Notch (${getModeCompactLabel(activeMode)})`;

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'touch' || e.pointerType === 'pen') {
      // Expand immediately on finger/stylus contact so minor top-edge roll-off
      // never cancels a tap, and suppress trailing synthetic click events.
      e.preventDefault();
      handledTouchPointerDownRef.current = true;
      onExpand({ stickyUntilOutsideClick: true, source: 'touch' });
      return;
    }
    handledTouchPointerDownRef.current = false;
  };

  const handleClick = () => {
    if (handledTouchPointerDownRef.current) {
      handledTouchPointerDownRef.current = false;
      return;
    }
    onExpand({ stickyUntilOutsideClick: true, source: 'click' });
  };

  if (isSide) {
    const [timerMins, timerSecs] = timerLabel.split(':');
    const activeModeIcon = MODE_ICONS[activeMode];

    return (
      <button
        type="button"
        className={`compact-pill is-vertical${showDualLayout ? ' is-dual' : ''}${
          tutorialHighlight ? ' is-tutorial-highlight' : ''
        }`}
        data-position={position}
        onPointerDown={handlePointerDown}
        onClick={handleClick}
        title={tooltipText}
        aria-label={ariaLabel}
      >
        {toast ? (
          <span className="compact-v-stack is-toast-state">
            <img
              src={nookMascotIcon}
              alt="Nook"
              className="compact-v-mascot"
              draggable={false}
            />
            <span className={`compact-v-toast-pill tone-${toast.tone}`}>
              <span className={`compact-mode-dot tone-${toast.tone}`} aria-hidden="true" />
              <span className="compact-v-toast-text">{toast.message}</span>
            </span>
          </span>
        ) : showDualLayout ? (
          <span className="compact-v-dual">
            <span className="compact-v-dual-media">
              {hasPoster ? (
                <img
                  src={posterUrl}
                  alt=""
                  className="compact-v-poster"
                  onError={() => setBrokenPosterUrl(posterUrl ?? null)}
                  draggable={false}
                />
              ) : (
                <img
                  src={nookMascotIcon}
                  alt="Nook"
                  className="compact-v-mascot"
                  draggable={false}
                />
              )}
              <span className="eq-bars" aria-hidden="true">
                <span className="eq-bar" />
                <span className="eq-bar" />
                <span className="eq-bar" />
              </span>
            </span>

            <span className="compact-v-divider" aria-hidden="true" />

            <span className={`compact-v-timer phase-${focus.phase}`}>
              <span className="compact-v-timer-min">{timerMins}</span>
              <span className="compact-v-timer-sec">{timerSecs}</span>
            </span>
          </span>
        ) : isFocusRunning ? (
          <span className="compact-v-stack">
            <img
              src={nookMascotIcon}
              alt="Nook"
              className="compact-v-mascot"
              draggable={false}
            />
            <span className={`compact-mode-dot tone-${dotTone}`} aria-hidden="true" />
            <span className={`compact-v-timer phase-${focus.phase}`}>
              <span className="compact-v-timer-min">{timerMins}</span>
              <span className="compact-v-timer-sec">{timerSecs}</span>
            </span>
          </span>
        ) : isMediaPlaying ? (
          <span className="compact-v-stack">
            {hasPoster ? (
              <img
                src={posterUrl}
                alt=""
                className="compact-v-poster"
                onError={() => setBrokenPosterUrl(posterUrl ?? null)}
                draggable={false}
              />
            ) : (
              <img
                src={nookMascotIcon}
                alt="Nook"
                className="compact-v-mascot"
                draggable={false}
              />
            )}
            <span className="eq-bars" aria-hidden="true">
              <span className="eq-bar" />
              <span className="eq-bar" />
              <span className="eq-bar" />
            </span>
            <img
              src={activeModeIcon}
              alt=""
              className="compact-v-mode-icon"
              draggable={false}
            />
          </span>
        ) : (
          <span className="compact-v-stack is-resting">
            <img
              src={nookMascotIcon}
              alt="Nook"
              className="compact-v-mascot"
              draggable={false}
            />
            <span className="compact-v-mid-indicator">
              <span className={`compact-mode-dot tone-${dotTone}`} aria-hidden="true" />
              <span className="compact-v-grip" aria-hidden="true" />
            </span>
            <img
              src={activeModeIcon}
              alt=""
              className="compact-v-mode-icon"
              draggable={false}
            />
          </span>
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      className={`compact-pill${showDualLayout ? ' is-dual' : ''}${
        showSingleMediaPoster ? ' is-media-poster' : ''
      }${tutorialHighlight ? ' is-tutorial-highlight' : ''}`}
      onPointerDown={handlePointerDown}
      onClick={handleClick}
      title={tooltipText}
      aria-label={ariaLabel}
    >
      {showDualLayout ? (
        <>
          <span className="compact-dual-media">
            {hasPoster ? (
              <img
                src={posterUrl}
                alt=""
                className="compact-poster"
                onError={() => setBrokenPosterUrl(posterUrl ?? null)}
                draggable={false}
              />
            ) : (
              <img
                src={nookMascotIcon}
                alt="Nook"
                className="compact-mascot"
                draggable={false}
              />
            )}
            <span className="eq-bars" aria-hidden="true">
              <span className="eq-bar" />
              <span className="eq-bar" />
              <span className="eq-bar" />
            </span>
            <span className="compact-media-title">{trackLabel}</span>
          </span>

          <span className="compact-dual-divider" aria-hidden="true" />

          <span className={`compact-timer-pill phase-${focus.phase}`}>
            <span className="compact-timer-tag">{phaseLabel}</span>
            <span>{timerLabel}</span>
          </span>
        </>
      ) : (
        <>
          <span className="compact-left">
            {showSingleMediaPoster ? (
              <img
                src={posterUrl}
                alt=""
                className="compact-poster"
                onError={() => setBrokenPosterUrl(posterUrl ?? null)}
                draggable={false}
              />
            ) : (
              <>
                <img
                  src={nookMascotIcon}
                  alt="Nook"
                  className="compact-mascot"
                  draggable={false}
                />
                <span className={`compact-mode-dot tone-${dotTone}`} aria-hidden="true" />
              </>
            )}
          </span>

          <span className="compact-glance">
            {toast ? (
              <span className={`compact-toast-pill tone-${toast.tone}`}>
                <span className="compact-toast-text">{toast.message}</span>
              </span>
            ) : isFocusRunning ? (
              <span className={`compact-timer-pill phase-${focus.phase}`}>
                <span className="compact-timer-tag">{phaseLabel}</span>
                <span>{timerLabel}</span>
              </span>
            ) : isMediaPlaying ? (
              showSingleMediaPoster ? (
                <span className="compact-media-glance is-poster">
                  <span className="compact-media-title">{trackLabel}</span>
                  <span className="eq-bars" aria-hidden="true">
                    <span className="eq-bar" />
                    <span className="eq-bar" />
                    <span className="eq-bar" />
                  </span>
                </span>
              ) : (
                <span className="compact-media-glance">
                  <span className="eq-bars" aria-hidden="true">
                    <span className="eq-bar" />
                    <span className="eq-bar" />
                    <span className="eq-bar" />
                  </span>
                  <span className="compact-media-title">{trackLabel}</span>
                </span>
              )
            ) : (
              <>
                <span className="compact-mode-label">{getModeCompactLabel(activeMode)}</span>
                <span className="compact-keycap">{activeHotkey}</span>
              </>
            )}
          </span>
        </>
      )}
    </button>
  );
};

export default CompactPill;
