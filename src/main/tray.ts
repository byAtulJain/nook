import { Menu, Tray, nativeImage } from 'electron';
import type { NookSettings, NotchMode, NotchRuntimeState } from '../shared/types';
import { getAssetPath } from './paths';

export interface TrayControllerOptions {
  getRuntime: () => NotchRuntimeState;
  getSettings: () => NookSettings;
  onToggleVisibility: () => void;
  onSelectMode: (mode: NotchMode) => void;
  onOpenDashboard: () => void;
  onStartTutorial: () => void;
  onTogglePauseHotkeys: () => void;
  onQuit: () => void;
}

export class TrayController {
  private readonly options: TrayControllerOptions;
  private tray: Tray | null = null;

  constructor(options: TrayControllerOptions) {
    this.options = options;
  }

  create(): Tray {
    if (this.tray && !this.tray.isDestroyed()) {
      return this.tray;
    }

    const iconPath = getAssetPath('icons', 'nook-tray.png');
    const icon = nativeImage.createFromPath(iconPath);
    const tray = new Tray(icon);
    tray.setToolTip('Nook — Dynamic Notch');

    tray.on('click', () => {
      this.options.onOpenDashboard();
    });

    this.tray = tray;
    this.refreshMenu();
    return tray;
  }

  refreshMenu(): void {
    if (!this.tray || this.tray.isDestroyed()) {
      return;
    }

    const runtime = this.options.getRuntime();
    const settings = this.options.getSettings();
    const hk = settings.hotkeys;

    const menu = Menu.buildFromTemplate([
      {
        label: `${runtime.visible ? 'Hide Notch' : 'Show Notch'} (${hk.toggleChord})`,
        click: () => this.options.onToggleVisibility(),
      },
      { type: 'separator' },
      {
        label: `Mode 1: Clipboard Vault (${hk.mode1})`,
        type: 'radio',
        checked: runtime.activeMode === 1,
        click: () => this.options.onSelectMode(1),
      },
      {
        label: `Mode 2: Workspace & Capture (${hk.mode2})`,
        type: 'radio',
        checked: runtime.activeMode === 2,
        click: () => this.options.onSelectMode(2),
      },
      {
        label: `Mode 3: Focus & Media Hub (${hk.mode3})`,
        type: 'radio',
        checked: runtime.activeMode === 3,
        click: () => this.options.onSelectMode(3),
      },
      {
        label: `Mode 4: Tasks (${hk.mode4})`,
        type: 'radio',
        checked: runtime.activeMode === 4,
        click: () => this.options.onSelectMode(4),
      },
      { type: 'separator' },
      {
        label: 'Open Dashboard',
        click: () => this.options.onOpenDashboard(),
      },
      {
        label: 'Interactive Tutorial',
        click: () => this.options.onStartTutorial(),
      },
      {
        label: hk.paused ? 'Resume Hotkeys' : 'Pause Hotkeys',
        click: () => this.options.onTogglePauseHotkeys(),
      },
      { type: 'separator' },
      {
        label: 'Quit Nook',
        click: () => this.options.onQuit(),
      },
    ]);

    this.tray.setContextMenu(menu);
  }

  dispose(): void {
    if (this.tray && !this.tray.isDestroyed()) {
      this.tray.destroy();
    }
    this.tray = null;
  }
}
