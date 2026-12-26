import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpCircle,
  CheckSquare,
  ClipboardList,
  Keyboard,
  LayoutGrid,
  Moon,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import {
  createDefaultFocusState,
  createDefaultRuntimeState,
  createDefaultSettings,
  createDefaultUpdateState,
  DEFAULT_AUDIO_STATE,
  DEFAULT_MEDIA_STATE,
} from '@shared/defaults';
import type { NookApi } from '@shared/ipc';
import type {
  AudioState,
  ClipboardEntry,
  DashboardTab,
  DisplayInfo,
  FocusTimerState,
  MediaSessionState,
  NookSettings,
  NookSettingsPatch,
  NotchMode,
  NotchPosition,
  NotchRuntimeState,
  OpenWindowInfo,
  PinnedApp,
  ThemeMode,
  TodoTask,
  UpdateState,
} from '@shared/types';
import nookMascotIcon from '../../../assets/icons/nook-mascot.png';
import { OverviewView } from './OverviewView';
import { ClipboardVaultView } from './ClipboardVaultView';
import { TasksView } from './TasksView';
import { ShortcutsModesView } from './ShortcutsModesView';
import { PreferencesView } from './PreferencesView';

type NavSection = 'overview' | 'clipboard' | 'tasks' | 'shortcuts' | 'preferences';

function mapExternalTab(tab: DashboardTab): NavSection {
  switch (tab) {
    case 'clipboard':
      return 'clipboard';
    case 'tasks':
      return 'tasks';
    case 'hotkeys':
    case 'focus':
      return 'shortcuts';
    case 'appearance':
    case 'system':
    case 'workspace':
      return 'preferences';
    case 'overview':
    default:
      return 'overview';
  }
}

function getNookApi(): NookApi | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as { nook?: NookApi }).nook;
}

function createPreviewClipboard(): ClipboardEntry[] {
  const now = Date.now();
  return [
    {
      id: 'preview-1',
      kind: 'text',
      subtype: 'url',
      text: 'https://github.com/nook-utility/windows-notch',
      charCount: 45,
      createdAt: now - 40_000,
      pinned: true,
      hash: 'p1',
    },
    {
      id: 'preview-2',
      kind: 'text',
      subtype: 'code',
      text: 'npm.cmd run build\n# Produces dist/main, dist/preload, and dist/renderer',
      charCount: 73,
      createdAt: now - 5 * 60_000,
      pinned: false,
      hash: 'p2',
    },
    {
      id: 'preview-3',
      kind: 'files',
      files: [
        {
          path: 'C:\\Users\\Documents\\Q4-Design-Notes.pdf',
          name: 'Q4-Design-Notes.pdf',
          ext: '.pdf',
          size: 1_840_220,
          isDir: false,
        },
        {
          path: 'C:\\Users\\Documents\\icon-spec.png',
          name: 'icon-spec.png',
          ext: '.png',
          size: 124_800,
          isDir: false,
        },
      ],
      totalSize: 1_965_020,
      createdAt: now - 22 * 60_000,
      pinned: false,
      hash: 'p3',
    },
    {
      id: 'preview-4',
      kind: 'text',
      subtype: 'plain',
      text: 'Warm Obsidian & Alabaster palette — solid matte surfaces, hairline borders, and zero gradients.',
      charCount: 95,
      createdAt: now - 68 * 60_000,
      pinned: false,
      hash: 'p4',
    },
  ];
}

function createPreviewTasks(): TodoTask[] {
  const now = Date.now();
  return [
    {
      id: 'preview-task-1',
      text: 'Review Q4 release checklist',
      completed: false,
      createdAt: now - 8 * 60_000,
    },
    {
      id: 'preview-task-2',
      text: 'Verify Mode 4 hotkeys across monitors',
      completed: false,
      createdAt: now - 26 * 60_000,
    },
    {
      id: 'preview-task-3',
      text: 'Capture screenshots for design handoff',
      completed: true,
      createdAt: now - 90 * 60_000,
      completedAt: now - 15 * 60_000,
    },
  ];
}

function createPreviewDisplays(): DisplayInfo[] {
  return [
    {
      id: 1,
      label: 'Primary Monitor',
      bounds: { x: 0, y: 0, width: 2560, height: 1440 },
      workArea: { x: 0, y: 0, width: 2560, height: 1392 },
      scaleFactor: 1.25,
      isPrimary: true,
    },
  ];
}

