import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type {
  BridgeClipboardChangeEvent,
  ClipboardEntry,
  ClipboardFileItem,
  ClipboardTextSubtype,
} from '../shared/types';
import { writeFileAtomicSync } from './settingsStore';

export const DEFAULT_CLIPBOARD_LIMIT = 50;

const MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024; // 2 MB safety cap for base64 preview

export interface ClipboardStoreOptions {
  historyFilePath: string;
  cacheDir: string;
  maxItems?: number;
  now?: () => number;
}

type ClipboardListener = (entries: ClipboardEntry[]) => void;

export function classifyTextSubtype(text: string): ClipboardTextSubtype {
  const trimmed = text.trim();
  if (!trimmed.includes('\n') && !trimmed.includes('\r')) {
    if (
      (trimmed.toLowerCase().startsWith('http://') ||
        trimmed.toLowerCase().startsWith('https://')) &&
      !/\s/.test(trimmed)
    ) {
      return 'url';
    }
    return 'plain';
  }
  const codeTokens = [
    '{',
    '}',
    '=>',
    'function ',
    'def ',
    'import ',
    'const ',
    'let ',
    'var ',
    'class ',
    'public ',
    'private ',
    '<div',
    '<span',
    'SELECT ',
    'return ',
    '#!/',
    'using ',
  ];
  for (const token of codeTokens) {
    if (text.includes(token)) {
      return 'code';
    }
  }
  return 'plain';
}

function sha256(data: string | Buffer): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function readThumbnailDataUrl(thumbnailPath?: string, fallbackImagePath?: string): string | undefined {
  const candidates = [thumbnailPath, fallbackImagePath].filter(
    (p): p is string => typeof p === 'string' && p.length > 0
  );
  for (const filePath of candidates) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const stat = fs.statSync(filePath);
      if (!stat.isFile() || stat.size === 0 || stat.size > MAX_THUMBNAIL_BYTES) {
        continue;
      }
      const bytes = fs.readFileSync(filePath);
      const ext = path.extname(filePath).toLowerCase();
      const mime =
        ext === '.jpg' || ext === '.jpeg'
          ? 'image/jpeg'
          : ext === '.webp'
            ? 'image/webp'
            : 'image/png';
      return `data:${mime};base64,${bytes.toString('base64')}`;
    } catch {
      // Try next candidate
    }
  }
  return undefined;
}

function isPathInsideDir(targetPath: string, parentDir: string): boolean {
  const resolvedParent = path.resolve(parentDir);
  const resolvedTarget = path.resolve(targetPath);
  const rel = path.relative(resolvedParent, resolvedTarget);
  return rel.length > 0 && !rel.startsWith('..') && !path.isAbsolute(rel);
}

export class ClipboardStore {
  private readonly historyFilePath: string;
  private readonly cacheDir: string;
  private readonly maxItems: number;
  private readonly now: () => number;
  private readonly listeners = new Set<ClipboardListener>();
  private entries: ClipboardEntry[] = [];

  constructor(options: ClipboardStoreOptions) {
    this.historyFilePath = options.historyFilePath;
    this.cacheDir = options.cacheDir;
    this.maxItems = Math.max(1, options.maxItems ?? DEFAULT_CLIPBOARD_LIMIT);
    this.now = options.now ?? (() => Date.now());

    if (!fs.existsSync(this.cacheDir)) {
      try {
        fs.mkdirSync(this.cacheDir, { recursive: true });
      } catch {
        // Ignore directory creation failure until needed
      }
    }

    this.entries = this.loadFromDisk();
  }

  getCacheDir(): string {
    if (!fs.existsSync(this.cacheDir)) {
      fs.mkdirSync(this.cacheDir, { recursive: true });
    }
    return this.cacheDir;
  }

  getAll(): ClipboardEntry[] {
    return this.entries.map((entry) => this.cloneEntry(entry));
  }

  getTop3(): ClipboardEntry[] {
    return this.entries.slice(0, 3).map((entry) => this.cloneEntry(entry));
  }

  getById(id: string): ClipboardEntry | undefined {
    const found = this.entries.find((e) => e.id === id);
    return found ? this.cloneEntry(found) : undefined;
  }

  addFromBridgeEvent(event: BridgeClipboardChangeEvent): ClipboardEntry | null {
    if (event.kind === 'text') {
      return this.addText(event.text, event.subtype, event.charCount);
    }
    if (event.kind === 'image') {
      return this.addImage({
        imagePath: event.imagePath,
        thumbnailPath: event.thumbnailPath,
        width: event.width,
        height: event.height,
        byteSize: event.byteSize,
      });
    }
    if (event.kind === 'files') {
      return this.addFiles(event.files, event.totalSize);
    }
    return null;
  }

