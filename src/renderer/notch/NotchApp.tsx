import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  EyeOff,
  PanelTop,
  Pin,
  PinOff,
  SlidersHorizontal,
} from 'lucide-react';
import {
  createDefaultUpdateState,
  NOTCH_DIMENSIONS,
  NOTCH_SIDE_DIMENSIONS,
} from '@shared/defaults';
import type {
  AudioState,
  ClipboardEntry,
  DashboardTab,
  FocusTimerState,
  MediaControlAction,
  MediaSessionState,
  NookSettings,
  NotchExpandOptions,
  NotchMode,
  NotchPosition,
  NotchRuntimeState,
  OpenWindowInfo,
  ToastTone,
  TodoTask,
  UpdateState,
} from '@shared/types';
import modeClipboardIcon from '../../../assets/icons/mode-clipboard.png';
import modeFocusIcon from '../../../assets/icons/mode-focus.png';
import modeTasksIcon from '../../../assets/icons/mode-tasks.png';
import modeWorkspaceIcon from '../../../assets/icons/mode-workspace.png';
import nookMascotIcon from '../../../assets/icons/nook-mascot.png';
import { CompactPill } from './CompactPill';
import { ModeClipboard } from './ModeClipboard';
import { ModeFocusMedia } from './ModeFocusMedia';
import { ModeTasks } from './ModeTasks';
import { ModeWorkspace } from './ModeWorkspace';
import { createFallbackSnapshot } from './fallbackData';

const MODE_TABS: ReadonlyArray<{
  mode: NotchMode;
  label: string;
  topLabel: string;
  sideLabel: string;
  icon: string;
}> = [
  { mode: 1, label: 'Clipboard', topLabel: 'Clips', sideLabel: 'Clips', icon: modeClipboardIcon },
  { mode: 2, label: 'Workspace', topLabel: 'Workspace', sideLabel: 'Work', icon: modeWorkspaceIcon },
  { mode: 3, label: 'Focus', topLabel: 'Focus', sideLabel: 'Focus', icon: modeFocusIcon },
  { mode: 4, label: 'Tasks', topLabel: 'Tasks', sideLabel: 'Tasks', icon: modeTasksIcon },
];

const POSITION_OPTIONS: ReadonlyArray<{
  value: NotchPosition;
  label: string;
  shortLabel: string;
}> = [
  { value: 'left', label: 'Dock Left', shortLabel: 'Left' },
  { value: 'top', label: 'Dock Top', shortLabel: 'Top' },
  { value: 'right', label: 'Dock Right', shortLabel: 'Right' },
];

function formatArrowHint(combo: string): string {
  return combo
    .replace(/\bLeft\b/gi, '←')
    .replace(/\bUp\b/gi, '↑')
    .replace(/\bRight\b/gi, '→')
    .replace(/\bDown\b/gi, '↓');
}

