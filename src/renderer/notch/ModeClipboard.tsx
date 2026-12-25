import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check, Copy, Image as ImageIcon, Pin } from 'lucide-react';
import type { ClipboardEntry, HotkeyConfig, NotchPosition } from '@shared/types';
import modeClipboardIcon from '../../../assets/icons/mode-clipboard.png';
import {
  collapsePreviewText,
  extractDomain,
  formatBytes,
  formatRelativeTime,
  getEntryKindMeta,
} from './utils';

export interface ModeClipboardProps {
  position?: NotchPosition;
  entries: ClipboardEntry[];
  autoPaste: boolean;
  hotkeys: HotkeyConfig;
  nowMs: number;
  onPasteItem: (id: string, autoPaste: boolean) => Promise<void> | void;
  onTogglePin: (id: string) => Promise<void> | void;
  onOpenVault: () => void;
}

interface FeedbackState {
  id: string;
  label: string;
}

function formatPasteRangeLabel(hotkeys: HotkeyConfig): string | null {
  const combos = [hotkeys.paste1, hotkeys.paste2, hotkeys.paste3].map((combo) =>
    (combo || '')
      .split('+')
      .map((part) => part.trim())
      .filter(Boolean),
  );
  if (combos.some((parts) => parts.length < 2)) {
    return null;
  }

  const prefix = combos[0].slice(0, -1).join('+');
  if (
    combos[1].slice(0, -1).join('+') !== prefix ||
    combos[2].slice(0, -1).join('+') !== prefix
  ) {
    return null;
  }

  const keys = combos.map((parts) => parts[parts.length - 1]);
  if (keys[0] === '1' && keys[1] === '2' && keys[2] === '3') {
    const candidate = `${prefix}+1–3`;
    return candidate.length <= 20 ? candidate : null;
  }
  if (keys[0] === 'Numpad1' && keys[1] === 'Numpad2' && keys[2] === 'Numpad3') {
    const candidate = `${prefix}+Num 1–3`;
    return candidate.length <= 22 ? candidate : null;
  }
  return null;
}

