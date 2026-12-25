import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  LayoutGrid,
  Timer,
} from 'lucide-react';
import { createDefaultSettings, createDefaultTutorialState } from '@shared/defaults';
import type {
  HotkeyConfig,
  NookSettings,
  NotchPosition,
  TutorialHighlightTarget,
  TutorialState,
  TutorialStepId,
} from '@shared/types';
import nookMascotIcon from '../../../assets/icons/nook-mascot.png';
import modeClipboardIcon from '../../../assets/icons/mode-clipboard.png';
import modeWorkspaceIcon from '../../../assets/icons/mode-workspace.png';

const TOTAL_STEPS = 4;
const CARD_POINTER_MAX_OFFSET = 196;

const PREVIEW_STEPS: ReadonlyArray<{
  highlight: TutorialHighlightTarget;
  pointerOffsetX: number;
}> = [
  { highlight: 'compact', pointerOffsetX: 0 },
  { highlight: 'mode-1', pointerOffsetX: -196 },
  { highlight: 'mode-2', pointerOffsetX: -136 },
  { highlight: 'controls', pointerOffsetX: 196 },
];

const STEP_INDICES: ReadonlyArray<TutorialStepId> = [0, 1, 2, 3];

function splitComboTokens(combo: string): string[] {
  return (combo || '')
    .split('+')
    .map((part) => part.trim())
    .filter(Boolean);
}

function formatKeyToken(token: string): string {
  const cleaned = token.trim();
  if (/^Numpad(\d)$/i.test(cleaned)) {
    return `Num ${cleaned.slice(-1)}`;
  }
  if (/^Left$/i.test(cleaned)) return '←';
  if (/^Up$/i.test(cleaned)) return '↑';
  if (/^Right$/i.test(cleaned)) return '→';
  if (/^Down$/i.test(cleaned)) return '↓';
  return cleaned;
}

const InlineCombo: React.FC<{ combo: string }> = ({ combo }) => {
  const tokens = splitComboTokens(combo);
  if (tokens.length === 0) return null;
  return (
    <span className="tutorial-inline-combo">
      {tokens.map((token, idx) => (
        <React.Fragment key={`${token}-${idx}`}>
          {idx > 0 && <span className="tutorial-inline-plus">+</span>}
          <kbd className="tutorial-inline-kbd">{formatKeyToken(token)}</kbd>
        </React.Fragment>
      ))}
    </span>
  );
};

interface SharedPrefixInfo {
  prefix: string;
  keys: string[];
}

function extractSharedPrefix(combos: string[]): SharedPrefixInfo | null {
  const parsed = combos.map((combo) => splitComboTokens(combo));
  if (parsed.some((tokens) => tokens.length < 2)) {
    return null;
  }
  const prefix = parsed[0].slice(0, -1).join('+');
  const allMatch = parsed.every((tokens) => tokens.slice(0, -1).join('+') === prefix);
  if (!allMatch || !prefix) {
    return null;
  }
  return {
    prefix,
    keys: parsed.map((tokens) => tokens[tokens.length - 1]),
  };
}

function resolveDockPrefix(hotkeys: HotkeyConfig): string {
  const shared = extractSharedPrefix([
    hotkeys.positionLeft || 'Ctrl+Alt+Left',
    hotkeys.positionTop || 'Ctrl+Alt+Up',
    hotkeys.positionRight || 'Ctrl+Alt+Right',
  ]);
  return shared?.prefix || 'Ctrl+Alt';
}

interface StepViewModel {
  icon: string;
  title: string;
  sentence: React.ReactNode;
  prompt: string;
  defaultDoneFeedback: string;
}

