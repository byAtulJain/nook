import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import type { TodoTask } from '../shared/types';
import { writeFileAtomicSync } from './settingsStore';

export const MAX_TASK_TEXT_LENGTH = 200;
export const DEFAULT_TASKS_LIMIT = 100;

export interface TasksStoreOptions {
  filePath: string;
  maxItems?: number;
  maxTextLength?: number;
  now?: () => number;
}

type TasksListener = (tasks: TodoTask[]) => void;

export class TasksStore {
  private readonly filePath: string;
  private readonly maxItems: number;
  private readonly maxTextLength: number;
  private readonly now: () => number;
  private readonly listeners = new Set<TasksListener>();
  private tasks: TodoTask[] = [];

  constructor(options: TasksStoreOptions) {
    this.filePath = options.filePath;
    this.maxItems = Math.max(1, options.maxItems ?? DEFAULT_TASKS_LIMIT);
    this.maxTextLength = Math.max(1, options.maxTextLength ?? MAX_TASK_TEXT_LENGTH);
    this.now = options.now ?? (() => Date.now());
    this.tasks = this.loadFromDisk();
  }

  getAll(): TodoTask[] {
    return this.tasks.map((task) => this.cloneTask(task));
  }

  add(text: string): TodoTask | null {
    if (typeof text !== 'string') {
      return null;
    }
    const cleaned = text.trim().slice(0, this.maxTextLength).trim();
    if (cleaned.length === 0) {
      return null;
    }

    const task: TodoTask = {
      id: crypto.randomUUID(),
      text: cleaned,
      completed: false,
      createdAt: this.now(),
    };

    // Newest active task at the top
    this.tasks.unshift(task);
    this.trimToLimit();
    this.persist();
    this.notify();
    return this.cloneTask(task);
  }

  update(id: string, text: string): TodoTask[] {
    if (typeof text !== 'string') {
      return this.getAll();
    }
    const target = this.tasks.find((t) => t.id === id);
    if (!target) {
      return this.getAll();
    }

    const cleaned = text.trim().slice(0, this.maxTextLength).trim();
    if (cleaned.length === 0 || cleaned === target.text) {
      return this.getAll();
    }

    target.text = cleaned;
    this.persist();
    this.notify();
    return this.getAll();
  }

  toggle(id: string): TodoTask[] {
    const target = this.tasks.find((t) => t.id === id);
    if (!target) {
      return this.getAll();
    }

    target.completed = !target.completed;
    if (target.completed) {
      target.completedAt = this.now();
    } else {
      delete target.completedAt;
    }

    this.persist();
    this.notify();
    return this.getAll();
  }

  delete(id: string): TodoTask[] {
    const idx = this.tasks.findIndex((t) => t.id === id);
    if (idx < 0) {
      return this.getAll();
    }

    this.tasks.splice(idx, 1);
    this.persist();
    this.notify();
    return this.getAll();
  }

  clearCompleted(): TodoTask[] {
    const remaining = this.tasks.filter((t) => !t.completed);
    if (remaining.length !== this.tasks.length) {
      this.tasks = remaining;
      this.persist();
      this.notify();
    }
    return this.getAll();
  }

  subscribe(listener: TasksListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private trimToLimit(): void {
    while (this.tasks.length > this.maxItems) {
      // Prefer evicting oldest completed tasks before active ones
      let removeIdx = -1;
      for (let i = this.tasks.length - 1; i >= 0; i--) {
        if (this.tasks[i].completed) {
          removeIdx = i;
          break;
        }
      }
      if (removeIdx < 0) {
        removeIdx = this.tasks.length - 1;
      }
      this.tasks.splice(removeIdx, 1);
    }
  }

  private loadFromDisk(): TodoTask[] {
    try {
      if (!fs.existsSync(this.filePath)) {
        return [];
      }
      const rawText = fs.readFileSync(this.filePath, 'utf8');
      const parsed: unknown = JSON.parse(rawText);
      if (!Array.isArray(parsed)) {
        return [];
      }

      const seen = new Set<string>();
      const loaded: TodoTask[] = [];
      for (const item of parsed) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Partial<TodoTask>;
        const id = typeof rec.id === 'string' ? rec.id.trim() : '';
        const text =
          typeof rec.text === 'string' ? rec.text.trim().slice(0, this.maxTextLength).trim() : '';
        if (!id || !text || seen.has(id)) continue;
        seen.add(id);

        const completed = Boolean(rec.completed);
        const createdAt =
          typeof rec.createdAt === 'number' && Number.isFinite(rec.createdAt)
            ? rec.createdAt
            : this.now();
        const task: TodoTask = {
          id,
          text,
          completed,
          createdAt,
        };
        if (
          completed &&
          typeof rec.completedAt === 'number' &&
          Number.isFinite(rec.completedAt)
        ) {
          task.completedAt = rec.completedAt;
        }

        loaded.push(task);
        if (loaded.length >= this.maxItems) {
          break;
        }
      }

      return loaded;
    } catch {
      return [];
    }
  }

  private persist(): void {
    try {
      writeFileAtomicSync(this.filePath, JSON.stringify(this.tasks, null, 2));
    } catch (err) {
      console.error('[TasksStore] Failed to persist tasks:', err);
    }
  }

  private cloneTask(task: TodoTask): TodoTask {
    return { ...task };
  }

  private notify(): void {
    const snapshot = this.getAll();
    for (const listener of this.listeners) {
      try {
        listener(snapshot);
      } catch (err) {
        console.error('[TasksStore] Listener error:', err);
      }
    }
  }
}
