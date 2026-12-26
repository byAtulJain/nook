import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_TASKS_LIMIT,
  MAX_TASK_TEXT_LENGTH,
  TasksStore,
} from '../src/main/tasksStore';

describe('TasksStore', () => {
  let tmpDir: string;
  let tasksFilePath: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nook-tasks-test-'));
    tasksFilePath = path.join(tmpDir, 'tasks.json');
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('starts empty when no file exists and rejects empty or whitespace-only tasks', () => {
    const store = new TasksStore({ filePath: tasksFilePath });
    const listener = vi.fn();
    store.subscribe(listener);

    expect(store.getAll()).toEqual([]);
    expect(store.add('')).toBeNull();
    expect(store.add('    \t\n  ')).toBeNull();
    expect(store.getAll()).toEqual([]);
    expect(listener).not.toHaveBeenCalled();
    expect(fs.existsSync(tasksFilePath)).toBe(false);
  });

  it('trims text, caps at MAX_TASK_TEXT_LENGTH, inserts newest active at top, and persists atomically', () => {
    let clock = 1000;
    const store = new TasksStore({
      filePath: tasksFilePath,
      now: () => (clock += 100),
    });
    const listener = vi.fn();
    const unsub = store.subscribe(listener);

    const first = store.add('  Ship Mode 4 tasks checklist  ');
    expect(first).not.toBeNull();
    expect(first?.text).toBe('Ship Mode 4 tasks checklist');
    expect(first?.completed).toBe(false);
    expect(first?.createdAt).toBe(1100);
    expect(first?.completedAt).toBeUndefined();

    const longText = `  ${'a'.repeat(MAX_TASK_TEXT_LENGTH + 45)}  `;
    const second = store.add(longText);
    expect(second).not.toBeNull();
    expect(second?.text).toHaveLength(MAX_TASK_TEXT_LENGTH);
    expect(second?.text).toBe('a'.repeat(MAX_TASK_TEXT_LENGTH));

    // Newest active task is at the top (index 0)
    const all = store.getAll();
    expect(all.map((t) => t.id)).toEqual([second!.id, first!.id]);
    expect(listener).toHaveBeenCalledTimes(2);

    // Defensive clone: mutating returned array/objects must not mutate internal state
    all[0].text = 'mutated';
    expect(store.getAll()[0].text).toBe('a'.repeat(MAX_TASK_TEXT_LENGTH));

    unsub();

    // Reload from disk in a fresh instance
    const reloaded = new TasksStore({ filePath: tasksFilePath });
    expect(reloaded.getAll()).toEqual(store.getAll());
  });

  it('updates task text with trimming and length cap while preserving order, status, and timestamps', () => {
    let clock = 2000;
    const store = new TasksStore({
      filePath: tasksFilePath,
      now: () => (clock += 100),
    });

    const first = store.add('Original task')!;
    const second = store.add('Second task')!;
    store.toggle(first.id);
    const completedAtBefore = store.getAll().find((t) => t.id === first.id)?.completedAt;

    const listener = vi.fn();
    store.subscribe(listener);

    // Trims and updates text in place while preserving completed state and order
    const updated = store.update(first.id, '  Edited task text  ');
    expect(updated.map((t) => t.id)).toEqual([second.id, first.id]);
    const edited = updated.find((t) => t.id === first.id)!;
    expect(edited.text).toBe('Edited task text');
    expect(edited.completed).toBe(true);
    expect(edited.createdAt).toBe(first.createdAt);
    expect(edited.completedAt).toBe(completedAtBefore);
    expect(listener).toHaveBeenCalledTimes(1);

    // Caps overly long edits at MAX_TASK_TEXT_LENGTH
    const longEdit = store.update(second.id, `  ${'x'.repeat(MAX_TASK_TEXT_LENGTH + 30)}  `);
    expect(longEdit.find((t) => t.id === second.id)?.text).toBe('x'.repeat(MAX_TASK_TEXT_LENGTH));
    expect(listener).toHaveBeenCalledTimes(2);

    // Empty, unchanged, or unknown ID edits are safe no-ops without extra notifications
    store.update(first.id, '   \t\n  ');
    store.update(first.id, 'Edited task text');
    store.update('nonexistent-id', 'Should not exist');
    expect(listener).toHaveBeenCalledTimes(2);
    expect(store.getAll().find((t) => t.id === first.id)?.text).toBe('Edited task text');

    // Persists edited text across disk reload
    const reloaded = new TasksStore({ filePath: tasksFilePath });
    expect(reloaded.getAll().find((t) => t.id === first.id)?.text).toBe('Edited task text');
  });

  it('toggles completed state with completedAt set/cleared, deletes, and clears completed tasks', () => {
    let clock = 5000;
    const store = new TasksStore({
      filePath: tasksFilePath,
      now: () => (clock += 50),
    });

    const t1 = store.add('First task')!;
    const t2 = store.add('Second task')!;
    const t3 = store.add('Third task')!;
    const listener = vi.fn();
    store.subscribe(listener);

    // Toggle t2 -> completed
    let list = store.toggle(t2.id);
    const toggledOn = list.find((t) => t.id === t2.id)!;
    expect(toggledOn.completed).toBe(true);
    expect(toggledOn.completedAt).toBe(5200);
    expect(listener).toHaveBeenCalledTimes(1);

    // Toggle t2 again -> active with completedAt cleared
    list = store.toggle(t2.id);
    const toggledOff = list.find((t) => t.id === t2.id)!;
    expect(toggledOff.completed).toBe(false);
    expect(toggledOff.completedAt).toBeUndefined();
    expect('completedAt' in toggledOff).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);

    // Unknown ID is a safe no-op
    store.toggle('nonexistent-id');
    store.delete('nonexistent-id');
    expect(listener).toHaveBeenCalledTimes(2);

    // Mark t1 and t3 completed, persist, and verify reload keeps completedAt
    store.toggle(t1.id);
    store.toggle(t3.id);
    const reloadedBeforeClear = new TasksStore({ filePath: tasksFilePath });
    expect(reloadedBeforeClear.getAll().find((t) => t.id === t1.id)?.completed).toBe(true);
    expect(
      typeof reloadedBeforeClear.getAll().find((t) => t.id === t1.id)?.completedAt
    ).toBe('number');

    // Clear completed removes t1 & t3, leaves active t2
    const afterClear = store.clearCompleted();
    expect(afterClear.map((t) => t.id)).toEqual([t2.id]);

    // Clearing again when none are completed is a no-op
    const callsBefore = listener.mock.calls.length;
    store.clearCompleted();
    expect(listener.mock.calls.length).toBe(callsBefore);

    // Delete remaining task
    const afterDelete = store.delete(t2.id);
    expect(afterDelete).toEqual([]);

    const reloadedFinal = new TasksStore({ filePath: tasksFilePath });
    expect(reloadedFinal.getAll()).toEqual([]);
  });

  it('caps total tasks cleanly and prefers evicting oldest completed tasks first', () => {
    let clock = 100;
    const store = new TasksStore({
      filePath: tasksFilePath,
      maxItems: 3,
      now: () => (clock += 10),
    });

    const a = store.add('Active oldest')!;
    const b = store.add('Completed middle')!;
    store.toggle(b.id);
    const c = store.add('Active newest')!;

    // Adding a 4th task should evict completed task `b` instead of active task `a`
    const d = store.add('Brand new')!;
    expect(store.getAll().map((t) => t.id)).toEqual([d.id, c.id, a.id]);

    // Adding a 5th task when all are active evicts the oldest active task (`a`)
    const e = store.add('Another new')!;
    expect(store.getAll().map((t) => t.id)).toEqual([e.id, d.id, c.id]);

    // Default cap constant sanity check
    expect(DEFAULT_TASKS_LIMIT).toBe(100);
  });

  it('recovers cleanly from corrupt JSON and sanitizes malformed task entries on disk', () => {
    fs.writeFileSync(tasksFilePath, '{broken-json', 'utf8');
    const fromCorrupt = new TasksStore({ filePath: tasksFilePath });
    expect(fromCorrupt.getAll()).toEqual([]);

    fs.writeFileSync(
      tasksFilePath,
      JSON.stringify([
        { id: 'ok-1', text: '  Valid task  ', completed: false, createdAt: 1000, completedAt: 9999 },
        { id: 'ok-1', text: 'Duplicate ID ignored', completed: false, createdAt: 1001 },
        { id: 'empty-text', text: '   ', completed: false, createdAt: 1002 },
        { id: '', text: 'Missing ID', completed: false, createdAt: 1003 },
        { id: 'done-1', text: 'Done task', completed: true, createdAt: 1004, completedAt: 2000 },
        null,
      ]),
      'utf8'
    );

    const sanitized = new TasksStore({ filePath: tasksFilePath });
    expect(sanitized.getAll()).toEqual([
      { id: 'ok-1', text: 'Valid task', completed: false, createdAt: 1000 },
      { id: 'done-1', text: 'Done task', completed: true, createdAt: 1004, completedAt: 2000 },
    ]);
  });
});