function buildStepViewModel(step: TutorialStepId, hotkeys: HotkeyConfig): StepViewModel {
  const toggleChord = hotkeys.toggleChord || 'Ctrl+Alt';

  switch (step) {
    case 0:
      return {
        icon: nookMascotIcon,
        title: 'Meet Nook',
        sentence: (
          <>Hover or click the pill at the top of your screen to open your workspace.</>
        ),
        prompt: 'Hover or click the pill above',
        defaultDoneFeedback: 'Opened!',
      };

    case 1: {
      const paste1 = hotkeys.paste1 || 'Alt+1';
      const paste2 = hotkeys.paste2 || 'Alt+2';
      const paste3 = hotkeys.paste3 || 'Alt+3';
      const shared = extractSharedPrefix([paste1, paste2, paste3]);

      const sentence = shared ? (
        <>
          Your last 3 copies stay ready above. Hold <InlineCombo combo={shared.prefix} /> and press{' '}
          <kbd className="tutorial-inline-kbd">{formatKeyToken(shared.keys[0])}</kbd>,{' '}
          <kbd className="tutorial-inline-kbd">{formatKeyToken(shared.keys[1])}</kbd>, or{' '}
          <kbd className="tutorial-inline-kbd">{formatKeyToken(shared.keys[2])}</kbd> to paste
          anywhere.
        </>
      ) : (
        <>
          Your last 3 copies stay ready above. Press <InlineCombo combo={paste1} />,{' '}
          <InlineCombo combo={paste2} />, or <InlineCombo combo={paste3} /> to paste anywhere.
        </>
      );

      return {
        icon: modeClipboardIcon,
        title: 'Paste in a flash',
        sentence,
        prompt: 'Copy anything (Ctrl+C) to see it land in Slot #1',
        defaultDoneFeedback: 'Captured in Slot #1!',
      };
    }

    case 2: {
      const mode1 = hotkeys.mode1 || 'Ctrl+Alt+1';
      const mode2 = hotkeys.mode2 || 'Ctrl+Alt+2';
      const mode3 = hotkeys.mode3 || 'Ctrl+Alt+3';
      const mode4 = hotkeys.mode4 || 'Ctrl+Alt+4';
      const shared = extractSharedPrefix([mode1, mode2, mode3, mode4]);
      const isSequential14 =
        shared !== null &&
        shared.keys[0] === '1' &&
        shared.keys[1] === '2' &&
        shared.keys[2] === '3' &&
        shared.keys[3] === '4';

      const sentence = isSequential14 ? (
        <>
          Snip screens, pick colors, control music and timers, or add tasks. Click any tab or press{' '}
          <InlineCombo combo={`${shared.prefix}+1–4`} />.
        </>
      ) : (
        <>
          Snip screens, pick colors, control music and timers, or add tasks. Click any tab or press{' '}
          <InlineCombo combo={mode1} />–<InlineCombo combo={mode4} />.
        </>
      );

      return {
        icon: modeWorkspaceIcon,
        title: 'Four modes, one strip',
        sentence,
        prompt: 'Click Workspace, Focus, or Tasks above',
        defaultDoneFeedback: 'Nice! All four modes are yours.',
      };
    }

    case 3:
    default: {
      const posLeft = hotkeys.positionLeft || 'Ctrl+Alt+Left';
      const posTop = hotkeys.positionTop || 'Ctrl+Alt+Up';
      const posRight = hotkeys.positionRight || 'Ctrl+Alt+Right';
      const shared = extractSharedPrefix([posLeft, posTop, posRight]);
      const isArrowTriplet =
        shared !== null &&
        /^Left$/i.test(shared.keys[0]) &&
        /^Up$/i.test(shared.keys[1]) &&
        /^Right$/i.test(shared.keys[2]);

      const sentence = isArrowTriplet ? (
        <>
          Dock Nook to the left, top, or right edge with{' '}
          <InlineCombo combo={`${shared.prefix}+Arrows`} />, or tap{' '}
          <InlineCombo combo={toggleChord} /> to hide it.
        </>
      ) : (
        <>
          Dock Nook to the left, top, or right edge with <InlineCombo combo={posLeft} /> /{' '}
          <InlineCombo combo={posTop} /> / <InlineCombo combo={posRight} />, or tap{' '}
          <InlineCombo combo={toggleChord} /> to hide it.
        </>
      );

      return {
        icon: nookMascotIcon,
        title: 'Move or hide anytime',
        sentence,
        prompt: `Try moving edges or tap ${toggleChord} — then click Done`,
        defaultDoneFeedback: "You're all set!",
      };
    }
  }
}

