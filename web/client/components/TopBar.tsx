import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronDown,
  Crop,
  FolderOpen,
  Lock,
  Pause,
  Pipette,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import { trackDownloadClick, trackEvent } from '../lib/analytics';
import { NOOK_LINKS } from '../lib/links';

export type NotchModeId = 1 | 2 | 3 | 4;
export type NavSectionId = 'top' | 'modes' | 'shortcuts';

interface TopBarProps {
  onNavigate: (sectionId: NavSectionId) => void;
}

interface ClipItem {
  slot: 1 | 2 | 3;
  title: string;
  meta: string;
}

interface QuickTask {
  id: number;
  label: string;
  done: boolean;
}

const MODE_TABS: readonly {
  id: NotchModeId;
  label: string;
}[] = [
  { id: 1, label: 'Clipboard' },
  { id: 2, label: 'Workspace' },
  { id: 3, label: 'Focus' },
  { id: 4, label: 'Tasks' },
];

const RECENT_CLIPS: readonly ClipItem[] = [
  { slot: 1, title: 'https://github.com/byAtulJain/nook', meta: 'Link' },
  { slot: 2, title: 'README.md', meta: '4.5 KB' },
  { slot: 3, title: 'nook-mascot.png', meta: '256×256 PNG' },
];

const WORKSPACE_TOOLS = [
  { id: 'snip', label: 'Snip', icon: Crop, status: 'Region capture copied to clipboard.' },
  { id: 'screen', label: 'Screen', icon: Camera, status: 'Full display saved to Pictures/Nook.' },
  { id: 'color', label: 'Pick Color', icon: Pipette, status: 'Copied #D4623B to clipboard.' },
  { id: 'folder', label: 'Folder', icon: FolderOpen, status: 'Opened local captures folder.' },
  { id: 'lock', label: 'Lock', icon: Lock, status: 'Instant workstation lock shortcut.' },
] as const;

const INITIAL_TASKS: readonly QuickTask[] = [
  { id: 1, label: 'Audit portable Windows build', done: false },
  { id: 2, label: 'Ship Nook Notch v1.4 notes', done: false },
  { id: 3, label: 'Verify clipboard paste latency', done: true },
];

