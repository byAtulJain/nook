import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CaptureRect,
  CaptureSessionPayload,
  CaptureToolMode,
  ColorSample,
} from '@shared/types';

const LOUPE_GRID = 9;
const LOUPE_HALF = Math.floor(LOUPE_GRID / 2); // 4
const LOUPE_CELL_PX = 12;
const LOUPE_SIZE = LOUPE_GRID * LOUPE_CELL_PX; // 108px

interface Point {
  x: number;
  y: number;
}

function toHexByte(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

function createPreviewSession(initialMode: CaptureToolMode): CaptureSessionPayload {
  const w = Math.max(1280, window.innerWidth || 1280);
  const h = Math.max(720, window.innerHeight || 720);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Matte Warm Alabaster calibration canvas with solid brand swatches (zero gradients)
    ctx.fillStyle = '#F6F4EF';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#DCD7CC';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
      ctx.stroke();
    }
    for (let y = 0; y < h; y += 48) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
      ctx.stroke();
    }

    const swatches = [
      { label: 'Carbon #10100F', color: '#10100F' },
      { label: 'Terracotta #C85A32', color: '#C85A32' },
      { label: 'Ochre #B87D2E', color: '#B87D2E' },
      { label: 'Sage #4E8268', color: '#4E8268' },
      { label: 'Rust #CC4B3D', color: '#CC4B3D' },
    ];
    const cardW = 148;
    const gap = 18;
    const totalW = swatches.length * cardW + (swatches.length - 1) * gap;
    const startX = Math.round((w - totalW) / 2);
    const startY = Math.round(h * 0.34);

    swatches.forEach((swatch, i) => {
      const sx = startX + i * (cardW + gap);
      ctx.fillStyle = swatch.color;
      ctx.fillRect(sx, startY, cardW, 132);
      ctx.fillStyle = '#171716';
      ctx.font = '600 13px "Cascadia Mono", Consolas, monospace';
      ctx.fillText(swatch.label, sx, startY + 154);
    });
  }

  return {
    sessionId: `preview-${Date.now()}`,
    mode: initialMode,
    displayId: 0,
    bounds: { x: 0, y: 0, width: w, height: h },
    scaleFactor: window.devicePixelRatio || 1,
    screenshotDataUrl: canvas.toDataURL('image/png'),
  };
}

function normalizeRect(a: Point, b: Point, maxW: number, maxH: number): CaptureRect {
  const x1 = Math.max(0, Math.min(maxW, Math.min(a.x, b.x)));
  const y1 = Math.max(0, Math.min(maxH, Math.min(a.y, b.y)));
  const x2 = Math.max(0, Math.min(maxW, Math.max(a.x, b.x)));
  const y2 = Math.max(0, Math.min(maxH, Math.max(a.y, b.y)));
  return {
    x: Math.round(x1),
    y: Math.round(y1),
    width: Math.round(x2 - x1),
    height: Math.round(y2 - y1),
  };
}

