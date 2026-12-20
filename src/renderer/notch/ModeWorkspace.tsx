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
import type { OpenWindowInfo, PinnedApp } from '@shared/types';
import { getMonogram } from './utils';

export interface ModeWorkspaceProps {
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
  return (
    <section className="mode-workspace" aria-label="Workspace and Capture">
      {/* Top 5-Action Strip */}
      <div className="workspace-action-grid">
        <button
          type="button"
          className="workspace-action-btn is-primary-capture"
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
          className="workspace-action-btn"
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
          className="workspace-action-btn"
          onClick={onColorPicker}
          title="Pick pixel HEX color from screen"
        >
          <span className="workspace-action-icon">
            <Pipette size={16} strokeWidth={1.9} />
          </span>
          <span className="workspace-action-label">Pick Color</span>
        </button>

        <button
          type="button"
          className="workspace-action-btn"
          onClick={onOpenQuickFolder}
          title="Open Nook Captures / Quick Folder"
        >
          <span className="workspace-action-icon">
            <FolderOpen size={16} strokeWidth={1.9} />
          </span>
          <span className="workspace-action-label">Folder</span>
        </button>

        <button
          type="button"
          className="workspace-action-btn is-danger"
          onClick={onLockScreen}
          title="Lock Windows workstation"
        >
          <span className="workspace-action-icon">
            <Lock size={16} strokeWidth={1.9} />
          </span>
          <span className="workspace-action-label">Lock</span>
        </button>
      </div>

      {/* Bottom Two-Zone Strip */}
      <div className="workspace-zones">
        <div className="workspace-zone">
          <div className="section-bar">
            <span className="section-label">
              Open Apps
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

          <div className="pill-strip" onWheel={handleHorizontalWheel}>
            {openWindows.length === 0 ? (
              <div className="strip-empty">No active desktop windows detected</div>
            ) : (
              openWindows.map((win) => (
                <button
                  key={win.hwnd}
                  type="button"
                  className="app-pill"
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

        <div className="workspace-zone">
          <div className="section-bar">
            <span className="section-label">
              Pinned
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

          <div className="pill-strip" onWheel={handleHorizontalWheel}>
            {pinnedApps.length === 0 ? (
              <div className="strip-empty">Pin favorite apps in Dashboard</div>
            ) : (
              pinnedApps.map((app) => (
                <button
                  key={app.id}
                  type="button"
                  className="app-pill"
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