function formatTimer(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const TopBar: React.FC<TopBarProps> = ({ onNavigate }) => {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<NotchModeId>(3);
  const [copiedSlot, setCopiedSlot] = useState<number | null>(null);
  const [activeTool, setActiveTool] = useState<string>('snip');
  const [isPlaying, setIsPlaying] = useState(true);
  const [timerRunning, setTimerRunning] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(24 * 60 + 59);
  const [tasks, setTasks] = useState<QuickTask[]>(() => [...INITIAL_TASKS]);

  const popoverRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 25 * 60));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'Escape' && open) {
        e.preventDefault();
        setOpen(false);
        return;
      }

      if (isTyping || e.metaKey || e.shiftKey) return;

      if (e.ctrlKey && e.altKey) {
        if (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4') {
          e.preventDefault();
          const nextMode = Number(e.key) as NotchModeId;
          setMode(nextMode);
          setOpen(true);
        }
        return;
      }

      if (e.altKey && !e.ctrlKey && open && mode === 1) {
        if (e.key === '1' || e.key === '2' || e.key === '3') {
          e.preventDefault();
          handleCopySlot(Number(e.key));
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, mode]);

  const handleCopySlot = (slot: number) => {
    setCopiedSlot(slot);
    trackEvent('interactive_notch_action', { action: 'clip_copy', slot });
    window.setTimeout(() => {
      setCopiedSlot((curr) => (curr === slot ? null : curr));
    }, 1400);
  };

  const handleToggleTask = (id: number) => {
    trackEvent('interactive_notch_action', { action: 'task_toggle', task_id: id });
    setTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, done: !t.done } : t)),
    );
  };

  const activeToolInfo =
    WORKSPACE_TOOLS.find((t) => t.id === activeTool) ?? WORKSPACE_TOOLS[0];

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <button
            type="button"
            className="topbar-brand"
            onClick={() => {
              setOpen(false);
              onNavigate('top');
            }}
            aria-label="Nook Notch home"
          >
            <img
              src="/media/nook-mascot.png"
              alt=""
              width={22}
              height={22}
              draggable={false}
              className="topbar-mascot"
            />
            <span className="topbar-brand-label">Nook Notch</span>
          </button>

          <div className="topbar-center">
            <button
              ref={triggerRef}
              type="button"
              className="notch-pill-trigger"
              aria-expanded={open}
              aria-controls="live-notch-popover"
              onClick={() => {
                setOpen((prev) => {
                  const next = !prev;
                  trackEvent('interactive_notch_toggle', { action: next ? 'open' : 'close' });
                  return next;
                });
              }}
            >
              <span className="sr-only">Open live notch preview </span>
              <span className="notch-pill-track">Midnight Vinyl</span>
              <span className="notch-pill-time">{formatTimer(secondsLeft)}</span>
              <ChevronDown size={13} className="notch-pill-chevron" aria-hidden="true" />
            </button>
          </div>

          <nav className="topbar-actions" aria-label="Primary">
            <button
              type="button"
              className="topbar-link"
              onClick={() => {
                setOpen(false);
                onNavigate('modes');
              }}
            >
              Modes
            </button>
            <button
              type="button"
              className="topbar-link"
              onClick={() => {
                setOpen(false);
                onNavigate('shortcuts');
              }}
            >
              Shortcuts
            </button>
            <a
              href={NOOK_LINKS.microsoftStore}
              target="_blank"
              rel="noopener noreferrer"
              className="topbar-download"
              onClick={() => trackDownloadClick('topbar', 'microsoft_store')}
            >
              Download Free
            </a>
          </nav>
        </div>
      </header>

      {open && (
        <>
          <div
            className="notch-popover-backdrop"
            aria-hidden="true"
            onClick={() => setOpen(false)}
          />
          <div
            ref={popoverRef}
            id="live-notch-popover"
            role="dialog"
            aria-label="Interactive Nook Notch preview"
            className="notch-popover"
          >
            <div className="notch-popover-head">
              <div className="notch-mode-tabs" role="tablist" aria-label="Notch modes">
                {MODE_TABS.map((tab) => {
                  const active = mode === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className={`notch-mode-tab${active ? ' is-active' : ''}`}
                      onClick={() => {
                        setMode(tab.id);
                        trackEvent('interactive_notch_mode', {
                          mode: tab.label.toLowerCase(),
                        });
                      }}
                    >
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                className="notch-popover-close"
                onClick={() => setOpen(false)}
                aria-label="Close notch preview"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>

            <div className="notch-popover-body">
              {mode === 1 && (
                <div className="notch-clip-list">
                  {RECENT_CLIPS.map((clip) => {
                    const isCopied = copiedSlot === clip.slot;
                    return (
                      <button
                        key={clip.slot}
                        type="button"
                        className={`notch-clip-row${isCopied ? ' is-copied' : ''}`}
                        onClick={() => handleCopySlot(clip.slot)}
                      >
                        <span className="notch-clip-left">
                          <span className="notch-slot-badge">{clip.slot}</span>
                          <span className="notch-clip-text">
                            <span className="notch-clip-title">{clip.title}</span>
                            <span className="notch-clip-sub">{clip.meta}</span>
                          </span>
                        </span>
                        <span className="notch-clip-status">
                          {isCopied ? 'Copied' : `Alt+${clip.slot}`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {mode === 2 && (
                <div>
                  <div className="notch-tool-grid">
                    {WORKSPACE_TOOLS.map((tool) => {
                      const Icon = tool.icon;
                      const isActive = activeTool === tool.id;
                      return (
                        <button
                          key={tool.id}
                          type="button"
                          className={`notch-tool-btn${isActive ? ' is-active' : ''}`}
                          onClick={() => setActiveTool(tool.id)}
                        >
                          <Icon size={16} aria-hidden="true" />
                          <span>{tool.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  <p className="notch-tool-status">{activeToolInfo.status}</p>
                </div>
              )}

              {mode === 3 && (
                <div className="notch-focus-grid">
                  <div className="notch-mini-card">
                    <div>
                      <div className="notch-track-label">
                        {isPlaying ? 'Now playing' : 'Paused'}
                      </div>
                      <p className="notch-track-title">Midnight Vinyl Sessions</p>
                      <p className="notch-track-artist">The Terracotta Quartet</p>
                    </div>
                    <div className="notch-media-controls">
                      <button
                        type="button"
                        className="notch-icon-btn"
                        aria-label="Previous track"
                      >
                        <SkipBack size={14} />
                      </button>
                      <button
                        type="button"
                        className="notch-icon-btn is-primary"
                        aria-label={isPlaying ? 'Pause playback' : 'Play playback'}
                        onClick={() => setIsPlaying((p) => !p)}
                      >
                        {isPlaying ? <Pause size={14} /> : <Play size={14} />}
                      </button>
                      <button
                        type="button"
                        className="notch-icon-btn"
                        aria-label="Next track"
                      >
                        <SkipForward size={14} />
                      </button>
                    </div>
                  </div>

                  <div className="notch-mini-card">
                    <div>
                      <div className="notch-track-label is-copper">Focus</div>
                      <div className="notch-timer-readout">{formatTimer(secondsLeft)}</div>
                    </div>
                    <div className="notch-timer-actions">
                      <button
                        type="button"
                        className="notch-timer-pill"
                        onClick={() => setTimerRunning((r) => !r)}
                      >
                        {timerRunning ? 'Pause' : 'Start'}
                      </button>
                      <button
                        type="button"
                        className="notch-timer-ghost"
                        aria-label="Reset focus timer"
                        onClick={() => {
                          setTimerRunning(false);
                          setSecondsLeft(24 * 60 + 59);
                        }}
                      >
                        <RotateCcw size={13} />
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {mode === 4 && (
                <div className="notch-task-list">
                  {tasks.map((task) => (
                    <button
                      key={task.id}
                      type="button"
                      className={`notch-task-row${task.done ? ' is-done' : ''}`}
                      onClick={() => handleToggleTask(task.id)}
                    >
                      <span className="notch-task-box" aria-hidden="true">
                        {task.done && <Check size={11} strokeWidth={2.5} />}
                      </span>
                      <span>{task.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
};
