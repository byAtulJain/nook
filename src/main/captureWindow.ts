import { BrowserWindow } from 'electron';
import { IPC_CHANNELS } from '../shared/ipc';
import type { CaptureSessionPayload } from '../shared/types';
import { getPreloadPath, getRendererTarget } from './paths';

export class CaptureWindowController {
  private win: BrowserWindow | null = null;
  private closingIntentionally = false;

  open(session: CaptureSessionPayload, onUnexpectedClose?: () => void): void {
    this.close();

    const bounds = {
      x: Math.round(session.bounds.x),
      y: Math.round(session.bounds.y),
      width: Math.max(1, Math.round(session.bounds.width)),
      height: Math.max(1, Math.round(session.bounds.height)),
    };

    this.closingIntentionally = false;

    const win = new BrowserWindow({
      title: 'Nook Capture',
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      transparent: true,
      frame: false,
      thickFrame: false,
      roundedCorners: false,
      autoHideMenuBar: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      focusable: true,
      hasShadow: false,
      enableLargerThanScreen: true,
      show: false,
      backgroundColor: '#00000000',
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
    }
    if (typeof win.setMenuBarVisibility === 'function') {
      win.setMenuBarVisibility(false);
    }
    win.setAlwaysOnTop(true, 'screen-saver');
    if (process.platform !== 'win32') {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    }

    const target = getRendererTarget('capture');
    if (target.type === 'url') {
      void win.loadURL(target.url);
    } else {
      void win.loadFile(target.filePath);
    }

    win.webContents.once('did-finish-load', () => {
      if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.send(IPC_CHANNELS.EVENT_CAPTURE_SESSION, session);
      }
    });

    win.once('ready-to-show', () => {
      if (win.isDestroyed()) return;
      try {
        win.setBounds(bounds, false);
      } catch {
        // Ignore transient bounds failure
      }
      win.show();
      win.focus();
      win.setAlwaysOnTop(true, 'screen-saver');
    });

    win.on('closed', () => {
      if (this.win === win) {
        this.win = null;
      }
      if (!this.closingIntentionally && onUnexpectedClose) {
        onUnexpectedClose();
      }
    });
  }

  close(): void {
    const win = this.win;
    if (!win) return;
    this.closingIntentionally = true;
    this.win = null;
    if (!win.isDestroyed()) {
      try {
        win.hide();
      } catch {
        // Ignore transient hide failure during teardown
      }
      win.destroy();
    }
  }

  isOpen(): boolean {
    return this.win !== null && !this.win.isDestroyed();
  }

  dispose(): void {
    this.close();
  }
}