const TutorialStepVisual: React.FC<{
  step: TutorialStepId;
  hotkeys: HotkeyConfig;
}> = ({ step, hotkeys }) => {
  if (step === 0) {
    return (
      <div className="tutorial-visual-stage is-meet" aria-hidden="true">
        <div className="vis-meet-edge" />

        <div className="vis-meet-notch">
          <div className="vis-meet-compact">
            <span className="vis-meet-dot" />
            <span className="vis-meet-bar" />
            <span className="vis-meet-pill-tag" />
          </div>

          <div className="vis-meet-expanded">
            <div className="vis-meet-exp-header">
              <div className="vis-meet-exp-tabs">
                <span className="vis-meet-exp-tab is-active" />
                <span className="vis-meet-exp-tab" />
                <span className="vis-meet-exp-tab" />
                <span className="vis-meet-exp-tab" />
              </div>
              <div className="vis-meet-exp-ctrls">
                <span className="vis-meet-exp-ctrl" />
                <span className="vis-meet-exp-ctrl" />
              </div>
            </div>

            <div className="vis-meet-exp-cards">
              <div className="vis-meet-exp-card">
                <span className="vis-meet-line is-accent" />
                <span className="vis-meet-line is-short" />
              </div>
              <div className="vis-meet-exp-card">
                <span className="vis-meet-line" />
                <span className="vis-meet-line is-short" />
              </div>
              <div className="vis-meet-exp-card">
                <span className="vis-meet-line" />
                <span className="vis-meet-line is-short" />
              </div>
            </div>
          </div>
        </div>

        <svg
          className="vis-meet-cursor"
          width="14"
          height="16"
          viewBox="0 0 14 16"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            d="M1.5 1.2L1.5 13.4L4.7 10.4L7.1 14.8L9.2 13.7L6.8 9.4L11.4 9.1L1.5 1.2Z"
            fill="#F6F4EF"
            stroke="#10100F"
            strokeWidth="1.25"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    );
  }

  if (step === 1) {
    const pasteTokens = splitComboTokens(hotkeys.paste1 || 'Alt+1');
    const displayTokens = pasteTokens.length > 0 ? pasteTokens : ['Alt', '1'];

    return (
      <div className="tutorial-visual-stage is-paste" aria-hidden="true">
        <div className="vis-paste-keys">
          {displayTokens.map((token, idx) => (
            <React.Fragment key={`${token}-${idx}`}>
              {idx > 0 && <span className="vis-paste-plus">+</span>}
              <span className="vis-paste-key">{formatKeyToken(token)}</span>
            </React.Fragment>
          ))}
        </div>

        <span className="vis-paste-arrow">
          <ArrowRight size={13} strokeWidth={2.2} />
        </span>

        <div className="vis-clip-stack">
          <div className="vis-clip-slot is-slot-1">
            <span className="vis-clip-num">1</span>
            <span className="vis-clip-lines">
              <span className="vis-clip-bar is-long" />
            </span>
            <span className="vis-clip-check">
              <Check size={8} strokeWidth={3} />
            </span>
          </div>
          <div className="vis-clip-slot is-slot-2">
            <span className="vis-clip-num">2</span>
            <span className="vis-clip-lines">
              <span className="vis-clip-bar is-mid" />
            </span>
          </div>
          <div className="vis-clip-slot is-slot-3">
            <span className="vis-clip-num">3</span>
            <span className="vis-clip-lines">
              <span className="vis-clip-bar is-short" />
            </span>
          </div>
        </div>
      </div>
    );
  }

  if (step === 2) {
    return (
      <div className="tutorial-visual-stage is-modes" aria-hidden="true">
        <div className="vis-modes-strip">
          <div className="vis-modes-capsule" />
          <div className="vis-modes-grid">
            <span className="vis-mode-tab is-tab-1">
              <ClipboardList size={11} strokeWidth={2.1} />
              <span>Clipboard</span>
            </span>
            <span className="vis-mode-tab is-tab-2">
              <LayoutGrid size={11} strokeWidth={2.1} />
              <span>Workspace</span>
            </span>
            <span className="vis-mode-tab is-tab-3">
              <Timer size={11} strokeWidth={2.1} />
              <span>Focus</span>
            </span>
            <span className="vis-mode-tab is-tab-4">
              <CheckSquare size={11} strokeWidth={2.1} />
              <span>Tasks</span>
            </span>
          </div>
        </div>
      </div>
    );
  }

  const dockPrefix = resolveDockPrefix(hotkeys);

  return (
    <div className="tutorial-visual-stage is-dock" aria-hidden="true">
      <div className="vis-monitor">
        <div className="vis-monitor-screen">
          <span className="vis-monitor-tick is-top" />
          <span className="vis-monitor-tick is-left" />
          <span className="vis-monitor-tick is-right" />
          <div className="vis-monitor-desk-card is-a" />
          <div className="vis-monitor-desk-card is-b" />
          <span className="vis-monitor-pill" />
        </div>
        <div className="vis-monitor-neck" />
        <div className="vis-monitor-base" />
      </div>

      <div className="vis-dock-keys-wrap">
        <span className="vis-dock-prefix">{dockPrefix}</span>
        <div className="vis-dock-arrows">
          <span className="vis-dock-key is-left">
            <ArrowLeft size={11} strokeWidth={2.3} />
          </span>
          <span className="vis-dock-key is-top">
            <ArrowUp size={11} strokeWidth={2.3} />
          </span>
          <span className="vis-dock-key is-right">
            <ArrowRight size={11} strokeWidth={2.3} />
          </span>
        </div>
      </div>
    </div>
  );
};

