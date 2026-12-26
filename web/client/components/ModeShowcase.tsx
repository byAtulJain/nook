import React, { useCallback, useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { trackEvent } from '../lib/analytics';

interface ModeShowcaseProps {
  onScrollToY: (y: number) => void;
}

interface ModeFrame {
  id: string;
  shortcut: string;
  title: string;
  description: string;
  screenshot: string;
  screenshotAlt: string;
}

const MODE_FRAMES: readonly ModeFrame[] = [
  {
    id: 'clipboard',
    shortcut: 'Ctrl+Alt+1',
    title: 'Clipboard',
    description:
      'Your recent links, files, and images stay ready to paste into any app.',
    screenshot: '/media/notch-mode1-clipboard.png',
    screenshotAlt: 'Nook Notch Mode 1 showing numbered recent clipboard entries',
  },
  {
    id: 'workspace',
    shortcut: 'Ctrl+Alt+2',
    title: 'Workspace',
    description:
      'Snip a region, sample any pixel hex, or launch your pinned apps in seconds.',
    screenshot: '/media/notch-mode2-workspace.png',
    screenshotAlt: 'Nook Notch Mode 2 showing screen capture, color picker, and pinned apps',
  },
  {
    id: 'focus',
    shortcut: 'Ctrl+Alt+3',
    title: 'Focus & Media',
    description:
      'Run a quiet Pomodoro timer beside native Windows playback, volume, and quick mic mute.',
    screenshot: '/media/notch-mode3-focus.png',
    screenshotAlt: 'Nook Notch Mode 3 showing Spotify playback alongside a live focus timer',
  },
  {
    id: 'tasks',
    shortcut: 'Ctrl+Alt+4',
    title: 'Tasks',
    description:
      'Capture quick todos right in the notch and check them off without switching.',
    screenshot: '/media/notch-mode4-tasks.png',
    screenshotAlt: 'Nook Notch Mode 4 showing quick tasks with checkboxes inside the notch',
  },
];

export const ModeShowcase: React.FC<ModeShowcaseProps> = ({ onScrollToY }) => {
  const sectionRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const pillsRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<ScrollTrigger | null>(null);

  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const stageEl = stageRef.current;
    const trackEl = trackRef.current;
    if (!stageEl || !trackEl) return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      const mm = gsap.matchMedia();

      mm.add('(min-width: 1024px)', () => {
        const getTravelDistance = () => {
          const width = stageEl.clientWidth;
          return Math.max(0, (MODE_FRAMES.length - 1) * width);
        };

        const tween = gsap.to(trackEl, {
          x: () => -getTravelDistance(),
          ease: 'none',
          scrollTrigger: {
            trigger: stageEl,
            start: 'top top',
            end: () => `+=${Math.round(getTravelDistance() * 0.9)}`,
            pin: true,
            scrub: 0.75,
            anticipatePin: 1,
            invalidateOnRefresh: true,
            onUpdate: (self) => {
              const idx = Math.min(
                MODE_FRAMES.length - 1,
                Math.max(0, Math.round(self.progress * (MODE_FRAMES.length - 1))),
              );
              setActiveIndex((prev) => (prev === idx ? prev : idx));
            },
          },
        });

        triggerRef.current = tween.scrollTrigger ?? null;

        const visuals = gsap.utils.toArray<HTMLElement>('.mode-visual-parallax', stageEl);
        visuals.forEach((el, index) => {
          if (index === 0) return;
          gsap.fromTo(
            el,
            { x: 24 },
            {
              x: -24,
              ease: 'none',
              scrollTrigger: {
                trigger: el.closest('.mode-slide') as HTMLElement,
                containerAnimation: tween,
                start: 'left right',
                end: 'right left',
                scrub: true,
              },
            },
          );
        });

        return () => {
          triggerRef.current = null;
        };
      });
    }, stageEl);

    return () => {
      triggerRef.current = null;
      ctx.revert();
    };
  }, []);

  useEffect(() => {
    const viewportEl = viewportRef.current;
    if (!viewportEl) return;

    const handleScroll = () => {
      if (window.innerWidth >= 1024 && triggerRef.current) return;
      const width = viewportEl.clientWidth || 1;
      const idx = Math.min(
        MODE_FRAMES.length - 1,
        Math.max(0, Math.round(viewportEl.scrollLeft / width)),
      );
      setActiveIndex((prev) => (prev === idx ? prev : idx));
    };

    viewportEl.addEventListener('scroll', handleScroll, { passive: true });
    return () => viewportEl.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    if (window.innerWidth >= 1024) return;
    const container = pillsRef.current;
    if (!container) return;
    const activePill = container.children[activeIndex] as HTMLElement | undefined;
    if (!activePill) return;

    const targetLeft =
      activePill.offsetLeft - (container.clientWidth - activePill.offsetWidth) / 2;
    container.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: 'smooth',
    });
  }, [activeIndex]);

  const handleSelectMode = useCallback(
    (index: number, method: 'pill' | 'arrow' = 'pill') => {
      const clamped = Math.min(MODE_FRAMES.length - 1, Math.max(0, index));
      trackEvent('mode_showcase_select', {
        mode: MODE_FRAMES[clamped].id,
        method,
      });
      const st = triggerRef.current;
      if (st && window.innerWidth >= 1024) {
        const fraction = clamped / (MODE_FRAMES.length - 1);
        const targetY = st.start + fraction * (st.end - st.start);
        onScrollToY(targetY);
        return;
      }

      const viewportEl = viewportRef.current;
      if (viewportEl) {
        viewportEl.scrollTo({
          left: clamped * viewportEl.clientWidth,
          behavior: 'smooth',
        });
        setActiveIndex(clamped);
      }
    },
    [onScrollToY],
  );

  return (
    <section
      id="modes"
      ref={sectionRef}
      className="modes-section"
      aria-label="Four modes of Nook Notch"
    >
      <div ref={stageRef} className="modes-stage">
        <div className="modes-header-wrap">
          <div className="modes-header-bar">
            <div className="modes-header-top">
              <h2 className="modes-kicker">Four modes</h2>

              <div className="modes-touch-nav" aria-label="Slide navigation">
                <button
                  type="button"
                  className="modes-arrow-btn"
                  aria-label="Previous mode"
                  disabled={activeIndex === 0}
                  onClick={() => handleSelectMode(activeIndex - 1, 'arrow')}
                >
                  <ChevronLeft size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="modes-arrow-btn"
                  aria-label="Next mode"
                  disabled={activeIndex === MODE_FRAMES.length - 1}
                  onClick={() => handleSelectMode(activeIndex + 1, 'arrow')}
                >
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div
              ref={pillsRef}
              className="modes-pills"
              role="tablist"
              aria-label="Jump to Nook mode"
            >
              {MODE_FRAMES.map((frame, index) => {
                const isActive = index === activeIndex;
                return (
                  <button
                    key={frame.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`mode-pill${isActive ? ' is-active' : ''}`}
                    onClick={() => handleSelectMode(index, 'pill')}
                  >
                    {frame.title}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div ref={viewportRef} className="modes-viewport">
          <div ref={trackRef} className="modes-track">
            {MODE_FRAMES.map((frame) => (
              <article key={frame.id} className="mode-slide">
                <div className="mode-slide-inner">
                  <div className="mode-copy">
                    <div className="mode-title-row">
                      <h3 className="mode-title">{frame.title}</h3>
                      <kbd className="mode-keycap">{frame.shortcut}</kbd>
                    </div>

                    <p className="mode-desc">{frame.description}</p>
                  </div>

                  <div
                    className="mode-visual-stage"
                    data-media-protected="true"
                    onContextMenu={(e) => e.preventDefault()}
                  >
                    <div className="mode-visual-parallax">
                      <img
                        src={frame.screenshot}
                        alt={frame.screenshotAlt}
                        className="mode-screenshot"
                        draggable={false}
                        loading="eager"
                      />
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
