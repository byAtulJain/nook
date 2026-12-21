import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { createDefaultSettings, createDefaultTutorialState } from '@shared/defaults';
import type {
  HotkeyConfig,
  NookSettings,
  TutorialHighlightTarget,
  TutorialState,
  TutorialStepId,
} from '@shared/types';
import nookMascotIcon from '../../../assets/icons/nook-mascot.png';
import modeClipboardIcon from '../../../assets/icons/mode-clipboard.png';
import modeWorkspaceIcon from '../../../assets/icons/mode-workspace.png';
import modeFocusIcon from '../../../assets/icons/mode-focus.png';
import modeTasksIcon from '../../../assets/icons/mode-tasks.png';

const CARD_POINTER_MAX_OFFSET = 196;

const PREVIEW_STEPS: ReadonlyArray<{
  highlight: TutorialHighlightTarget;
  pointerOffsetX: number;
}> = [
  { highlight: 'compact', pointerOffsetX: 0 },
  { highlight: 'mode-1', pointerOffsetX: -162 },
  { highlight: 'mode-2', pointerOffsetX: -88 },
  { highlight: 'mode-3', pointerOffsetX: -36 },
  { highlight: 'mode-4', pointerOffsetX: 28 },
  { highlight: 'controls', pointerOffsetX: 205 },
];

interface ShortcutBadge {
  combo: string;
  label: string;
}

interface StepCopy {
  icon: string;
  title: string;
  description: string;
  shortcuts: ShortcutBadge[];
  prompt: string;
  defaultDoneFeedback: string;
}

function splitComboTokens(combo: string): string[] {
  return combo
    .split('+')
    .map((part) => part.trim())
    .filter(Boolean);
}

function formatQuickPasteCombo(hotkeys: HotkeyConfig): string {
  const parts = [hotkeys.paste1, hotkeys.paste2, hotkeys.paste3].map((v) =>
    splitComboTokens(v || ''),
  );
  if (parts.every((p) => p.length >= 2)) {
    const prefix = parts[0].slice(0, -1).join('+');
    const samePrefix =
      parts[1].slice(0, -1).join('+') === prefix &&
      parts[2].slice(0, -1).join('+') === prefix;
    if (samePrefix) {
      const keys = parts.map((p) => p[p.length - 1]);
      if (keys[0] === '1' && keys[1] === '2' && keys[2] === '3') {
        return `${prefix}+1–3`;
      }
      if (keys[0] === 'Numpad1' && keys[1] === 'Numpad2' && keys[2] === 'Numpad3') {
        return `${prefix}+Num 1–3`;
      }
    }
  }
  return hotkeys.paste1 || 'Alt+Shift+1';
}

const KeycapGroup: React.FC<{ combo: string }> = ({ combo }) => {
  const tokens = splitComboTokens(combo);
  if (tokens.length === 0) return null;
  return (
    <span className="tutorial-kbd-group">
      {tokens.map((token, idx) => (
        <React.Fragment key={`${token}-${idx}`}>
          {idx > 0 && <span className="tutorial-kbd-plus">+</span>}
          <kbd className="tutorial-kbd">{token}</kbd>
        </React.Fragment>
      ))}
    </span>
  );
};

