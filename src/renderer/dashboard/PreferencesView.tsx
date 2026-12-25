import React, { useEffect } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpCircle,
  Compass,
  ExternalLink,
  FolderOpen,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  Trash2,
} from 'lucide-react';
import type {
  DisplayInfo,
  NookSettings,
  NookSettingsPatch,
  NotchPosition,
  ThemeMode,
  UpdateState,
} from '@shared/types';

interface PreferencesViewProps {
  settings: NookSettings;
  displays: DisplayInfo[];
  updateState: UpdateState;
  onRefreshDisplays: () => void;
  onSetPosition: (position: NotchPosition) => void;
  onUpdateSettings: (patch: NookSettingsPatch) => void;
  onPickFolder: () => void;
  onOpenQuickFolder: () => void;
  onAddApplication: () => void;
  onRemovePinnedApp: (id: string) => void;
  onReorderPinnedApps: (ids: string[]) => void;
  onStartTutorial: () => void;
  onCheckForUpdates: () => void;
  onOpenStoreUpdate: () => void;
}

function formatPositionShortcut(combo: string): string {
  return combo
    .replace(/\bLeft\b/gi, '←')
    .replace(/\bUp\b/gi, '↑')
    .replace(/\bRight\b/gi, '→')
    .replace(/\bDown\b/gi, '↓');
}

