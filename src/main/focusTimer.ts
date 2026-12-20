import { DEFAULT_SETTINGS, createDefaultFocusState } from '../shared/defaults';
import type { FocusPhase, FocusTimerState } from '../shared/types';

export interface FocusTimerOptions {
  focusMinutes?: number;
  breakMinutes?: number;
  onChange?: (state: FocusTimerState) => void;
  onPhaseComplete?: (
    completedPhase: FocusPhase,
    nextPhase: FocusPhase,
    state: FocusTimerState
  ) => void;
}

function clampMinutes(value: number, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.round(value)));
}

export class FocusTimerEngine {
  private focusMinutes: number;
  private breakMinutes: number;
  private state: FocusTimerState;
  private interval: NodeJS.Timeout | null = null;
  private readonly onChange?: (state: FocusTimerState) => void;
  private readonly onPhaseComplete?: (
    completedPhase: FocusPhase,
    nextPhase: FocusPhase,
    state: FocusTimerState
  ) => void;

  constructor(options: FocusTimerOptions = {}) {
    this.focusMinutes = clampMinutes(
      options.focusMinutes ?? DEFAULT_SETTINGS.focusMinutes,
      1,
      180,
      DEFAULT_SETTINGS.focusMinutes
    );
    this.breakMinutes = clampMinutes(
      options.breakMinutes ?? DEFAULT_SETTINGS.breakMinutes,
      1,
      60,
      DEFAULT_SETTINGS.breakMinutes
    );
    this.onChange = options.onChange;
    this.onPhaseComplete = options.onPhaseComplete;
    this.state = createDefaultFocusState(this.focusMinutes);
  }

  getState(): FocusTimerState {
    return { ...this.state };
  }

  getDurations(): { focusMinutes: number; breakMinutes: number } {
    return {
      focusMinutes: this.focusMinutes,
      breakMinutes: this.breakMinutes,
    };
  }

  start(): FocusTimerState {
    if (this.state.status === 'running') {
      return this.getState();
    }
    if (this.state.remainingSeconds <= 0) {
      const total = this.durationSecondsFor(this.state.phase);
      this.state.totalSeconds = total;
      this.state.remainingSeconds = total;
    }

    this.state.status = 'running';
    this.startTicker();
    this.emitChange();
    return this.getState();
  }

  pause(): FocusTimerState {
    if (this.state.status !== 'running') {
      return this.getState();
    }
    this.stopTicker();
    this.state.status = 'paused';
    this.emitChange();
    return this.getState();
  }

  reset(): FocusTimerState {
    this.stopTicker();
    const total = this.durationSecondsFor(this.state.phase);
    this.state = {
      ...this.state,
      status: 'idle',
      totalSeconds: total,
      remainingSeconds: total,
    };
    this.emitChange();
    return this.getState();
  }

  skipPhase(): FocusTimerState {
    this.stopTicker();
    const nextPhase: FocusPhase = this.state.phase === 'focus' ? 'break' : 'focus';
    const total = this.durationSecondsFor(nextPhase);
    this.state = {
      ...this.state,
      phase: nextPhase,
      status: 'idle',
      totalSeconds: total,
      remainingSeconds: total,
    };
    this.emitChange();
    return this.getState();
  }

  setDurations(focusMinutes: number, breakMinutes: number): FocusTimerState {
    this.focusMinutes = clampMinutes(focusMinutes, 1, 180, this.focusMinutes);
    this.breakMinutes = clampMinutes(breakMinutes, 1, 60, this.breakMinutes);

    if (this.state.status === 'idle') {
      const total = this.durationSecondsFor(this.state.phase);
      this.state = {
        ...this.state,
        totalSeconds: total,
        remainingSeconds: total,
      };
    }

    this.emitChange();
    return this.getState();
  }

  dispose(): void {
    this.stopTicker();
  }

  private durationSecondsFor(phase: FocusPhase): number {
    return (phase === 'focus' ? this.focusMinutes : this.breakMinutes) * 60;
  }

  private startTicker(): void {
    this.stopTicker();
    this.interval = setInterval(() => {
      this.tick();
    }, 1000);
  }

  private stopTicker(): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
  }

  private tick(): void {
    if (this.state.status !== 'running') {
      this.stopTicker();
      return;
    }

    if (this.state.remainingSeconds > 1) {
      this.state.remainingSeconds -= 1;
      this.emitChange();
      return;
    }

    // Current phase reached 00:00 — complete and auto-switch to next phase
    this.stopTicker();
    const completedPhase = this.state.phase;
    const nextPhase: FocusPhase = completedPhase === 'focus' ? 'break' : 'focus';
    const nextCompletedSessions =
      completedPhase === 'focus'
        ? this.state.completedSessions + 1
        : this.state.completedSessions;
    const nextTotalSeconds = this.durationSecondsFor(nextPhase);

    this.state = {
      phase: nextPhase,
      status: 'idle',
      totalSeconds: nextTotalSeconds,
      remainingSeconds: nextTotalSeconds,
      completedSessions: nextCompletedSessions,
    };

    this.emitChange();
    if (this.onPhaseComplete) {
      try {
        this.onPhaseComplete(completedPhase, nextPhase, this.getState());
      } catch (err) {
        console.error('[FocusTimerEngine] onPhaseComplete error:', err);
      }
    }
  }

  private emitChange(): void {
    if (this.onChange) {
      try {
        this.onChange(this.getState());
      } catch (err) {
        console.error('[FocusTimerEngine] onChange error:', err);
      }
    }
  }
}
