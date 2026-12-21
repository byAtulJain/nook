import {
  DEFAULT_AUDIO_STATE,
  DEFAULT_MEDIA_STATE,
  createDefaultFocusState,
  createDefaultRuntimeState,
  createDefaultSettings,
  createDefaultTutorialState,
} from '@shared/defaults';
import type { NookStateSnapshot } from '@shared/types';

function createSampleThumbnailSvgDataUrl(): string {
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="88" height="64" viewBox="0 0 88 64">',
    '<rect width="88" height="64" fill="#1A1917"/>',
    '<rect x="8" y="8" width="72" height="48" rx="6" fill="#24221F" stroke="#3D3A35" stroke-width="1.5"/>',
    '<rect x="16" y="16" width="26" height="16" rx="3" fill="#C85A32"/>',
    '<rect x="46" y="16" width="26" height="16" rx="3" fill="#3E6B55"/>',
    '<rect x="16" y="37" width="56" height="10" rx="3" fill="#F6F4EF"/>',
    '</svg>',
  ].join('');
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Clean fallback state used ONLY when `window.nook` is unavailable
 * (e.g. standalone browser / Vite preview outside Electron).
 */
export function createFallbackSnapshot(): NookStateSnapshot {
  const now = Date.now();
  const runtime = createDefaultRuntimeState();
  runtime.expanded = true;

  return {
    runtime,
    settings: createDefaultSettings(),
    clipboard: [
      {
        id: 'preview-clip-1',
        kind: 'text',
        subtype: 'code',
        text: 'const spring = "cubic-bezier(0.22, 1, 0.36, 1)";',
        charCount: 48,
        createdAt: now - 2 * 60 * 1000,
        pinned: true,
        hash: 'preview-1',
      },
      {
        id: 'preview-clip-2',
        kind: 'image',
        thumbnailDataUrl: createSampleThumbnailSvgDataUrl(),
        width: 1920,
        height: 1080,
        byteSize: 284160,
        createdAt: now - 9 * 60 * 1000,
        pinned: false,
        hash: 'preview-2',
      },
      {
        id: 'preview-clip-3',
        kind: 'files',
        files: [
          {
            path: 'C:\\Users\\Demo\\Documents\\Q4-Roadmap.pdf',
            name: 'Q4-Roadmap.pdf',
            ext: 'PDF',
            size: 1843200,
            isDir: false,
          },
          {
            path: 'C:\\Users\\Demo\\Documents\\Specs.docx',
            name: 'Specs.docx',
            ext: 'DOCX',
            size: 412000,
            isDir: false,
          },
        ],
        totalSize: 2255200,
        createdAt: now - 24 * 60 * 1000,
        pinned: false,
        hash: 'preview-3',
      },
    ],
    openWindows: [
      {
        hwnd: '0x1001',
        title: 'Notch — Visual Studio Code',
        processName: 'Code.exe',
        exePath: 'C:\\Program Files\\Microsoft VS Code\\Code.exe',
      },
      {
        hwnd: '0x1002',
        title: 'Windows Terminal',
        processName: 'WindowsTerminal.exe',
        exePath: 'C:\\Windows\\System32\\wt.exe',
      },
      {
        hwnd: '0x1003',
        title: 'Nook Captures',
        processName: 'explorer.exe',
        exePath: 'C:\\Windows\\explorer.exe',
      },
    ],
    media: {
      ...DEFAULT_MEDIA_STATE,
      available: false,
    },
    audio: {
      ...DEFAULT_AUDIO_STATE,
      volume: 64,
      speakerMuted: false,
      micMuted: false,
      hasMic: true,
    },
    focus: createDefaultFocusState(25),
    tasks: [
      {
        id: 'preview-task-1',
        text: 'Review Q4 release checklist',
        completed: false,
        createdAt: now - 8 * 60 * 1000,
      },
      {
        id: 'preview-task-2',
        text: 'Capture screenshots for design handoff',
        completed: true,
        createdAt: now - 45 * 60 * 1000,
        completedAt: now - 12 * 60 * 1000,
      },
    ],
    displays: [],
    tutorial: createDefaultTutorialState(),
  };
}