export const CaptureOverlay: React.FC = () => {
  const api = typeof window !== 'undefined' ? window.nook : undefined;

  const [session, setSession] = useState<CaptureSessionPayload | null>(null);
  const [imageReady, setImageReady] = useState(false);
  const [viewport, setViewport] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1920,
    h: typeof window !== 'undefined' ? window.innerHeight : 1080,
  }));
  const [cursor, setCursor] = useState<Point | null>(null);
  const [dragStart, setDragStart] = useState<Point | null>(null);
  const [dragCurrent, setDragCurrent] = useState<Point | null>(null);
  const [sampledColor, setSampledColor] = useState<ColorSample>({
    hex: '#10100F',
    r: 16,
    g: 16,
    b: 15,
  });
  const [previewToast, setPreviewToast] = useState<string | null>(null);

  const backdropCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cursorRef = useRef<Point | null>(null);
  const pixelBufferRef = useRef<{
    data: Uint8ClampedArray;
    width: number;
    height: number;
  } | null>(null);
  const submittingRef = useRef(false);
  const loadedSessionIdRef = useRef<string | null>(null);
  const eyedropperPointerIdRef = useRef<number | null>(null);

  useEffect(() => {
    const onResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const applySession = useCallback((incoming: CaptureSessionPayload | null) => {
    if (!incoming) return;
    if (loadedSessionIdRef.current === incoming.sessionId) return;
    loadedSessionIdRef.current = incoming.sessionId;
    submittingRef.current = false;
    eyedropperPointerIdRef.current = null;
    setImageReady(false);
    setDragStart(null);
    setDragCurrent(null);
    setSession(incoming);
  }, []);

  // Load capture session from Electron or standalone preview fallback
  useEffect(() => {
    if (!api) {
      const params = new URLSearchParams(window.location.search);
      const modeParam: CaptureToolMode =
        params.get('mode') === 'eyedropper' ? 'eyedropper' : 'snip';
      applySession(createPreviewSession(modeParam));
      return;
    }

    const unsub = api.onCaptureSession((payload) => {
      applySession(payload);
    });

    api
      .getCaptureSession()
      .then((payload) => {
        if (payload) applySession(payload);
      })
      .catch(() => {});

    return () => {
      try {
        unsub();
      } catch {
        // ignore cleanup failure
      }
    };
  }, [api, applySession]);

  // Decode screenshotDataUrl onto the full-bleed canvas and cache its pixel buffer
  useEffect(() => {
    if (!session?.screenshotDataUrl) return;
    let cancelled = false;
    const img = new Image();
    img.decoding = 'async';

    img.onload = () => {
      if (cancelled) return;
      const canvas = backdropCanvasRef.current;
      if (!canvas) return;
      const w = img.naturalWidth || Math.max(1, window.innerWidth);
      const h = img.naturalHeight || Math.max(1, window.innerHeight);
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      try {
        const imageData = ctx.getImageData(0, 0, w, h);
        pixelBufferRef.current = {
          data: imageData.data,
          width: w,
          height: h,
        };
      } catch {
        pixelBufferRef.current = null;
      }
      setImageReady(true);
    };

    img.src = session.screenshotDataUrl;
    return () => {
      cancelled = true;
    };
  }, [session?.sessionId, session?.screenshotDataUrl]);

  // Read exact pixel & draw 9x9 magnified circular loupe at 60fps with zero IPC
  const sampleAtClientPoint = useCallback((clientX: number, clientY: number): ColorSample => {
    const buf = pixelBufferRef.current;
    const vw = Math.max(1, window.innerWidth);
    const vh = Math.max(1, window.innerHeight);

    if (!buf) {
      return { hex: '#10100F', r: 16, g: 16, b: 15 };
    }

    const centerPx = Math.max(
      0,
      Math.min(buf.width - 1, Math.round((clientX / vw) * buf.width)),
    );
    const centerPy = Math.max(
      0,
      Math.min(buf.height - 1, Math.round((clientY / vh) * buf.height)),
    );

    const centerIdx = (centerPy * buf.width + centerPx) * 4;
    const r = buf.data[centerIdx] ?? 16;
    const g = buf.data[centerIdx + 1] ?? 16;
    const b = buf.data[centerIdx + 2] ?? 15;
    const sample: ColorSample = { hex: rgbToHex(r, g, b), r, g, b };

    const loupe = loupeCanvasRef.current;
    if (loupe) {
      const ctx = loupe.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = false;
        ctx.fillStyle = '#10100F';
        ctx.fillRect(0, 0, LOUPE_SIZE, LOUPE_SIZE);

        for (let gy = 0; gy < LOUPE_GRID; gy += 1) {
          const sy = centerPy + (gy - LOUPE_HALF);
          for (let gx = 0; gx < LOUPE_GRID; gx += 1) {
            const sx = centerPx + (gx - LOUPE_HALF);
            if (sx >= 0 && sx < buf.width && sy >= 0 && sy < buf.height) {
              const idx = (sy * buf.width + sx) * 4;
              ctx.fillStyle = `rgb(${buf.data[idx]}, ${buf.data[idx + 1]}, ${buf.data[idx + 2]})`;
            } else {
              ctx.fillStyle = '#10100F';
            }
            ctx.fillRect(
              gx * LOUPE_CELL_PX,
              gy * LOUPE_CELL_PX,
              LOUPE_CELL_PX,
              LOUPE_CELL_PX,
            );
          }
        }

        // Subtle matte pixel grid lines
        ctx.strokeStyle = 'rgba(16, 16, 15, 0.30)';
        ctx.lineWidth = 1;
        for (let i = 1; i < LOUPE_GRID; i += 1) {
          const pos = i * LOUPE_CELL_PX + 0.5;
          ctx.beginPath();
          ctx.moveTo(pos, 0);
          ctx.lineTo(pos, LOUPE_SIZE);
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(0, pos);
          ctx.lineTo(LOUPE_SIZE, pos);
          ctx.stroke();
        }

        // Center pixel reticle: Terracotta #C85A32 outer + Alabaster inner hairline
        const cx = LOUPE_HALF * LOUPE_CELL_PX;
        const cy = LOUPE_HALF * LOUPE_CELL_PX;
        ctx.strokeStyle = '#C85A32';
        ctx.lineWidth = 2;
        ctx.strokeRect(cx + 0.5, cy + 0.5, LOUPE_CELL_PX - 1, LOUPE_CELL_PX - 1);

        ctx.strokeStyle = '#F6F4EF';
        ctx.lineWidth = 1;
        ctx.strokeRect(cx + 2, cy + 2, LOUPE_CELL_PX - 4, LOUPE_CELL_PX - 4);
      }
    }

    return sample;
  }, []);

  // Re-sample once when screenshot finishes decoding if pointer is already inside viewport
  useEffect(() => {
    if (session?.mode === 'eyedropper' && imageReady && cursorRef.current) {
      setSampledColor(sampleAtClientPoint(cursorRef.current.x, cursorRef.current.y));
    }
  }, [imageReady, sampleAtClientPoint, session?.mode]);

  const handleCancel = useCallback(() => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    eyedropperPointerIdRef.current = null;
    setDragStart(null);
    setDragCurrent(null);
    if (api) {
      api.cancelCapture().catch(() => {});
      return;
    }
    submittingRef.current = false;
    setPreviewToast('Capture cancelled (Esc)');
  }, [api]);

  const commitColorAt = useCallback(
    (point: Point) => {
      if (!session || submittingRef.current) return;
      submittingRef.current = true;
      const color = sampleAtClientPoint(point.x, point.y);
      const vw = Math.max(1, window.innerWidth);
      const vh = Math.max(1, window.innerHeight);
      const scaleX = (session.bounds.width || vw) / vw;
      const scaleY = (session.bounds.height || vh) / vh;
      const logicalX = Math.round(point.x * scaleX);
      const logicalY = Math.round(point.y * scaleY);

      if (api) {
        api
          .completeEyedropper({ x: logicalX, y: logicalY, color })
          .catch(() => {
            submittingRef.current = false;
          });
        return;
      }

      submittingRef.current = false;
      setPreviewToast(`Copied ${color.hex} (${color.r}, ${color.g}, ${color.b})`);
    },
    [api, sampleAtClientPoint, session],
  );

  // Keyboard shortcuts: Escape cancels; in eyedropper arrow keys nudge 1px & Enter picks; Tab toggles preview mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleCancel();
        return;
      }

      if (!api && e.key === 'Tab' && session) {
        e.preventDefault();
        const nextMode: CaptureToolMode =
          session.mode === 'snip' ? 'eyedropper' : 'snip';
        loadedSessionIdRef.current = null;
        applySession({
          ...session,
          sessionId: `preview-${nextMode}-${Date.now()}`,
          mode: nextMode,
        });
        return;
      }

      if (session?.mode === 'eyedropper' && cursor) {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitColorAt(cursor);
          return;
        }
        const delta: Record<string, Point> = {
          ArrowUp: { x: 0, y: -1 },
          ArrowDown: { x: 0, y: 1 },
          ArrowLeft: { x: -1, y: 0 },
          ArrowRight: { x: 1, y: 0 },
        };
        const step = delta[e.key];
        if (step) {
          e.preventDefault();
          const nextPt = {
            x: Math.max(0, Math.min(window.innerWidth - 1, cursor.x + step.x)),
            y: Math.max(0, Math.min(window.innerHeight - 1, cursor.y + step.y)),
          };
          cursorRef.current = nextPt;
          setCursor(nextPt);
          setSampledColor(sampleAtClientPoint(nextPt.x, nextPt.y));
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [api, applySession, commitColorAt, cursor, handleCancel, sampleAtClientPoint, session]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!session || submittingRef.current) return;

    if (e.button === 2) {
      e.preventDefault();
      handleCancel();
      return;
    }
    if (e.button !== 0) return;

    const pt = { x: e.clientX, y: e.clientY };
    cursorRef.current = pt;
    setCursor(pt);

    if (session.mode === 'eyedropper') {
      eyedropperPointerIdRef.current = e.pointerId;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable
      }
      if (imageReady) {
        setSampledColor(sampleAtClientPoint(pt.x, pt.y));
      }
      return;
    }

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable
    }
    setDragStart(pt);
    setDragCurrent(pt);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pt = { x: e.clientX, y: e.clientY };
    cursorRef.current = pt;
    setCursor(pt);

    if (!session) return;
    if (session.mode === 'eyedropper') {
      if (imageReady) {
        setSampledColor(sampleAtClientPoint(pt.x, pt.y));
      }
      return;
    }

    if (dragStart) {
      setDragCurrent(pt);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!session || submittingRef.current) return;

    if (session.mode === 'eyedropper') {
      if (eyedropperPointerIdRef.current === null || e.pointerId !== eyedropperPointerIdRef.current) {
        return;
      }
      eyedropperPointerIdRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      const pt = { x: e.clientX, y: e.clientY };
      cursorRef.current = pt;
      setCursor(pt);
      commitColorAt(pt);
      return;
    }

    if (session.mode !== 'snip' || !dragStart) return;

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const endPt = { x: e.clientX, y: e.clientY };
    const vw = Math.max(1, window.innerWidth);
    const vh = Math.max(1, window.innerHeight);
    const cssRect = normalizeRect(dragStart, endPt, vw, vh);

    setDragStart(null);
    setDragCurrent(null);

    if (cssRect.width < 4 || cssRect.height < 4) {
      // Accidental tiny click — stay ready to drag cleanly
      return;
    }

    submittingRef.current = true;
    const scaleX = (session.bounds.width || vw) / vw;
    const scaleY = (session.bounds.height || vh) / vh;
    const finalRect: CaptureRect = {
      x: Math.round(cssRect.x * scaleX),
      y: Math.round(cssRect.y * scaleY),
      width: Math.max(1, Math.round(cssRect.width * scaleX)),
      height: Math.max(1, Math.round(cssRect.height * scaleY)),
    };

    if (api) {
      api.completeSnip(finalRect).catch(() => {
        submittingRef.current = false;
      });
      return;
    }

    submittingRef.current = false;
    setPreviewToast(`Captured ${finalRect.width} × ${finalRect.height} px`);
  };

  const vw = viewport.w;
  const vh = viewport.h;

  const activeSelection =
    session?.mode === 'snip' && dragStart && dragCurrent
      ? normalizeRect(dragStart, dragCurrent, vw, vh)
      : null;
  const hasVisibleSelection =
    activeSelection !== null &&
    (activeSelection.width >= 2 || activeSelection.height >= 2);

  // Fade top-center hint pill whenever cursor or selection is near top-center
  const hintFaded = Boolean(
    (cursor && cursor.y < 86 && Math.abs(cursor.x - vw / 2) < 220) ||
      (hasVisibleSelection && activeSelection && activeSelection.y < 76),
  );

  // Smart dimension badge placement (never clips off viewport edges)
  const badgeStyle: React.CSSProperties | undefined =
    hasVisibleSelection && activeSelection
      ? (() => {
          const badgeW = 96;
          const badgeH = 26;
          const rightEdge = activeSelection.x + activeSelection.width;
          const bottomEdge = activeSelection.y + activeSelection.height;
          const left = Math.max(
            8,
            Math.min(vw - badgeW - 8, rightEdge - badgeW),
          );
          const top =
            bottomEdge + badgeH + 8 <= vh
              ? bottomEdge + 8
              : Math.max(8, activeSelection.y - badgeH - 8);
          return { left, top };
        })()
      : undefined;

  // Smart circular loupe placement near cursor (auto-flips near right/bottom edges)
  const loupePosition = (() => {
    if (!cursor) return { x: -400, y: -400 };
    const loupeBoxW = 148;
    const loupeBoxH = 160;
    const offset = 22;
    const x =
      cursor.x + offset + loupeBoxW <= vw
        ? cursor.x + offset
        : Math.max(10, cursor.x - offset - loupeBoxW);
    const y =
      cursor.y + offset + loupeBoxH <= vh
        ? cursor.y + offset
        : Math.max(10, cursor.y - offset - loupeBoxH);
    return { x, y };
  })();

  const physicalDimBadge =
    hasVisibleSelection && activeSelection && session
      ? {
          w: Math.max(
            1,
            Math.round(
              activeSelection.width * ((session.bounds.width || vw) / Math.max(1, vw)),
            ),
          ),
          h: Math.max(
            1,
            Math.round(
              activeSelection.height *
                ((session.bounds.height || vh) / Math.max(1, vh)),
            ),
          ),
        }
      : null;

  return (
    <div
      className="capture-root"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onLostPointerCapture={() => {
        if (!submittingRef.current) {
          eyedropperPointerIdRef.current = null;
          setDragStart(null);
          setDragCurrent(null);
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        handleCancel();
      }}
    >
      {/* Full-bleed frozen desktop canvas */}
      <canvas ref={backdropCanvasRef} className="capture-backdrop-canvas" />

      {/* Top-center matte instruction pill */}
      {session && (
        <div className={`capture-hint-pill ${hintFaded ? 'is-faded' : ''}`}>
          <span className={`capture-hint-dot mode-${session.mode}`} aria-hidden="true" />
          <span>
            {session.mode === 'snip'
              ? 'Drag to capture region'
              : 'Click any pixel to pick color'}
          </span>
          <span className="capture-hint-sep">·</span>
          <span className="capture-hint-key">Esc</span>
          <span>to cancel</span>
        </div>
      )}

      {/* Region Snip Overlay */}
      {session?.mode === 'snip' && (
        <>
          {!hasVisibleSelection ? (
            <>
              <div className="snip-full-scrim" />
              {cursor && (
                <>
                  <div className="snip-crosshair-v" style={{ left: cursor.x }} />
                  <div className="snip-crosshair-h" style={{ top: cursor.y }} />
                </>
              )}
            </>
          ) : (
            activeSelection && (
              <>
                {/* 4 crisp matte scrim panels framing the clear cutout hole */}
                <div
                  className="snip-scrim-piece"
                  style={{
                    top: 0,
                    left: 0,
                    width: vw,
                    height: activeSelection.y,
                  }}
                />
                <div
                  className="snip-scrim-piece"
                  style={{
                    top: activeSelection.y + activeSelection.height,
                    left: 0,
                    width: vw,
                    height: Math.max(
                      0,
                      vh - (activeSelection.y + activeSelection.height),
                    ),
                  }}
                />
                <div
                  className="snip-scrim-piece"
                  style={{
                    top: activeSelection.y,
                    left: 0,
                    width: activeSelection.x,
                    height: activeSelection.height,
                  }}
                />
                <div
                  className="snip-scrim-piece"
                  style={{
                    top: activeSelection.y,
                    left: activeSelection.x + activeSelection.width,
                    width: Math.max(
                      0,
                      vw - (activeSelection.x + activeSelection.width),
                    ),
                    height: activeSelection.height,
                  }}
                />

                {/* Sharp Terracotta Cutout Frame */}
                <div
                  className="snip-selection-frame"
                  style={{
                    left: activeSelection.x,
                    top: activeSelection.y,
                    width: activeSelection.width,
                    height: activeSelection.height,
                  }}
                />

                {/* Monospace W x H Pixel Badge */}
                {physicalDimBadge && badgeStyle && (
                  <div className="snip-size-badge" style={badgeStyle}>
                    <span>{physicalDimBadge.w}</span>
                    <span>×</span>
                    <span>{physicalDimBadge.h}</span>
                  </div>
                )}
              </>
            )
          )}
        </>
      )}

      {/* Color Eyedropper Magnified 9x9 Loupe (kept mounted so canvas ref is ready on first move) */}
      {session?.mode === 'eyedropper' && (
        <div
          className="eyedropper-loupe-anchor"
          style={{
            transform: `translate3d(${loupePosition.x}px, ${loupePosition.y}px, 0)`,
            opacity: cursor && imageReady ? 1 : 0,
          }}
        >
          <div className="eyedropper-ring">
            <canvas
              ref={loupeCanvasRef}
              width={LOUPE_SIZE}
              height={LOUPE_SIZE}
              className="eyedropper-loupe-canvas"
            />
          </div>

          <div className="eyedropper-readout">
            <span
              className="eyedropper-swatch"
              style={{ backgroundColor: sampledColor.hex }}
            />
            <span className="eyedropper-hex">{sampledColor.hex}</span>
            <span className="eyedropper-rgb">
              {sampledColor.r},{sampledColor.g},{sampledColor.b}
            </span>
          </div>
        </div>
      )}

      {/* Preview-only feedback toast */}
      {!api && previewToast && (
        <div className="capture-preview-toast">{previewToast}</div>
      )}
    </div>
  );
};

export default CaptureOverlay;
