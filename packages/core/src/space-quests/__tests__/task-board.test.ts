import { describe, expect, it } from 'vitest';
import {
  buildSpaceTaskBoardLanes,
  type SpaceTaskBoardTask,
} from '../task-board';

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
    milestones: [],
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

describe('buildSpaceTaskBoardLanes', () => {
  it('gives each quest its own tasks, active quests first', () => {
    const lanes = buildSpaceTaskBoardLanes(
      [
        quest(1, { status: 'completed' }),
        quest(2, { status: 'paused' }),
        quest(3, {
          status: 'proposed',
          proposalStatus: 'onVoting',
          proposalWeb3Id: 33,
        }),
        quest(4),
        quest(5),
      ],
      [
        task(10, 5),
        task(11, 1),
        task(12, 4),
        task(13, 5),
        task(14, 2),
        task(15, 3),
      ],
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
      ['quest-1', 'completed', [11]],
    ]);
  });

  it('leaves out archived, rejected and unpublished quests, and quests without tasks', () => {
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
      ],
      [task(10, 1), task(11, 2), task(12, 3), task(13, 5)],
    );
    expect(lanes.map((lane) => lane.slug)).toEqual(['quest-5']);
  });
});
