import {
  isQuestTaskStatus,
  isQuestTaskType,
  milestoneStatusToBoardColumn,
  type SpaceTaskBoardLane,
  type SpaceTaskBoardMilestone,
  type SpaceTaskBoardTask,
} from '@hypha-platform/core/client';

/**
 * The choice that filters nothing. A quest slug only holds letters, digits and
 * dashes, so a quest named "All" cannot be mistaken for it.
 */
export const TASK_BOARD_FILTER_ALL = '*';

/** What kinds of cards the Task Board shows. */
export const SPACE_TASK_BOARD_KINDS = ['both', 'tasks', 'milestones'] as const;
export type SpaceTaskBoardKind = (typeof SPACE_TASK_BOARD_KINDS)[number];

export function isSpaceTaskBoardKind(
  value: string | null | undefined,
): value is SpaceTaskBoardKind {
  return value === 'both' || value === 'tasks' || value === 'milestones';
}

/** Filters of the space-wide Task Board, in the order they are shown. */
export type SpaceTaskBoardFilters = {
  /** Quest slug. */
  quest: string;
  /** Person id (task assignee or milestone owner). */
  assignee: string;
  status: string;
  type: string;
  kind: SpaceTaskBoardKind;
  q: string;
};

const FILTER_KEYS = [
  'quest',
  'assignee',
  'status',
  'type',
  'kind',
  'q',
] as const;

export const EMPTY_SPACE_TASK_BOARD_FILTERS: SpaceTaskBoardFilters = {
  quest: TASK_BOARD_FILTER_ALL,
  assignee: TASK_BOARD_FILTER_ALL,
  status: TASK_BOARD_FILTER_ALL,
  type: TASK_BOARD_FILTER_ALL,
  kind: 'both',
  q: '',
};

export function parseSpaceTaskBoardFilters(
  search: string,
): SpaceTaskBoardFilters {
  const params = new URLSearchParams(search);
  const status = params.get('status');
  const type = params.get('type');
  const kind = params.get('kind');
  return {
    quest: params.get('quest')?.trim() || TASK_BOARD_FILTER_ALL,
    assignee: params.get('assignee')?.trim() || TASK_BOARD_FILTER_ALL,
    status: isQuestTaskStatus(status) ? status : TASK_BOARD_FILTER_ALL,
    type: isQuestTaskType(type) ? type : TASK_BOARD_FILTER_ALL,
    kind: isSpaceTaskBoardKind(kind) ? kind : 'both',
    q: params.get('q')?.trim() ?? '',
  };
}

/** The query string with the filters replaced; other params are kept. */
export function spaceTaskBoardFilterSearch(
  search: string,
  filters: SpaceTaskBoardFilters,
): string {
  const params = new URLSearchParams(search);
  for (const key of FILTER_KEYS) {
    const value = String(filters[key]).trim();
    if (value && value !== String(EMPTY_SPACE_TASK_BOARD_FILTERS[key])) {
      params.set(key, value);
    } else {
      params.delete(key);
    }
  }
  const query = params.toString();
  return query ? `?${query}` : '';
}