  addText(text: string, subtype?: ClipboardTextSubtype, charCount?: number): ClipboardEntry | null {
    if (typeof text !== 'string' || text.length === 0) {
      return null;
    }
    const hash = this.computeTextHash(text);
    const resolvedSubtype = subtype ?? classifyTextSubtype(text);
    const resolvedCharCount = typeof charCount === 'number' ? charCount : text.length;

    const existingIdx = this.entries.findIndex((e) => e.hash === hash);
    if (existingIdx >= 0) {
      const existing = this.entries[existingIdx];
      const updated: ClipboardEntry = {
        ...existing,
        createdAt: this.now(),
        text,
        subtype: resolvedSubtype,
        charCount: resolvedCharCount,
      };
      this.entries.splice(existingIdx, 1);
      this.entries.unshift(updated);
      this.persist();
      this.notify();
      return this.cloneEntry(updated);
    }

    const entry: ClipboardEntry = {
      id: crypto.randomUUID(),
      kind: 'text',
      createdAt: this.now(),
      pinned: false,
      hash,
      text,
      subtype: resolvedSubtype,
      charCount: resolvedCharCount,
    };

    this.entries.unshift(entry);
    const evicted = this.trimToLimit();
    this.cleanupOrphanFiles(evicted);
    this.persist();
    this.notify();
    return this.cloneEntry(entry);
  }

  addImage(input: {
    imagePath: string;
    thumbnailPath: string;
    width: number;
    height: number;
    byteSize: number;
  }): ClipboardEntry | null {
    if (!input.imagePath) {
      return null;
    }

    const hash = this.computeImageHash(input.imagePath, input.width, input.height, input.byteSize);
    const existingIdx = this.entries.findIndex((e) => e.hash === hash);

    if (existingIdx >= 0) {
      const existing = this.entries[existingIdx];
      const existingImageIntact =
        typeof existing.imagePath === 'string' && fs.existsSync(existing.imagePath);
      const existingThumbIntact =
        typeof existing.thumbnailPath === 'string' && fs.existsSync(existing.thumbnailPath);

      let finalImagePath = input.imagePath;
      let finalThumbPath = input.thumbnailPath;
      const filesToDiscard: string[] = [];

      if (existingImageIntact && existing.imagePath) {
        finalImagePath = existing.imagePath;
        if (input.imagePath !== existing.imagePath) {
          filesToDiscard.push(input.imagePath);
        }
      } else if (existing.imagePath && existing.imagePath !== input.imagePath) {
        filesToDiscard.push(existing.imagePath);
      }

      if (existingThumbIntact && existing.thumbnailPath) {
        finalThumbPath = existing.thumbnailPath;
        if (input.thumbnailPath && input.thumbnailPath !== existing.thumbnailPath) {
          filesToDiscard.push(input.thumbnailPath);
        }
      } else if (existing.thumbnailPath && existing.thumbnailPath !== input.thumbnailPath) {
        filesToDiscard.push(existing.thumbnailPath);
      }

      const thumbnailDataUrl =
        existing.thumbnailDataUrl ?? readThumbnailDataUrl(finalThumbPath, finalImagePath);

      const updated: ClipboardEntry = {
        ...existing,
        createdAt: this.now(),
        imagePath: finalImagePath,
        thumbnailPath: finalThumbPath,
        thumbnailDataUrl,
        width: input.width,
        height: input.height,
        byteSize: input.byteSize,
      };

      this.entries.splice(existingIdx, 1);
      this.entries.unshift(updated);
      this.deleteCacheFilesIfUnreferenced(filesToDiscard);
      this.persist();
      this.notify();
      return this.cloneEntry(updated);
    }

    const thumbnailDataUrl = readThumbnailDataUrl(input.thumbnailPath, input.imagePath);
    const entry: ClipboardEntry = {
      id: crypto.randomUUID(),
      kind: 'image',
      createdAt: this.now(),
      pinned: false,
      hash,
      imagePath: input.imagePath,
      thumbnailPath: input.thumbnailPath,
      thumbnailDataUrl,
      width: input.width,
      height: input.height,
      byteSize: input.byteSize,
    };

    this.entries.unshift(entry);
    const evicted = this.trimToLimit();
    this.cleanupOrphanFiles(evicted);
    this.persist();
    this.notify();
    return this.cloneEntry(entry);
  }

