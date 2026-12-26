import React, { useState } from 'react';
import { trackDownloadClick, trackEvent } from '../lib/analytics';
import { NOOK_LINKS } from '../lib/links';

interface PasteSlot {
  slot: 1 | 2 | 3;
  preview: string;
}

const PASTE_SLOTS: readonly PasteSlot[] = [
  { slot: 1, preview: 'https://github.com/byAtulJain/nook' },
  { slot: 2, preview: 'README.md (4.5 KB)' },
  { slot: 3, preview: 'nook-mascot.png (256×256)' },
];

export const HighlightsSection: React.FC = () => {
  const [selectedSlot, setSelectedSlot] = useState<1 | 2 | 3>(1);

  const activeClip =
    PASTE_SLOTS.find((item) => item.slot === selectedSlot) ?? PASTE_SLOTS[0];

  return (
    <section className="highlights-section" aria-label="Core highlights and dashboard">
      <div className="highlights-container">
        <div className="pillars-grid reveal-up">
          <article className="pillar-card">
            <h3 className="pillar-title">Instant paste</h3>
            <p className="pillar-copy">
              Hold <span className="mono">Alt</span> and tap 1, 2, or 3 to paste your
              last three copies anywhere.
            </p>

            <div className="paste-preview-box" aria-label="Preview numbered paste slots">
              <div className="paste-slot-bar" role="tablist" aria-label="Clipboard slot">
                {PASTE_SLOTS.map((item) => {
                  const isActive = item.slot === selectedSlot;
                  return (
                    <button
                      key={item.slot}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      className={`paste-slot-btn${isActive ? ' is-active' : ''}`}
                      onClick={() => {
                        setSelectedSlot(item.slot);
                        trackEvent('paste_slot_preview', { slot: item.slot });
                      }}
                    >
                      {item.slot}
                    </button>
                  );
                })}
              </div>
              <div className="paste-readout" aria-live="polite">
                <span className="paste-readout-value">{activeClip.preview}</span>
              </div>
            </div>
          </article>

          <article className="pillar-card">
            <h3 className="pillar-title">Zero click-steal</h3>
            <p className="pillar-copy">
              Clicks outside the notch pass straight to Windows. Everything stays local on
              your PC.
            </p>
          </article>

          <article className="pillar-card">
            <h3 className="pillar-title">Microsoft Store signed</h3>
            <p className="pillar-copy">
              Verified MSIX package with automatic updates and full open-source code.
            </p>
            <a
              href={NOOK_LINKS.microsoftStore}
              target="_blank"
              rel="noopener noreferrer"
              className="pillar-store-link"
              onClick={() => trackDownloadClick('highlights', 'microsoft_store')}
            >
              Microsoft Store ↗
            </a>
          </article>
        </div>

        <div className="dashboard-block reveal-up">
          <div className="dashboard-head">
            <h2 className="dashboard-title">One dashboard for everything.</h2>
            <p className="dashboard-sub">Themes, monitors, and custom shortcuts.</p>
          </div>

          <div
            className="dashboard-frame"
            data-media-protected="true"
            onContextMenu={(e) => e.preventDefault()}
          >
            <img
              src="/media/dashboard-overview.png"
              alt="Nook Notch companion dashboard showing live notch preview, themes, and Windows bridge status"
              className="dashboard-image"
              width={1599}
              height={1025}
              draggable={false}
              loading="eager"
            />
          </div>
        </div>
      </div>
    </section>
  );
};