function readPreviewParams(): {
  step: TutorialStepId;
  theme: 'light' | 'dark';
  completed: boolean;
  position: NotchPosition;
} {
  if (typeof window === 'undefined') {
    return { step: 0, theme: 'light', completed: false, position: 'top' };
  }
  const params = new URLSearchParams(window.location.search);
  const rawStep = Number(params.get('step'));
  const step: TutorialStepId =
    Number.isFinite(rawStep) && rawStep >= 0 && rawStep <= 3
      ? (Math.round(rawStep) as TutorialStepId)
      : 0;
  const theme = params.get('theme') === 'dark' ? 'dark' : 'light';
  const completed = params.get('completed') === '1' || params.get('completed') === 'true';
  const rawPos = params.get('position');
  const position: NotchPosition =
    rawPos === 'left' || rawPos === 'right' || rawPos === 'top' ? rawPos : 'top';
  return { step, theme, completed, position };
}

function createPreviewInitialTutorial(step: TutorialStepId, completed: boolean): TutorialState {
  const meta = PREVIEW_STEPS[step] ?? PREVIEW_STEPS[0];
  return {
    ...createDefaultTutorialState(),
    active: true,
    step,
    totalSteps: TOTAL_STEPS,
    stepCompleted: completed,
    stepFeedback: null,
    highlight: meta.highlight,
    pointerOffsetX: meta.pointerOffsetX,
  };
}

