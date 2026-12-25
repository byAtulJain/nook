import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AudioState,
  FocusTimerState,
  MediaControlAction,
  MediaSessionState,
  NotchPosition,
} from '@shared/types';
import modeFocusIcon from '../../../assets/icons/mode-focus.png';
import { formatTimer } from './utils';

export interface ModeFocusMediaProps {
  position?: NotchPosition;
  media: MediaSessionState;
  audio: AudioState;
  focus: FocusTimerState;
  onMediaControl: (action: MediaControlAction) => void;
  onSetVolume: (volume: number) => void;
  onToggleSpeakerMute: () => void;
  onToggleMicMute: () => void;
  onStartFocus: () => void;
  onPauseFocus: () => void;
  onResetFocus: () => void;
  onSkipFocusPhase: () => void;
}

export const ModeFocusMedia: React.FC<ModeFocusMediaProps> = ({
  position = 'top',
  media,
  audio,
  focus,
  onMediaControl,
  onSetVolume,
  onToggleSpeakerMute,
  onToggleMicMute,
  onStartFocus,
  onPauseFocus,
  onResetFocus,
  onSkipFocusPhase,
}) => {
  const [draggingVolume, setDraggingVolume] = useState<number | null>(null);
  const [brokenPosterUrl, setBrokenPosterUrl] = useState<string | null>(null);
  const lastDispatchRef = useRef<number>(0);
  const isSide = position === 'left' || position === 'right';

  useEffect(() => {
    setDraggingVolume(null);
  }, [audio.volume]);

  const effectiveVolume = draggingVolume ?? Math.max(0, Math.min(100, Math.round(audio.volume)));
  const isPlaying = media.available && media.status === 'playing';
  const hasTrack = media.available && Boolean(media.title);
  const posterUrl = media.thumbnailDataUrl;
  const hasPoster = media.available && Boolean(posterUrl) && brokenPosterUrl !== posterUrl;

  const progressRatio =
    focus.totalSeconds > 0
      ? Math.max(0, Math.min(1, focus.remainingSeconds / focus.totalSeconds))
      : 0;
  const progressPct = Math.round(progressRatio * 100);

  const handleVolumeInput = (nextVal: number) => {
    setDraggingVolume(nextVal);
    const now = performance.now();
    if (now - lastDispatchRef.current >= 45) {
      lastDispatchRef.current = now;
      onSetVolume(nextVal);
    }
  };

  const handleVolumeCommit = (nextVal: number) => {
    onSetVolume(nextVal);
    setDraggingVolume(null);
  };

  return (
    <section
      className={`mode-focus-grid${isSide ? ' is-side' : ''}`}
      aria-label="Focus and Media Hub"
    >
      {/* Left Card: Now Playing + Master Volume */}
      <div className="hub-card">
        <div className="hub-card-header">
          <span className="section-label">
            Now Playing
            {isPlaying && (
              <span className="eq-bars" aria-hidden="true">
                <span className="eq-bar" />
                <span className="eq-bar" />
                <span className="eq-bar" />
              </span>
            )}
          </span>
          <span className="media-app-tag">
            {media.available && media.appName ? media.appName : 'Media Keys'}
          </span>
        </div>

        <div className="media-track-row">
          <div className={`media-artwork-wrap${hasPoster ? ' has-poster' : ''}`}>
            {hasPoster ? (
              <img
                src={posterUrl}
                alt=""
                className="media-artwork-img is-poster"
                onError={() => setBrokenPosterUrl(posterUrl ?? null)}
                draggable={false}
              />
            ) : (
              <img
                src={modeFocusIcon}
                alt=""
                className="media-artwork-img is-fallback"
                draggable={false}
              />
            )}
          </div>
          <div className="media-track-info">
            <div className={`media-title ${hasTrack ? '' : 'is-idle'}`}>
              {hasTrack ? media.title : 'No media active'}
            </div>
            <div className={`media-artist ${hasTrack ? '' : 'is-idle'}`}>
              {hasTrack
                ? media.artist || media.appName || 'Active session'
                : 'Transport keys ready'}
            </div>
          </div>
        </div>

        <div className="media-transport">
          <button
            type="button"
            className="transport-btn"
            onClick={() => onMediaControl('previous')}
            title="Previous track"
            aria-label="Previous track"
          >
            <SkipBack size={14} strokeWidth={2} />
          </button>

          <button
            type="button"
            className="transport-play-btn"
            onClick={() => onMediaControl('play-pause')}
            title={isPlaying ? 'Pause' : 'Play'}
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? (
              <Pause size={16} strokeWidth={2.2} fill="currentColor" />
            ) : (
              <Play
                size={16}
                strokeWidth={2.2}
                fill="currentColor"
                style={{ marginLeft: 2 }}
              />
            )}
          </button>

          <button
            type="button"
            className="transport-btn"
            onClick={() => onMediaControl('next')}
            title="Next track"
            aria-label="Next track"
          >
            <SkipForward size={14} strokeWidth={2} />
          </button>
        </div>

        <div className="volume-row">
          <button
            type="button"
            className={`volume-icon-btn ${audio.speakerMuted ? 'is-muted' : ''}`}
            onClick={onToggleSpeakerMute}
            title={audio.speakerMuted ? 'Unmute audio' : 'Mute audio'}
            aria-label={audio.speakerMuted ? 'Unmute audio' : 'Mute audio'}
          >
            {audio.speakerMuted ? (
              <VolumeX size={14} strokeWidth={2} />
            ) : (
              <Volume2 size={14} strokeWidth={2} />
            )}
          </button>

          <div className="volume-slider-track">
            <div className="volume-rail" aria-hidden="true">
              <div
                className={`volume-fill ${audio.speakerMuted ? 'is-muted' : ''}`}
                style={{ width: `${audio.speakerMuted ? 0 : effectiveVolume}%` }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={effectiveVolume}
              className="volume-range"
              aria-label="System volume"
              onChange={(e) => handleVolumeInput(Number(e.target.value))}
              onPointerUp={(e) => handleVolumeCommit(Number(e.currentTarget.value))}
              onKeyUp={(e) => handleVolumeCommit(Number(e.currentTarget.value))}
            />
          </div>

          <span className="volume-readout">
            {audio.speakerMuted ? 'OFF' : `${effectiveVolume}%`}
          </span>
        </div>
      </div>

      {/* Right Card: Pomodoro Focus Timer + Audio/Mic Hardware Mutes */}
      <div className="hub-card">
        <div className="hub-card-header">
          <span className="focus-phase-group">
            <span className={`focus-phase-pill phase-${focus.phase}`}>
              {focus.phase === 'focus' ? 'Focus' : 'Break'}
            </span>
            {focus.completedSessions > 0 && (
              <span className="focus-sessions-count">
                {focus.completedSessions} done
              </span>
            )}
          </span>

          <button
            type="button"
            className="focus-switch-btn"
            onClick={onSkipFocusPhase}
            title={focus.phase === 'focus' ? 'Switch to Break' : 'Switch to Focus'}
          >
            {focus.phase === 'focus' ? 'Break' : 'Focus'}
          </button>
        </div>

        <div className="focus-timer-main">
          <div className="focus-countdown" aria-live="off">
            {formatTimer(focus.remainingSeconds)}
          </div>

          <div className="focus-controls">
            <button
              type="button"
              className={`focus-play-btn phase-${focus.phase}`}
              onClick={focus.status === 'running' ? onPauseFocus : onStartFocus}
              title={focus.status === 'running' ? 'Pause timer' : 'Start timer'}
              aria-label={focus.status === 'running' ? 'Pause timer' : 'Start timer'}
            >
              {focus.status === 'running' ? (
                <Pause size={14} strokeWidth={2.2} fill="currentColor" />
              ) : (
                <Play
                  size={14}
                  strokeWidth={2.2}
                  fill="currentColor"
                  style={{ marginLeft: 1 }}
                />
              )}
            </button>

            <button
              type="button"
              className="focus-reset-btn"
              onClick={onResetFocus}
              title="Reset timer"
              aria-label="Reset timer"
            >
              <RotateCcw size={13} strokeWidth={2} />
            </button>
          </div>
        </div>

        <div className="focus-progress-rail" aria-hidden="true">
          <div
            className={`focus-progress-fill phase-${focus.phase}`}
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="hub-divider" aria-hidden="true" />

        <div className="audio-mute-grid">
          <button
            type="button"
            className={`mute-toggle-btn ${audio.speakerMuted ? 'is-muted' : 'is-live'}`}
            onClick={onToggleSpeakerMute}
            aria-pressed={audio.speakerMuted}
            title={audio.speakerMuted ? 'Unmute system audio' : 'Mute system audio'}
          >
            <span className="mute-btn-icon">
              {audio.speakerMuted ? (
                <VolumeX size={14} strokeWidth={2} />
              ) : (
                <Volume2 size={14} strokeWidth={2} />
              )}
            </span>
            <span>{audio.speakerMuted ? 'Muted' : 'Audio'}</span>
          </button>

          <button
            type="button"
            className={`mute-toggle-btn ${
              !audio.hasMic ? '' : audio.micMuted ? 'is-muted' : 'is-live'
            }`}
            onClick={onToggleMicMute}
            disabled={!audio.hasMic}
            aria-pressed={audio.micMuted}
            title={
              !audio.hasMic
                ? 'No microphone detected'
                : audio.micMuted
                  ? 'Unmute microphone'
                  : 'Mute microphone'
            }
          >
            <span className="mute-btn-icon">
              {!audio.hasMic || audio.micMuted ? (
                <MicOff size={14} strokeWidth={2} />
              ) : (
                <Mic size={14} strokeWidth={2} />
              )}
            </span>
            <span>
              {!audio.hasMic ? 'No Mic' : audio.micMuted ? 'Mic Off' : 'Mic'}
            </span>
          </button>
        </div>
      </div>
    </section>
  );
};

export default ModeFocusMedia;
