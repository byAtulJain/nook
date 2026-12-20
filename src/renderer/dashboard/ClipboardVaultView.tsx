import React, { useMemo, useState } from 'react';
import {
  Check,
  ClipboardList,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  Pin,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { ClipboardEntry, ClipboardFilter, HotkeyConfig } from '@shared/types';

interface ClipboardVaultViewProps {
  entries: ClipboardEntry[];
  hotkeys: HotkeyConfig;
  onCopyEntry: (id: string) => Promise<void> | void;
  onTogglePin: (id: string) => void;
  onDeleteEntry: (id: string) => void;
  onClearUnpinned: () => void;
  onOpenFile: (filePath: string) => void;
}

const MAX_VISIBLE_ITEMS = 50;

const FILTER_TABS: Array<{ id: ClipboardFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'text', label: 'Text' },
  { id: 'image', label: 'Images' },
  { id: 'files', label: 'Files' },
  { id: 'pinned', label: 'Pinned' },
];

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function getFileExtensionLabel(ext: string, isDir: boolean): string {
  if (isDir) return 'DIR';
  const cleaned = ext.replace(/^\./, '').trim();
  return cleaned ? `.${cleaned.toUpperCase()}` : 'FILE';
}

export const ClipboardVaultView: React.FC<ClipboardVaultViewProps> = ({
  entries,
  hotkeys,
  onCopyEntry,
  onTogglePin,
  onDeleteEntry,
  onClearUnpinned,
  onOpenFile,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<ClipboardFilter>('all');
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const boundedEntries = useMemo(() => entries.slice(0, MAX_VISIBLE_ITEMS), [entries]);

  // Top 3 recent entries surfaced inside Mode 1 of the notch (numbered slots 1–3)
  const inNotchSlotMap = useMemo(() => {
    const map = new Map<string, 1 | 2 | 3>();
    boundedEntries.slice(0, 3).forEach((item, index) => {
      map.set(item.id, (index + 1) as 1 | 2 | 3);
    });
    return map;
  }, [boundedEntries]);

  const counts = useMemo(() => {
    let text = 0;
    let image = 0;
    let files = 0;
    let pinned = 0;
    for (const item of boundedEntries) {
      if (item.kind === 'text') text += 1;
      if (item.kind === 'image') image += 1;
      if (item.kind === 'files') files += 1;
      if (item.pinned) pinned += 1;
    }
    return {
      all: boundedEntries.length,
      text,
      image,
      files,
      pinned,
      unpinned: boundedEntries.length - pinned,
    };
  }, [boundedEntries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return boundedEntries.filter((entry) => {
      if (activeFilter === 'pinned' && !entry.pinned) return false;
      if (activeFilter !== 'all' && activeFilter !== 'pinned' && entry.kind !== activeFilter) {
        return false;
      }
      if (!q) return true;

      if (entry.kind === 'text') {
        return (entry.text ?? '').toLowerCase().includes(q) || (entry.subtype ?? '').includes(q);
      }
      if (entry.kind === 'image') {
        const dims = entry.width && entry.height ? `${entry.width}x${entry.height}` : '';
        return 'image screenshot'.includes(q) || dims.includes(q);
      }
      if (entry.kind === 'files') {
        return (entry.files ?? []).some(
          (f) => f.name.toLowerCase().includes(q) || f.ext.toLowerCase().includes(q) || f.path.toLowerCase().includes(q),
        );
      }
      return false;
    });
  }, [boundedEntries, activeFilter, searchQuery]);

  const handleCopy = async (id: string) => {
    await onCopyEntry(id);
    setCopiedId(id);
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === id ? null : prev));
    }, 1500);
  };

  const handleConfirmClear = () => {
    onClearUnpinned();
    setConfirmingClear(false);
  };

  return (
    <div className="nook-stack">
      <header className="nook-page-header">
        <h1 className="nook-page-title">Clipboard Vault</h1>
        <p className="nook-page-subtitle">
          Saved text, links, images, and copied files. The top 3 recent items appear inside Mode 1.
        </p>
      </header>

      {/* Search & Filter Toolbar */}
      <div className="nook-vault-toolbar">
        <div className="nook-vault-search-row">
          <div className="nook-search-wrap">
            <Search size={15} className="nook-search-icon" />
            <input
              type="text"
              className="nook-search-input"
              placeholder="Search snippets, links, or filenames…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search clipboard history"
            />
            {searchQuery && (
              <button
                type="button"
                className="nook-search-clear"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        <div className="nook-filter-bar">
          <div className="nook-filter-tabs" role="tablist" aria-label="Filter clipboard entries">
            {FILTER_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeFilter === tab.id}
                className={`nook-filter-tab${activeFilter === tab.id ? ' is-active' : ''}`}
                onClick={() => setActiveFilter(tab.id)}
              >
                <span>{tab.label}</span>
                <span className="nook-filter-count">{counts[tab.id]}</span>
              </button>
            ))}
          </div>

          {confirmingClear ? (
            <div className="nook-confirm-inline">
              <span>Clear {counts.unpinned} unpinned?</span>
              <button
                type="button"
                className="nook-btn nook-btn-danger nook-btn-sm"
                onClick={handleConfirmClear}
              >
                Confirm clear
              </button>
              <button
                type="button"
                className="nook-btn nook-btn-sm"
                onClick={() => setConfirmingClear(false)}
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="nook-btn nook-btn-sm"
              disabled={counts.unpinned === 0}
              onClick={() => setConfirmingClear(true)}
            >
              Clear Unpinned
            </button>
          )}
        </div>
      </div>

      {/* Entry List Card */}
      <section className="nook-card" aria-label="Clipboard entries">
        {filteredEntries.length === 0 ? (
          <div className="nook-empty-state">
            <div className="nook-empty-icon">
              <ClipboardList size={18} />
            </div>
            <div className="nook-empty-title">
              {boundedEntries.length === 0 ? 'Your Clipboard Vault is empty' : 'No matching clipboard entries'}
            </div>
            <div className="nook-empty-desc">
              {boundedEntries.length === 0
                ? 'Copy any text, link, screenshot, or file on Windows and it will appear here automatically.'
                : 'Try adjusting your search query or switching to another category filter.'}
            </div>
          </div>
        ) : (
          filteredEntries.map((entry) => {
            const notchSlot = inNotchSlotMap.get(entry.id);
            const slotShortcut =
              notchSlot === 1
                ? hotkeys.paste1
                : notchSlot === 2
                  ? hotkeys.paste2
                  : notchSlot === 3
                    ? hotkeys.paste3
                    : null;
            const isCopied = copiedId === entry.id;
            const files = entry.files ?? [];

            return (
              <article key={entry.id} className="nook-clip-row">
                <div className="nook-clip-main">
                  <div className="nook-clip-meta-line">
                    {entry.kind === 'text' && (
                      <span className="nook-pill nook-pill-mono">
                        {entry.subtype === 'url'
                          ? 'URL'
                          : entry.subtype === 'code'
                            ? 'Code'
                            : 'Text'}
                      </span>
                    )}
                    {entry.kind === 'image' && (
                      <span className="nook-pill nook-pill-mono nook-pill-ochre">Image</span>
                    )}
                    {entry.kind === 'files' && (
                      <span className="nook-pill nook-pill-mono nook-pill-sage">
                        {files.length === 1 ? 'File' : `${files.length} Files`}
                      </span>
                    )}

                    {notchSlot && (
                      <span
                        className="nook-pill nook-pill-terracotta"
                        title={
                          slotShortcut
                            ? `Paste anywhere with ${slotShortcut}`
                            : `Notch quick-paste slot #${notchSlot}`
                        }
                      >
                        #{notchSlot} · In Notch
                      </span>
                    )}
                    {entry.pinned && <span className="nook-pill">Pinned</span>}

                    <span className="nook-clip-time">
                      {formatRelativeTime(entry.createdAt)}
                      {entry.kind === 'text' && entry.charCount ? ` · ${entry.charCount} chars` : ''}
                      {entry.kind === 'files' && entry.totalSize ? ` · ${formatBytes(entry.totalSize)}` : ''}
                    </span>
                  </div>

                  {/* Text / URL / Code preview */}
                  {entry.kind === 'text' && (
                    entry.subtype === 'code' ? (
                      <pre className="nook-clip-code">{entry.text ?? ''}</pre>
                    ) : entry.subtype === 'url' ? (
                      <p className="nook-clip-url">{entry.text ?? ''}</p>
                    ) : (
                      <p className="nook-clip-text">{entry.text ?? ''}</p>
                    )
                  )}

                  {/* Image preview */}
                  {entry.kind === 'image' && (
                    <div className="nook-clip-image-wrap">
                      {entry.thumbnailDataUrl ? (
                        <img
                          src={entry.thumbnailDataUrl}
                          alt="Copied image preview"
                          className="nook-clip-thumb"
                        />
                      ) : (
                        <div className="nook-clip-thumb-fallback" aria-hidden="true">
                          <ImageIcon size={18} />
                        </div>
                      )}
                      <div className="nook-clip-image-info">
                        <span className="nook-clip-image-dims">
                          {entry.width && entry.height ? `${entry.width} × ${entry.height} px` : 'Captured image'}
                        </span>
                        <span className="nook-clip-image-sub">
                          {entry.byteSize ? formatBytes(entry.byteSize) : 'Stored in local vault'}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Files preview */}
                  {entry.kind === 'files' && (
                    <div className="nook-clip-files">
                      {files.slice(0, 3).map((file, idx) => (
                        <div key={`${file.path}-${idx}`} className="nook-clip-file-item">
                          <span className="nook-pill nook-pill-mono">
                            {getFileExtensionLabel(file.ext, file.isDir)}
                          </span>
                          <span className="nook-clip-file-name" title={file.path}>
                            {file.name}
                          </span>
                          {!file.isDir && file.size > 0 && (
                            <span className="nook-clip-file-size">{formatBytes(file.size)}</span>
                          )}
                        </div>
                      ))}
                      {files.length > 3 && (
                        <span className="nook-clip-time">+{files.length - 3} more items</span>
                      )}
                    </div>
                  )}
                </div>

                <div className="nook-clip-actions">
                  <button
                    type="button"
                    className={`nook-btn nook-btn-sm${isCopied ? ' nook-btn-sage' : ''}`}
                    onClick={() => void handleCopy(entry.id)}
                    title="Copy back to clipboard"
                  >
                    {isCopied ? <Check size={13} /> : <Copy size={13} />}
                    <span>{isCopied ? 'Copied' : 'Copy'}</span>
                  </button>

                  {entry.kind === 'files' && files[0]?.path && (
                    <button
                      type="button"
                      className="nook-icon-btn"
                      onClick={() => onOpenFile(files[0].path)}
                      title={`Open ${files[0].name}`}
                      aria-label={`Open ${files[0].name}`}
                    >
                      <ExternalLink size={14} />
                    </button>
                  )}

                  <button
                    type="button"
                    className={`nook-icon-btn${entry.pinned ? ' is-pinned' : ''}`}
                    onClick={() => onTogglePin(entry.id)}
                    title={entry.pinned ? 'Unpin item' : 'Pin item'}
                    aria-label={entry.pinned ? 'Unpin item' : 'Pin item'}
                  >
                    <Pin size={14} />
                  </button>

                  <button
                    type="button"
                    className="nook-icon-btn is-danger"
                    onClick={() => onDeleteEntry(entry.id)}
                    title="Delete item"
                    aria-label="Delete item"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </article>
            );
          })
        )}
      </section>
    </div>
  );
};
