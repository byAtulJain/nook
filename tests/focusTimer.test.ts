import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FocusTimerEngine } from '../src/main/focusTimer';
import type { FocusPhase, FocusTimerState } from '../src/shared/types';

describe('FocusTimerEngine', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('initializes with configured focus minutes in idle state', () => {
    const engine = new FocusTimerEngine({ focusMinutes: 25, breakMinutes: 5 });
    expect(engine.getState()).toEqual({
      phase: 'focus',
      status: 'idle',
      remainingSeconds: 1500,
      totalSeconds: 1500,
      completedSessions: 0,
    });
    engine.dispose();
  });

  it('counts down at 1 Hz, pauses, resumes, and resets cleanly', () => {
    const snapshots: FocusTimerState[] = [];
    const engine = new FocusTimerEngine({
      focusMinutes: 1,
      breakMinutes: 1,
      onChange: (s) => snapshots.push(s),
    });

    engine.start();
    expect(engine.getState().status).toBe('running');

    vi.advanceTimersByTime(3000);
    expect(engine.getState().remainingSeconds).toBe(57);

    engine.pause();
    expect(engine.getState().status).toBe('paused');

    vi.advanceTimersByTime(5000);
    expect(engine.getState().remainingSeconds).toBe(57);

    engine.start();
    vi.advanceTimersByTime(2000);
    expect(engine.getState().remainingSeconds).toBe(55);

    const resetState = engine.reset();
    expect(resetState).toEqual({
      phase: 'focus',
      status: 'idle',
      remainingSeconds: 60,
      totalSeconds: 60,
      completedSessions: 0,
    });
    expect(snapshots.length).toBeGreaterThan(5);
    engine.dispose();
  });

  it('completes focus phase, increments completedSessions, fires callback, and auto-switches to break', () => {
    const completions: Array<{ completed: FocusPhase; next: FocusPhase; count: number }> = [];
    const engine = new FocusTimerEngine({
      focusMinutes: 1,
      breakMinutes: 2,
      onPhaseComplete: (completed, next, state) => {
        completions.push({ completed, next, count: state.completedSessions });
      },
    });

    engine.start();
    vi.advanceTimersByTime(60_000);

    expect(completions).toEqual([{ completed: 'focus', next: 'break', count: 1 }]);
    expect(engine.getState()).toEqual({
      phase: 'break',
      status: 'idle',
      remainingSeconds: 120,
      totalSeconds: 120,
      completedSessions: 1,
    });

    // Running break to completion returns to focus without incrementing completedSessions
    engine.start();
    vi.advanceTimersByTime(120_000);

    expect(completions).toEqual([
      { completed: 'focus', next: 'break', count: 1 },
      { completed: 'break', next: 'focus', count: 1 },
    ]);
    expect(engine.getState()).toEqual({
      phase: 'focus',
      status: 'idle',
      remainingSeconds: 60,
      totalSeconds: 60,
      completedSessions: 1,
    });
    engine.dispose();
  });

  it('skips phases without incrementing completedSessions', () => {
    const engine = new FocusTimerEngine({ focusMinutes: 20, breakMinutes: 5 });

    engine.start();
    vi.advanceTimersByTime(5000);
    const afterSkipToBreak = engine.skipPhase();
    expect(afterSkipToBreak).toEqual({
      phase: 'break',
      status: 'idle',
      remainingSeconds: 300,
      totalSeconds: 300,
      completedSessions: 0,
    });

    const afterSkipToFocus = engine.skipPhase();
    expect(afterSkipToFocus).toEqual({
      phase: 'focus',
      status: 'idle',
      remainingSeconds: 1200,
      totalSeconds: 1200,
      completedSessions: 0,
    });
    engine.dispose();
  });

  it('updates durations immediately when idle, clamps bounds, and does not disrupt an active countdown', () => {
    const engine = new FocusTimerEngine({ focusMinutes: 25, breakMinutes: 5 });

    const idleUpdated = engine.setDurations(45, 10);
    expect(idleUpdated.totalSeconds).toBe(45 * 60);
    expect(idleUpdated.remainingSeconds).toBe(45 * 60);

    // Clamping extremes
    engine.setDurations(0, 999);
    expect(engine.getDurations()).toEqual({ focusMinutes: 1, breakMinutes: 60 });
    expect(engine.getState().remainingSeconds).toBe(60);

    // Start running then change duration — active countdown stays uninterrupted until reset
    engine.start();
    vi.advanceTimersByTime(10_000);
    engine.setDurations(15, 3);
    expect(engine.getState().status).toBe('running');
    expect(engine.getState().remainingSeconds).toBe(50);

    const afterReset = engine.reset();
    expect(afterReset.totalSeconds).toBe(15 * 60);
    expect(afterReset.remainingSeconds).toBe(15 * 60);
    engine.dispose();
  });
});
