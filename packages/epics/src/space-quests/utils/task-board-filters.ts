import {
  isQuestTaskStatus,
  isQuestTaskType,
  type SpaceTaskBoardLane,
  type SpaceTaskBoardTask,
} from '@hypha-platform/core/client';

/** Filters of the space-wide Task Board, in the order they are shown. */
export type SpaceTaskBoardFilters = {
  /** Quest slug. */
  quest: string;
  /** Person id. */
  assignee: string;
  status: string;
  type: string;
  q: string;
};

const FILTER_KEYS = ['quest', 'assignee', 'status', 'type', 'q'] as const;

export const EMPTY_SPACE_TASK_BOARD_FILTERS: SpaceTaskBoardFilters = {
  quest: 'all',
  assignee: 'all',
  status: 'all',
  type: 'all',
  q: '',
};

export function parseSpaceTaskBoardFilters(
  search: string,
): SpaceTaskBoardFilters {
  const params = new URLSearchParams(search);
  const status = params.get('status');
  const type = params.get('type');
  return {
    quest: params.get('quest')?.trim() || 'all',
    assignee: params.get('assignee')?.trim() || 'all',
    status: isQuestTaskStatus(status) ? status : 'all',
    type: isQuestTaskType(type) ? type : 'all',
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
    const value = filters[key].trim();
    if (value && value !== EMPTY_SPACE_TASK_BOARD_FILTERS[key]) {
      params.set(key, value);
    } else {
      params.delete(key);
    }
  }
  const query = params.toString();
  return query ? `?${query}` : '';
}

/** Everyone assigned to a task on the board, by name. */
export function taskBoardAssignees(
  lanes: readonly SpaceTaskBoardLane[],
): SpaceTaskBoardTask['assignees'] {
  const byId = new Map(
    lanes
      .flatMap((lane) => lane.tasks)
      .flatMap((task) => task.assignees)
      .map((assignee) => [assignee.personId, assignee]),
  );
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
      : 'all',
    assignee: taskBoardAssignees(lanes).some(
      (person) => String(person.personId) === filters.assignee,
    )
      ? filters.assignee
      : 'all',
  };
}

/** The lanes with their matching tasks. A lane without a match is left out. */
export function filterTaskBoardLanes(
  lanes: readonly SpaceTaskBoardLane[],
  { quest, assignee, status, type, q }: SpaceTaskBoardFilters,
): SpaceTaskBoardLane[] {
  const query = q.trim().toLowerCase();
  return lanes
    .filter((lane) => quest === 'all' || lane.slug === quest)
    .map((lane) => ({
      ...lane,
      tasks: lane.tasks.filter(
        (task) =>
          (assignee === 'all' ||
            task.assignees.some(
              (person) => String(person.personId) === assignee,
            )) &&
          (status === 'all' || task.status === status) &&
          (type === 'all' || task.type === type) &&
          (!query || task.title.toLowerCase().includes(query)),
      ),
    }))
    .filter((lane) => lane.tasks.length > 0);
}
