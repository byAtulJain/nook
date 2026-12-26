import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { trackOutboundClick } from '../lib/analytics';
import { NOOK_LINKS } from '../lib/links';
import { MicrosoftStoreBadge } from './MicrosoftStoreBadge';

export const CinemaHero: React.FC = () => {
  const sectionRef = useRef<HTMLElement | null>(null);
  const videoBandRef = useRef<HTMLDivElement | null>(null);
  const scalerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [videoFailed, setVideoFailed] = useState(false);
  const [prefersReduced, setPrefersReduced] = useState(false);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setPrefersReduced(reduced);

    const vid = videoRef.current;
    if (vid && !reduced) {
      vid.play().catch(() => {
        // Autoplay policy fallback keeps the seamless poster visible
      });
    }

    if (reduced) return;

    const sectionEl = sectionRef.current;
    const videoBandEl = videoBandRef.current;
    const scalerEl = scalerRef.current;
    if (!sectionEl || !videoBandEl || !scalerEl) return;

    const ctx = gsap.context(() => {
      gsap.from('.hero-stagger', {
        y: 20,
        opacity: 0,
        duration: 0.7,
        stagger: 0.08,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });

      gsap.from('.cinema-laptop-reveal', {
        y: 26,
        opacity: 0,
        duration: 0.88,
        delay: 0.14,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });

      const mm = gsap.matchMedia();
      mm.add('(min-width: 1024px)', () => {
        gsap.fromTo(
          scalerEl,
          { scale: 1, y: 4 },
          {
            scale: 1.07,
            y: -14,
            ease: 'none',
            scrollTrigger: {
              trigger: videoBandEl,
              start: 'top 62%',
              end: 'bottom 22%',
              scrub: 0.85,
              invalidateOnRefresh: true,
            },
          },
        );
      });
    }, sectionEl);

    return () => {
      ctx.revert();
    };
  }, []);

  const handleMediaReady = () => {
    ScrollTrigger.refresh();
  };

  return (
    <section id="top" ref={sectionRef} className="cinema-hero" aria-label="Nook Notch overview">
      <div className="cinema-copy">
        <h1 className="hero-title hero-stagger">The dynamic notch for Windows.</h1>

        <p className="hero-subtitle hero-stagger">
          Clipboard, capture, media, and tasks at your top edge.
        </p>

        <div className="hero-actions hero-stagger">
          <MicrosoftStoreBadge
            cid="nooknotch-hero"
            fallbackLabel="Download Free"
            analyticsLocation="hero_badge"
          />
          <a
            href={NOOK_LINKS.github}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-ghost"
            onClick={() => trackOutboundClick('hero', 'github')}
          >
            GitHub
          </a>
        </div>
      </div>

      <div
        ref={videoBandRef}
        className="cinema-video-band"
        data-media-protected="true"
        onContextMenu={(e) => e.preventDefault()}
      >
        <div className="cinema-laptop-reveal">
          <div ref={scalerRef} className="cinema-laptop-scaler">
            {prefersReduced || videoFailed ? (
              <img
                src="/media/hero-laptop-studio.png"
                alt="Nook Notch anchored seamlessly at the top bezel of a Windows laptop"
                className="cinema-poster-fallback"
                width={1920}
                height={1080}
                draggable={false}
                onLoad={handleMediaReady}
              />
            ) : (
              <video
                ref={videoRef}
                className="cinema-video"
                poster="/media/hero-laptop-studio.png"
                src="/media/nook-laptop-cinema.webm"
                autoPlay
                muted
                loop
                playsInline
                controls={false}
                controlsList="nodownload noplaybackrate noremoteplayback"
                disablePictureInPicture
                disableRemotePlayback
                draggable={false}
                tabIndex={-1}
                preload="auto"
                aria-label="Nook Notch running across all four modes on a Windows laptop"
                onContextMenu={(e) => e.preventDefault()}
                onDragStart={(e) => e.preventDefault()}
                onLoadedMetadata={handleMediaReady}
                onError={() => setVideoFailed(true)}
              />
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
