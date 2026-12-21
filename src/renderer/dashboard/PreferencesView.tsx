import React, { useEffect } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Compass,
  FolderOpen,
  Moon,
  Plus,
  Sun,
  Trash2,
} from 'lucide-react';
import type { DisplayInfo, NookSettings, NookSettingsPatch, ThemeMode } from '@shared/types';

interface PreferencesViewProps {
  settings: NookSettings;
  displays: DisplayInfo[];
  onRefreshDisplays: () => void;
  onUpdateSettings: (patch: NookSettingsPatch) => void;
  onPickFolder: () => void;
  onOpenQuickFolder: () => void;
  onAddApplication: () => void;
  onRemovePinnedApp: (id: string) => void;
  onReorderPinnedApps: (ids: string[]) => void;
  onStartTutorial: () => void;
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
  onRefreshDisplays,
  onUpdateSettings,
  onPickFolder,
  onOpenQuickFolder,
  onAddApplication,
  onRemovePinnedApp,
  onReorderPinnedApps,
  onStartTutorial,
}) => {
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
              Choose which screen hosts the Nook top-edge notch.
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
              Start silently in the top screen edge whenever you sign in to Windows.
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
    </div>
  );
};
