import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const syncSpaceQuestProposalStatuses = vi.hoisted(() => vi.fn());
const listSpaceQuests = vi.hoisted(() => vi.fn());
const listSpaceTaskBoardTasks = vi.hoisted(() => vi.fn());

vi.mock('../sync-proposal-status', () => ({ syncSpaceQuestProposalStatuses }));
vi.mock('../queries', () => ({ listSpaceQuests }));
vi.mock('../task-queries', () => ({ listSpaceTaskBoardTasks }));

import { loadSpaceTaskBoard } from '../load-space-task-board';

const db = {} as never;
const active = {
  id: 9,
  spaceId: 5,
  slug: 'soil',
  name: 'Soil',
  status: 'active',
  milestones: [],
};
const archived = { ...active, id: 8, slug: 'old', status: 'archived' };
const task = { id: 1, questId: 9, title: 'Dig', status: 'todo' };

describe('loadSpaceTaskBoard', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    listSpaceTaskBoardTasks.mockResolvedValue([task]);
  });

  it('reads the tasks of the quests that get a swimlane', async () => {
    syncSpaceQuestProposalStatuses.mockResolvedValue({
      spaceSlug: 'garden',
      quests: [archived, active],
    });

    const board = await loadSpaceTaskBoard(
      { spaceId: 5, spaceSlug: 'garden' },
      { db },
    );

    expect(listSpaceTaskBoardTasks).toHaveBeenCalledWith(
      { questIds: [9] },
      { db },
    );
    expect(board).toMatchObject({
      spaceSlug: 'garden',
      lanes: [{ slug: 'soil', tasks: [task] }],
    });
    expect(listSpaceQuests).not.toHaveBeenCalled();
  });

  it('falls back to the stored quests, minus open votes, when the sync throws', async () => {
    syncSpaceQuestProposalStatuses.mockRejectedValue(new Error('rpc timeout'));
    const inVote = {
      ...active,
      id: 7,
      slug: 'vote',
      status: 'proposed',
      proposalWeb3Id: 77,
      proposalStatus: null,
    };
    listSpaceQuests.mockResolvedValue({
      spaceSlug: 'garden',
      quests: [inVote, active],
    });

    const board = await loadSpaceTaskBoard(
      { spaceId: 5, spaceSlug: 'garden' },
      { db },
    );

    expect(listSpaceTaskBoardTasks).toHaveBeenCalledWith(
      { questIds: [9] },
      { db },
    );
    expect(board?.lanes.map((lane) => lane.slug)).toEqual(['soil']);
  });

  it('drops the quests of another space that took over the slug', async () => {
    syncSpaceQuestProposalStatuses.mockResolvedValue({
      spaceSlug: 'garden',
      quests: [{ ...active, id: 30, spaceId: 6 }],
    });
    listSpaceTaskBoardTasks.mockResolvedValue([]);

    const board = await loadSpaceTaskBoard(
      { spaceId: 5, spaceSlug: 'garden' },
      { db },
    );

    expect(listSpaceTaskBoardTasks).toHaveBeenCalledWith(
      { questIds: [] },
      { db },
    );
    expect(board?.lanes).toEqual([]);
  });

  it('is null when the space does not exist', async () => {
    syncSpaceQuestProposalStatuses.mockResolvedValue(null);

    expect(
      await loadSpaceTaskBoard({ spaceId: 5, spaceSlug: 'nowhere' }, { db }),
    ).toBeNull();
    expect(listSpaceTaskBoardTasks).not.toHaveBeenCalled();
  });
});
