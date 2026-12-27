import {
  SPACE_QUEST_DETAIL_SEGMENT,
  type QuestTaskRecord,
  type QuestTaskStatus,
  type QuestTaskType,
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

/** Append a path segment before any query string, merging extra params. */
export function joinQuestHref(
  href: string,
  extraPath: string,
  extraSearch = '',
): string {
  const queryIndex = href.indexOf('?');
  const path = (queryIndex >= 0 ? href.slice(0, queryIndex) : href).replace(
    /\/$/,
    '',
  );
  const existing = queryIndex >= 0 ? href.slice(queryIndex + 1) : '';
  const params = new URLSearchParams(existing);
  const extra = extraSearch.startsWith('?')
    ? extraSearch.slice(1)
    : extraSearch;
  new URLSearchParams(extra).forEach((value, key) => {
    params.set(key, value);
  });
  const query = params.toString();
  return `${path}${extraPath}${query ? `?${query}` : ''}`;
}

export function questTasksHref(
  questSlug: string,
  fallbackHref: string,
  hrefs?: { list: string; quest: string; tasks?: string } | null,
): string {
  if (hrefs?.tasks) {
    const [path, query = ''] = hrefs.tasks.split('?');
    return query ? `${path}?${query}` : path ?? hrefs.tasks;
  }
  const encoded = encodeURIComponent(questSlug);
  const detailSegment = `/quests/${SPACE_QUEST_DETAIL_SEGMENT}/${encoded}`;
  const questHref = hrefs?.quest ?? fallbackHref;
  const [questPath, questQuery = ''] = questHref.split('?');
  const onQuestDetail =
    (questPath ?? '').includes(detailSegment) ||
    (questPath ?? '').endsWith(
      `/quests/${SPACE_QUEST_DETAIL_SEGMENT}/${questSlug}`,
    );
  const detailPath = onQuestDetail
    ? questPath ?? fallbackHref
    : hrefs
    ? (hrefs.list.split('?')[0] ?? hrefs.list).replace(/\/$/, '') +
      `/${SPACE_QUEST_DETAIL_SEGMENT}/${encoded}`
    : fallbackHref.split('?')[0] ?? fallbackHref;
  const params = new URLSearchParams(
    onQuestDetail ? questQuery : hrefs?.list.split('?')[1] ?? questQuery,
  );
  const query = params.toString();
  return `${detailPath.replace(/\/$/, '')}/tasks${query ? `?${query}` : ''}`;
}

const TASK_BOARD_QUERY_KEYS = ['milestone', 'assignee', 'type', 'q'] as const;

export function applyQuestTaskBoardFilterPatch(
  current: QuestTaskBoardFilters,
  patch: Partial<QuestTaskBoardFilters>,
): QuestTaskBoardFilters {
  return { ...current, ...patch };
}

/**
 * Replace board filter query keys on an href using the latest live search
 * (e.g. `window.location.search`) so rapid sequential updates do not drop
 * earlier filters still waiting on `useSearchParams()`.
 */
export function replaceQuestTaskBoardFiltersInHref(
  tasksHref: string,
  next: QuestTaskBoardFilters,
  liveSearch?: string,
): string {
  const queryIndex = tasksHref.indexOf('?');
  const path = (
    queryIndex >= 0 ? tasksHref.slice(0, queryIndex) : tasksHref
  ).replace(/\/$/, '');
  const hrefSearch = queryIndex >= 0 ? tasksHref.slice(queryIndex + 1) : '';
  const live = liveSearch?.startsWith('?')
    ? liveSearch.slice(1)
    : liveSearch ?? '';
  const params = new URLSearchParams(live || hrefSearch);
  for (const key of TASK_BOARD_QUERY_KEYS) {
    params.delete(key);
  }
  const extra = questTaskBoardQueryString(next);
  new URLSearchParams(extra.startsWith('?') ? extra.slice(1) : extra).forEach(
    (value, key) => {
      params.set(key, value);
    },
  );
  const query = params.toString();
  return `${path}${query ? `?${query}` : ''}`;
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

export function groupQuestTasksByStatus<
  T extends Pick<QuestTaskRecord, 'status'>,
>(tasks: readonly T[]): Record<QuestTaskStatus, T[]> {
  const groups: Record<QuestTaskStatus, T[]> = {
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
