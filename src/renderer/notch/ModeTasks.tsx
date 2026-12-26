import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { NotchPosition, TodoTask } from '@shared/types';
import modeTasksIcon from '../../../assets/icons/mode-tasks.png';
import { formatRelativeTime } from './utils';

export interface ModeTasksProps {
  position?: NotchPosition;
  tasks: TodoTask[];
  nowMs: number;
  onAddTask: (text: string) => Promise<void> | void;
  onEditTask: (id: string, text: string) => Promise<void> | void;
  onToggleTask: (id: string) => Promise<void> | void;
  onDeleteTask: (id: string) => Promise<void> | void;
  onClearCompleted: () => Promise<void> | void;
  onOpenTasksDashboard: () => void;
}

const MAX_TASK_LENGTH = 200;

export const ModeTasks: React.FC<ModeTasksProps> = ({
  position = 'top',
  tasks,
  nowMs,
  onAddTask,
  onEditTask,
  onToggleTask,
  onDeleteTask,
  onClearCompleted,
  onOpenTasksDashboard,
}) => {
  const api = typeof window !== 'undefined' ? window.nook : undefined;
  const [draft, setDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const isSide = position === 'left' || position === 'right';

  const inputRef = useRef<HTMLInputElement | null>(null);
  const editInputRef = useRef<HTMLInputElement | null>(null);
  const lastFocusRequestMsRef = useRef<number>(0);
  const suppressBlurReleaseRef = useRef<boolean>(false);
  const suppressEditBlurRef = useRef<boolean>(false);

  const { openCount, completedCount, orderedTasks } = useMemo(() => {
    const active: TodoTask[] = [];
    const completed: TodoTask[] = [];
    for (const task of tasks) {
      if (task.completed) {
        completed.push(task);
      } else {
        active.push(task);
      }
    }
    return {
      openCount: active.length,
      completedCount: completed.length,
      orderedTasks: [...active, ...completed],
    };
  }, [tasks]);

  // Proven Windows 11 focus handoff: when Notch is focusable=false, pointerdown/mousedown
  // fires before focus can be granted, so request native input focus and focus the <input>.
  const requestFocusFor = (
    targetRef: React.RefObject<HTMLInputElement | null>,
    selectAll = false
  ) => {
    const now = Date.now();
    if (now - lastFocusRequestMsRef.current < 40) {
      targetRef.current?.focus();
      if (selectAll) targetRef.current?.select();
      return;
    }
    lastFocusRequestMsRef.current = now;

    const focusTarget = () => {
      targetRef.current?.focus();
      if (selectAll) {
        targetRef.current?.select();
      }
    };

    if (api && typeof api.setNotchInputFocus === 'function') {
      void api
        .setNotchInputFocus(true)
        .then(focusTarget)
        .catch(focusTarget);
      return;
    }

    focusTarget();
  };

  const requestInputFocus = () => requestFocusFor(inputRef, false);
  const requestEditInputFocus = () => requestFocusFor(editInputRef, false);

  const releaseInputFocus = (restoreExternal: boolean) => {
    if (api && typeof api.setNotchInputFocus === 'function') {
      void api.setNotchInputFocus(false, { restoreExternal }).catch(() => {});
    }
  };

  useEffect(() => {
    if (!editingId) return;
    const raf = window.requestAnimationFrame(() => {
      requestFocusFor(editInputRef, true);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [editingId]);

  useEffect(() => {
    if (!editingId) return;
    if (!tasks.some((task) => task.id === editingId)) {
      setEditingId(null);
      setEditDraft('');
      releaseInputFocus(false);
    }
  }, [editingId, tasks]);

  const startEditing = (task: TodoTask) => {
    setEditingId(task.id);
    setEditDraft(task.text);
  };

  const cancelEdit = (restoreExternal = false) => {
    suppressEditBlurRef.current = true;
    editInputRef.current?.blur();
    suppressEditBlurRef.current = false;
    setEditingId(null);
    setEditDraft('');
    releaseInputFocus(restoreExternal);
  };

  const commitEdit = async (restoreExternal = false) => {
    if (!editingId || savingEdit) {
      return;
    }
    const currentId = editingId;
    const original = tasks.find((task) => task.id === currentId);
    const trimmed = editDraft.trim();

    suppressEditBlurRef.current = true;
    editInputRef.current?.blur();
    suppressEditBlurRef.current = false;

    setEditingId(null);
    setEditDraft('');

    if (!trimmed || (original && trimmed === original.text)) {
      releaseInputFocus(restoreExternal);
      return;
    }

    setSavingEdit(true);
    try {
      await onEditTask(currentId, trimmed);
    } finally {
      setSavingEdit(false);
      releaseInputFocus(restoreExternal);
    }
  };

  const handleEditKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      void commitEdit(false);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cancelEdit(true);
    }
  };

  const handleEditBlur = () => {
    if (suppressEditBlurRef.current) {
      return;
    }
    void commitEdit(false);
  };

  const commitDraft = async () => {
    const trimmed = draft.trim();
    if (!trimmed || submitting) {
      return;
    }
    setSubmitting(true);
    try {
      await onAddTask(trimmed);
      setDraft('');
    } finally {
      setSubmitting(false);
      inputRef.current?.focus();
    }
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void commitDraft();
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      void commitDraft();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      suppressBlurReleaseRef.current = true;
      inputRef.current?.blur();
      suppressBlurReleaseRef.current = false;
      releaseInputFocus(true);
    }
  };

  const handleInputBlur = () => {
    if (suppressBlurReleaseRef.current) {
      return;
    }
    releaseInputFocus(false);
  };

  const canSubmit = draft.trim().length > 0 && !submitting;

  return (
    <section className={`mode-tasks${isSide ? ' is-side' : ''}`} aria-label="Tasks Checklist">
      <div className="section-bar">
        <span className="section-label">
          Tasks
          {!isSide && <span className="section-count">{openCount} open</span>}
        </span>

        <span className="section-meta-right">
          {!isSide && completedCount > 0 && (
            <button
              type="button"
              className="section-link-btn task-clear-btn"
              onClick={() => void onClearCompleted()}
              title={`Clear ${completedCount} completed ${completedCount === 1 ? 'task' : 'tasks'}`}
            >
              Clear done
            </button>
          )}
          <button
            type="button"
            className="section-link-btn"
            onClick={onOpenTasksDashboard}
            title="Open Tasks in Nook Dashboard"
          >
            Dashboard
            <ArrowUpRight size={11} strokeWidth={2} />
          </button>
        </span>
      </div>

      <form className="task-add-row" onSubmit={handleSubmit}>
        <div
          className="task-input-wrap"
          onPointerDown={requestInputFocus}
          onMouseDown={requestInputFocus}
        >
          <input
            ref={inputRef}
            type="text"
            className="task-add-input"
            maxLength={MAX_TASK_LENGTH}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onPointerDown={requestInputFocus}
            onMouseDown={requestInputFocus}
            onKeyDown={handleInputKeyDown}
            onBlur={handleInputBlur}
            placeholder={isSide ? 'Add a task…' : 'Add a task and press Enter…'}
            aria-label="Add a task"
            autoComplete="off"
            spellCheck={false}
          />
        </div>

        <button
          type="submit"
          className="task-add-btn"
          disabled={!canSubmit}
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          title="Add task (Enter)"
        >
          <Plus size={13} strokeWidth={2.4} />
          <span>Add</span>
        </button>
      </form>

      {orderedTasks.length === 0 ? (
        <div className="task-empty-state">
          <img
            src={modeTasksIcon}
            alt=""
            className="clip-empty-icon"
            draggable={false}
          />
          <div className="clip-empty-title">No tasks yet</div>
          <div className="clip-empty-sub">
            Add a quick reminder above to stay on track.
          </div>
        </div>
      ) : (
        <div className="task-list" role="list" aria-label="Task items">
          {orderedTasks.map((task) => {
            const relTime = formatRelativeTime(task.createdAt, nowMs);
            const isEditing = editingId === task.id;

            if (isEditing) {
              const canSaveEdit = editDraft.trim().length > 0 && !savingEdit;
              return (
                <div
                  key={task.id}
                  role="listitem"
                  className={`task-row is-editing${task.completed ? ' is-completed' : ''}`}
                >
                  <input
                    ref={editInputRef}
                    type="text"
                    className="task-edit-input"
                    maxLength={MAX_TASK_LENGTH}
                    value={editDraft}
                    onChange={(e) => setEditDraft(e.target.value)}
                    onPointerDown={requestEditInputFocus}
                    onMouseDown={requestEditInputFocus}
                    onKeyDown={handleEditKeyDown}
                    onBlur={handleEditBlur}
                    aria-label="Edit task"
                    autoComplete="off"
                    spellCheck={false}
                  />

                  <div className="task-row-actions is-visible">
                    <button
                      type="button"
                      className="task-action-btn is-save"
                      disabled={!canSaveEdit}
                      onPointerDown={(e) => e.preventDefault()}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => void commitEdit(false)}
                      title="Save task (Enter)"
                      aria-label="Save task"
                    >
                      <Check size={12.5} strokeWidth={2.4} />
                    </button>

                    <button
                      type="button"
                      className="task-action-btn"
                      onPointerDown={(e) => e.preventDefault()}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => cancelEdit(false)}
                      title="Cancel edit (Esc)"
                      aria-label="Cancel edit"
                    >
                      <X size={12.5} strokeWidth={2.2} />
                    </button>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={task.id}
                role="listitem"
                className={`task-row${task.completed ? ' is-completed' : ''}`}
              >
                <button
                  type="button"
                  className="task-toggle-btn"
                  onClick={() => void onToggleTask(task.id)}
                  aria-pressed={task.completed}
                  aria-label={
                    task.completed
                      ? `Mark "${task.text}" incomplete`
                      : `Mark "${task.text}" complete`
                  }
                  title={task.text}
                >
                  <span
                    className={`task-checkbox${task.completed ? ' is-checked' : ''}`}
                    aria-hidden="true"
                  >
                    {task.completed && <Check size={11} strokeWidth={3} />}
                  </span>
                  <span className="task-text">{task.text}</span>
                </button>

                <span className="task-time" aria-hidden="true">
                  {relTime}
                </span>

                <div className="task-row-actions">
                  <button
                    type="button"
                    className="task-action-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      startEditing(task);
                    }}
                    title="Edit task"
                    aria-label={`Edit "${task.text}"`}
                  >
                    <Pencil size={11.5} strokeWidth={2} />
                  </button>

                  <button
                    type="button"
                    className="task-delete-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      void onDeleteTask(task.id);
                    }}
                    title="Delete task"
                    aria-label={`Delete "${task.text}"`}
                  >
                    <Trash2 size={12} strokeWidth={2} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {isSide && (
        <div className="task-side-footer">
          <span className="task-side-counts">
            <span>{openCount} open</span>
            {completedCount > 0 && (
              <span className="task-side-done">{completedCount} done</span>
            )}
          </span>
          {completedCount > 0 && (
            <button
              type="button"
              className="section-link-btn task-clear-btn"
              onClick={() => void onClearCompleted()}
              title={`Clear ${completedCount} completed ${completedCount === 1 ? 'task' : 'tasks'}`}
            >
              Clear done
            </button>
          )}
        </div>
      )}
    </section>
  );
};

export default ModeTasks;
