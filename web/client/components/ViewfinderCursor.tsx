import React, { useEffect, useRef } from 'react';

const INTERACTIVE_SELECTOR =
  'a, button, ms-store-badge, [role="tab"], [role="button"], input[type="submit"]';
const PRIMARY_SELECTOR =
  '.btn-primary, .topbar-download, .btn-submit, .waitlist-btn, .notch-timer-pill, .notch-icon-btn.is-primary, ms-store-badge, input[type="submit"], [data-cursor-primary="true"]';
const TEXT_INPUT_SELECTOR =
  'input:not([type="submit"]):not([type="button"]):not([type="checkbox"]):not([type="radio"]), textarea, select, [contenteditable="true"]';

const FREE_SIZE = 12;
const HOVER_PAD = 5;
const PRESS_TIGHTEN = 2;

export const ViewfinderCursor: React.FC = () => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const crossRef = useRef<HTMLDivElement | null>(null);
  const reticleRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const touchQuery = window.matchMedia('(hover: none), (pointer: coarse)');

    if (reducedQuery.matches || touchQuery.matches) {
      return;
    }

    const rootEl = rootRef.current;
    const crossEl = crossRef.current;
    const reticleEl = reticleRef.current;
    if (!rootEl || !crossEl || !reticleEl) return;

    let visible = false;
    let overText = false;
    let pressing = false;
    let lockedEl: HTMLElement | null = null;
    let isPrimary = false;

    let mouseX = -100;
    let mouseY = -100;

    // Reticle animated bounding box (top-left x, y, width, height)
    let curX = -100;
    let curY = -100;
    let curW = FREE_SIZE;
    let curH = FREE_SIZE;
    let rafId = 0;

    const setCursorActive = (active: boolean) => {
      visible = active;
      document.documentElement.classList.toggle('has-viewfinder-cursor', active);
      rootEl.classList.toggle('is-visible', active);
    };

    const syncState = () => {
      const hidden = !visible || overText;
      const locked = Boolean(!hidden && lockedEl);

      rootEl.classList.toggle('is-hidden', hidden);
      rootEl.classList.toggle('is-locked', locked);
      rootEl.classList.toggle('is-primary', locked && isPrimary);
      rootEl.classList.toggle('is-pressing', pressing && !hidden);

      rootEl.dataset.state = hidden ? 'hidden' : locked ? 'locked' : 'idle';
      rootEl.dataset.tone = locked && isPrimary ? 'primary' : 'default';
    };

    const inspectTarget = (target: EventTarget | null) => {
      if (!target || !(target instanceof Element)) {
        overText = false;
        lockedEl = null;
        isPrimary = false;
        syncState();
        return;
      }

      const textEl = target.closest(TEXT_INPUT_SELECTOR);
      if (textEl) {
        overText = true;
        lockedEl = null;
        isPrimary = false;
        syncState();
        return;
      }

      overText = false;
      const interactive = target.closest(INTERACTIVE_SELECTOR) as HTMLElement | null;
      if (interactive && !interactive.matches(':disabled') && interactive.getAttribute('aria-disabled') !== 'true') {
        lockedEl = interactive;
        isPrimary = interactive.matches(PRIMARY_SELECTOR);
      } else {
        lockedEl = null;
        isPrimary = false;
      }
      syncState();
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') {
        handleDisable();
        return;
      }

      mouseX = e.clientX;
      mouseY = e.clientY;

      if (!visible) {
        curX = mouseX - FREE_SIZE / 2;
        curY = mouseY - FREE_SIZE / 2;
        curW = FREE_SIZE;
        curH = FREE_SIZE;
        setCursorActive(true);
      }

      inspectTarget(e.target as Element | null);
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') {
        handleDisable();
        return;
      }
      pressing = true;
      syncState();
    };

    const handlePointerUp = () => {
      if (!pressing) return;
      pressing = false;
      syncState();
    };

    const handleScroll = () => {
      if (!visible || mouseX < 0 || mouseY < 0) return;
      const under = document.elementFromPoint(mouseX, mouseY);
      inspectTarget(under);
    };

    const handleDisable = () => {
      pressing = false;
      overText = false;
      lockedEl = null;
      isPrimary = false;
      setCursorActive(false);
      syncState();
    };

    const handleMediaChange = () => {
      if (reducedQuery.matches || touchQuery.matches) {
        handleDisable();
      }
    };

    const tick = () => {
      if (visible) {
        // Crosshair tracks pointer directly with zero lag
        const crossScale = pressing && !lockedEl ? 0.84 : 1;
        crossEl.style.transform = `translate3d(${mouseX}px, ${mouseY}px, 0) scale(${crossScale})`;

        // Release lock if element detached or became invisible
        if (lockedEl && !lockedEl.isConnected) {
          lockedEl = null;
          isPrimary = false;
          syncState();
        }

        let targetX = mouseX - FREE_SIZE / 2;
        let targetY = mouseY - FREE_SIZE / 2;
        let targetW = FREE_SIZE;
        let targetH = FREE_SIZE;

        if (lockedEl && !overText) {
          const rect = lockedEl.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            const pad = pressing ? HOVER_PAD - PRESS_TIGHTEN : HOVER_PAD;
            targetX = rect.left - pad;
            targetY = rect.top - pad;
            targetW = rect.width + pad * 2;
            targetH = rect.height + pad * 2;
          }
        }

        // Crisp magnetic easing when locking on, rapid snap back when releasing
        const ease = lockedEl ? 0.36 : 0.4;
        curX += (targetX - curX) * ease;
        curY += (targetY - curY) * ease;
        curW += (targetW - curW) * ease;
        curH += (targetH - curH) * ease;

        if (Math.abs(targetX - curX) < 0.25) curX = targetX;
        if (Math.abs(targetY - curY) < 0.25) curY = targetY;
        if (Math.abs(targetW - curW) < 0.25) curW = targetW;
        if (Math.abs(targetH - curH) < 0.25) curH = targetH;

        reticleEl.style.transform = `translate3d(${curX.toFixed(2)}px, ${curY.toFixed(2)}px, 0)`;
        reticleEl.style.width = `${curW.toFixed(2)}px`;
        reticleEl.style.height = `${curH.toFixed(2)}px`;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('pointerup', handlePointerUp, { passive: true });
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('touchstart', handleDisable, { passive: true });
    document.addEventListener('mouseleave', handleDisable);
    window.addEventListener('blur', handleDisable);
    reducedQuery.addEventListener('change', handleMediaChange);
    touchQuery.addEventListener('change', handleMediaChange);

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('touchstart', handleDisable);
      document.removeEventListener('mouseleave', handleDisable);
      window.removeEventListener('blur', handleDisable);
      reducedQuery.removeEventListener('change', handleMediaChange);
      touchQuery.removeEventListener('change', handleMediaChange);
      document.documentElement.classList.remove('has-viewfinder-cursor');
    };
  }, []);

  return (
    <div ref={rootRef} className="vf-root" data-state="hidden" data-tone="default" aria-hidden="true">
      <div ref={crossRef} className="vf-crosshair">
        <span className="vf-arm vf-arm-t" />
        <span className="vf-arm vf-arm-r" />
        <span className="vf-arm vf-arm-b" />
        <span className="vf-arm vf-arm-l" />
      </div>
      <div ref={reticleRef} className="vf-reticle">
        <span className="vf-corner vf-corner-tl" />
        <span className="vf-corner vf-corner-tr" />
        <span className="vf-corner vf-corner-bl" />
        <span className="vf-corner vf-corner-br" />
      </div>
    </div>
  );
};