function buildStepCopy(step: TutorialStepId, hotkeys: HotkeyConfig): StepCopy {
  const quickPaste = formatQuickPasteCombo(hotkeys);
  const toggleChord = hotkeys.toggleChord || 'Ctrl+Alt';
  const mode1 = hotkeys.mode1 || 'Alt+1';
  const mode2 = hotkeys.mode2 || 'Alt+2';
  const mode3 = hotkeys.mode3 || 'Alt+3';
  const mode4 = hotkeys.mode4 || 'Alt+4';

  switch (step) {
    case 0:
      return {
        icon: nookMascotIcon,
        title: 'Meet Your Nook Notch',
        description:
          'Nook rests cleanly at the top edge of your display — hover or click the dark pill above to open your four workspaces.',
        shortcuts: [
          { combo: mode1, label: 'Open Notch' },
          { combo: toggleChord, label: 'Hide / Show' },
        ],
        prompt: 'Try it: Hover or click the dark pill above to open Nook',
        defaultDoneFeedback: 'Nice! You opened Nook.',
      };
    case 1:
      return {
        icon: modeClipboardIcon,
        title: 'Clipboard Vault',
        description:
          'Copied text, images, and files land in your top 3 slots. Click any card or press a quick-paste shortcut to paste right back.',
        shortcuts: [
          { combo: mode1, label: 'Clipboard' },
          { combo: quickPaste, label: 'Quick Paste' },
        ],
        prompt: 'Try it: Copy any text (Ctrl+C) to see Slot #1 update, or click Next',
        defaultDoneFeedback: 'Captured into Slot #1!',
      };
    case 2:
      return {
        icon: modeWorkspaceIcon,
        title: 'Workspace & Capture',
        description:
          'Switch open windows, launch pinned apps, grab region snips, or sample any screen pixel hex color without leaving your app.',
        shortcuts: [{ combo: mode2, label: 'Workspace & Capture' }],
        prompt: `Try it: Click tab 2 or press ${mode2} to explore Capture & Apps`,
        defaultDoneFeedback: 'Workspace active!',
      };
    case 3:
      return {
        icon: modeFocusIcon,
        title: 'Focus, Media & Audio',
        description:
          'Start a Pomodoro timer, view live album posters, control playback, and adjust volume or mic mute from one shelf.',
        shortcuts: [{ combo: mode3, label: 'Focus & Media' }],
        prompt: `Try it: Click tab 3 or press ${mode3} — try starting Focus or playing music`,
        defaultDoneFeedback: 'Focus & Media ready!',
      };
    case 4:
      return {
        icon: modeTasksIcon,
        title: 'Quick Tasks Checklist',
        description:
          'Jot down quick tasks right inside the Notch without switching windows. Press Enter to save and Esc to return to your work.',
        shortcuts: [
          { combo: mode4, label: 'Tasks' },
          { combo: 'Enter', label: 'Save Task' },
        ],
        prompt: `Try it: Click tab 4 or press ${mode4} and type a task right inside the Notch`,
        defaultDoneFeedback: 'Task added to your Notch!',
      };
    case 5:
    default:
      return {
        icon: nookMascotIcon,
        title: 'Pin, Hide & Dashboard',
        description:
          'Use these top-right controls to pin Nook open, open the full Dashboard, collapse the drawer, or tuck Nook out of sight.',
        shortcuts: [
          { combo: toggleChord, label: 'Hide / Show' },
          { combo: 'Esc', label: 'Collapse' },
        ],
        prompt: `Press bare ${toggleChord} anytime to hide or show Nook without interrupting your work`,
        defaultDoneFeedback: 'You are all set!',
      };
  }
}

function createPreviewInitialTutorial(): TutorialState {
  return {
    ...createDefaultTutorialState(),
    active: true,
    step: 0,
    totalSteps: 6,
    highlight: PREVIEW_STEPS[0].highlight,
    pointerOffsetX: PREVIEW_STEPS[0].pointerOffsetX,
  };
}

