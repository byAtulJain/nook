import type { ClipboardEntry, ClipboardFileItem, NotchMode, ToastTone } from '@shared/types';

export function formatRelativeTime(timestampMs: number, nowMs = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSec < 45) return 'now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d`;
}

export function formatBytes(bytes?: number): string {
  if (bytes === undefined || bytes === null || Number.isNaN(bytes) || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx += 1;
  }
  if (unitIdx === 0) return `${Math.round(value)} B`;
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[unitIdx]}`;
}

export function formatTimer(remainingSeconds: number): string {
  const safe = Math.max(0, Math.floor(remainingSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function collapsePreviewText(text?: string): string {
  if (!text) return '';
  return text.replace(/\s+/g, ' ').trim();
}

export function extractDomain(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.hostname.replace(/^www\./i, '');
  } catch {
    return null;
  }
}

export function getFileBadgeLabel(file?: ClipboardFileItem): { label: string; isFolder: boolean } {
  if (!file) return { label: 'FILE', isFolder: false };
  if (file.isDir) return { label: 'FOLDER', isFolder: true };
  const cleaned = (file.ext || '')
    .replace(/^\./, '')
    .trim()
    .toUpperCase();
  if (!cleaned) return { label: 'FILE', isFolder: false };
  if (cleaned === 'FOLDER') return { label: 'FOLDER', isFolder: true };
  return { label: cleaned.slice(0, 5), isFolder: false };
}

export function getEntryKindMeta(entry: ClipboardEntry): {
  label: string;
  tagLabel: string;
  tagClass: string;
} {
  if (entry.kind === 'text') {
    if (entry.subtype === 'url') {
      return { label: 'Link', tagLabel: 'LINK', tagClass: 'tag-url' };
    }
    if (entry.subtype === 'code') {
      return { label: 'Code', tagLabel: 'CODE', tagClass: 'tag-code' };
    }
    return { label: 'Text', tagLabel: 'TEXT', tagClass: 'tag-text' };
  }
  if (entry.kind === 'files') {
    const first = entry.files?.[0];
    const badge = getFileBadgeLabel(first);
    const label = badge.isFolder
      ? 'Folder'
      : badge.label === 'FILE'
        ? 'File'
        : badge.label;
    return {
      label,
      tagLabel: badge.label,
      tagClass: badge.isFolder ? 'tag-folder' : 'tag-file',
    };
  }
  return { label: 'Image', tagLabel: 'IMG', tagClass: 'tag-text' };
}

export function getModeTone(mode: NotchMode): ToastTone {
  if (mode === 1) return 'terracotta';
  if (mode === 2) return 'ochre';
  if (mode === 3) return 'sage';
  return 'sage';
}

export function getModeCompactLabel(mode: NotchMode): string {
  if (mode === 1) return 'Clipboard';
  if (mode === 2) return 'Workspace';
  if (mode === 3) return 'Focus';
  return 'Tasks';
}

export function getMonogram(title: string, processName: string): string {
  const source = (processName || title || '?').replace(/\.exe$/i, '').trim();
  return (source[0] || '?').toUpperCase();
}
