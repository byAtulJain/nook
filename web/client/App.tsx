import React, { useCallback, useEffect, useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { CinemaHero } from './components/CinemaHero';
import { HighlightsSection } from './components/HighlightsSection';
import { ViewfinderCursor } from './components/ViewfinderCursor';
import { ModeShowcase } from './components/ModeShowcase';
import { ShortcutsFaqFooter } from './components/ShortcutsFaqFooter';
import { TopBar, type NavSectionId } from './components/TopBar';

gsap.registerPlugin(ScrollTrigger);

export const App: React.FC = () => {
  const lenisRef = useRef<Lenis | null>(null);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let lenis: Lenis | null = null;
    let rafCallback: ((time: number) => void) | null = null;

    if (!prefersReduced) {
      lenis = new Lenis({
        duration: 1.05,
        easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
        smoothWheel: true,
        touchMultiplier: 1.25,
      });

      lenisRef.current = lenis;
      lenis.on('scroll', ScrollTrigger.update);

      rafCallback = (time: number) => {
        lenis?.raf(time * 1000);
      };

      gsap.ticker.add(rafCallback);
      gsap.ticker.lagSmoothing(0);
    }

    let resizeTimer: number | null = null;
    const handleRefresh = () => {
      ScrollTrigger.refresh();
    };
    const handleResize = () => {
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(handleRefresh, 180);
    };

    window.addEventListener('load', handleRefresh);
    window.addEventListener('resize', handleResize, { passive: true });
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(handleRefresh).catch(() => {});
    }

    const isProtectedMediaTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof Element)) return false;
      return Boolean(
        target.closest('video, img, picture, [data-media-protected="true"]'),
      );
    };

    const handleProtectedContextMenu = (e: MouseEvent) => {
      if (isProtectedMediaTarget(e.target)) {
        e.preventDefault();
      }
    };

    const handleProtectedDragStart = (e: DragEvent) => {
      if (isProtectedMediaTarget(e.target)) {
        e.preventDefault();
      }
    };

    document.addEventListener('contextmenu', handleProtectedContextMenu, true);
    document.addEventListener('dragstart', handleProtectedDragStart, true);

    const delayedRefreshId = window.setTimeout(handleRefresh, 420);

    // Subtle, calm scroll reveals for editorial blocks below the pinned gallery
    const revealCtx = prefersReduced
      ? null
      : gsap.context(() => {
          const blocks = gsap.utils.toArray<HTMLElement>('.reveal-up');
          blocks.forEach((node) => {
            gsap.from(node, {
              y: 26,
              opacity: 0,
              duration: 0.72,
              ease: 'power3.out',
              clearProps: 'transform,opacity',
              scrollTrigger: {
                trigger: node,
                start: 'top 88%',
                once: true,
              },
            });
          });
        });

    return () => {
      window.clearTimeout(delayedRefreshId);
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      window.removeEventListener('load', handleRefresh);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('contextmenu', handleProtectedContextMenu, true);
      document.removeEventListener('dragstart', handleProtectedDragStart, true);
      revealCtx?.revert();
      if (rafCallback) {
        gsap.ticker.remove(rafCallback);
      }
      if (lenis) {
        lenis.destroy();
      }
      lenisRef.current = null;
    };
  }, []);

  const handleNavigate = useCallback((sectionId: NavSectionId) => {
    if (sectionId === 'top') {
      if (lenisRef.current) {
        lenisRef.current.scrollTo(0, { duration: 1.0 });
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }

    const target = document.getElementById(sectionId);
    if (!target) return;

    if (lenisRef.current) {
      lenisRef.current.scrollTo(target, { offset: 0, duration: 1.05 });
    } else {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const handleScrollToY = useCallback((y: number) => {
    if (lenisRef.current) {
      lenisRef.current.scrollTo(y, { duration: 0.9 });
    } else {
      window.scrollTo({ top: y, behavior: 'smooth' });
    }
  }, []);

  return (
    <>
      <ViewfinderCursor />
      <TopBar onNavigate={handleNavigate} />

      <main>
        <CinemaHero />
        <ModeShowcase onScrollToY={handleScrollToY} />
        <HighlightsSection />
        <ShortcutsFaqFooter />
      </main>
    </>
  );
};
