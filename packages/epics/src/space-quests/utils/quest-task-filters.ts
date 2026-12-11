import type {
  QuestTaskRecord,
  QuestTaskStatus,
  QuestTaskType,
} from '@hypha-platform/core/client';

export type QuestTaskBoardFilters = {
  milestone: string;
  assignee: string;
  type: string;
  q: string;
};

export const EMPTY_QUEST_TASK_FILTERS: QuestTaskBoardFilters = {
  milestone: 'all',
  assignee: 'all',
  type: 'all',
  q: '',
};

export function parseQuestTaskBoardFilters(
  searchParams: URLSearchParams | null | undefined,
): QuestTaskBoardFilters {
  if (!searchParams) return { ...EMPTY_QUEST_TASK_FILTERS };
  const milestone = searchParams.get('milestone')?.trim() || 'all';
  const assignee = searchParams.get('assignee')?.trim() || 'all';
  const type = searchParams.get('type')?.trim() || 'all';
  const q = searchParams.get('q')?.trim() || '';
  return { milestone, assignee, type, q };
}

export function questTaskBoardQueryString(
  filters: QuestTaskBoardFilters,
): string {
  const params = new URLSearchParams();
  if (filters.milestone && filters.milestone !== 'all') {
    params.set('milestone', filters.milestone);
  }
  if (filters.assignee && filters.assignee !== 'all') {
    params.set('assignee', filters.assignee);
  }
  if (filters.type && filters.type !== 'all') {
    params.set('type', filters.type);
  }
  if (filters.q.trim()) {
    params.set('q', filters.q.trim());
  }
  const encoded = params.toString();
  return encoded ? `?${encoded}` : '';
}

export function filterQuestTasks(
  tasks: readonly QuestTaskRecord[],
  filters: QuestTaskBoardFilters,
): QuestTaskRecord[] {
  const query = filters.q.trim().toLowerCase();
  return tasks.filter((task) => {
    if (filters.milestone !== 'all') {
      const milestoneId = Number(filters.milestone);
      if (!Number.isFinite(milestoneId) || task.milestoneId !== milestoneId) {
        return false;
      }
    }
    if (filters.assignee !== 'all') {
      const personId = Number(filters.assignee);
      if (!Number.isFinite(personId) || !task.assigneeIds.includes(personId)) {
        return false;
      }
    }
    if (filters.type !== 'all' && task.type !== filters.type) {
      return false;
    }
    if (query && !task.title.toLowerCase().includes(query)) {
      return false;
    }
    return true;
  });
}

export function groupQuestTasksByStatus(
  tasks: readonly QuestTaskRecord[],
): Record<QuestTaskStatus, QuestTaskRecord[]> {
  const groups: Record<QuestTaskStatus, QuestTaskRecord[]> = {
    todo: [],
    in_progress: [],
    in_review: [],
    done: [],
  };
  for (const task of tasks) {
    groups[task.status].push(task);
  }
  return groups;
}

export function isQuestTaskTypeFilter(value: string): value is QuestTaskType {
  return (
    value === 'design' ||
    value === 'engineering' ||
    value === 'research' ||
    value === 'content' ||
    value === 'qa' ||
    value === 'ops'
  );
}