  addFiles(files: ClipboardFileItem[], totalSize?: number): ClipboardEntry | null {
    if (!Array.isArray(files) || files.length === 0) {
      return null;
    }
    const cleanFiles = files
      .filter((f) => f && typeof f.path === 'string' && f.path.trim().length > 0)
      .map((f) => ({
        path: f.path,
        name: f.name || path.basename(f.path),
        ext: f.ext || (f.isDir ? 'FOLDER' : 'FILE'),
        size: typeof f.size === 'number' && Number.isFinite(f.size) ? f.size : 0,
        isDir: Boolean(f.isDir),
      }));

    if (cleanFiles.length === 0) {
      return null;
    }

    const computedTotal =
      typeof totalSize === 'number' && Number.isFinite(totalSize)
        ? totalSize
        : cleanFiles.reduce((sum, f) => sum + f.size, 0);
    const hash = this.computeFilesHash(cleanFiles);

    const existingIdx = this.entries.findIndex((e) => e.hash === hash);
    if (existingIdx >= 0) {
      const existing = this.entries[existingIdx];
      const updated: ClipboardEntry = {
        ...existing,
        createdAt: this.now(),
        files: cleanFiles,
        totalSize: computedTotal,
      };
      this.entries.splice(existingIdx, 1);
      this.entries.unshift(updated);
      this.persist();
      this.notify();
      return this.cloneEntry(updated);
    }

    const entry: ClipboardEntry = {
      id: crypto.randomUUID(),
      kind: 'files',
      createdAt: this.now(),
      pinned: false,
      hash,
      files: cleanFiles,
      totalSize: computedTotal,
    };

    this.entries.unshift(entry);
    const evicted = this.trimToLimit();
    this.cleanupOrphanFiles(evicted);
    this.persist();
    this.notify();
    return this.cloneEntry(entry);
  }

  togglePin(id: string): ClipboardEntry[] {
    const target = this.entries.find((e) => e.id === id);
    if (!target) {
      return this.getAll();
    }
    target.pinned = !target.pinned;
    this.persist();
    this.notify();
    return this.getAll();
  }

  deleteItem(id: string): ClipboardEntry[] {
    const idx = this.entries.findIndex((e) => e.id === id);
    if (idx < 0) {
      return this.getAll();
    }
    const [removed] = this.entries.splice(idx, 1);
    this.cleanupOrphanFiles([removed]);
    this.persist();
    this.notify();
    return this.getAll();
  }

  clearUnpinned(): ClipboardEntry[] {
    return this.clear(false);
  }

  clear(includePinned = false): ClipboardEntry[] {
    const removed: ClipboardEntry[] = [];
    if (includePinned) {
      removed.push(...this.entries);
      this.entries = [];
    } else {
      const kept: ClipboardEntry[] = [];
      for (const entry of this.entries) {
        if (entry.pinned) {
          kept.push(entry);
        } else {
          removed.push(entry);
        }
      }
      this.entries = kept;
    }

    if (removed.length > 0) {
      this.cleanupOrphanFiles(removed);
      this.persist();
      this.notify();
    }
    return this.getAll();
  }