function formatLastChecked(iso: string | null): string | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return null;
  const diffMs = Date.now() - parsed;
  if (diffMs < 60_000) return 'just now';
  if (diffMs < 3_600_000) {
    const mins = Math.max(1, Math.floor(diffMs / 60_000));
    return `${mins}m ago`;
  }
  const date = new Date(parsed);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function getAppMonogram(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'AP';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export const PreferencesView: React.FC<PreferencesViewProps> = ({
  settings,
  displays,
  updateState,
  onRefreshDisplays,
  onSetPosition,
  onUpdateSettings,
  onPickFolder,
  onOpenQuickFolder,
  onAddApplication,
  onRemovePinnedApp,
  onReorderPinnedApps,
  onStartTutorial,
  onCheckForUpdates,
  onOpenStoreUpdate,
}) => {
  const currentPosition: NotchPosition = settings.position ?? 'top';

  const positionCards: ReadonlyArray<{
    value: NotchPosition;
    title: string;
    hint: string;
  }> = [
    {
      value: 'left',
      title: 'Left Edge',
      hint: formatPositionShortcut(settings.hotkeys.positionLeft),
    },
    {
      value: 'top',
      title: 'Top Edge',
      hint: formatPositionShortcut(settings.hotkeys.positionTop),
    },
    {
      value: 'right',
      title: 'Right Edge',
      hint: formatPositionShortcut(settings.hotkeys.positionRight),
    },
  ];
  useEffect(() => {
    onRefreshDisplays();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleThemeChange = (theme: ThemeMode) => {
    if (settings.theme !== theme) {
      onUpdateSettings({ theme });
    }
  };

  const handleDisplayChange = (value: string) => {
    if (value === '') {
      onUpdateSettings({ displayId: null });
      return;
    }
    const parsed = Number(value);
    if (!Number.isNaN(parsed)) {
      onUpdateSettings({ displayId: parsed });
    }
  };

  const handleMoveApp = (index: number, direction: -1 | 1) => {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= settings.pinnedApps.length) return;
    const ids = settings.pinnedApps.map((app) => app.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(nextIndex, 0, moved);
    onReorderPinnedApps(ids);
  };

  const displayedCaptureDir =
    settings.captureDir || settings.quickFolderDir || 'Pictures\\Nook Captures (Default)';

  const lastCheckedLabel = formatLastChecked(updateState.lastCheckedAt);
  const isCheckingUpdates = updateState.status === 'checking';

  const renderUpdateStatus = () => {
    switch (updateState.status) {
      case 'checking':
        return (
          <div className="nook-update-status">
            <span className="nook-status-dot is-ochre" aria-hidden="true" />
            <span className="nook-update-status-body">Checking Microsoft Store…</span>
          </div>
        );
      case 'available':
        return (
          <div className="nook-update-status is-available">
            <span className="nook-status-dot is-terracotta" aria-hidden="true" />
            <span className="nook-update-status-body">Update available on Microsoft Store</span>
          </div>
        );
      case 'up-to-date':
        return (
          <div className="nook-update-status is-up-to-date">
            <span className="nook-status-dot is-sage" aria-hidden="true" />
            <span className="nook-update-status-body">
              You&apos;re up to date
              {lastCheckedLabel && (
                <span className="nook-update-timestamp"> · Checked {lastCheckedLabel}</span>
              )}
            </span>
          </div>
        );
      case 'unpackaged':
        return (
          <div className="nook-update-status">
            <span className="nook-status-dot is-ochre" aria-hidden="true" />
            <span className="nook-update-status-body">
              Installed outside Microsoft Store — get automatic updates from Microsoft Store.{' '}
              <button
                type="button"
                className="nook-inline-link-btn"
                onClick={onOpenStoreUpdate}
              >
                Open Microsoft Store
              </button>
            </span>
          </div>
        );
      case 'error':
        return (
          <div
            className="nook-update-status"
            title={updateState.error || undefined}
          >
            <span className="nook-status-dot" aria-hidden="true" />
            <span className="nook-update-status-body">
              Unable to check Microsoft Store right now. Try again shortly.
            </span>
          </div>
        );
      case 'idle':
      default:
        return (
          <div className="nook-update-status">
            <span className="nook-status-dot" aria-hidden="true" />
            <span className="nook-update-status-body">
              Automatic updates are delivered via Microsoft Store.
              {lastCheckedLabel && (
                <span className="nook-update-timestamp"> · Checked {lastCheckedLabel}</span>
              )}
            </span>
          </div>
        );
    }
  };

  return (
    <div className="nook-stack">
      <header className="nook-page-header">
        <h1 className="nook-page-title">Preferences</h1>
        <p className="nook-page-subtitle">
          Customize dashboard appearance, monitor placement, Windows startup, and Mode 2 pinned apps.
        </p>
      </header>

      {/* Appearance & Display Card */}
      <section className="nook-card" aria-label="Appearance and Display">
        <div className="nook-card-header">
          <div className="nook-card-header-text">
            <h2 className="nook-card-title">Appearance &amp; Display</h2>
            <p className="nook-card-desc">Choose your dashboard surface theme and target display.</p>
          </div>
        </div>

        <div className="nook-row">
          <div className="nook-row-info">
            <div className="nook-row-title">Theme</div>
            <div className="nook-row-desc">
              Switch between Warm Paper light surfaces and Matte Obsidian dark mode.
            </div>
          </div>
          <div className="nook-row-control">
            <div className="nook-segmented nook-segmented-wide" role="radiogroup" aria-label="Dashboard theme">
              <button
                type="button"
                role="radio"
                aria-checked={settings.theme === 'light'}
                className={`nook-segmented-btn${settings.theme === 'light' ? ' is-active' : ''}`}
                onClick={() => handleThemeChange('light')}
              >
                <Sun size={13} />
                <span>Warm Paper</span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={settings.theme === 'dark'}
                className={`nook-segmented-btn${settings.theme === 'dark' ? ' is-active' : ''}`}
                onClick={() => handleThemeChange('dark')}
              >
                <Moon size={13} />
                <span>Matte Obsidian</span>
              </button>
            </div>
          </div>
        </div>

        <div className="nook-row">
          <div className="nook-row-info">
            <div className="nook-row-title">Display monitor</div>
            <div className="nook-row-desc">
              Choose which screen hosts the Nook notch.
            </div>
          </div>
          <div className="nook-row-control">
            <select
              className="nook-select"
              aria-label="Display monitor"
              value={settings.displayId === null ? '' : String(settings.displayId)}
              onChange={(e) => handleDisplayChange(e.target.value)}
            >
              <option value="">Primary Display (Automatic)</option>
              {displays.map((display) => (
                <option key={display.id} value={String(display.id)}>
                  {display.label || `Display ${display.id}`} — {display.bounds.width}×{display.bounds.height}
                  {display.isPrimary ? ' (Primary)' : ''}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="nook-position-row">
          <div className="nook-row-info">
            <div className="nook-row-title">Notch Position</div>
            <div className="nook-row-desc">
              Dock horizontally at the top center or vertically along the left or right display edge.
            </div>
          </div>

          <div
            className="nook-position-grid"
            role="radiogroup"
            aria-label="Notch Position"
          >
            {positionCards.map((card) => {
              const active = currentPosition === card.value;
              return (
                <button
                  key={card.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`nook-position-card${active ? ' is-active' : ''}`}
                  onClick={() => onSetPosition(card.value)}
                >
                  <span
                    className={`nook-pos-diagram is-${card.value}`}
                    aria-hidden="true"
                  >
                    <span className="nook-pos-diagram-pill" />
                  </span>
                  <span className="nook-position-card-title">{card.title}</span>
                  <span className="nook-position-card-hint">{card.hint}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="nook-row">
          <div className="nook-row-info">
            <div className="nook-row-title">Interactive Walkthrough</div>
            <div className="nook-row-desc">
              Replay the step-by-step hands-on guide pointing directly at your live Notch.
            </div>
          </div>
          <div className="nook-row-control">
            <button type="button" className="nook-btn" onClick={onStartTutorial}>
              <Compass size={14} />
              <span>Start Tour</span>
            </button>
          </div>
        </div>
      </section>

      {/* Windows Integration Card */}
      <section className="nook-card" aria-label="Windows Integration">
        <div className="nook-card-header">
          <div className="nook-card-header-text">
            <h2 className="nook-card-title">Windows Integration</h2>
            <p className="nook-card-desc">Startup behavior and destination folder for screen captures.</p>
          </div>
        </div>

        <div className="nook-row">
          <div className="nook-row-info">
            <div className="nook-row-title">Launch Nook at Windows startup</div>
            <div className="nook-row-desc">
              Start silently at your docked screen edge whenever you sign in to Windows.
            </div>
          </div>
          <div className="nook-row-control">
            <button
              type="button"
              role="switch"
              aria-checked={settings.launchAtStartup}
              aria-label="Launch Nook at Windows startup"
              className={`nook-switch${settings.launchAtStartup ? ' is-checked' : ''}`}
              onClick={() => onUpdateSettings({ launchAtStartup: !settings.launchAtStartup })}
            >
              <span className="nook-switch-thumb" />
            </button>
          </div>
        </div>

        <div className="nook-path-row">
          <div className="nook-row-info">
            <div className="nook-row-title">Screenshots &amp; Quick Folder</div>
            <div className="nook-row-desc">
              Snips and full-screen captures save here and open from Mode 2.
            </div>
          </div>
          <div className="nook-path-control">
            <div className="nook-path-box" title={displayedCaptureDir}>
              {displayedCaptureDir}
            </div>
            <button type="button" className="nook-btn" onClick={onPickFolder}>
              Choose Folder
            </button>
            <button type="button" className="nook-btn" onClick={onOpenQuickFolder}>
              <FolderOpen size={14} />
              <span>Open</span>
            </button>
          </div>
        </div>
      </section>

      {/* Mode 2 Pinned Apps Card */}
      <section className="nook-card" aria-label="Mode 2 Pinned Apps">
        <div className="nook-card-header">
          <div className="nook-card-header-text">
            <h2 className="nook-card-title">Mode 2 Pinned Apps</h2>
            <p className="nook-card-desc">
              One-click app launchers shown inside the Workspace &amp; Capture notch drawer.
            </p>
          </div>
          <div className="nook-card-header-actions">
            <button type="button" className="nook-btn nook-btn-primary nook-btn-sm" onClick={onAddApplication}>
              <Plus size={14} />
              <span>Add Application</span>
            </button>
          </div>
        </div>

        {settings.pinnedApps.length === 0 ? (
          <div className="nook-empty-state">
            <div className="nook-empty-title">No pinned applications</div>
            <div className="nook-empty-desc">
              Add Windows apps (.exe or .lnk shortcuts) for instant launching from Mode 2.
            </div>
          </div>
        ) : (
          settings.pinnedApps.map((app, index) => (
            <div key={app.id} className="nook-app-row">
              <div className="nook-app-left">
                <div className="nook-app-icon" aria-hidden="true">
                  {app.iconDataUrl ? (
                    <img src={app.iconDataUrl} alt="" />
                  ) : (
                    <span>{getAppMonogram(app.name)}</span>
                  )}
                </div>
                <div className="nook-app-text">
                  <div className="nook-app-name">{app.name}</div>
                  <div className="nook-app-target" title={app.target}>
                    {app.target}
                  </div>
                </div>
              </div>

              <div className="nook-app-actions">
                <button
                  type="button"
                  className="nook-icon-btn"
                  disabled={index === 0}
                  onClick={() => handleMoveApp(index, -1)}
                  title="Move up"
                  aria-label={`Move ${app.name} up`}
                >
                  <ArrowUp size={14} />
                </button>
                <button
                  type="button"
                  className="nook-icon-btn"
                  disabled={index === settings.pinnedApps.length - 1}
                  onClick={() => handleMoveApp(index, 1)}
                  title="Move down"
                  aria-label={`Move ${app.name} down`}
                >
                  <ArrowDown size={14} />
                </button>
                <button
                  type="button"
                  className="nook-icon-btn is-danger"
                  onClick={() => onRemovePinnedApp(app.id)}
                  title={`Remove ${app.name}`}
                  aria-label={`Remove ${app.name}`}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))
        )}
      </section>

      {/* About & Updates Card */}
      <section className="nook-card" aria-label="About and Updates">
        <div className="nook-card-header">
          <div className="nook-card-header-text">
            <h2 className="nook-card-title">About &amp; Updates</h2>
            <p className="nook-card-desc">
              Application version and Microsoft Store update status.
            </p>
          </div>
        </div>

        <div className="nook-row">
          <div className="nook-row-info">
            <div className="nook-row-title-line">
              <span className="nook-row-title">
                Nook Notch v{updateState.currentVersion}
              </span>
              <span className={`nook-pill${updateState.packaged ? ' nook-pill-sage' : ''}`}>
                {updateState.packaged ? 'Microsoft Store MSIX' : 'Standalone Build'}
              </span>
            </div>
            {renderUpdateStatus()}
          </div>

          {updateState.status === 'available' && (
            <div className="nook-row-control">
              <button
                type="button"
                className="nook-btn nook-btn-primary"
                onClick={onOpenStoreUpdate}
              >
                <ArrowUpCircle size={14} />
                <span>Update Now</span>
              </button>
            </div>
          )}
        </div>

        <div className="nook-row">
          <div className="nook-row-info">
            <div className="nook-row-title">Software updates</div>
            <div className="nook-row-desc">
              Check Microsoft Store for newer releases or view the Store listing directly.
            </div>
          </div>
          <div className="nook-row-control">
            <button
              type="button"
              className="nook-btn"
              disabled={isCheckingUpdates}
              onClick={onCheckForUpdates}
            >
              <RefreshCw size={14} className={isCheckingUpdates ? 'nook-spin' : undefined} />
              <span>Check for Updates</span>
            </button>
            <button
              type="button"
              className="nook-btn"
              onClick={onOpenStoreUpdate}
            >
              <ExternalLink size={14} />
              <span>Open Microsoft Store</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
