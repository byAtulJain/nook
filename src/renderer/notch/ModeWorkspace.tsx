import React from 'react';
import {
  AppWindow,
  ArrowUpRight,
  Camera,
  Crop,
  FileText,
  Folder,
  FolderOpen,
  Lock,
  Pipette,
  RefreshCw,
  Settings,
  Terminal,
} from 'lucide-react';
import type { NotchPosition, OpenWindowInfo, PinnedApp } from '@shared/types';
import { getMonogram } from './utils';

export interface ModeWorkspaceProps {
  position?: NotchPosition;
  openWindows: OpenWindowInfo[];
  pinnedApps: PinnedApp[];
  onRegionSnip: () => void;
  onCaptureFullscreen: () => void;
  onColorPicker: () => void;
  onOpenQuickFolder: () => void;
  onLockScreen: () => void;
  onFocusWindow: (hwnd: string) => void;
  onLaunchApp: (target: string) => void;
  onRefreshWindows: () => void;
  onManagePinned: () => void;
}

function handleHorizontalWheel(e: React.WheelEvent<HTMLDivElement>) {
  if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
    e.currentTarget.scrollLeft += e.deltaY;
  }
}

function renderPinnedFallbackIcon(target: string) {
  const lower = target.toLowerCase();
  if (lower.includes('explorer')) return <Folder size={12} strokeWidth={2} />;
  if (lower.includes('notepad')) return <FileText size={12} strokeWidth={2} />;
  if (lower.includes('wt') || lower.includes('powershell') || lower.includes('cmd')) {
    return <Terminal size={12} strokeWidth={2} />;
  }
  if (lower.includes('settings')) return <Settings size={12} strokeWidth={2} />;
  return <AppWindow size={12} strokeWidth={2} />;
}

export const ModeWorkspace: React.FC<ModeWorkspaceProps> = ({
  position = 'top',
  openWindows,
  pinnedApps,
  onRegionSnip,
  onCaptureFullscreen,
  onColorPicker,
  onOpenQuickFolder,
  onLockScreen,
  onFocusWindow,
  onLaunchApp,
  onRefreshWindows,
  onManagePinned,
}) => {
  const isSide = position === 'left' || position === 'right';

  return (
    <section
      className={`mode-workspace${isSide ? ' is-side' : ''}`}
      aria-label="Workspace and Capture"
    >
      {/* Top 5-Action Strip (1×5 on Top, 3+2 grid on Side) */}
      <div className={`workspace-action-grid${isSide ? ' is-side' : ''}`}>
        <button
          type="button"
          className="workspace-action-btn is-primary-capture is-row-1"
          onClick={onRegionSnip}
          title="Capture selected region to PNG & clipboard"
        >
          <span className="workspace-action-icon">
            <Crop size={16} strokeWidth={1.9} />
          </span>
          <span className="workspace-action-label">Snip</span>
        </button>

        <button
          type="button"
          className="workspace-action-btn is-row-1"
          onClick={onCaptureFullscreen}
          title="Capture full screen to PNG & clipboard"
        >
          <span className="workspace-action-icon">
            <Camera size={16} strokeWidth={1.9} />
          </span>
          <span className="workspace-action-label">Screen</span>
        </button>

        <button
          type="button"
          className="workspace-action-btn is-row-1"
          onClick={onColorPicker}
          title="Pick pixel HEX color from screen"
        >
          <span className="workspace-action-icon">
            <Pipette size={16} strokeWidth={1.9} />
          </span>
          <span className="workspace-action-label">{isSide ? 'Color' : 'Pick Color'}</span>
        </button>

        <button
          type="button"
          className="workspace-action-btn is-row-2"
          onClick={onOpenQuickFolder}
          title="Open Nook Captures / Quick Folder"
        >
          <span className="workspace-action-icon">
            <FolderOpen size={15} strokeWidth={1.9} />
          </span>
          <span className="workspace-action-label">Folder</span>
        </button>

        <button
          type="button"
          className="workspace-action-btn is-danger is-row-2"
          onClick={onLockScreen}
          title="Lock Windows workstation"
        >
          <span className="workspace-action-icon">
            <Lock size={15} strokeWidth={1.9} />
          </span>
          <span className="workspace-action-label">Lock</span>
        </button>
      </div>

      {/* Bottom Two-Zone Strip */}
      <div className={`workspace-zones${isSide ? ' is-side' : ''}`}>
        <div className={`workspace-zone${isSide ? ' is-side-windows' : ''}`}>
          <div className="section-bar">
            <span className="section-label">
              Open windows
              <span className="section-count">{openWindows.length}</span>
            </span>
            <button
              type="button"
              className="section-link-btn"
              onClick={onRefreshWindows}
              title="Refresh open windows"
            >
              <RefreshCw size={10.5} strokeWidth={2} />
              Refresh
            </button>
          </div>

          <div
            className={isSide ? 'workspace-side-list' : 'pill-strip'}
            onWheel={isSide ? undefined : handleHorizontalWheel}
          >
            {openWindows.length === 0 ? (
              <div className="strip-empty">No active desktop windows detected</div>
            ) : (
              openWindows.map((win) => (
                <button
                  key={win.hwnd}
                  type="button"
                  className={`app-pill${isSide ? ' is-side-row' : ''}`}
                  onClick={() => onFocusWindow(win.hwnd)}
                  title={`${win.title}${win.processName ? ` (${win.processName})` : ''}`}
                >
                  {win.iconDataUrl ? (
                    <img
                      src={win.iconDataUrl}
                      alt=""
                      className="app-pill-icon"
                      draggable={false}
                    />
                  ) : (
                    <span className="app-pill-monogram" aria-hidden="true">
                      {getMonogram(win.title, win.processName)}
                    </span>
                  )}
                  <span className="app-pill-title">{win.title || win.processName}</span>
                </button>
              ))
            )}
          </div>
        </div>

        <div className={`workspace-zone${isSide ? ' is-side-pinned' : ''}`}>
          <div className="section-bar">
            <span className="section-label">
              Pinned apps
              <span className="section-count">{pinnedApps.length}</span>
            </span>
            <button
              type="button"
              className="section-link-btn"
              onClick={onManagePinned}
              title="Manage pinned apps in Dashboard"
            >
              Manage
              <ArrowUpRight size={11} strokeWidth={2} />
            </button>
          </div>

          <div
            className={isSide ? 'workspace-side-pinned-grid' : 'pill-strip'}
            onWheel={isSide ? undefined : handleHorizontalWheel}
          >
            {pinnedApps.length === 0 ? (
              <div className="strip-empty">Pin favorite apps in Dashboard</div>
            ) : (
              pinnedApps.map((app) => (
                <button
                  key={app.id}
                  type="button"
                  className={`app-pill${isSide ? ' is-side-tile' : ''}`}
                  onClick={() => onLaunchApp(app.target)}
                  title={`Launch ${app.name} (${app.target})`}
                >
                  {app.iconDataUrl ? (
                    <img
                      src={app.iconDataUrl}
                      alt=""
                      className="app-pill-icon"
                      draggable={false}
                    />
                  ) : (
                    <span className="app-pill-fallback-icon" aria-hidden="true">
                      {renderPinnedFallbackIcon(app.target)}
                    </span>
                  )}
                  <span className="app-pill-title">{app.name}</span>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </section>
  );
};

export default ModeWorkspace;