  subscribe(listener: ClipboardListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private computeTextHash(text: string): string {
    return sha256(`text:${text}`);
  }

  private computeImageHash(
    imagePath: string,
    width: number,
    height: number,
    byteSize: number
  ): string {
    try {
      if (fs.existsSync(imagePath)) {
        const bytes = fs.readFileSync(imagePath);
        return sha256(Buffer.concat([Buffer.from('image:'), bytes]));
      }
    } catch {
      // Fallback to metadata hash if file unreadable
    }
    return sha256(`image-meta:${width}x${height}:${byteSize}:${imagePath}`);
  }

  private computeFilesHash(files: ClipboardFileItem[]): string {
    const normalized = files
      .map((f) => path.normalize(f.path).toLowerCase())
      .sort();
    return sha256(`files:${normalized.join('\0')}`);
  }

  private trimToLimit(): ClipboardEntry[] {
    const evicted: ClipboardEntry[] = [];
    while (this.entries.length > this.maxItems) {
      let removeIdx = -1;
      for (let i = this.entries.length - 1; i >= 0; i--) {
        if (!this.entries[i].pinned) {
          removeIdx = i;
          break;
        }
      }
      if (removeIdx < 0) {
        // Every remaining entry is pinned — protect pinned items from eviction
        break;
      }
      const [removed] = this.entries.splice(removeIdx, 1);
      evicted.push(removed);
    }
    return evicted;
  }

  private cleanupOrphanFiles(removedEntries: ClipboardEntry[]): void {
    if (removedEntries.length === 0) return;
    const candidates: string[] = [];
    for (const entry of removedEntries) {
      if (entry.kind !== 'image') continue;
      if (entry.imagePath) candidates.push(entry.imagePath);
      if (entry.thumbnailPath) candidates.push(entry.thumbnailPath);
    }
    this.deleteCacheFilesIfUnreferenced(candidates);
  }

  private deleteCacheFilesIfUnreferenced(filePaths: string[]): void {
    if (filePaths.length === 0) return;

    const activePaths = new Set<string>();
    for (const entry of this.entries) {
      if (entry.imagePath) activePaths.add(path.resolve(entry.imagePath).toLowerCase());
      if (entry.thumbnailPath) activePaths.add(path.resolve(entry.thumbnailPath).toLowerCase());
    }

    const seen = new Set<string>();
    for (const rawPath of filePaths) {
      if (!rawPath) continue;
      const resolved = path.resolve(rawPath);
      const key = resolved.toLowerCase();
      if (seen.has(key) || activePaths.has(key)) continue;
      seen.add(key);

      // Strictly only delete files inside our dedicated clipboard cache directory
      if (!isPathInsideDir(resolved, this.cacheDir)) {
        continue;
      }

      try {
        if (fs.existsSync(resolved)) {
          fs.unlinkSync(resolved);
        }
      } catch {
        // Ignore locked file errors
      }
    }
  }

  private loadFromDisk(): ClipboardEntry[] {
    try {
      if (!fs.existsSync(this.historyFilePath)) {
        return [];
      }
      const rawText = fs.readFileSync(this.historyFilePath, 'utf8');
      const parsed: unknown = JSON.parse(rawText);
      if (!Array.isArray(parsed)) {
        return [];
      }

      const loaded: ClipboardEntry[] = [];
      for (const item of parsed) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Partial<ClipboardEntry>;
        if (
          typeof rec.id !== 'string' ||
          typeof rec.hash !== 'string' ||
          typeof rec.createdAt !== 'number' ||
          (rec.kind !== 'text' && rec.kind !== 'image' && rec.kind !== 'files')
        ) {
          continue;
        }

        const entry: ClipboardEntry = {
          id: rec.id,
          kind: rec.kind,
          createdAt: rec.createdAt,
          pinned: Boolean(rec.pinned),
          hash: rec.hash,
        };

        if (rec.kind === 'text') {
          if (typeof rec.text !== 'string' || rec.text.length === 0) continue;
          entry.text = rec.text;
          entry.subtype = rec.subtype ?? classifyTextSubtype(rec.text);
          entry.charCount = typeof rec.charCount === 'number' ? rec.charCount : rec.text.length;
        } else if (rec.kind === 'image') {
          if (typeof rec.imagePath !== 'string' || rec.imagePath.length === 0) continue;
          entry.imagePath = rec.imagePath;
          entry.thumbnailPath = rec.thumbnailPath;
          entry.thumbnailDataUrl =
            rec.thumbnailDataUrl ?? readThumbnailDataUrl(rec.thumbnailPath, rec.imagePath);
          entry.width = rec.width;
          entry.height = rec.height;
          entry.byteSize = rec.byteSize;
        } else if (rec.kind === 'files') {
          if (!Array.isArray(rec.files) || rec.files.length === 0) continue;
          entry.files = rec.files.map((f) => ({ ...f }));
          entry.totalSize =
            typeof rec.totalSize === 'number'
              ? rec.totalSize
              : entry.files.reduce((sum, f) => sum + (f.size || 0), 0);
        }

        loaded.push(entry);
      }

      return loaded;
    } catch {
      return [];
    }
  }

  private persist(): void {
    try {
      // Omit thumbnailDataUrl on disk to keep clipboard-history.json lean; rehydrated from thumbnailPath
      const serializable = this.entries.map((entry) => {
        if (entry.kind !== 'image') {
          return entry;
        }
        const { thumbnailDataUrl: _omit, ...rest } = entry;
        return rest;
      });
      writeFileAtomicSync(this.historyFilePath, JSON.stringify(serializable, null, 2));
    } catch (err) {
      console.error('[ClipboardStore] Failed to persist clipboard history:', err);
    }
  }

  private cloneEntry(entry: ClipboardEntry): ClipboardEntry {
    return {
      ...entry,
      files: entry.files ? entry.files.map((f) => ({ ...f })) : undefined,
    };
  }

  private notify(): void {
    const snapshot = this.getAll();
    for (const listener of this.listeners) {
      try {
        listener(snapshot);
      } catch (err) {
        console.error('[ClipboardStore] Listener error:', err);
      }
    }
  }
}
