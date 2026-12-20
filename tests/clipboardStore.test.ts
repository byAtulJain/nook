import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ClipboardStore, DEFAULT_CLIPBOARD_LIMIT } from '../src/main/clipboardStore';

// Minimal valid 1x1 PNG bytes
const TINY_PNG_A = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360606060000000050001a5f645400000000049454e44ae426082',
  'hex'
);
const TINY_PNG_B = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63f8cfc0f01f00050001ff89993d1d0000000049454e44ae426082',
  'hex'
);

describe('ClipboardStore', () => {
  let tmpDir: string;
  let historyFilePath: string;
  let cacheDir: string;
  let clock: number;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nook-clip-test-'));
    historyFilePath = path.join(tmpDir, 'clipboard-history.json');
    cacheDir = path.join(tmpDir, 'clipboard-cache');
    clock = 1_700_000_000_000;
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function createStore(maxItems?: number): ClipboardStore {
    return new ClipboardStore({
      historyFilePath,
      cacheDir,
      maxItems,
      now: () => ++clock,
    });
  }

  it('stores text, URL, and code items and orders top 3 most-recent-first', () => {
    const store = createStore();

    store.addFromBridgeEvent({
      event: 'clipboard-change',
      kind: 'text',
      text: 'Hello Nook',
      subtype: 'plain',
      charCount: 10,
    });
    store.addFromBridgeEvent({
      event: 'clipboard-change',
      kind: 'text',
      text: 'https://example.com/nook',
      subtype: 'url',
      charCount: 24,
    });
    store.addFromBridgeEvent({
      event: 'clipboard-change',
      kind: 'text',
      text: 'const answer = () => 42;\nreturn answer();',
      subtype: 'code',
      charCount: 41,
    });
    store.addFromBridgeEvent({
      event: 'clipboard-change',
      kind: 'text',
      text: 'Fourth item pushes first out of top 3',
      subtype: 'plain',
      charCount: 37,
    });

    const top3 = store.getTop3();
    expect(top3).toHaveLength(3);
    expect(top3[0].text).toBe('Fourth item pushes first out of top 3');
    expect(top3[1].subtype).toBe('code');
    expect(top3[2].subtype).toBe('url');
    expect(store.getAll()).toHaveLength(4);
  });

  it('deduplicates re-copied text by moving it to top while preserving id and pinned flag', () => {
    const store = createStore();
    const first = store.addText('Pinned note')!;
    store.addText('Second note');
    store.togglePin(first.id);

    expect(store.getAll()[1].pinned).toBe(true);

    const recopied = store.addText('Pinned note')!;
    const all = store.getAll();
    expect(all).toHaveLength(2);
    expect(all[0].id).toBe(first.id);
    expect(all[0].pinned).toBe(true);
    expect(recopied.createdAt).toBeGreaterThan(first.createdAt);
  });

  it('handles images with base64 thumbnailDataUrl, byte-hash deduplication, and disk reload', () => {
    const store = createStore();
    fs.mkdirSync(cacheDir, { recursive: true });

    const img1 = path.join(cacheDir, 'clip-1.png');
    const thumb1 = path.join(cacheDir, 'thumb-1.png');
    fs.writeFileSync(img1, TINY_PNG_A);
    fs.writeFileSync(thumb1, TINY_PNG_A);

    const added = store.addFromBridgeEvent({
      event: 'clipboard-change',
      kind: 'image',
      imagePath: img1,
      thumbnailPath: thumb1,
      width: 1920,
      height: 1080,
      byteSize: TINY_PNG_A.length,
    })!;

    expect(added.kind).toBe('image');
    expect(added.thumbnailDataUrl).toBe(`data:image/png;base64,${TINY_PNG_A.toString('base64')}`);
    store.togglePin(added.id);

    // Re-copying identical PNG bytes saved under new cache paths deduplicates & cleans duplicate files
    const imgDup = path.join(cacheDir, 'clip-dup.png');
    const thumbDup = path.join(cacheDir, 'thumb-dup.png');
    fs.writeFileSync(imgDup, TINY_PNG_A);
    fs.writeFileSync(thumbDup, TINY_PNG_A);

    const deduped = store.addImage({
      imagePath: imgDup,
      thumbnailPath: thumbDup,
      width: 1920,
      height: 1080,
      byteSize: TINY_PNG_A.length,
    })!;

    expect(store.getAll()).toHaveLength(1);
    expect(deduped.id).toBe(added.id);
    expect(deduped.pinned).toBe(true);
    expect(fs.existsSync(img1)).toBe(true);
    expect(fs.existsSync(thumb1)).toBe(true);
    expect(fs.existsSync(imgDup)).toBe(false);
    expect(fs.existsSync(thumbDup)).toBe(false);

    // Verify clipboard-history.json stays lean (no base64 blob on disk) and reloads cleanly
    const persistedRaw = fs.readFileSync(historyFilePath, 'utf8');
    expect(persistedRaw).not.toContain('data:image/png;base64,');

    const reloaded = createStore();
    const reloadedAll = reloaded.getAll();
    expect(reloadedAll).toHaveLength(1);
    expect(reloadedAll[0].thumbnailDataUrl).toBe(
      `data:image/png;base64,${TINY_PNG_A.toString('base64')}`
    );
    expect(reloadedAll[0].pinned).toBe(true);
  });

  it('deduplicates file lists regardless of path casing or order', () => {
    const store = createStore();

    const first = store.addFromBridgeEvent({
      event: 'clipboard-change',
      kind: 'files',
      files: [
        { path: 'C:\\Docs\\Report.pdf', name: 'Report.pdf', ext: 'PDF', size: 2048, isDir: false },
        { path: 'C:\\Docs\\Budget.xlsx', name: 'Budget.xlsx', ext: 'XLSX', size: 4096, isDir: false },
      ],
      totalSize: 6144,
    })!;

    store.addText('Intermediate text');

    const second = store.addFiles([
      { path: 'c:\\docs\\budget.xlsx', name: 'Budget.xlsx', ext: 'XLSX', size: 4096, isDir: false },
      { path: 'c:\\docs\\report.pdf', name: 'Report.pdf', ext: 'PDF', size: 2048, isDir: false },
    ])!;

    expect(store.getAll()).toHaveLength(2);
    expect(second.id).toBe(first.id);
    expect(store.getTop3()[0].kind).toBe('files');
    expect(store.getTop3()[0].totalSize).toBe(6144);
  });

  it('protects pinned items when trimming beyond limit and cleans up orphan cache files only', () => {
    expect(DEFAULT_CLIPBOARD_LIMIT).toBe(50);
    const store = createStore(50);
    fs.mkdirSync(cacheDir, { recursive: true });

    // Create an external image outside cacheDir to ensure it is NEVER deleted
    const externalImg = path.join(tmpDir, 'user-screenshot.png');
    fs.writeFileSync(externalImg, TINY_PNG_B);

    const pinnedImg = path.join(cacheDir, 'clip-pinned.png');
    const pinnedThumb = path.join(cacheDir, 'thumb-pinned.png');
    fs.writeFileSync(pinnedImg, TINY_PNG_A);
    fs.writeFileSync(pinnedThumb, TINY_PNG_A);

    const pinnedEntry = store.addImage({
      imagePath: pinnedImg,
      thumbnailPath: pinnedThumb,
      width: 100,
      height: 100,
      byteSize: TINY_PNG_A.length,
    })!;
    store.togglePin(pinnedEntry.id);

    // Add an unpinned cached image that will be evicted once >50 items are inserted
    const evictedImg = path.join(cacheDir, 'clip-evicted.png');
    const evictedThumb = path.join(cacheDir, 'thumb-evicted.png');
    fs.writeFileSync(evictedImg, Buffer.concat([TINY_PNG_B, Buffer.from('evict-1')]));
    fs.writeFileSync(evictedThumb, TINY_PNG_B);

    const evictedEntry = store.addImage({
      imagePath: evictedImg,
      thumbnailPath: evictedThumb,
      width: 200,
      height: 100,
      byteSize: 99,
    })!;

    // Add an entry referencing an external file outside cacheDir
    const extEntry = store.addImage({
      imagePath: externalImg,
      thumbnailPath: path.join(cacheDir, 'thumb-ext.png'),
      width: 300,
      height: 200,
      byteSize: TINY_PNG_B.length,
    })!;
    fs.writeFileSync(path.join(cacheDir, 'thumb-ext.png'), TINY_PNG_B);

    // Push 50 distinct text items so total exceeds 50 and evicts oldest unpinned entries
    for (let i = 0; i < 50; i++) {
      store.addText(`Text entry #${i}`);
    }

    const all = store.getAll();
    expect(all).toHaveLength(50);
    expect(all.some((e) => e.id === pinnedEntry.id)).toBe(true);
    expect(all.some((e) => e.id === evictedEntry.id)).toBe(false);
    expect(all.some((e) => e.id === extEntry.id)).toBe(false);

    // Evicted cache files were cleaned up, pinned cache files remain, external screenshot untouched
    expect(fs.existsSync(evictedImg)).toBe(false);
    expect(fs.existsSync(evictedThumb)).toBe(false);
    expect(fs.existsSync(path.join(cacheDir, 'thumb-ext.png'))).toBe(false);
    expect(fs.existsSync(pinnedImg)).toBe(true);
    expect(fs.existsSync(pinnedThumb)).toBe(true);
    expect(fs.existsSync(externalImg)).toBe(true);
  });

  it('deletes single entries and clears unpinned items while removing orphaned cache files', () => {
    const store = createStore();
    fs.mkdirSync(cacheDir, { recursive: true });

    const imgA = path.join(cacheDir, 'clip-a.png');
    const thumbA = path.join(cacheDir, 'thumb-a.png');
    fs.writeFileSync(imgA, TINY_PNG_A);
    fs.writeFileSync(thumbA, TINY_PNG_A);

    const imgB = path.join(cacheDir, 'clip-b.png');
    const thumbB = path.join(cacheDir, 'thumb-b.png');
    fs.writeFileSync(imgB, TINY_PNG_B);
    fs.writeFileSync(thumbB, TINY_PNG_B);

    const entryA = store.addImage({
      imagePath: imgA,
      thumbnailPath: thumbA,
      width: 10,
      height: 10,
      byteSize: TINY_PNG_A.length,
    })!;
    const entryB = store.addImage({
      imagePath: imgB,
      thumbnailPath: thumbB,
      width: 20,
      height: 20,
      byteSize: TINY_PNG_B.length,
    })!;
    const textPinned = store.addText('Keep me pinned')!;
    store.togglePin(textPinned.id);

    // Delete single item A
    store.deleteItem(entryA.id);
    expect(fs.existsSync(imgA)).toBe(false);
    expect(fs.existsSync(thumbA)).toBe(false);
    expect(store.getAll()).toHaveLength(2);

    // Clear unpinned should remove entryB + its cache files while keeping textPinned
    const remaining = store.clearUnpinned();
    expect(remaining).toHaveLength(1);
    expect(remaining[0].id).toBe(textPinned.id);
    expect(fs.existsSync(imgB)).toBe(false);
    expect(fs.existsSync(thumbB)).toBe(false);
  });
});
