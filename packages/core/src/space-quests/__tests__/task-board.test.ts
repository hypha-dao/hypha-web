import { describe, expect, it } from 'vitest';
import {
  boardColumnToMilestoneStatus,
  buildSpaceTaskBoardLanes,
  milestoneStatusToBoardColumn,
  type SpaceTaskBoardTask,
} from '../task-board';
import type { QuestMilestoneRecord } from '../types';

type Quest = Parameters<typeof buildSpaceTaskBoardLanes>[0][number];

function quest(id: number, fields: Partial<Quest> = {}): Quest {
  return {
    id,
    slug: `quest-${id}`,
    name: `Quest ${id}`,
    status: 'active',
    proposalStatus: null,
    proposalWeb3Id: null,
    proposalWithdrawn: false,
    leadPersonId: null,
    leadName: '',
    members: [],
    milestones: [],
    ...fields,
  };
}

function milestone(
  id: number,
  questId: number,
  fields: Partial<QuestMilestoneRecord> = {},
): QuestMilestoneRecord {
  return {
    id,
    questId,
    order: id,
    name: `Milestone ${id}`,
    description: '',
    dueDate: null,
    ownerPersonId: null,
    ownerName: null,
    status: 'not_started',
    ...fields,
  };
}

function task(id: number, questId: number): SpaceTaskBoardTask {
  return {
    id,
    questId,
    milestoneId: questId * 100,
    slug: `task-${id}`,
    title: `Task ${id}`,
    status: 'todo',
    type: 'design',
    assignees: [],
    messageCount: 0,
  };
}

describe('milestoneStatusToBoardColumn', () => {
  it('maps milestone statuses onto the task columns', () => {
    expect(milestoneStatusToBoardColumn('not_started')).toBe('todo');
    expect(milestoneStatusToBoardColumn('in_progress')).toBe('in_progress');
    expect(milestoneStatusToBoardColumn('done')).toBe('done');
  });

  it('maps task columns back onto milestone statuses', () => {
    expect(boardColumnToMilestoneStatus('todo')).toBe('not_started');
    expect(boardColumnToMilestoneStatus('in_progress')).toBe('in_progress');
    expect(boardColumnToMilestoneStatus('done')).toBe('done');
    expect(boardColumnToMilestoneStatus('in_review')).toBeNull();
  });
});

describe('buildSpaceTaskBoardLanes', () => {
  it('gives each quest its own tasks, active quests first', () => {
    const lanes = buildSpaceTaskBoardLanes(
      [
        quest(2, { status: 'paused' }),
        quest(3, {
          status: 'proposed',
          proposalStatus: 'onVoting',
          proposalWeb3Id: 33,
        }),
        quest(4),
        quest(5),
      ],
      [task(10, 5), task(12, 4), task(13, 5), task(14, 2), task(15, 3)],
    );
    expect(
      lanes.map((lane) => [
        lane.slug,
        lane.status,
        lane.tasks.map((t) => t.id),
      ]),
    ).toEqual([
      ['quest-4', 'active', [12]],
      ['quest-5', 'active', [10, 13]],
      ['quest-3', 'proposed', [15]],
      ['quest-2', 'paused', [14]],
    ]);
  });

  it('leaves out completed, archived, rejected and unpublished quests', () => {
    const lanes = buildSpaceTaskBoardLanes(
      [
        quest(1, { status: 'archived' }),
        quest(2, {
          status: 'proposed',
          proposalStatus: 'rejected',
          proposalWeb3Id: 22,
        }),
        quest(3, { status: 'proposed' }),
        quest(4),
        quest(5),
        quest(6, { status: 'completed' }),
      ],
      [task(10, 1), task(11, 2), task(12, 3), task(13, 5), task(14, 6)],
    );
    expect(
      lanes.map((lane) => [lane.slug, lane.tasks.map((t) => t.id)]),
    ).toEqual([
      ['quest-4', []],
      ['quest-5', [13]],
    ]);
  });

  it('keeps an open quest that has no tasks yet', () => {
    const lanes = buildSpaceTaskBoardLanes(
      [quest(8, { status: 'paused' }), quest(9)],
      [],
    );
    expect(lanes.map((lane) => [lane.slug, lane.status, lane.tasks])).toEqual([
      ['quest-9', 'active', []],
      ['quest-8', 'paused', []],
    ]);
  });

  it('puts milestones on the lane with status and due date', () => {
    const lanes = buildSpaceTaskBoardLanes(
      [
        quest(1, {
          milestones: [
            milestone(20, 1, {
              order: 2,
              name: 'Ship',
              status: 'in_progress',
              dueDate: '2026-12-23',
              ownerPersonId: 7,
              ownerName: 'Ada',
            }),
            milestone(10, 1, {
              order: 1,
              name: 'Design',
              status: 'done',
            }),
          ],
        }),
      ],
      [task(1, 1)],
    );

    expect(lanes).toHaveLength(1);
    expect(lanes[0]!.milestones).toEqual([
      {
        id: 10,
        questId: 1,
        order: 1,
        name: 'Design',
        dueDate: null,
        status: 'done',
        ownerPersonId: null,
        ownerName: null,
      },
      {
        id: 20,
        questId: 1,
        order: 2,
        name: 'Ship',
        dueDate: '2026-12-23',
        status: 'in_progress',
        ownerPersonId: 7,
        ownerName: 'Ada',
      },
    ]);
    expect(lanes[0]!.tasks).toHaveLength(1);
  });

  it('keeps a lane that only has milestones', () => {
    const lanes = buildSpaceTaskBoardLanes(
      [
        quest(2, {
          milestones: [milestone(5, 2, { status: 'not_started' })],
        }),
      ],
      [],
    );
    expect(
      lanes.map((lane) => [lane.slug, lane.milestones.length, lane.tasks]),
    ).toEqual([['quest-2', 1, []]]);
  });
});
