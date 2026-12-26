import { BrowserWindow } from 'electron';
import { IPC_CHANNELS } from '../shared/ipc';
import type { DashboardTab, NookSettings, ThemeMode } from '../shared/types';
import { getAssetPath, getPreloadPath, getRendererTarget } from './paths';

export interface DashboardWindowControllerOptions {
  getSettings: () => NookSettings;
  isQuitting: () => boolean;
}

function backgroundForTheme(theme: ThemeMode): string {
  return theme === 'dark' ? '#141413' : '#F6F4EF';
}

export class DashboardWindowController {
  private readonly getSettings: () => NookSettings;
  private readonly isQuitting: () => boolean;
  private win: BrowserWindow | null = null;
  private pendingTab: DashboardTab | null = null;
  private isLoaded = false;

  constructor(options: DashboardWindowControllerOptions) {
    this.getSettings = options.getSettings;
    this.isQuitting = options.isQuitting;
  }

  show(tab?: DashboardTab): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) {
      if (this.win.isMinimized()) {
        this.win.restore();
      }
      this.win.show();
      this.win.focus();
      if (tab) {
        if (this.isLoaded) {
          this.send(IPC_CHANNELS.EVENT_DASHBOARD_TAB, tab);
        } else {
          this.pendingTab = tab;
        }
      }
      return this.win;
    }

    const settings = this.getSettings();
    this.isLoaded = false;
    this.pendingTab = tab ?? null;

    const win = new BrowserWindow({
      title: 'Nook Dashboard',
      width: 1080,
      height: 720,
      minWidth: 880,
      minHeight: 600,
      icon: getAssetPath('icons', 'nook.ico'),
      autoHideMenuBar: true,
      backgroundColor: backgroundForTheme(settings.theme),
      show: false,
      webPreferences: {
        preload: getPreloadPath(),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });

    this.win = win;
    if (typeof win.removeMenu === 'function') {
      win.removeMenu();
    } else if (typeof win.setMenu === 'function') {
      win.setMenu(null);
    }
    win.setMenuBarVisibility(false);

    const target = getRendererTarget('dashboard');
    if (target.type === 'url') {
      void win.loadURL(target.url);
    } else {
      void win.loadFile(target.filePath);
    }

    win.once('ready-to-show', () => {
      if (win.isDestroyed()) return;
      win.show();
      win.focus();
    });

    win.webContents.once('did-finish-load', () => {
      this.isLoaded = true;
      if (this.pendingTab && !win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.send(IPC_CHANNELS.EVENT_DASHBOARD_TAB, this.pendingTab);
        this.pendingTab = null;
      }
    });

    win.on('close', (event) => {
      if (!this.isQuitting()) {
        event.preventDefault();
        win.hide();
      }
    });

    win.on('closed', () => {
      if (this.win === win) {
        this.win = null;
        this.isLoaded = false;
      }
    });

    return win;
  }

  updateTheme(theme: ThemeMode): void {
    if (this.win && !this.win.isDestroyed()) {
      this.win.setBackgroundColor(backgroundForTheme(theme));
    }
  }

  getBrowserWindow(): BrowserWindow | null {
    return this.win && !this.win.isDestroyed() ? this.win : null;
  }

  send(channel: string, payload: unknown): void {
    if (this.win && !this.win.isDestroyed() && !this.win.webContents.isDestroyed()) {
      this.win.webContents.send(channel, payload);
    }
  }

  dispose(): void {
    if (this.win && !this.win.isDestroyed()) {
      this.win.destroy();
    }
    this.win = null;
    this.isLoaded = false;
  }
}