export const NotchApp: React.FC = () => {
  const api = typeof window !== 'undefined' ? window.nook : undefined;
  const fallbackRef = useRef(createFallbackSnapshot());

  const [runtime, setRuntime] = useState<NotchRuntimeState>(() =>
    api
      ? { ...fallbackRef.current.runtime, expanded: false }
      : fallbackRef.current.runtime,
  );
  const [settings, setSettings] = useState<NookSettings>(
    () => fallbackRef.current.settings,
  );
  const [clipboard, setClipboard] = useState<ClipboardEntry[]>(() =>
    api ? [] : fallbackRef.current.clipboard,
  );
  const [openWindows, setOpenWindows] = useState<OpenWindowInfo[]>(() =>
    api ? [] : fallbackRef.current.openWindows,
  );
  const [media, setMedia] = useState<MediaSessionState>(
    () => fallbackRef.current.media,
  );
  const [audio, setAudio] = useState<AudioState>(
    () => fallbackRef.current.audio,
  );
  const [focus, setFocus] = useState<FocusTimerState>(
    () => fallbackRef.current.focus,
  );
  const [tasks, setTasks] = useState<TodoTask[]>(() =>
    api ? [] : fallbackRef.current.tasks,
  );
  const [updateState, setUpdateState] = useState<UpdateState>(() =>
    createDefaultUpdateState(),
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [dockMenuOpen, setDockMenuOpen] = useState(false);
  const [repositioning, setRepositioning] = useState(false);

  const localToastTimerRef = useRef<number | null>(null);
  const localCollapseTimerRef = useRef<number | null>(null);
  const touchPromotedInExpandRef = useRef(false);
  const dockControlRef = useRef<HTMLDivElement | null>(null);

  const position: NotchPosition = runtime.position ?? settings.position ?? 'top';
  const isSide = position === 'left' || position === 'right';
  const prevPositionRef = useRef<NotchPosition>(position);

  useEffect(() => {
    if (!runtime.expanded) {
      touchPromotedInExpandRef.current = false;
      setDockMenuOpen(false);
    }
  }, [runtime.expanded]);

  useEffect(() => {
    if (prevPositionRef.current !== position) {
      prevPositionRef.current = position;
      setDockMenuOpen(false);
      setRepositioning(true);
      const raf = window.requestAnimationFrame(() => {
        setRepositioning(false);
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [position]);

  useEffect(() => {
    if (!dockMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        dockControlRef.current &&
        e.target instanceof Node &&
        !dockControlRef.current.contains(e.target)
      ) {
        setDockMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [dockMenuOpen]);

  const showPreviewToast = useCallback((message: string, tone: ToastTone = 'sage') => {
    if (localToastTimerRef.current !== null) {
      window.clearTimeout(localToastTimerRef.current);
    }
    const id = Date.now();
    setRuntime((prev) => ({ ...prev, toast: { id, message, tone } }));
    localToastTimerRef.current = window.setTimeout(() => {
      setRuntime((prev) => (prev.toast?.id === id ? { ...prev, toast: null } : prev));
    }, 2400);
  }, []);

  // Hydrate initial snapshot and subscribe to all live Electron events
  useEffect(() => {
    if (!api) return;
    let active = true;
    let receivedUpdatePush = false;

    const unsubscribers = [
      api.onRuntimeChanged((next) => setRuntime(next)),
      api.onSettingsChanged((next) => setSettings(next)),
      api.onClipboardChanged((next) => setClipboard(next)),
      api.onOpenWindowsChanged((next) => setOpenWindows(next)),
      api.onMediaChanged((next) => setMedia(next)),
      api.onAudioChanged((next) => setAudio(next)),
      api.onFocusChanged((next) => setFocus(next)),
      api.onTasksChanged((next) => setTasks(next)),
      api.onUpdateChanged((next) => {
        receivedUpdatePush = true;
        setUpdateState(next);
      }),
    ];

    api
      .getSnapshot()
      .then((snap) => {
        if (!active || !snap) return;
        setRuntime(snap.runtime);
        setSettings(snap.settings);
        setClipboard(snap.clipboard);
        setOpenWindows(snap.openWindows);
        setMedia(snap.media);
        setAudio(snap.audio);
        setFocus(snap.focus);
        setTasks(snap.tasks ?? []);
        if (snap.update && !receivedUpdatePush) {
          setUpdateState(snap.update);
        }
      })
      .catch(() => {
        // Keep safe state if IPC is temporarily unavailable during startup
      });

    api
      .getUpdateState()
      .then((next) => {
        if (active && !receivedUpdatePush && next) {
          setUpdateState(next);
        }
      })
      .catch(() => {
        // Keep default update state cleanly if IPC is unavailable
      });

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

  // Refresh relative timestamps gently every 30s
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Refresh open windows when entering Mode 2 while expanded
  useEffect(() => {
    if (!api) return;
    if (runtime.expanded && runtime.activeMode === 2) {
      api
        .listOpenWindows()
        .then((list) => setOpenWindows(list))
        .catch(() => {});
    }
  }, [api, runtime.expanded, runtime.activeMode]);

  // Standalone browser preview focus timer tick
  useEffect(() => {
    if (api || focus.status !== 'running') return;
    const id = window.setInterval(() => {
      setFocus((prev) => {
        if (prev.status !== 'running') return prev;
        if (prev.remainingSeconds <= 1) {
          const nextPhase = prev.phase === 'focus' ? 'break' : 'focus';
          const nextTotal =
            (nextPhase === 'focus' ? settings.focusMinutes : settings.breakMinutes) * 60;
          return {
            phase: nextPhase,
            status: 'idle',
            remainingSeconds: nextTotal,
            totalSeconds: nextTotal,
            completedSessions:
              prev.phase === 'focus'
                ? prev.completedSessions + 1
                : prev.completedSessions,
          };
        }
        return { ...prev, remainingSeconds: prev.remainingSeconds - 1 };
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [api, focus.status, settings.breakMinutes, settings.focusMinutes]);

  // Cleanup local preview timers on unmount
  useEffect(() => {
    return () => {
      if (localToastTimerRef.current !== null) {
        window.clearTimeout(localToastTimerRef.current);
      }
      if (localCollapseTimerRef.current !== null) {
        window.clearTimeout(localCollapseTimerRef.current);
      }
    };
  }, []);

  const handleSetMode = useCallback(
    (mode: NotchMode) => {
      setDockMenuOpen(false);
      if (api) {
        api
          .setMode(mode)
          .then((next) => setRuntime(next))
          .catch(() => {});
        return;
      }
      setRuntime((prev) => ({ ...prev, activeMode: mode, expanded: true }));
    },
    [api],
  );

  const handleSetPosition = useCallback(
    (nextPosition: NotchPosition) => {
      setDockMenuOpen(false);
      if (api && typeof api.setPosition === 'function') {
        api
          .setPosition(nextPosition)
          .then((next) => setRuntime(next))
          .catch(() => {});
        return;
      }
      setRuntime((prev) => ({ ...prev, position: nextPosition, visible: true }));
      setSettings((prev) => ({ ...prev, position: nextPosition }));
      const label =
        nextPosition === 'left'
          ? 'Docked Left'
          : nextPosition === 'right'
            ? 'Docked Right'
            : 'Docked Top';
      showPreviewToast(label, 'terracotta');
    },
    [api, showPreviewToast],
  );

  const handleExpand = useCallback(
    (options?: NotchExpandOptions) => {
      if (api) {
        api
          .setExpanded(true, {
            stickyUntilOutsideClick: options?.stickyUntilOutsideClick ?? true,
            source: options?.source ?? 'click',
          })
          .then((next) => setRuntime(next))
          .catch(() => {});
        return;
      }
      setRuntime((prev) => ({ ...prev, expanded: true }));
    },
    [api],
  );

  const handleCollapse = useCallback(() => {
    if (api) {
      api
        .setExpanded(false, { pinnedOpen: false })
        .then((next) => setRuntime(next))
        .catch(() => {});
      return;
    }
    setRuntime((prev) => ({ ...prev, expanded: false, pinnedOpen: false }));
  }, [api]);

  const handleExpandedPointerDownCapture = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!api || !runtime.expanded || touchPromotedInExpandRef.current) return;
      if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
      if (e.target instanceof Element && e.target.closest('[data-no-sticky="true"]')) {
        return;
      }
      touchPromotedInExpandRef.current = true;
      api
        .setExpanded(true, { stickyUntilOutsideClick: true, source: 'touch' })
        .catch(() => {});
    },
    [api, runtime.expanded],
  );

  const handleTogglePinOpen = useCallback(() => {
    const nextPinned = !runtime.pinnedOpen;
    if (api) {
      api
        .setPinnedOpen(nextPinned)
        .then((next) => setRuntime(next))
        .catch(() => {});
      return;
    }
    setRuntime((prev) => ({
      ...prev,
      pinnedOpen: nextPinned,
      expanded: nextPinned ? true : prev.expanded,
    }));
  }, [api, runtime.pinnedOpen]);

  const handleToggleVisibility = useCallback(() => {
    if (api) {
      api
        .toggleVisibility()
        .then((next) => setRuntime(next))
        .catch(() => {});
      return;
    }
    setRuntime((prev) => ({ ...prev, expanded: !prev.expanded }));
  }, [api]);

  const handleOpenDashboard = useCallback(
    (tab?: DashboardTab) => {
      if (api) {
        api.openDashboard(tab).catch(() => {});
        return;
      }
      showPreviewToast(`Dashboard (${tab ?? 'overview'})`, 'ochre');
    },
    [api, showPreviewToast],
  );

  const handleOpenStoreUpdate = useCallback(() => {
    if (api) {
      api.openStoreUpdate().catch(() => {});
      return;
    }
    showPreviewToast('Opening Microsoft Store', 'terracotta');
  }, [api, showPreviewToast]);

  const handleDismissToast = useCallback(() => {
    if (api) {
      api.dismissToast().catch(() => {});
    }
    setRuntime((prev) => ({ ...prev, toast: null }));
  }, [api]);

  // Keyboard shortcuts when window has focus (also enables smooth browser preview testing)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target?.isContentEditable
      ) {
        return;
      }
      if (e.ctrlKey && e.altKey && !e.metaKey && !e.shiftKey) {
        if (!api && e.key === 'ArrowLeft') {
          e.preventDefault();
          handleSetPosition('left');
          return;
        }
        if (!api && e.key === 'ArrowUp') {
          e.preventDefault();
          handleSetPosition('top');
          return;
        }
        if (!api && e.key === 'ArrowRight') {
          e.preventDefault();
          handleSetPosition('right');
          return;
        }
        if (e.key === '1') {
          e.preventDefault();
          handleSetMode(1);
        } else if (e.key === '2') {
          e.preventDefault();
          handleSetMode(2);
        } else if (e.key === '3') {
          e.preventDefault();
          handleSetMode(3);
        } else if (e.key === '4') {
          e.preventDefault();
          handleSetMode(4);
        }
      } else if (e.key === 'Escape') {
        if (dockMenuOpen) {
          e.preventDefault();
          setDockMenuOpen(false);
        } else if (runtime.expanded) {
          e.preventDefault();
          handleCollapse();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [api, dockMenuOpen, handleCollapse, handleSetMode, handleSetPosition, runtime.expanded]);

  // Preview-only hover fallback (main process tracks pointer geometry directly in Electron)
  const handleMouseEnter = () => {
    if (api) {
      return;
    }
    if (localCollapseTimerRef.current !== null) {
      window.clearTimeout(localCollapseTimerRef.current);
      localCollapseTimerRef.current = null;
    }
    if (settings.hoverExpandEnabled && !runtime.expanded) {
      setRuntime((prev) => ({ ...prev, expanded: true }));
    }
  };

  const handleMouseLeave = () => {
    if (api) {
      return;
    }
    if (settings.hoverExpandEnabled && !runtime.pinnedOpen) {
      localCollapseTimerRef.current = window.setTimeout(() => {
        setRuntime((prev) => (prev.pinnedOpen ? prev : { ...prev, expanded: false }));
      }, settings.hoverCollapseDelayMs);
    }
  };

  // Mode 1 handlers
  const handlePasteClipboard = async (id: string, autoPaste: boolean) => {
    if (api) {
      await api.pasteClipboardEntry(id, { autoPaste }).catch(() => {});
      return;
    }
    showPreviewToast(autoPaste ? 'Pasted' : 'Copied', 'sage');
  };

  const handleTogglePinClip = async (id: string) => {
    if (api) {
      const updated = await api.togglePinClipboardEntry(id).catch(() => null);
      if (updated) setClipboard(updated);
      return;
    }
    setClipboard((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, pinned: !item.pinned } : item,
      ),
    );
  };

  // Mode 2 handlers
  const handleRegionSnip = () => {
    if (api) {
      api.startCapture('snip').catch(() => {});
      return;
    }
    showPreviewToast('Snip overlay active', 'terracotta');
  };

  const handleCaptureFullscreen = () => {
    if (api) {
      api.captureFullScreen().catch(() => {});
      return;
    }
    showPreviewToast('Saved PNG & copied', 'sage');
  };

  const handleColorPicker = () => {
    if (api) {
      api.startCapture('eyedropper').catch(() => {});
      return;
    }
    showPreviewToast('Copied #C85A32', 'sage');
  };

  const handleOpenQuickFolder = () => {
    if (api) {
      api.openQuickFolder().catch(() => {});
      return;
    }
    showPreviewToast('Opened Nook Captures', 'ochre');
  };

  const handleLockScreen = () => {
    if (api) {
      api.lockScreen().catch(() => {});
      return;
    }
    showPreviewToast('Workstation locked', 'rust');
  };

  const handleFocusWindow = (hwnd: string) => {
    if (api) {
      api.focusWindow(hwnd).catch(() => {});
      return;
    }
    const target = openWindows.find((w) => w.hwnd === hwnd);
    showPreviewToast(`Focused ${target?.title || 'window'}`, 'ochre');
  };

  const handleLaunchApp = (target: string) => {
    if (api) {
      api.launchApp(target).catch(() => {});
      return;
    }
    showPreviewToast(`Launching ${target}`, 'ochre');
  };

  const handleRefreshWindows = () => {
    if (api) {
      api
        .listOpenWindows()
        .then((list) => setOpenWindows(list))
        .catch(() => {});
    }
  };

  // Mode 3 handlers
  const handleMediaControl = (action: MediaControlAction) => {
    if (api) {
      api
        .controlMedia(action)
        .then((next) => setMedia(next))
        .catch(() => {});
      return;
    }
    if (action === 'play-pause') {
      setMedia((prev) => ({
        ...prev,
        available: true,
        title: prev.title || 'Ambient Focus Loops',
        artist: prev.artist || 'Nook Preview',
        appName: prev.appName || 'Preview',
        status: prev.status === 'playing' ? 'paused' : 'playing',
      }));
    }
  };

  const handleSetVolume = (volume: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(volume)));
    if (api) {
      api
        .setVolume(clamped)
        .then((next) => setAudio(next))
        .catch(() => {});
      return;
    }
    setAudio((prev) => ({ ...prev, volume: clamped, speakerMuted: false }));
  };

  const handleToggleSpeakerMute = () => {
    if (api) {
      api
        .toggleSpeakerMute()
        .then((next) => setAudio(next))
        .catch(() => {});
      return;
    }
    setAudio((prev) => ({ ...prev, speakerMuted: !prev.speakerMuted }));
  };

  const handleToggleMicMute = () => {
    if (api) {
      api
        .toggleMicMute()
        .then((next) => setAudio(next))
        .catch(() => {});
      return;
    }
    setAudio((prev) =>
      prev.hasMic ? { ...prev, micMuted: !prev.micMuted } : prev,
    );
  };

  const handleStartFocus = () => {
    if (api) {
      api
        .startFocus()
        .then((next) => setFocus(next))
        .catch(() => {});
      return;
    }
    setFocus((prev) => ({ ...prev, status: 'running' }));
  };

  const handlePauseFocus = () => {
    if (api) {
      api
        .pauseFocus()
        .then((next) => setFocus(next))
        .catch(() => {});
      return;
    }
    setFocus((prev) => ({ ...prev, status: 'paused' }));
  };

  const handleResetFocus = () => {
    if (api) {
      api
        .resetFocus()
        .then((next) => setFocus(next))
        .catch(() => {});
      return;
    }
    setFocus((prev) => {
      const total =
        (prev.phase === 'focus' ? settings.focusMinutes : settings.breakMinutes) * 60;
      return { ...prev, status: 'idle', remainingSeconds: total, totalSeconds: total };
    });
  };

  const handleSkipFocusPhase = () => {
    if (api) {
      api
        .skipFocusPhase()
        .then((next) => setFocus(next))
        .catch(() => {});
      return;
    }
    setFocus((prev) => {
      const nextPhase = prev.phase === 'focus' ? 'break' : 'focus';
      const total =
        (nextPhase === 'focus' ? settings.focusMinutes : settings.breakMinutes) * 60;
      return {
        ...prev,
        phase: nextPhase,
        status: 'idle',
        remainingSeconds: total,
        totalSeconds: total,
      };
    });
  };

  // Mode 4 handlers
  const handleAddTask = async (text: string) => {
    const cleaned = text.trim();
    if (!cleaned) return;
    if (api) {
      const created = await api.addTask(cleaned).catch(() => null);
      if (created) {
        setTasks((prev) => (prev.some((t) => t.id === created.id) ? prev : [created, ...prev]));
      }
      return;
    }
    const localTask: TodoTask = {
      id: `preview-task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text: cleaned.slice(0, 200),
      completed: false,
      createdAt: Date.now(),
    };
    setTasks((prev) => [localTask, ...prev]);
  };

  const handleEditTask = async (id: string, text: string) => {
    const cleaned = text.trim();
    if (!cleaned) return;
    if (api) {
      const updated = await api.updateTask(id, cleaned).catch(() => null);
      if (updated) setTasks(updated);
      return;
    }
    setTasks((prev) =>
      prev.map((task) =>
        task.id === id ? { ...task, text: cleaned.slice(0, 200) } : task,
      ),
    );
  };

  const handleToggleTask = async (id: string) => {
    if (api) {
      const updated = await api.toggleTask(id).catch(() => null);
      if (updated) setTasks(updated);
      return;
    }
    setTasks((prev) =>
      prev.map((task) =>
        task.id === id
          ? {
              ...task,
              completed: !task.completed,
              completedAt: !task.completed ? Date.now() : undefined,
            }
          : task,
      ),
    );
  };

  const handleDeleteTask = async (id: string) => {
    if (api) {
      const updated = await api.deleteTask(id).catch(() => null);
      if (updated) setTasks(updated);
      return;
    }
    setTasks((prev) => prev.filter((task) => task.id !== id));
  };

  const handleClearCompletedTasks = async () => {
    if (api) {
      const updated = await api.clearCompletedTasks().catch(() => null);
      if (updated) setTasks(updated);
      return;
    }
    setTasks((prev) => prev.filter((task) => !task.completed));
  };

  const isDualCompact =
    !runtime.expanded &&
    (runtime.compactWide ||
      (focus.status === 'running' && media.available && media.status === 'playing'));

  const chassisWidth = isSide
    ? runtime.expanded
      ? NOTCH_SIDE_DIMENSIONS.expandedWidth
      : isDualCompact
        ? NOTCH_SIDE_DIMENSIONS.collapsedDualWidth
        : NOTCH_SIDE_DIMENSIONS.collapsedWidth
    : runtime.expanded
      ? NOTCH_DIMENSIONS.expandedWidth
      : isDualCompact
        ? NOTCH_DIMENSIONS.collapsedDualWidth
        : NOTCH_DIMENSIONS.collapsedWidth;

  const chassisHeight = isSide
    ? runtime.expanded
      ? NOTCH_SIDE_DIMENSIONS.expandedHeight
      : isDualCompact
        ? NOTCH_SIDE_DIMENSIONS.collapsedDualHeight
        : NOTCH_SIDE_DIMENSIONS.collapsedHeight
    : runtime.expanded
      ? NOTCH_DIMENSIONS.expandedHeight
      : NOTCH_DIMENSIONS.collapsedHeight;

  const isCompactHighlighted =
    !runtime.expanded && runtime.tutorialHighlight === 'compact';
  const isControlsHighlighted = runtime.tutorialHighlight === 'controls';
  const showUpdateAction = updateState.status === 'available' && !updateState.dismissed;
  const dockTooltip = `Move Notch (${formatArrowHint(settings.hotkeys.positionLeft)} / ${formatArrowHint(settings.hotkeys.positionTop)} / ${formatArrowHint(settings.hotkeys.positionRight)})`;

  const renderPositionArrow = (pos: NotchPosition, size = 12) => {
    if (pos === 'left') return <ArrowLeft size={size} strokeWidth={2.2} />;
    if (pos === 'right') return <ArrowRight size={size} strokeWidth={2.2} />;
    return <ArrowUp size={size} strokeWidth={2.2} />;
  };

  const renderCollapseIcon = () => {
    if (position === 'left') return <ChevronLeft size={14} strokeWidth={2} />;
    if (position === 'right') return <ChevronRight size={14} strokeWidth={2} />;
    return <ChevronUp size={14} strokeWidth={2} />;
  };

  const getPositionShortcut = (pos: NotchPosition) =>
    pos === 'left'
      ? settings.hotkeys.positionLeft
      : pos === 'right'
        ? settings.hotkeys.positionRight
        : settings.hotkeys.positionTop;

  return (
    <div className="notch-stage notch-viewport" data-position={position}>
      <div
        className={`notch-chassis notch-shell ${runtime.expanded ? 'is-expanded' : 'is-compact'} ${
          isDualCompact ? 'is-compact-wide' : ''
        } ${isCompactHighlighted ? 'is-tutorial-highlight' : ''} ${
          runtime.visible ? '' : 'is-hidden'
        } ${repositioning ? 'is-repositioning' : ''}`}
        data-position={position}
        style={{ width: chassisWidth, height: chassisHeight }}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        {!runtime.expanded ? (
          <CompactPill
            position={position}
            activeMode={runtime.activeMode}
            toast={runtime.toast}
            focus={focus}
            media={media}
            hotkeys={settings.hotkeys}
            tutorialHighlight={isCompactHighlighted}
            onExpand={handleExpand}
          />
        ) : (
          <div
            className="notch-expanded-shell"
            data-position={position}
            onPointerDownCapture={handleExpandedPointerDownCapture}
          >
            {/* Expanded Notch Header */}
            {isSide ? (
              <header className="notch-header notch-header-side">
                <div className="notch-side-header-top">
                  <div className="notch-side-brand-group">
                    <img
                      src={nookMascotIcon}
                      alt="Nook"
                      className="notch-brand-mark is-side"
                      draggable={false}
                    />
                    <div
                      className="side-pos-switcher"
                      role="radiogroup"
                      aria-label="Notch dock position"
                    >
                      {POSITION_OPTIONS.map((opt) => {
                        const active = position === opt.value;
                        const hotkey = formatArrowHint(getPositionShortcut(opt.value));
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            className={`side-pos-btn${active ? ' is-active' : ''}`}
                            onClick={() => handleSetPosition(opt.value)}
                            title={`${opt.label} (${hotkey})`}
                            aria-label={`${opt.label} (${hotkey})`}
                          >
                            {renderPositionArrow(opt.value, 12)}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div
                    className={`notch-header-right is-side${
                      isControlsHighlighted ? ' is-tutorial-highlight' : ''
                    }`}
                  >
                    {showUpdateAction && (
                      <button
                        type="button"
                        className="header-icon-btn is-update-side"
                        onClick={handleOpenStoreUpdate}
                        data-no-sticky="true"
                        title="Update available on Microsoft Store"
                        aria-label="Update available on Microsoft Store"
                      >
                        <ArrowUp size={13} strokeWidth={2.5} />
                      </button>
                    )}

                    <button
                      type="button"
                      className={`header-icon-btn is-side ${runtime.pinnedOpen ? 'is-pinned' : ''}`}
                      onClick={handleTogglePinOpen}
                      aria-pressed={runtime.pinnedOpen}
                      title={
                        runtime.pinnedOpen
                          ? 'Unpin notch (auto-collapse on leave)'
                          : 'Pin notch open'
                      }
                      aria-label={runtime.pinnedOpen ? 'Unpin notch' : 'Pin notch open'}
                    >
                      {runtime.pinnedOpen ? (
                        <PinOff size={13} strokeWidth={2} />
                      ) : (
                        <Pin size={13} strokeWidth={2} />
                      )}
                    </button>

                    <button
                      type="button"
                      className="header-icon-btn is-side"
                      onClick={() => handleOpenDashboard('overview')}
                      title="Open Nook Dashboard"
                      aria-label="Open Nook Dashboard"
                    >
                      <SlidersHorizontal size={13} strokeWidth={2} />
                    </button>

                    <button
                      type="button"
                      className="header-icon-btn is-side"
                      onClick={handleCollapse}
                      data-no-sticky="true"
                      title="Collapse notch (Esc)"
                      aria-label="Collapse notch"
                    >
                      {renderCollapseIcon()}
                    </button>

                    <button
                      type="button"
                      className="header-icon-btn is-side"
                      onClick={handleToggleVisibility}
                      data-no-sticky="true"
                      title={`Hide notch (${settings.hotkeys.toggleChord})`}
                      aria-label={`Hide notch (${settings.hotkeys.toggleChord})`}
                    >
                      <EyeOff size={13} strokeWidth={2} />
                    </button>
                  </div>
                </div>

                <nav className="mode-switcher is-side-tabs" aria-label="Notch Modes">
                  {MODE_TABS.map((tab) => {
                    const isActive = runtime.activeMode === tab.mode;
                    const isTutorialTarget = runtime.tutorialHighlight === `mode-${tab.mode}`;
                    const shortcut =
                      tab.mode === 1
                        ? settings.hotkeys.mode1
                        : tab.mode === 2
                          ? settings.hotkeys.mode2
                          : tab.mode === 3
                            ? settings.hotkeys.mode3
                            : settings.hotkeys.mode4;
                    return (
                      <button
                        key={tab.mode}
                        type="button"
                        className={`mode-pill is-side-tab mode-${tab.mode} ${
                          isActive ? 'is-active' : ''
                        }${isTutorialTarget ? ' is-tutorial-highlight' : ''}`}
                        onClick={() => handleSetMode(tab.mode)}
                        aria-pressed={isActive}
                        aria-label={`${tab.label} (${shortcut})`}
                        title={`${tab.label} (${shortcut})`}
                      >
                        <img
                          src={tab.icon}
                          alt=""
                          className="mode-pill-icon is-side"
                          draggable={false}
                        />
                        <span className="mode-pill-label">{tab.sideLabel}</span>
                      </button>
                    );
                  })}
                </nav>
              </header>
            ) : (
              <header className="notch-header">
                <div className="notch-header-left">
                  <img
                    src={nookMascotIcon}
                    alt="Nook"
                    className="notch-brand-mark"
                    draggable={false}
                  />
                  <nav className="mode-switcher" aria-label="Notch Modes">
                    {MODE_TABS.map((tab) => {
                      const isActive = runtime.activeMode === tab.mode;
                      const isTutorialTarget = runtime.tutorialHighlight === `mode-${tab.mode}`;
                      const shortcut =
                        tab.mode === 1
                          ? settings.hotkeys.mode1
                          : tab.mode === 2
                            ? settings.hotkeys.mode2
                            : tab.mode === 3
                              ? settings.hotkeys.mode3
                              : settings.hotkeys.mode4;
                      return (
                        <button
                          key={tab.mode}
                          type="button"
                          className={`mode-pill mode-${tab.mode}${
                            isActive ? ' is-active' : ''
                          }${isTutorialTarget ? ' is-tutorial-highlight' : ''}`}
                          onClick={() => handleSetMode(tab.mode)}
                          aria-pressed={isActive}
                          aria-label={`${tab.label} (${shortcut})`}
                          title={`${tab.label} (${shortcut})`}
                        >
                          <img
                            src={tab.icon}
                            alt=""
                            className="mode-pill-icon"
                            draggable={false}
                          />
                          <span className="mode-pill-label">{tab.topLabel}</span>
                        </button>
                      );
                    })}
                  </nav>
                </div>

                <div
                  className={`notch-header-right${
                    isControlsHighlighted ? ' is-tutorial-highlight' : ''
                  }`}
                >
                  {showUpdateAction && (
                    <button
                      type="button"
                      className="header-update-pill"
                      onClick={handleOpenStoreUpdate}
                      data-no-sticky="true"
                      title="Update available on Microsoft Store"
                      aria-label="Update available on Microsoft Store"
                    >
                      <ArrowUp size={11} strokeWidth={2.5} aria-hidden="true" />
                      <span>Update</span>
                    </button>
                  )}

                  <div className="top-dock-control" ref={dockControlRef}>
                    <button
                      type="button"
                      className={`header-icon-btn ${dockMenuOpen ? 'is-dock-open' : ''}`}
                      onClick={() => setDockMenuOpen((prev) => !prev)}
                      aria-expanded={dockMenuOpen}
                      aria-haspopup="true"
                      title={dockTooltip}
                      aria-label="Move Notch position"
                    >
                      <PanelTop size={14} strokeWidth={2} />
                    </button>

                    {dockMenuOpen && (
                      <div
                        className="top-dock-popover"
                        role="radiogroup"
                        aria-label="Dock Notch position"
                      >
                        {POSITION_OPTIONS.map((opt) => {
                          const active = position === opt.value;
                          const hotkey = formatArrowHint(getPositionShortcut(opt.value));
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              className={`top-dock-option${active ? ' is-active' : ''}`}
                              onClick={() => handleSetPosition(opt.value)}
                              title={`${opt.label} (${hotkey})`}
                            >
                              {renderPositionArrow(opt.value, 12)}
                              <span>{opt.shortLabel}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    className={`header-icon-btn ${runtime.pinnedOpen ? 'is-pinned' : ''}`}
                    onClick={handleTogglePinOpen}
                    aria-pressed={runtime.pinnedOpen}
                    title={
                      runtime.pinnedOpen
                        ? 'Unpin notch (auto-collapse on leave)'
                        : 'Pin notch open'
                    }
                    aria-label={runtime.pinnedOpen ? 'Unpin notch' : 'Pin notch open'}
                  >
                    {runtime.pinnedOpen ? (
                      <PinOff size={14} strokeWidth={2} />
                    ) : (
                      <Pin size={14} strokeWidth={2} />
                    )}
                  </button>

                  <button
                    type="button"
                    className="header-icon-btn"
                    onClick={() => handleOpenDashboard('overview')}
                    title="Open Nook Dashboard"
                    aria-label="Open Nook Dashboard"
                  >
                    <SlidersHorizontal size={14} strokeWidth={2} />
                  </button>

                  <button
                    type="button"
                    className="header-icon-btn"
                    onClick={handleCollapse}
                    data-no-sticky="true"
                    title="Collapse notch (Esc)"
                    aria-label="Collapse notch"
                  >
                    {renderCollapseIcon()}
                  </button>

                  <button
                    type="button"
                    className="header-icon-btn"
                    onClick={handleToggleVisibility}
                    data-no-sticky="true"
                    title={`Hide notch (${settings.hotkeys.toggleChord})`}
                    aria-label={`Hide notch (${settings.hotkeys.toggleChord})`}
                  >
                    <EyeOff size={14} strokeWidth={2} />
                  </button>
                </div>
              </header>
            )}

            {/* Active Mode Surface */}
            <main className="notch-body" data-position={position}>
              {runtime.activeMode === 1 && (
                <ModeClipboard
                  position={position}
                  entries={clipboard}
                  autoPaste={settings.autoPasteMode1}
                  hotkeys={settings.hotkeys}
                  nowMs={nowMs}
                  onPasteItem={handlePasteClipboard}
                  onTogglePin={handleTogglePinClip}
                  onOpenVault={() => handleOpenDashboard('clipboard')}
                />
              )}

              {runtime.activeMode === 2 && (
                <ModeWorkspace
                  position={position}
                  openWindows={openWindows}
                  pinnedApps={settings.pinnedApps}
                  onRegionSnip={handleRegionSnip}
                  onCaptureFullscreen={handleCaptureFullscreen}
                  onColorPicker={handleColorPicker}
                  onOpenQuickFolder={handleOpenQuickFolder}
                  onLockScreen={handleLockScreen}
                  onFocusWindow={handleFocusWindow}
                  onLaunchApp={handleLaunchApp}
                  onRefreshWindows={handleRefreshWindows}
                  onManagePinned={() => handleOpenDashboard('workspace')}
                />
              )}

              {runtime.activeMode === 3 && (
                <ModeFocusMedia
                  position={position}
                  media={media}
                  audio={audio}
                  focus={focus}
                  onMediaControl={handleMediaControl}
                  onSetVolume={handleSetVolume}
                  onToggleSpeakerMute={handleToggleSpeakerMute}
                  onToggleMicMute={handleToggleMicMute}
                  onStartFocus={handleStartFocus}
                  onPauseFocus={handlePauseFocus}
                  onResetFocus={handleResetFocus}
                  onSkipFocusPhase={handleSkipFocusPhase}
                />
              )}

              {runtime.activeMode === 4 && (
                <ModeTasks
                  position={position}
                  tasks={tasks}
                  nowMs={nowMs}
                  onAddTask={handleAddTask}
                  onEditTask={handleEditTask}
                  onToggleTask={handleToggleTask}
                  onDeleteTask={handleDeleteTask}
                  onClearCompleted={handleClearCompletedTasks}
                  onOpenTasksDashboard={() => handleOpenDashboard('tasks')}
                />
              )}
            </main>

            {/* Crisp Non-Shifting Floating Toast inside Expanded Notch */}
            {runtime.toast && (
              <button
                type="button"
                className={`expanded-toast notch-toast tone-${runtime.toast.tone}`}
                onClick={handleDismissToast}
                title="Click to dismiss"
              >
                <span className="expanded-toast-text">{runtime.toast.message}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default NotchApp;