export const ModeClipboard: React.FC<ModeClipboardProps> = ({
  position = 'top',
  entries,
  autoPaste,
  hotkeys,
  nowMs,
  onPasteItem,
  onTogglePin,
  onOpenVault,
}) => {
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const timerRef = useRef<number | null>(null);
  const isSide = position === 'left' || position === 'right';

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const topThree = entries.slice(0, 3);
  const pasteRangeLabel = formatPasteRangeLabel(hotkeys);
  const headerHint = pasteRangeLabel
    ? autoPaste
      ? `${pasteRangeLabel} or click`
      : `${pasteRangeLabel} · click to copy`
    : autoPaste
      ? 'Slot 1–3 · click'
      : 'Slot 1–3 · copy';
  const headerHintTitle = `Instant paste: #1 ${hotkeys.paste1} · #2 ${hotkeys.paste2} · #3 ${hotkeys.paste3}`;

  const triggerAction = async (id: string, shouldAutoPaste: boolean) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    setFeedback({ id, label: shouldAutoPaste ? 'Pasted' : 'Copied' });
    timerRef.current = window.setTimeout(() => {
      setFeedback((prev) => (prev?.id === id ? null : prev));
    }, 950);
    await onPasteItem(id, shouldAutoPaste);
  };

  if (isSide) {
    return (
      <section className="mode-clipboard is-side" aria-label="Clipboard Vault">
        <div className="section-bar">
          <span className="section-label">
            Recent Clips
            {entries.length > 0 && (
              <span className="section-count">
                {topThree.length}/{entries.length}
              </span>
            )}
          </span>
          <span className="section-hint">
            {autoPaste ? 'Click to paste' : 'Click to copy'}
          </span>
        </div>

        {topThree.length === 0 ? (
          <div className="clip-empty-state">
            <img
              src={modeClipboardIcon}
              alt=""
              className="clip-empty-icon"
              draggable={false}
            />
            <div className="clip-empty-title">
              Copy text, images, or files — your top 3 appear here.
            </div>
            <div className="clip-empty-sub">Local-only history · instant restore</div>
          </div>
        ) : (
          <div className="clip-list is-side">
            {topThree.map((item, index) => {
              const slotNum = (index + 1) as 1 | 2 | 3;
              const slotShortcut =
                slotNum === 1
                  ? hotkeys.paste1
                  : slotNum === 2
                    ? hotkeys.paste2
                    : hotkeys.paste3;
              const isActiveFeedback = feedback?.id === item.id;
              const kindMeta = getEntryKindMeta(item);
              const relTime = formatRelativeTime(item.createdAt, nowMs);

              const renderSideBody = () => {
                if (item.kind === 'image') {
                  const dims =
                    item.width && item.height ? `${item.width}×${item.height}` : 'PNG';
                  const sizeText = item.byteSize ? formatBytes(item.byteSize) : null;
                  return (
                    <div className="clip-side-image-body">
                      <div className="clip-side-thumb" aria-hidden="true">
                        {item.thumbnailDataUrl ? (
                          <img
                            src={item.thumbnailDataUrl}
                            alt=""
                            className="clip-thumb-img"
                            draggable={false}
                          />
                        ) : (
                          <ImageIcon size={16} color="#9E988E" />
                        )}
                      </div>
                      <div className="clip-content">
                        <span className="clip-primary-text">Captured image</span>
                        <div className="clip-meta-row">
                          <span className="clip-meta-mono">{dims}</span>
                          {sizeText && (
                            <>
                              <span className="clip-meta-sep">·</span>
                              <span className="clip-meta-mono">{sizeText}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                }

                if (item.kind === 'files') {
                  const files = item.files ?? [];
                  const primaryName = files[0]?.name || 'Copied files';
                  const extraCount = Math.max(0, files.length - 1);
                  return (
                    <div className="clip-side-text-body">
                      <div className="clip-primary-row">
                        <span className="clip-side-preview">{primaryName}</span>
                        {extraCount > 0 && (
                          <span className="clip-more-badge">+{extraCount}</span>
                        )}
                      </div>
                      <div className="clip-meta-row">
                        <span className="clip-meta-mono">
                          {files.length} {files.length === 1 ? 'file' : 'files'}
                        </span>
                        <span className="clip-meta-sep">·</span>
                        <span className="clip-meta-mono">{formatBytes(item.totalSize)}</span>
                      </div>
                    </div>
                  );
                }

                const preview = collapsePreviewText(item.text) || '(Empty text)';
                const charTotal = item.charCount ?? item.text?.length ?? 0;
                const domain = item.subtype === 'url' ? extractDomain(item.text) : null;
                return (
                  <div className="clip-side-text-body">
                    <div
                      className={`clip-side-preview${item.subtype === 'code' ? ' is-mono' : ''}`}
                    >
                      {preview}
                    </div>
                    <div className="clip-meta-row">
                      {domain ? (
                        <span>{domain}</span>
                      ) : (
                        <span className="clip-meta-mono">
                          {charTotal.toLocaleString()} chars
                        </span>
                      )}
                    </div>
                  </div>
                );
              };

              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  className={`clip-card is-side ${item.pinned ? 'is-pinned' : ''} ${
                    isActiveFeedback ? 'is-feedback' : ''
                  }`}
                  onClick={() => void triggerAction(item.id, autoPaste)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      void triggerAction(item.id, autoPaste);
                    }
                  }}
                  title={
                    autoPaste
                      ? `Slot #${slotNum} (${slotShortcut}) · Click to paste`
                      : `Slot #${slotNum} (${slotShortcut}) · Click to copy`
                  }
                >
                  <div className="clip-side-card-head">
                    <div className="clip-side-card-badges">
                      <span
                        className={`clip-slot-badge${slotNum === 1 ? ' is-primary' : ''}`}
                        aria-hidden="true"
                      >
                        #{slotNum}
                      </span>
                      <span className={`clip-side-kind-tag ${kindMeta.tagClass}`}>
                        {kindMeta.tagLabel}
                      </span>
                      <span className="clip-meta-mono clip-side-time">{relTime}</span>
                    </div>

                    <div
                      className="clip-actions"
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => e.stopPropagation()}
                    >
                      {isActiveFeedback ? (
                        <span className="clip-feedback-pill">
                          <Check size={11} strokeWidth={2.5} />
                          {feedback.label}
                        </span>
                      ) : (
                        <>
                          {autoPaste && (
                            <button
                              type="button"
                              className="clip-action-btn is-side"
                              onClick={() => void triggerAction(item.id, false)}
                              title="Copy only (without auto-paste)"
                              aria-label="Copy only"
                            >
                              <Copy size={12.5} strokeWidth={1.9} />
                            </button>
                          )}
                          <button
                            type="button"
                            className={`clip-action-btn is-side ${item.pinned ? 'is-pinned' : ''}`}
                            onClick={() => void onTogglePin(item.id)}
                            title={item.pinned ? 'Unpin clip' : 'Pin clip'}
                            aria-label={item.pinned ? 'Unpin clip' : 'Pin clip'}
                            aria-pressed={item.pinned}
                          >
                            <Pin size={12.5} strokeWidth={1.9} />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {renderSideBody()}
                </div>
              );
            })}
          </div>
        )}

        <div className="clip-side-footer">
          <span className="clip-side-shortcut" title={headerHintTitle}>
            {pasteRangeLabel ?? 'Alt+1–3'}
          </span>
          <button
            type="button"
            className="section-link-btn"
            onClick={onOpenVault}
            title="Open full Clipboard Vault in Dashboard"
          >
            Vault
            <ArrowUpRight size={11} strokeWidth={2} />
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="mode-clipboard" aria-label="Clipboard Vault">
      <div className="section-bar">
        <span className="section-label">
          Recent Clips
          {entries.length > 0 && (
            <span className="section-count">
              {topThree.length}/{entries.length}
            </span>
          )}
        </span>

        <span className="section-meta-right">
          <span className="section-hint" title={headerHintTitle}>
            {headerHint}
          </span>
          <button
            type="button"
            className="section-link-btn"
            onClick={onOpenVault}
            title="Open full Clipboard Vault in Dashboard"
          >
            Vault
            <ArrowUpRight size={11} strokeWidth={2} />
          </button>
        </span>
      </div>

      {topThree.length === 0 ? (
        <div className="clip-empty-state">
          <img
            src={modeClipboardIcon}
            alt=""
            className="clip-empty-icon"
            draggable={false}
          />
          <div className="clip-empty-title">
            Copy text, images, or files — your top 3 appear here.
          </div>
          <div className="clip-empty-sub">Local-only history · instant restore</div>
        </div>
      ) : (
        <div className="clip-list">
          {topThree.map((item, index) => {
            const slotNum = (index + 1) as 1 | 2 | 3;
            const slotShortcut =
              slotNum === 1
                ? hotkeys.paste1
                : slotNum === 2
                  ? hotkeys.paste2
                  : hotkeys.paste3;
            const isActiveFeedback = feedback?.id === item.id;
            const kindMeta = getEntryKindMeta(item);
            const relTime = formatRelativeTime(item.createdAt, nowMs);

            const renderVisual = () => {
              if (item.kind === 'image') {
                return (
                  <div className="clip-visual" aria-hidden="true">
                    {item.thumbnailDataUrl ? (
                      <img
                        src={item.thumbnailDataUrl}
                        alt=""
                        className="clip-thumb-img"
                        draggable={false}
                      />
                    ) : (
                      <ImageIcon size={15} color="#9E988E" />
                    )}
                  </div>
                );
              }
              return (
                <div className={`clip-visual ${kindMeta.tagClass}`} aria-hidden="true">
                  <span className="clip-visual-label">{kindMeta.tagLabel}</span>
                </div>
              );
            };

            const renderDetails = () => {
              if (item.kind === 'image') {
                const dims =
                  item.width && item.height ? `${item.width}×${item.height}` : 'PNG';
                const sizeText = item.byteSize ? formatBytes(item.byteSize) : null;
                return (
                  <div className="clip-content">
                    <div className="clip-primary-row">
                      <span className="clip-primary-text">Image</span>
                    </div>
                    <div className="clip-meta-row">
                      <span className="clip-meta-mono">{dims}</span>
                      {sizeText && (
                        <>
                          <span className="clip-meta-sep">·</span>
                          <span className="clip-meta-mono">{sizeText}</span>
                        </>
                      )}
                      <span className="clip-meta-sep">·</span>
                      <span className="clip-meta-mono">{relTime}</span>
                    </div>
                  </div>
                );
              }

              if (item.kind === 'files') {
                const files = item.files ?? [];
                const primaryName = files[0]?.name || 'Copied files';
                const extraCount = Math.max(0, files.length - 1);
                return (
                  <div className="clip-content">
                    <div className="clip-primary-row">
                      <span className="clip-primary-text">{primaryName}</span>
                      {extraCount > 0 && (
                        <span className="clip-more-badge">+{extraCount} more</span>
                      )}
                    </div>
                    <div className="clip-meta-row">
                      <span className="clip-meta-mono">
                        {files.length} {files.length === 1 ? 'file' : 'files'}
                      </span>
                      <span className="clip-meta-sep">·</span>
                      <span className="clip-meta-mono">{formatBytes(item.totalSize)}</span>
                      <span className="clip-meta-sep">·</span>
                      <span className="clip-meta-mono">{relTime}</span>
                    </div>
                  </div>
                );
              }

              // Text / URL / Code
              const preview = collapsePreviewText(item.text) || '(Empty text)';
              const charTotal = item.charCount ?? item.text?.length ?? 0;
              const domain = item.subtype === 'url' ? extractDomain(item.text) : null;

              return (
                <div className="clip-content">
                  <div className="clip-primary-row">
                    <span
                      className={`clip-primary-text ${item.subtype === 'code' ? 'is-mono' : ''}`}
                    >
                      {preview}
                    </span>
                  </div>
                  <div className="clip-meta-row">
                    {domain ? (
                      <span>{domain}</span>
                    ) : (
                      <span className="clip-meta-mono">
                        {charTotal.toLocaleString()} chars
                      </span>
                    )}
                    <span className="clip-meta-sep">·</span>
                    <span className="clip-meta-mono">{relTime}</span>
                  </div>
                </div>
              );
            };

            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                className={`clip-card ${item.pinned ? 'is-pinned' : ''} ${
                  isActiveFeedback ? 'is-feedback' : ''
                }`}
                onClick={() => void triggerAction(item.id, autoPaste)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    void triggerAction(item.id, autoPaste);
                  }
                }}
                title={
                  autoPaste
                    ? `Slot #${slotNum} (${slotShortcut}) · Click to paste`
                    : `Slot #${slotNum} (${slotShortcut}) · Click to copy`
                }
              >
                <span
                  className={`clip-slot-badge${slotNum === 1 ? ' is-primary' : ''}`}
                  aria-hidden="true"
                >
                  {slotNum}
                </span>
                {renderVisual()}
                {renderDetails()}

                <div
                  className="clip-actions"
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  {isActiveFeedback ? (
                    <span className="clip-feedback-pill">
                      <Check size={11} strokeWidth={2.5} />
                      {feedback.label}
                    </span>
                  ) : (
                    <>
                      {autoPaste && (
                        <button
                          type="button"
                          className="clip-action-btn"
                          onClick={() => void triggerAction(item.id, false)}
                          title="Copy only (without auto-paste)"
                          aria-label="Copy only"
                        >
                          <Copy size={13} strokeWidth={1.9} />
                        </button>
                      )}
                      <button
                        type="button"
                        className={`clip-action-btn ${item.pinned ? 'is-pinned' : ''}`}
                        onClick={() => void onTogglePin(item.id)}
                        title={item.pinned ? 'Unpin clip' : 'Pin clip'}
                        aria-label={item.pinned ? 'Unpin clip' : 'Pin clip'}
                        aria-pressed={item.pinned}
                      >
                        <Pin size={13} strokeWidth={1.9} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};

export default ModeClipboard;
