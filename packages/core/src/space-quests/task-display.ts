import type { QuestTaskStatus, QuestTaskType } from './constants';

export const QUEST_TASK_STATUS_LABELS: Record<QuestTaskStatus, string> = {
  todo: 'To do',
  in_progress: 'In progress',
  in_review: 'In review',
  done: 'Done',
};

export const QUEST_TASK_STATUS_COLUMN_LABELS: Record<QuestTaskStatus, string> =
  {
    todo: 'TO DO',
    in_progress: 'IN PROGRESS',
    in_review: 'IN REVIEW',
    done: 'DONE',
  };

/** Fixed v1 column colours. */
export const QUEST_TASK_STATUS_COLORS: Record<QuestTaskStatus, string> = {
  todo: '#6b6b6b',
  in_progress: '#8a5a00',
  in_review: '#2f5fb3',
  done: '#1f7a4c',
};

export const QUEST_TASK_TYPE_LABELS: Record<QuestTaskType, string> = {
  design: 'Design',
  engineering: 'Engineering',
  research: 'Research',
  content: 'Content',
  qa: 'QA',
  ops: 'Ops',
};

export function questTaskStatusLabel(status: QuestTaskStatus): string {
  return QUEST_TASK_STATUS_LABELS[status];
}

export function questTaskTypeLabel(type: QuestTaskType): string {
  return QUEST_TASK_TYPE_LABELS[type];
}

export function questTaskCounts(
  tasks: ReadonlyArray<{ status: QuestTaskStatus }>,
): {
  total: number;
  done: number;
} {
  const total = tasks.length;
  const done = tasks.filter((task) => task.status === 'done').length;
  return { total, done };
}

export function questTaskProgressPercent(done: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((done / total) * 100);
}

export function distinctQuestTaskAssignees<T extends { personId: number }>(
  tasks: ReadonlyArray<{ assignees: readonly T[] }>,
): T[] {
  const seen = new Map<number, T>();
  for (const task of tasks) {
    for (const assignee of task.assignees) {
      if (!seen.has(assignee.personId)) {
        seen.set(assignee.personId, assignee);
      }
    }
  }
  return [...seen.values()];
}