function applySettingsPatch(prev: NookSettings, patch: NookSettingsPatch): NookSettings {
  return {
    ...prev,
    ...patch,
    hotkeys: patch.hotkeys ? { ...prev.hotkeys, ...patch.hotkeys } : prev.hotkeys,
    pinnedApps: patch.pinnedApps ? patch.pinnedApps : prev.pinnedApps,
  };
}

export const DashboardApp: React.FC = () => {
  const api = getNookApi();
  const hasNativeApi = Boolean(api);

  const [activeNav, setActiveNav] = useState<NavSection>('overview');

  const [runtime, setRuntime] = useState<NotchRuntimeState>(() => {
    const base = createDefaultRuntimeState();
    if (!hasNativeApi) {
      base.expanded = true;
      base.bridgeStatus = {
        connected: true,
        hookActive: true,
        clipboardActive: true,
        smtcSupported: true,
      };
    }
    return base;
  });

  const [settings, setSettings] = useState<NookSettings>(() => createDefaultSettings());
  const [clipboard, setClipboard] = useState<ClipboardEntry[]>(() =>
    hasNativeApi ? [] : createPreviewClipboard(),
  );
  const [openWindows, setOpenWindows] = useState<OpenWindowInfo[]>(() =>
    hasNativeApi
      ? []
      : [
          { hwnd: '0x101', title: 'Visual Studio Code', processName: 'Code.exe', exePath: 'Code.exe' },
          { hwnd: '0x102', title: 'Windows Terminal', processName: 'WindowsTerminal.exe', exePath: 'wt.exe' },
        ],
  );
  const [media, setMedia] = useState<MediaSessionState>(() =>
    hasNativeApi
      ? { ...DEFAULT_MEDIA_STATE }
      : {
          available: true,
          title: 'Ambient Study',
          artist: 'Studio Sessions',
          appName: 'Spotify',
          status: 'paused',
        },
  );
  const [audio, setAudio] = useState<AudioState>(() =>
    hasNativeApi ? { ...DEFAULT_AUDIO_STATE } : { volume: 64, speakerMuted: false, micMuted: false, hasMic: true },
  );
  const [focus, setFocus] = useState<FocusTimerState>(() => createDefaultFocusState());
  const [tasks, setTasks] = useState<TodoTask[]>(() =>
    hasNativeApi ? [] : createPreviewTasks(),
  );
  const [displays, setDisplays] = useState<DisplayInfo[]>(() =>
    hasNativeApi ? [] : createPreviewDisplays(),
  );
  const [updateState, setUpdateState] = useState<UpdateState>(() =>
    createDefaultUpdateState(hasNativeApi ? '0.0.0' : '1.1.1'),
  );

  // Sync theme attribute to document root so canvas/scrollbars match immediately
  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
    document.body.style.background = settings.theme === 'dark' ? '#141413' : '#F6F4EF';
  }, [settings.theme]);

  // Hydrate initial state and wire real-time Electron IPC event streams
  useEffect(() => {
    const native = getNookApi();
    if (!native) return;

    let cancelled = false;
    let receivedUpdatePush = false;

    const unsubscribers = [
      native.onRuntimeChanged((next) => setRuntime(next)),
      native.onSettingsChanged((next) => setSettings(next)),
      native.onClipboardChanged((next) => setClipboard(next)),
      native.onOpenWindowsChanged((next) => setOpenWindows(next)),
      native.onMediaChanged((next) => setMedia(next)),
      native.onAudioChanged((next) => setAudio(next)),
      native.onFocusChanged((next) => setFocus(next)),
      native.onTasksChanged((next) => setTasks(next)),
      native.onDashboardTab((tab) => setActiveNav(mapExternalTab(tab))),
      native.onUpdateChanged((next) => {
        receivedUpdatePush = true;
        setUpdateState(next);
      }),
    ];

    void native
      .getSnapshot()
      .then((snapshot) => {
        if (cancelled) return;
        setRuntime(snapshot.runtime);
        setSettings(snapshot.settings);
        setClipboard(snapshot.clipboard);
        setOpenWindows(snapshot.openWindows);
        setMedia(snapshot.media);
        setAudio(snapshot.audio);
        setFocus(snapshot.focus);
        setTasks(snapshot.tasks ?? []);
        setDisplays(snapshot.displays);
        if (snapshot.update && !receivedUpdatePush) {
          setUpdateState(snapshot.update);
        }
      })
      .catch(() => {
        // Keep default state cleanly if initial snapshot fails
      });

    void native
      .getUpdateState()
      .then((next) => {
        if (!cancelled && !receivedUpdatePush && next) {
          setUpdateState(next);
        }
      })
      .catch(() => {
        // Keep default update state cleanly if IPC call fails
      });

    return () => {
      cancelled = true;
      for (const unsub of unsubscribers) {
        unsub();
      }
    };
  }, []);

  // --- Notch Controls ---

  const handleSetMode = useCallback((mode: NotchMode) => {
    const native = getNookApi();
    setRuntime((prev) => ({ ...prev, activeMode: mode, visible: true }));
    if (native) {
      void native.setMode(mode).then(setRuntime).catch(() => undefined);
    }
  }, []);

  const handleSetPosition = useCallback((position: NotchPosition) => {
    const native = getNookApi();
    setRuntime((prev) => ({ ...prev, position, visible: true }));
    setSettings((prev) => ({ ...prev, position }));
    if (native && typeof native.setPosition === 'function') {
      void native.setPosition(position).then(setRuntime).catch(() => undefined);
    }
  }, []);

  const handleSetExpanded = useCallback((expanded: boolean) => {
    const native = getNookApi();
    setRuntime((prev) => ({ ...prev, expanded, pinnedOpen: expanded }));
    if (native) {
      void native.setExpanded(expanded, { pinnedOpen: expanded }).then(setRuntime).catch(() => undefined);
    }
  }, []);

  const handleToggleVisibility = useCallback(() => {
    const native = getNookApi();
    setRuntime((prev) => ({
      ...prev,
      visible: !prev.visible,
      expanded: prev.visible ? false : prev.expanded,
    }));
    if (native) {
      void native.toggleVisibility().then(setRuntime).catch(() => undefined);
    }
  }, []);

  // --- Settings & Focus ---

  const handleUpdateSettings = useCallback((patch: NookSettingsPatch) => {
    const native = getNookApi();
    setSettings((prev) => applySettingsPatch(prev, patch));
    if (native) {
      void native.updateSettings(patch).then(setSettings).catch(() => undefined);
    }
  }, []);

  const handleSetTheme = useCallback(
    (theme: ThemeMode) => {
      handleUpdateSettings({ theme });
    },
    [handleUpdateSettings],
  );

  const handleSetFocusDurations = useCallback((focusMinutes: number, breakMinutes: number) => {
    const native = getNookApi();
    setSettings((prev) => ({ ...prev, focusMinutes, breakMinutes }));
    setFocus((prev) => {
      if (prev.status !== 'idle') return prev;
      const totalSeconds = (prev.phase === 'focus' ? focusMinutes : breakMinutes) * 60;
      return { ...prev, remainingSeconds: totalSeconds, totalSeconds };
    });
    if (native) {
      void native.setFocusDurations(focusMinutes, breakMinutes).then(setFocus).catch(() => undefined);
      void native.updateSettings({ focusMinutes, breakMinutes }).then(setSettings).catch(() => undefined);
    }
  }, []);

  // --- Clipboard Actions ---

  const handleCopyEntry = useCallback(
    async (id: string) => {
      const native = getNookApi();
      if (native) {
        await native.pasteClipboardEntry(id, { autoPaste: false }).catch(() => undefined);
        return;
      }
      const match = clipboard.find((item) => item.id === id);
      if (match?.text && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(match.text).catch(() => undefined);
      }
    },
    [clipboard],
  );

  const handleTogglePin = useCallback((id: string) => {
    const native = getNookApi();
    setClipboard((prev) =>
      prev.map((item) => (item.id === id ? { ...item, pinned: !item.pinned } : item)),
    );
    if (native) {
      void native.togglePinClipboardEntry(id).then(setClipboard).catch(() => undefined);
    }
  }, []);

  const handleDeleteEntry = useCallback((id: string) => {
    const native = getNookApi();
    setClipboard((prev) => prev.filter((item) => item.id !== id));
    if (native) {
      void native.deleteClipboardEntry(id).then(setClipboard).catch(() => undefined);
    }
  }, []);

  const handleClearUnpinned = useCallback(() => {
    const native = getNookApi();
    setClipboard((prev) => prev.filter((item) => item.pinned));
    if (native) {
      void native.clearClipboardHistory({ includePinned: false }).then(setClipboard).catch(() => undefined);
    }
  }, []);

  const handleOpenClipboardFile = useCallback((filePath: string) => {
    const native = getNookApi();
    if (native) {
      void native.openClipboardFile(filePath).catch(() => undefined);
    }
  }, []);

  // --- Tasks Actions ---

  const handleAddTask = useCallback(async (text: string) => {
    const cleaned = text.trim();
    if (!cleaned) return;
    const native = getNookApi();
    if (native) {
      const created = await native.addTask(cleaned).catch(() => null);
      if (created) {
        setTasks((prev) => (prev.some((item) => item.id === created.id) ? prev : [created, ...prev]));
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
  }, []);

  const handleEditTask = useCallback(async (id: string, text: string) => {
    const cleaned = text.trim();
    if (!cleaned) return;
    const native = getNookApi();
    setTasks((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, text: cleaned.slice(0, 200) } : item,
      ),
    );
    if (native) {
      const updated = await native.updateTask(id, cleaned).catch(() => null);
      if (updated) setTasks(updated);
    }
  }, []);

  const handleToggleTask = useCallback((id: string) => {
    const native = getNookApi();
    setTasks((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              completed: !item.completed,
              completedAt: !item.completed ? Date.now() : undefined,
            }
          : item,
      ),
    );
    if (native) {
      void native.toggleTask(id).then(setTasks).catch(() => undefined);
    }
  }, []);

  const handleDeleteTask = useCallback((id: string) => {
    const native = getNookApi();
    setTasks((prev) => prev.filter((item) => item.id !== id));
    if (native) {
      void native.deleteTask(id).then(setTasks).catch(() => undefined);
    }
  }, []);

  const handleClearCompletedTasks = useCallback(() => {
    const native = getNookApi();
    setTasks((prev) => prev.filter((item) => !item.completed));
    if (native) {
      void native.clearCompletedTasks().then(setTasks).catch(() => undefined);
    }
  }, []);

  // --- System, Folders & Pinned Apps ---

  const handleRefreshDisplays = useCallback(() => {
    const native = getNookApi();
    if (native) {
      void native.listDisplays().then(setDisplays).catch(() => undefined);
    }
  }, []);

  const handleRestartBridge = useCallback(() => {
    const native = getNookApi();
    if (native) {
      void native
        .restartBridge()
        .then((bridgeStatus) => {
          setRuntime((prev) => ({ ...prev, bridgeStatus }));
        })
        .catch(() => undefined);
    }
  }, []);

  const handlePickFolder = useCallback(() => {
    const native = getNookApi();
    if (!native) return;
    void native
      .pickFolder(settings.captureDir || undefined)
      .then((picked) => {
        if (picked) {
          handleUpdateSettings({ captureDir: picked, quickFolderDir: picked });
        }
      })
      .catch(() => undefined);
  }, [settings.captureDir, handleUpdateSettings]);

  const handleOpenQuickFolder = useCallback(() => {
    const native = getNookApi();
    if (native) {
      void native.openQuickFolder().catch(() => undefined);
    }
  }, []);

  const handleStartTutorial = useCallback(() => {
    const native = getNookApi();
    if (native) {
      void native.startTutorial().catch(() => undefined);
    }
  }, []);

  // --- Microsoft Store Updates ---

  const handleCheckForUpdates = useCallback(() => {
    const native = getNookApi();
    if (native) {
      void native
        .checkForUpdates()
        .then((next) => {
          if (next) setUpdateState(next);
        })
        .catch(() => undefined);
      return;
    }
    setUpdateState((prev) => ({
      ...prev,
      status: 'up-to-date',
      lastCheckedAt: new Date().toISOString(),
    }));
  }, []);

  const handleOpenStoreUpdate = useCallback(() => {
    const native = getNookApi();
    if (native) {
      void native.openStoreUpdate().catch(() => undefined);
      return;
    }
    if (updateState.storeUrl) {
      window.open(updateState.storeUrl, '_blank', 'noopener,noreferrer');
    }
  }, [updateState.storeUrl]);

  const handleDismissUpdate = useCallback(() => {
    const native = getNookApi();
    setUpdateState((prev) => ({ ...prev, dismissed: true }));
    if (native) {
      void native
        .dismissUpdate()
        .then((next) => {
          if (next) setUpdateState(next);
        })
        .catch(() => undefined);
    }
  }, []);

  const handleAddApplication = useCallback(() => {
    const native = getNookApi();
    if (native) {
      void native
        .pickExecutable()
        .then((picked) => {
          if (!picked) return;
          return native.addPinnedApp({
            name: picked.name,
            target: picked.path,
            iconDataUrl: picked.iconDataUrl,
          });
        })
        .then((updatedApps) => {
          if (updatedApps) {
            setSettings((prev) => ({ ...prev, pinnedApps: updatedApps }));
          }
        })
        .catch(() => undefined);
      return;
    }

    // Standalone preview fallback
    const nextIndex = settings.pinnedApps.length + 1;
    const sampleApp: PinnedApp = {
      id: `preview-app-${Date.now()}`,
      name: `Custom App ${nextIndex}`,
      target: `C:\\Program Files\\App${nextIndex}\\app.exe`,
    };
    setSettings((prev) => ({ ...prev, pinnedApps: [...prev.pinnedApps, sampleApp] }));
  }, [settings.pinnedApps.length]);

  const handleRemovePinnedApp = useCallback((id: string) => {
    const native = getNookApi();
    setSettings((prev) => ({
      ...prev,
      pinnedApps: prev.pinnedApps.filter((app) => app.id !== id),
    }));
    if (native) {
      void native
        .removePinnedApp(id)
        .then((updatedApps) => setSettings((prev) => ({ ...prev, pinnedApps: updatedApps })))
        .catch(() => undefined);
    }
  }, []);

  const handleReorderPinnedApps = useCallback((ids: string[]) => {
    const native = getNookApi();
    setSettings((prev) => {
      const byId = new Map(prev.pinnedApps.map((app) => [app.id, app]));
      const reordered = ids.map((id) => byId.get(id)).filter((app): app is PinnedApp => Boolean(app));
      return { ...prev, pinnedApps: reordered };
    });
    if (native) {
      void native
        .reorderPinnedApps(ids)
        .then((updatedApps) => setSettings((prev) => ({ ...prev, pinnedApps: updatedApps })))
        .catch(() => undefined);
    }
  }, []);

  const openTasksCount = tasks.filter((item) => !item.completed).length;

  const navItems: Array<{
    id: NavSection;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    { id: 'overview', label: 'Overview', icon: <LayoutGrid size={16} className="nook-nav-icon" /> },
    {
      id: 'clipboard',
      label: 'Clipboard',
      icon: <ClipboardList size={16} className="nook-nav-icon" />,
      badge: Math.min(clipboard.length, 50),
    },
    {
      id: 'tasks',
      label: 'Tasks',
      icon: <CheckSquare size={16} className="nook-nav-icon" />,
      badge: openTasksCount,
    },
    { id: 'shortcuts', label: 'Shortcuts & Modes', icon: <Keyboard size={16} className="nook-nav-icon" /> },
    { id: 'preferences', label: 'Preferences', icon: <SlidersHorizontal size={16} className="nook-nav-icon" /> },
  ];

  return (
    <div className="nook-shell" data-theme={settings.theme}>
      {/* Fixed 224px Left Rail */}
      <aside className="nook-rail" aria-label="Dashboard Navigation">
        <div className="nook-brand">
          <img src={nookMascotIcon} alt="Nook logo" className="nook-brand-icon" />
          <div className="nook-brand-text">
            <span className="nook-brand-name">Nook</span>
            <span className="nook-brand-sub">Desktop Notch Utility</span>
          </div>
        </div>

        <nav className="nook-nav">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`nook-nav-btn${activeNav === item.id ? ' is-active' : ''}`}
              aria-current={activeNav === item.id ? 'page' : undefined}
              onClick={() => setActiveNav(item.id)}
            >
              {item.icon}
              <span className="nook-nav-label">{item.label}</span>
              {typeof item.badge === 'number' && (
                <span className="nook-nav-badge">{item.badge}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="nook-rail-footer">
          <button
            type="button"
            className="nook-visibility-pill"
            onClick={handleToggleVisibility}
            title="Toggle live notch visibility"
          >
            <span className="nook-visibility-pill-left">
              <span className={`nook-status-dot${runtime.visible ? ' is-sage' : ''}`} />
              <span>{runtime.visible ? 'Notch Visible' : 'Notch Hidden'}</span>
            </span>
            <span className="nook-visibility-hint">{runtime.visible ? 'Hide' : 'Show'}</span>
          </button>

          <div className="nook-segmented" role="radiogroup" aria-label="Theme">
            <button
              type="button"
              role="radio"
              aria-checked={settings.theme === 'light'}
              className={`nook-segmented-btn${settings.theme === 'light' ? ' is-active' : ''}`}
              onClick={() => handleSetTheme('light')}
            >
              <Sun size={12} />
              <span>Paper</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={settings.theme === 'dark'}
              className={`nook-segmented-btn${settings.theme === 'dark' ? ' is-active' : ''}`}
              onClick={() => handleSetTheme('dark')}
            >
              <Moon size={12} />
              <span>Obsidian</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area (max-width 780px) */}
      <main className="nook-main">
        <div className="nook-main-inner">
          {!hasNativeApi && (
            <div className="nook-preview-banner">
              <span>
                <strong>Standalone Preview</strong> — Electron bridge unavailable; controls operate on local preview state.
              </span>
            </div>
          )}

          {updateState.status === 'available' && !updateState.dismissed && (
            <div className="nook-update-banner" role="status" aria-live="polite">
              <div className="nook-update-banner-main">
                <span className="nook-update-pill">
                  <ArrowUpCircle size={13} aria-hidden="true" />
                  <span>Update</span>
                </span>
                <span className="nook-update-banner-text">
                  A new version of Nook Notch is available on Microsoft Store.
                </span>
              </div>
              <div className="nook-update-banner-actions">
                <button
                  type="button"
                  className="nook-btn nook-btn-primary nook-btn-sm"
                  onClick={handleOpenStoreUpdate}
                >
                  <span>Update in Store</span>
                </button>
                <button
                  type="button"
                  className="nook-btn nook-btn-subtle nook-btn-sm"
                  onClick={handleDismissUpdate}
                >
                  <span>Later</span>
                </button>
              </div>
            </div>
          )}

          {activeNav === 'overview' && (
            <OverviewView
              runtime={runtime}
              settings={settings}
              clipboard={clipboard}
              openWindows={openWindows}
              focus={focus}
              media={media}
              audio={audio}
              tasks={tasks}
              hasNativeApi={hasNativeApi}
              onSetMode={handleSetMode}
              onSetPosition={handleSetPosition}
              onSetExpanded={handleSetExpanded}
              onToggleVisibility={handleToggleVisibility}
              onUpdateSettings={handleUpdateSettings}
              onRestartBridge={handleRestartBridge}
              onStartTutorial={handleStartTutorial}
            />
          )}

          {activeNav === 'clipboard' && (
            <ClipboardVaultView
              entries={clipboard}
              hotkeys={settings.hotkeys}
              onCopyEntry={handleCopyEntry}
              onTogglePin={handleTogglePin}
              onDeleteEntry={handleDeleteEntry}
              onClearUnpinned={handleClearUnpinned}
              onOpenFile={handleOpenClipboardFile}
            />
          )}

          {activeNav === 'tasks' && (
            <TasksView
              tasks={tasks}
              mode4Hotkey={settings.hotkeys.mode4}
              onAddTask={handleAddTask}
              onEditTask={handleEditTask}
              onToggleTask={handleToggleTask}
              onDeleteTask={handleDeleteTask}
              onClearCompleted={handleClearCompletedTasks}
            />
          )}

          {activeNav === 'shortcuts' && (
            <ShortcutsModesView
              settings={settings}
              onUpdateSettings={handleUpdateSettings}
              onSetFocusDurations={handleSetFocusDurations}
            />
          )}

          {activeNav === 'preferences' && (
            <PreferencesView
              settings={settings}
              displays={displays}
              updateState={updateState}
              onRefreshDisplays={handleRefreshDisplays}
              onSetPosition={handleSetPosition}
              onUpdateSettings={handleUpdateSettings}
              onPickFolder={handlePickFolder}
              onOpenQuickFolder={handleOpenQuickFolder}
              onAddApplication={handleAddApplication}
              onRemovePinnedApp={handleRemovePinnedApp}
              onReorderPinnedApps={handleReorderPinnedApps}
              onStartTutorial={handleStartTutorial}
              onCheckForUpdates={handleCheckForUpdates}
              onOpenStoreUpdate={handleOpenStoreUpdate}
            />
          )}
        </div>
      </main>
    </div>
  );
};

export default DashboardApp;