/** Everyone assigned to a task or owning a milestone on the board, by name. */
export function taskBoardAssignees(
  lanes: readonly SpaceTaskBoardLane[],
): SpaceTaskBoardTask['assignees'] {
  const byId = new Map<number, SpaceTaskBoardTask['assignees'][number]>();
  for (const lane of lanes) {
    for (const task of lane.tasks) {
      for (const assignee of task.assignees) {
        byId.set(assignee.personId, assignee);
      }
    }
    for (const milestone of lane.milestones) {
      if (milestone.ownerPersonId == null) continue;
      if (byId.has(milestone.ownerPersonId)) continue;
      byId.set(milestone.ownerPersonId, {
        personId: milestone.ownerPersonId,
        name: milestone.ownerName?.trim() || 'Member',
        avatarUrl: null,
      });
    }
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * A quest or person that is no longer on the board (a link saved before the
 * quest was completed) counts as "All", so the board never looks empty
 * because of a choice the menu does not offer.
 */
export function availableTaskBoardFilters(
  lanes: readonly SpaceTaskBoardLane[],
  filters: SpaceTaskBoardFilters,
): SpaceTaskBoardFilters {
  return {
    ...filters,
    quest: lanes.some((lane) => lane.slug === filters.quest)
      ? filters.quest
      : TASK_BOARD_FILTER_ALL,
    assignee: taskBoardAssignees(lanes).some(
      (person) => String(person.personId) === filters.assignee,
    )
      ? filters.assignee
      : TASK_BOARD_FILTER_ALL,
  };
}

function taskMatchesFilters(
  task: SpaceTaskBoardTask,
  {
    assignee,
    status,
    type,
    q,
  }: Pick<SpaceTaskBoardFilters, 'assignee' | 'status' | 'type' | 'q'>,
): boolean {
  const query = q.trim().toLowerCase();
  return (
    (assignee === TASK_BOARD_FILTER_ALL ||
      task.assignees.some((person) => String(person.personId) === assignee)) &&
    (status === TASK_BOARD_FILTER_ALL || task.status === status) &&
    (type === TASK_BOARD_FILTER_ALL || task.type === type) &&
    (!query || task.title.toLowerCase().includes(query))
  );
}

function milestoneMatchesFilters(
  milestone: SpaceTaskBoardMilestone,
  {
    assignee,
    status,
    type,
    q,
  }: Pick<SpaceTaskBoardFilters, 'assignee' | 'status' | 'type' | 'q'>,
): boolean {
  // Milestones have no type; a type filter only applies to tasks.
  if (type !== TASK_BOARD_FILTER_ALL) return false;
  const query = q.trim().toLowerCase();
  const column = milestoneStatusToBoardColumn(milestone.status);
  return (
    (assignee === TASK_BOARD_FILTER_ALL ||
      String(milestone.ownerPersonId ?? '') === assignee) &&
    (status === TASK_BOARD_FILTER_ALL || column === status) &&
    (!query || milestone.name.toLowerCase().includes(query))
  );
}

/**
 * The lanes with their matching tasks and milestones. A quest filter still
 * keeps an empty lane when kind is both. Assignee, status, type, search, and
 * kind ≠ both drop lanes that have no matching card.
 */
export function filterTaskBoardLanes(
  lanes: readonly SpaceTaskBoardLane[],
  filters: SpaceTaskBoardFilters,
): SpaceTaskBoardLane[] {
  const { quest, kind } = filters;
  const showTasks = kind === 'both' || kind === 'tasks';
  const showMilestones = kind === 'both' || kind === 'milestones';
  const filtersCards =
    filters.assignee !== TASK_BOARD_FILTER_ALL ||
    filters.status !== TASK_BOARD_FILTER_ALL ||
    filters.type !== TASK_BOARD_FILTER_ALL ||
    filters.q.trim() !== '';

  return lanes
    .filter((lane) => quest === TASK_BOARD_FILTER_ALL || lane.slug === quest)
    .map((lane) => ({
      ...lane,
      tasks: showTasks
        ? lane.tasks.filter((task) => taskMatchesFilters(task, filters))
        : [],
      milestones: showMilestones
        ? lane.milestones.filter((milestone) =>
            milestoneMatchesFilters(milestone, filters),
          )
        : [],
    }))
    .filter((lane) => {
      const hasCards = lane.tasks.length > 0 || lane.milestones.length > 0;
      // Tasks-only / milestones-only hide lanes with nothing of that kind.
      if (kind !== 'both') return hasCards;
      return !filtersCards || hasCards;
    });
}

/** How many cards (tasks + milestones) and how many of those are done. */
export function taskBoardCardCounts(lanes: readonly SpaceTaskBoardLane[]): {
  total: number;
  done: number;
} {
  let total = 0;
  let done = 0;
  for (const lane of lanes) {
    total += lane.tasks.length + lane.milestones.length;
    done +=
      lane.tasks.filter((task) => task.status === 'done').length +
      lane.milestones.filter((milestone) => milestone.status === 'done').length;
  }
  return { total, done };
}
