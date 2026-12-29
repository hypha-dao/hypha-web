import { describe, expect, it } from 'vitest';
import type { SpaceTaskBoardLane } from '@hypha-platform/core/client';
import {
  EMPTY_SPACE_TASK_BOARD_FILTERS,
  filterTaskBoardLanes,
  parseSpaceTaskBoardFilters,
  spaceTaskBoardFilterSearch,
  taskBoardCardCounts,
} from '../task-board-filters';

const lanes: SpaceTaskBoardLane[] = [
  {
    id: 1,
    slug: 'soil',
    name: 'Soil',
    status: 'active',
    leadPersonId: 3,
    leadName: 'Ada',
    questStatus: 'active',
    members: [{ personId: 3 }],
    milestones: [
      {
        id: 10,
        questId: 1,
        order: 1,
        name: 'Survey',
        dueDate: null,
        status: 'done',
        ownerPersonId: 3,
        ownerName: 'Ada',
      },
      {
        id: 11,
        questId: 1,
        order: 2,
        name: 'Plant',
        dueDate: null,
        status: 'in_progress',
        ownerPersonId: null,
        ownerName: null,
      },
    ],
    tasks: [
      {
        id: 1,
        questId: 1,
        milestoneId: 10,
        slug: 'dig',
        title: 'Dig',
        status: 'todo',
        type: 'ops',
        assignees: [{ personId: 3, name: 'Ada', avatarUrl: null }],
        messageCount: 0,
      },
    ],
  },
  {
    id: 2,
    slug: 'plan',
    name: 'Plan',
    status: 'active',
    leadPersonId: null,
    leadName: '',
    questStatus: 'active',
    members: [],
    milestones: [
      {
        id: 20,
        questId: 2,
        order: 1,
        name: 'Outline',
        dueDate: null,
        status: 'not_started',
        ownerPersonId: null,
        ownerName: null,
      },
    ],
    tasks: [],
  },
  {
    id: 3,
    slug: 'empty',
    name: 'Empty quest',
    status: 'active',
    leadPersonId: null,
    leadName: '',
    questStatus: 'active',
    members: [],
    milestones: [],
    tasks: [],
  },
];

describe('task-board-filters', () => {
  it('defaults kind to both and omits it from the address', () => {
    expect(parseSpaceTaskBoardFilters('').kind).toBe('both');
    expect(spaceTaskBoardFilterSearch('', EMPTY_SPACE_TASK_BOARD_FILTERS)).toBe(
      '',
    );
    expect(
      spaceTaskBoardFilterSearch('', {
        ...EMPTY_SPACE_TASK_BOARD_FILTERS,
        kind: 'milestones',
      }),
    ).toBe('?kind=milestones');
  });

  it('keeps a lane that only has milestones when showing both', () => {
    const filtered = filterTaskBoardLanes(
      lanes,
      EMPTY_SPACE_TASK_BOARD_FILTERS,
    );
    expect(filtered.map((lane) => lane.slug)).toEqual([
      'soil',
      'plan',
      'empty',
    ]);
    expect(taskBoardCardCounts(filtered)).toEqual({ total: 4, done: 1 });
  });

  it('filters to milestones only', () => {
    const filtered = filterTaskBoardLanes(lanes, {
      ...EMPTY_SPACE_TASK_BOARD_FILTERS,
      kind: 'milestones',
    });
    expect(
      filtered.map((lane) => [
        lane.slug,
        lane.tasks.length,
        lane.milestones.map((m) => m.id),
      ]),
    ).toEqual([
      ['soil', 0, [10, 11]],
      ['plan', 0, [20]],
    ]);
  });

  it('filters to tasks only and drops milestone-only lanes', () => {
    const filtered = filterTaskBoardLanes(lanes, {
      ...EMPTY_SPACE_TASK_BOARD_FILTERS,
      kind: 'tasks',
    });
    expect(filtered.map((lane) => [lane.slug, lane.milestones.length])).toEqual(
      [['soil', 0]],
    );
  });

  it('keeps an empty quest lane only when kind is both', () => {
    const byQuest = filterTaskBoardLanes(lanes, {
      ...EMPTY_SPACE_TASK_BOARD_FILTERS,
      quest: 'empty',
    });
    expect(byQuest.map((lane) => lane.slug)).toEqual(['empty']);

    const tasksOnly = filterTaskBoardLanes(lanes, {
      ...EMPTY_SPACE_TASK_BOARD_FILTERS,
      quest: 'empty',
      kind: 'tasks',
    });
    expect(tasksOnly).toEqual([]);
  });

  it('maps milestone status onto the board columns for the status filter', () => {
    const filtered = filterTaskBoardLanes(lanes, {
      ...EMPTY_SPACE_TASK_BOARD_FILTERS,
      kind: 'milestones',
      status: 'todo',
    });
    expect(
      filtered.map((lane) => [lane.slug, lane.milestones.map((m) => m.name)]),
    ).toEqual([['plan', ['Outline']]]);
  });
});
