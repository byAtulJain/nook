import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, CheckSquare, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { TodoTask } from '@shared/types';

type TaskFilter = 'all' | 'active' | 'completed';

interface TasksViewProps {
  tasks: TodoTask[];
  mode4Hotkey?: string;
  onAddTask: (text: string) => Promise<void> | void;
  onEditTask: (id: string, text: string) => Promise<void> | void;
  onToggleTask: (id: string) => void;
  onDeleteTask: (id: string) => void;
  onClearCompleted: () => void;
}

const FILTER_TABS: Array<{ id: TaskFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'completed', label: 'Completed' },
];

const MAX_TASK_LENGTH = 200;

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export const TasksView: React.FC<TasksViewProps> = ({
  tasks,
  mode4Hotkey = 'Ctrl+Alt+4',
  onAddTask,
  onEditTask,
  onToggleTask,
  onDeleteTask,
  onClearCompleted,
}) => {
  const [draft, setDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [activeFilter, setActiveFilter] = useState<TaskFilter>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const editInputRef = useRef<HTMLInputElement | null>(null);
  const suppressEditBlurRef = useRef(false);

  useEffect(() => {
    if (!editingId) return;
    const raf = window.requestAnimationFrame(() => {
      editInputRef.current?.focus();
      editInputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [editingId]);

  useEffect(() => {
    if (!editingId) return;
    if (!tasks.some((task) => task.id === editingId)) {
      setEditingId(null);
      setEditDraft('');
    }
  }, [editingId, tasks]);

  const startEditing = (task: TodoTask) => {
    setEditingId(task.id);
    setEditDraft(task.text);
  };

  const cancelEdit = () => {
    suppressEditBlurRef.current = true;
    editInputRef.current?.blur();
    suppressEditBlurRef.current = false;
    setEditingId(null);
    setEditDraft('');
  };

  const commitEdit = async () => {
    if (!editingId || savingEdit) return;
    const currentId = editingId;
    const original = tasks.find((task) => task.id === currentId);
    const cleaned = editDraft.trim();

    suppressEditBlurRef.current = true;
    editInputRef.current?.blur();
    suppressEditBlurRef.current = false;

    setEditingId(null);
    setEditDraft('');

    if (!cleaned || (original && cleaned === original.text)) {
      return;
    }

    setSavingEdit(true);
    try {
      await onEditTask(currentId, cleaned);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleEditKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void commitEdit();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      cancelEdit();
    }
  };

  const handleEditBlur = () => {
    if (suppressEditBlurRef.current) return;
    void commitEdit();
  };

  const { activeTasks, completedTasks, orderedTasks } = useMemo(() => {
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
      activeTasks: active,
      completedTasks: completed,
      orderedTasks: [...active, ...completed],
    };
  }, [tasks]);

  const counts: Record<TaskFilter, number> = {
    all: tasks.length,
    active: activeTasks.length,
    completed: completedTasks.length,
  };

  const visibleTasks = useMemo(() => {
    if (activeFilter === 'active') return activeTasks;
    if (activeFilter === 'completed') return completedTasks;
    return orderedTasks;
  }, [activeFilter, activeTasks, completedTasks, orderedTasks]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned || submitting) return;

    setSubmitting(true);
    try {
      await onAddTask(cleaned);
      setDraft('');
      if (activeFilter === 'completed') {
        setActiveFilter('all');
      }
    } finally {
      setSubmitting(false);
      inputRef.current?.focus();
    }
  };

  const canSubmit = draft.trim().length > 0 && !submitting;

  return (
    <div className="nook-stack">
      <header className="nook-page-header">
        <h1 className="nook-page-title">Tasks</h1>
        <p className="nook-page-subtitle">
          Quick local checklist synced in real time with Mode 4 in your top-edge notch.
        </p>
      </header>

      {/* Quick-Add & Filter Toolbar */}
      <div className="nook-tasks-toolbar">
        <form className="nook-tasks-add-form" onSubmit={(e) => void handleSubmit(e)}>
          <input
            ref={inputRef}
            type="text"
            className="nook-tasks-input"
            maxLength={MAX_TASK_LENGTH}
            placeholder="Add a task and press Enter…"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            aria-label="New task"
            autoComplete="off"
          />
          <button
            type="submit"
            className="nook-btn nook-btn-primary"
            disabled={!canSubmit}
          >
            <Plus size={14} />
            <span>Add Task</span>
          </button>
        </form>

        <div className="nook-filter-bar">
          <div className="nook-filter-tabs" role="tablist" aria-label="Filter tasks">
            {FILTER_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeFilter === tab.id}
                className={`nook-filter-tab${activeFilter === tab.id ? ' is-active' : ''}`}
                onClick={() => setActiveFilter(tab.id)}
              >
                <span>{tab.label}</span>
                <span className="nook-filter-count">{counts[tab.id]}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            className="nook-btn nook-btn-sm"
            disabled={completedTasks.length === 0}
            onClick={onClearCompleted}
          >
            Clear Completed
          </button>
        </div>
      </div>

      {/* Task List Card */}
      <section className="nook-card" aria-label="Tasks list">
        {visibleTasks.length === 0 ? (
          <div className="nook-empty-state">
            <div className="nook-empty-icon">
              <CheckSquare size={18} />
            </div>
            <div className="nook-empty-title">
              {tasks.length === 0
                ? 'Your task list is clear'
                : activeFilter === 'active'
                  ? 'No active tasks left'
                  : 'No completed tasks yet'}
            </div>
            <div className="nook-empty-desc">
              {tasks.length === 0
                ? `Add a task above or press ${mode4Hotkey} anywhere on Windows to capture to-dos directly from the notch.`
                : activeFilter === 'active'
                  ? 'Everything on your list is checked off. Add a new task above or clear completed items.'
                  : 'Check off any active task to track completed work here.'}
            </div>
          </div>
        ) : (
          visibleTasks.map((task) => {
            const createdLabel = formatRelativeTime(task.createdAt);
            const completedLabel =
              task.completed && task.completedAt
                ? `Completed ${formatRelativeTime(task.completedAt)}`
                : null;

            const isEditing = editingId === task.id;

            if (isEditing) {
              const canSaveEdit = editDraft.trim().length > 0 && !savingEdit;
              return (
                <article
                  key={task.id}
                  className={`nook-task-row is-editing${task.completed ? ' is-completed' : ''}`}
                >
                  <input
                    ref={editInputRef}
                    type="text"
                    className="nook-task-edit-input"
                    maxLength={MAX_TASK_LENGTH}
                    value={editDraft}
                    onChange={(e) => setEditDraft(e.target.value)}
                    onKeyDown={handleEditKeyDown}
                    onBlur={handleEditBlur}
                    aria-label="Edit task"
                    autoComplete="off"
                  />

                  <div className="nook-task-actions">
                    <button
                      type="button"
                      className="nook-icon-btn is-save"
                      disabled={!canSaveEdit}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => void commitEdit()}
                      title="Save task (Enter)"
                      aria-label="Save task"
                    >
                      <Check size={14} strokeWidth={2.5} />
                    </button>

                    <button
                      type="button"
                      className="nook-icon-btn"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={cancelEdit}
                      title="Cancel edit (Esc)"
                      aria-label="Cancel edit"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </article>
              );
            }

            return (
              <article
                key={task.id}
                className={`nook-task-row${task.completed ? ' is-completed' : ''}`}
              >
                <button
                  type="button"
                  className="nook-task-toggle"
                  onClick={() => onToggleTask(task.id)}
                  aria-pressed={task.completed}
                  aria-label={
                    task.completed
                      ? `Mark "${task.text}" incomplete`
                      : `Mark "${task.text}" complete`
                  }
                >
                  <span
                    className={`nook-task-check${task.completed ? ' is-checked' : ''}`}
                    aria-hidden="true"
                  >
                    {task.completed && <Check size={12} strokeWidth={2.8} />}
                  </span>
                  <span className="nook-task-content">
                    <span className="nook-task-text">{task.text}</span>
                    <span className="nook-task-meta">
                      {completedLabel ? `${completedLabel} · Added ${createdLabel}` : `Added ${createdLabel}`}
                    </span>
                  </span>
                </button>

                <div className="nook-task-actions">
                  <button
                    type="button"
                    className="nook-icon-btn"
                    onClick={() => startEditing(task)}
                    title="Edit task"
                    aria-label={`Edit "${task.text}"`}
                  >
                    <Pencil size={14} />
                  </button>

                  <button
                    type="button"
                    className="nook-icon-btn is-danger"
                    onClick={() => onDeleteTask(task.id)}
                    title="Delete task"
                    aria-label={`Delete "${task.text}"`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </article>
            );
          })
        )}
      </section>
    </div>
  );
};

export default TasksView;
