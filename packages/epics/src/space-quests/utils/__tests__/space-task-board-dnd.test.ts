import { describe, expect, it } from 'vitest';
import type {
  SpaceTaskBoard,
  SpaceTaskBoardLane,
} from '@hypha-platform/core/client';
import {
  applySpaceTaskBoardStatusMove,
  canEditSpaceTaskBoardLane,
  milestoneStatusPatchForBoardMove,
  restoreSpaceTaskBoardCard,
} from '../space-task-board-dnd';

const lane = (
  fields: Partial<SpaceTaskBoardLane> = {},
): SpaceTaskBoardLane => ({
  id: 1,
  slug: 'soil',
  name: 'Soil',
  status: 'active',
  questStatus: 'active',
  leadPersonId: 3,
  leadName: 'Ada',
  members: [{ personId: 3 }, { personId: 4 }],
  tasks: [],
  milestones: [],
  ...fields,
});

const board = (lanes: SpaceTaskBoardLane[]): SpaceTaskBoard => ({
  spaceSlug: 'garden',
  lanes,
});

describe('canEditSpaceTaskBoardLane', () => {
  it('matches the quest-page edit rule for members on active quests', () => {
    expect(canEditSpaceTaskBoardLane({ id: 3, name: 'Ada' }, lane())).toBe(
      true,
    );
    expect(canEditSpaceTaskBoardLane({ id: 4, name: 'Grace' }, lane())).toBe(
      true,
    );
    expect(
      canEditSpaceTaskBoardLane({ id: 99, name: 'Outsider' }, lane()),
    ).toBe(false);
    expect(canEditSpaceTaskBoardLane(null, lane())).toBe(false);
  });

  it('blocks edits when the quest is not active or paused', () => {
    expect(
      canEditSpaceTaskBoardLane(
        { id: 3 },
        lane({ questStatus: 'proposed', status: 'active' }),
      ),
    ).toBe(false);
    expect(
      canEditSpaceTaskBoardLane(
        { id: 3 },
        lane({ questStatus: 'completed', status: 'active' }),
      ),
    ).toBe(false);
    expect(
      canEditSpaceTaskBoardLane(
        { id: 3 },
        lane({ questStatus: 'paused', status: 'paused' }),
      ),
    ).toBe(true);
  });
});

describe('applySpaceTaskBoardStatusMove', () => {
  it('moves a task within its lane and rejects cross-lane drops', () => {
    const task = {
      id: 1,
      questId: 1,
      milestoneId: 5,
      slug: 'dig',
      title: 'Dig',
      status: 'todo' as const,
      type: 'ops' as const,
      assignees: [],
      messageCount: 0,
    };
    const source = board([
      lane({ tasks: [task], milestones: [] }),
      lane({ id: 2, slug: 'water', tasks: [], milestones: [] }),
    ]);
    const moved = applySpaceTaskBoardStatusMove(
      source,
      { kind: 'task', laneSlug: 'soil', task },
      'in_progress',
    );
    expect(moved?.lanes[0]?.tasks[0]?.status).toBe('in_progress');
    expect(
      applySpaceTaskBoardStatusMove(
        source,
        { kind: 'task', laneSlug: 'soil', task },
        'todo',
      ),
    ).toBeNull();
    expect(
      applySpaceTaskBoardStatusMove(
        source,
        { kind: 'task', laneSlug: 'missing', task },
        'done',
      ),
    ).toBeNull();
  });

  it('maps milestone drops onto milestone statuses and rejects in_review', () => {
    const milestone = {
      id: 5,
      questId: 1,
      order: 1,
      name: 'Survey',
      dueDate: null,
      status: 'not_started' as const,
      ownerPersonId: null,
      ownerName: null,
    };
    const source = board([lane({ tasks: [], milestones: [milestone] })]);
    const moved = applySpaceTaskBoardStatusMove(
      source,
      { kind: 'milestone', laneSlug: 'soil', milestone },
      'done',
    );
    expect(moved?.lanes[0]?.milestones[0]?.status).toBe('done');
    expect(
      applySpaceTaskBoardStatusMove(
        source,
        { kind: 'milestone', laneSlug: 'soil', milestone },
        'in_review',
      ),
    ).toBeNull();
    expect(
      milestoneStatusPatchForBoardMove(
        lane({ milestones: [milestone] }),
        5,
        'in_progress',
      ),
    ).toEqual({
      milestoneStatusChange: { id: 5, status: 'in_progress' },
    });
    expect(
      milestoneStatusPatchForBoardMove(
        lane({ milestones: [milestone] }),
        5,
        'in_review',
      ),
    ).toBeNull();
  });
});

describe('restoreSpaceTaskBoardCard', () => {
  it('restores only the moved card on the latest board', () => {
    const dig = {
      id: 1,
      questId: 1,
      milestoneId: 5,
      slug: 'dig',
      title: 'Dig',
      status: 'todo' as const,
      type: 'ops' as const,
      assignees: [],
      messageCount: 0,
    };
    const pump = {
      id: 2,
      questId: 1,
      milestoneId: 5,
      slug: 'pump',
      title: 'Pump',
      status: 'todo' as const,
      type: 'ops' as const,
      assignees: [],
      messageCount: 0,
    };
    const latest = board([
      lane({
        tasks: [
          { ...dig, status: 'in_progress' },
          { ...pump, status: 'done' },
        ],
      }),
    ]);
    const restored = restoreSpaceTaskBoardCard(latest, {
      kind: 'task',
      laneSlug: 'soil',
      task: dig,
    });
    expect(restored.lanes[0]?.tasks.map((task) => task.status)).toEqual([
      'todo',
      'done',
    ]);
  });
});