export const TutorialOverlay: React.FC = () => {
  const api = typeof window !== 'undefined' ? window.nook : undefined;
  const previewInit = useMemo(() => (api ? null : readPreviewParams()), [api]);

  const [tutorial, setTutorial] = useState<TutorialState>(() =>
    api
      ? createDefaultTutorialState()
      : createPreviewInitialTutorial(previewInit?.step ?? 0, previewInit?.completed ?? false),
  );
  const [settings, setSettings] = useState<NookSettings>(() => {
    const base = createDefaultSettings();
    if (!api && previewInit) {
      return { ...base, theme: previewInit.theme, position: previewInit.position };
    }
    return base;
  });
  const [notchPosition, setNotchPosition] = useState<NotchPosition>(
    () => previewInit?.position ?? 'top',
  );
  const [completedSteps, setCompletedSteps] = useState<ReadonlySet<TutorialStepId>>(() =>
    !api && previewInit?.completed ? new Set([previewInit.step]) : new Set(),
  );

  useEffect(() => {
    if (!tutorial.active) {
      setCompletedSteps(new Set());
      return;
    }
    if (tutorial.stepCompleted) {
      setCompletedSteps((prev) => {
        if (prev.has(tutorial.step)) return prev;
        const next = new Set(prev);
        next.add(tutorial.step);
        return next;
      });
    }
  }, [tutorial.active, tutorial.step, tutorial.stepCompleted]);

  useEffect(() => {
    if (!api) return;
    let active = true;

    if (typeof api.getSnapshot === 'function') {
      api
        .getSnapshot()
        .then((snap) => {
          if (!active || !snap) return;
          if (snap.tutorial) setTutorial(snap.tutorial);
          if (snap.settings) setSettings(snap.settings);
          if (snap.runtime?.position) setNotchPosition(snap.runtime.position);
        })
        .catch(() => {});
    } else {
      api
        .getTutorial()
        .then((next) => {
          if (active && next) setTutorial(next);
        })
        .catch(() => {});

      api
        .getSettings()
        .then((next) => {
          if (active && next) {
            setSettings(next);
            if (next.position) setNotchPosition(next.position);
          }
        })
        .catch(() => {});
    }

    const unsubscribers = [
      api.onTutorialChanged((next) => setTutorial(next)),
      api.onSettingsChanged((next) => {
        setSettings(next);
        if (next?.position) setNotchPosition(next.position);
      }),
      ...(typeof api.onRuntimeChanged === 'function'
        ? [
            api.onRuntimeChanged((next) => {
              if (next?.position) setNotchPosition(next.position);
            }),
          ]
        : []),
    ];

    return () => {
      active = false;
      for (const unsub of unsubscribers) {
        try {
          unsub();
        } catch {
          // ignore cleanup failure
        }
      }
    };
  }, [api]);

  const setPreviewStep = useCallback((nextStep: TutorialStepId) => {
    const meta = PREVIEW_STEPS[nextStep] ?? PREVIEW_STEPS[0];
    setTutorial((prev) => ({
      ...prev,
      active: true,
      step: nextStep,
      totalSteps: TOTAL_STEPS,
      stepCompleted: false,
      stepFeedback: null,
      highlight: meta.highlight,
      pointerOffsetX: meta.pointerOffsetX,
    }));
  }, []);

  const handleNext = useCallback(() => {
    if (api) {
      api
        .nextTutorialStep()
        .then((next) => setTutorial(next))
        .catch(() => {});
      return;
    }
    const nextStep = Math.min(TOTAL_STEPS - 1, tutorial.step + 1) as TutorialStepId;
    setPreviewStep(nextStep);
  }, [api, setPreviewStep, tutorial.step]);

  const handlePrev = useCallback(() => {
    if (api) {
      api
        .prevTutorialStep()
        .then((next) => setTutorial(next))
        .catch(() => {});
      return;
    }
    const prevStep = Math.max(0, tutorial.step - 1) as TutorialStepId;
    setPreviewStep(prevStep);
  }, [api, setPreviewStep, tutorial.step]);

  const handleGoTo = useCallback(
    (targetStep: TutorialStepId) => {
      if (api) {
        api
          .goToTutorialStep(targetStep)
          .then((next) => setTutorial(next))
          .catch(() => {});
        return;
      }
      setPreviewStep(targetStep);
    },
    [api, setPreviewStep],
  );

  const handleFinish = useCallback(() => {
    if (api) {
      api
        .finishTutorial()
        .then((next) => setTutorial(next))
        .catch(() => {});
      return;
    }
    setTutorial((prev) => ({
      ...prev,
      stepCompleted: true,
      stepFeedback: "You're all set!",
    }));
  }, [api]);

  const handleSkip = useCallback(() => {
    if (api) {
      api
        .skipTutorial()
        .then((next) => setTutorial(next))
        .catch(() => {});
      return;
    }
    setPreviewStep(0);
  }, [api, setPreviewStep]);

  const totalSteps = Math.max(1, Math.min(TOTAL_STEPS, tutorial.totalSteps || TOTAL_STEPS));
  const currentStep = Math.max(0, Math.min(TOTAL_STEPS - 1, tutorial.step)) as TutorialStepId;
  const isFirstStep = currentStep === 0;
  const isLastStep = currentStep >= totalSteps - 1;
  const theme = settings.theme === 'dark' ? 'dark' : 'light';
  const pointerFaded = notchPosition !== 'top';

  const clampedOffsetX = Math.max(
    -CARD_POINTER_MAX_OFFSET,
    Math.min(CARD_POINTER_MAX_OFFSET, Math.round(tutorial.pointerOffsetX || 0)),
  );

  const viewModel = useMemo(
    () => buildStepViewModel(currentStep, settings.hotkeys),
    [currentStep, settings.hotkeys],
  );

  return (
    <div className="tutorial-stage" data-theme={theme}>
      <section
        className={`tutorial-card${api && !tutorial.active ? ' is-inactive' : ''}`}
        aria-label={`Nook guided walkthrough step ${currentStep + 1} of ${totalSteps}`}
      >
        {/* Sliding Upward Pointer Arrow synced to live top Notch target */}
        <div className="tutorial-pointer-track" aria-hidden="true">
          <div
            className={`tutorial-pointer${pointerFaded ? ' is-faded' : ''}`}
            style={{ transform: `translateX(${clampedOffsetX}px)` }}
          >
            <svg
              width="20"
              height="12"
              viewBox="0 0 20 12"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className="tutorial-pointer-svg"
            >
              <path d="M 1 12 L 10 1.8 L 19 12 Z" className="tutorial-pointer-fill" />
              <path
                d="M 0 10.25 L 1.75 10.25 L 10 1.6 L 18.25 10.25 L 20 10.25"
                className="tutorial-pointer-stroke"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </div>

        {/* Top Bar: 4 Segmented Progress Bars + Quiet Skip */}
        <header className="tutorial-topbar">
          <div className="tutorial-segments" role="tablist" aria-label="Walkthrough progress">
            {STEP_INDICES.slice(0, totalSteps).map((idx) => {
              const isCurrent = idx === currentStep;
              const isCompleted = !isCurrent && (idx < currentStep || completedSteps.has(idx));
              return (
                <button
                  key={idx}
                  type="button"
                  role="tab"
                  aria-selected={isCurrent}
                  aria-label={`Go to step ${idx + 1} of ${totalSteps}`}
                  className={`tutorial-segment${isCurrent ? ' is-active' : ''}${
                    isCompleted ? ' is-completed' : ''
                  }`}
                  onClick={() => handleGoTo(idx)}
                >
                  <span className="tutorial-segment-bar" />
                </button>
              );
            })}
          </div>

          <button
            type="button"
            className="tutorial-skip-btn"
            onClick={handleSkip}
            title="Skip walkthrough"
            aria-label="Skip walkthrough"
          >
            Skip
          </button>
        </header>

        {/* Dedicated 68px Matte Obsidian Animated Micro-Stage */}
        <TutorialStepVisual step={currentStep} hotkeys={settings.hotkeys} />

        {/* Copy Block: Smooth fade-up on step transition */}
        <div className="tutorial-copy-block" key={currentStep}>
          <div className="tutorial-title-row">
            <img
              src={viewModel.icon}
              alt=""
              className="tutorial-step-icon"
              draggable={false}
            />
            <h1 className="tutorial-title">{viewModel.title}</h1>
          </div>
          <p className="tutorial-desc">{viewModel.sentence}</p>
        </div>

        {/* Quiet Live Hands-On Interactive Bar */}
        <div
          className={`tutorial-action-pill${tutorial.stepCompleted ? ' is-completed' : ''}`}
          role="status"
          aria-live="polite"
        >
          {tutorial.stepCompleted ? (
            <span className="tutorial-pill-check" aria-hidden="true">
              <Check size={10} strokeWidth={2.9} />
            </span>
          ) : (
            <span className="tutorial-pill-dot" aria-hidden="true" />
          )}
          <span className="tutorial-pill-text">
            {tutorial.stepCompleted
              ? tutorial.stepFeedback || viewModel.defaultDoneFeedback
              : viewModel.prompt}
          </span>
        </div>

        {/* Clean Footer: Step Label on Left + Back / Next / Done on Right */}
        <footer className="tutorial-footer">
          <span className="tutorial-step-counter">
            Step {currentStep + 1} of {totalSteps}
          </span>

          <div className="tutorial-nav-actions">
            {!isFirstStep && (
              <button
                type="button"
                className="tutorial-btn tutorial-btn-secondary"
                onClick={handlePrev}
              >
                <ChevronLeft size={13} strokeWidth={2.2} />
                <span>Back</span>
              </button>
            )}

            {isLastStep ? (
              <button
                type="button"
                className="tutorial-btn tutorial-btn-primary"
                onClick={handleFinish}
              >
                <Check size={13} strokeWidth={2.5} />
                <span>Done</span>
              </button>
            ) : (
              <button
                type="button"
                className="tutorial-btn tutorial-btn-primary"
                onClick={handleNext}
              >
                <span>Next</span>
                <ChevronRight size={13} strokeWidth={2.2} />
              </button>
            )}
          </div>
        </footer>
      </section>
    </div>
  );
};

export default TutorialOverlay;