export const TutorialOverlay: React.FC = () => {
  const api = typeof window !== 'undefined' ? window.nook : undefined;

  const [tutorial, setTutorial] = useState<TutorialState>(() =>
    api ? createDefaultTutorialState() : createPreviewInitialTutorial(),
  );
  const [settings, setSettings] = useState<NookSettings>(() => createDefaultSettings());

  useEffect(() => {
    if (!api) return;
    let active = true;

    api
      .getTutorial()
      .then((next) => {
        if (active && next) setTutorial(next);
      })
      .catch(() => {});

    api
      .getSettings()
      .then((next) => {
        if (active && next) setSettings(next);
      })
      .catch(() => {});

    const unsubscribers = [
      api.onTutorialChanged((next) => setTutorial(next)),
      api.onSettingsChanged((next) => setSettings(next)),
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
    const nextStep = Math.min(5, tutorial.step + 1) as TutorialStepId;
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
      stepFeedback: 'Tour finished!',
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

  const totalSteps = Math.max(1, tutorial.totalSteps || 6);
  const currentStep = Math.max(0, Math.min(5, tutorial.step)) as TutorialStepId;
  const isFirstStep = currentStep === 0;
  const isLastStep = currentStep >= totalSteps - 1;

  const clampedOffsetX = Math.max(
    -CARD_POINTER_MAX_OFFSET,
    Math.min(CARD_POINTER_MAX_OFFSET, Math.round(tutorial.pointerOffsetX || 0)),
  );

  const copy = useMemo(
    () => buildStepCopy(currentStep, settings.hotkeys),
    [currentStep, settings.hotkeys],
  );

  const stepIndices: TutorialStepId[] = [0, 1, 2, 3, 4, 5];

  return (
    <div className="tutorial-stage">
      <section
        className={`tutorial-card${api && !tutorial.active ? ' is-inactive' : ''}`}
        aria-label={`Interactive Nook guide step ${currentStep + 1} of ${totalSteps}`}
      >
        {/* Sliding Upward Pointer Arrow anchored cleanly to the card top edge */}
        <div className="tutorial-pointer-track" aria-hidden="true">
          <div
            className="tutorial-pointer"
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
              <path d="M 1 12 L 10 1.8 L 19 12 Z" fill="#F6F4EF" />
              <path
                d="M 0 10.25 L 1.75 10.25 L 10 1.6 L 18.25 10.25 L 20 10.25"
                stroke="#C85A32"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </div>

        {/* Top Row: Step Badge + Mode Icon + Title + Skip */}
        <header className="tutorial-header">
          <div className="tutorial-header-left">
            <span className="tutorial-step-badge">
              {currentStep + 1} / {totalSteps}
            </span>
            <img
              src={copy.icon}
              alt=""
              className="tutorial-step-icon"
              draggable={false}
            />
            <h1 className="tutorial-title">{copy.title}</h1>
          </div>

          <button
            type="button"
            className="tutorial-skip-btn"
            onClick={handleSkip}
            title="Skip hands-on tour"
            aria-label="Skip hands-on tour"
          >
            <span>Skip</span>
            <X size={13} strokeWidth={2.2} />
          </button>
        </header>

        {/* Body: Crisp explanation + dynamic tactile hotkey keycaps */}
        <div className="tutorial-body">
          <p className="tutorial-desc">{copy.description}</p>

          <div className="tutorial-shortcuts">
            {copy.shortcuts.map((item, index) => (
              <span key={`${item.label}-${index}`} className="tutorial-shortcut-item">
                <KeycapGroup combo={item.combo} />
                <span className="tutorial-shortcut-label">{item.label}</span>
              </span>
            ))}
          </div>
        </div>

        {/* Live Hands-On Interactive Pill */}
        <div
          className={`tutorial-action-pill${tutorial.stepCompleted ? ' is-completed' : ''}`}
          role="status"
          aria-live="polite"
        >
          {tutorial.stepCompleted ? (
            <span className="tutorial-pill-check" aria-hidden="true">
              <Check size={11} strokeWidth={2.7} />
            </span>
          ) : (
            <span className="tutorial-pill-dot" aria-hidden="true" />
          )}
          <span className="tutorial-pill-text">
            {tutorial.stepCompleted
              ? tutorial.stepFeedback || copy.defaultDoneFeedback
              : copy.prompt}
          </span>
        </div>

        {/* Footer: 6 Minimal Progress Dots + Navigation Controls */}
        <footer className="tutorial-footer">
          <div className="tutorial-dots" role="tablist" aria-label="Tutorial progress">
            {stepIndices.slice(0, totalSteps).map((idx) => {
              const isCurrent = idx === currentStep;
              const isPast = idx < currentStep;
              return (
                <button
                  key={idx}
                  type="button"
                  role="tab"
                  aria-selected={isCurrent}
                  aria-label={`Step ${idx + 1} of ${totalSteps}`}
                  className={`tutorial-dot${isCurrent ? ' is-active' : ''}${
                    isPast ? ' is-past' : ''
                  }`}
                  onClick={() => handleGoTo(idx)}
                />
              );
            })}
          </div>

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
                <Check size={13} strokeWidth={2.4} />
                <span>Finish</span>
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
