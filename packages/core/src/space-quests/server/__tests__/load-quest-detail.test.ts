import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const syncSpaceQuestProposalStatuses = vi.hoisted(() => vi.fn());
const getSpaceQuestBySlug = vi.hoisted(() => vi.fn());
const listQuestTasksForQuest = vi.hoisted(() => vi.fn());

vi.mock('../sync-proposal-status', () => ({
  syncSpaceQuestProposalStatuses,
}));
vi.mock('../queries', () => ({
  getSpaceQuestBySlug,
}));
vi.mock('../task-queries', () => ({
  listQuestTasksForQuest,
}));

import { loadSpaceQuestDetailForRead } from '../load-quest-detail';

const stored = { id: 9, slug: 'soil', name: 'Soil', tasks: [] };
const synced = { id: 9, slug: 'soil', name: 'Soil (synced)' };

describe('loadSpaceQuestDetailForRead', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listQuestTasksForQuest.mockResolvedValue([]);
  });

  it('returns the synced quest when proposal status sync succeeds', async () => {
    syncSpaceQuestProposalStatuses.mockResolvedValueOnce({
      quests: [synced],
    });

    const quest = await loadSpaceQuestDetailForRead(
      { spaceSlug: 'garden', questSlug: 'soil' },
      { db: {} as never },
    );

    expect(quest).toEqual({ ...synced, tasks: [] });
    expect(getSpaceQuestBySlug).not.toHaveBeenCalled();
  });

  it('is a 404 when sync succeeds and the quest is not in the space', async () => {
    syncSpaceQuestProposalStatuses.mockResolvedValueOnce({
      quests: [{ id: 1, slug: 'other' }],
    });

    const quest = await loadSpaceQuestDetailForRead(
      { spaceSlug: 'garden', questSlug: 'soil' },
      { db: {} as never },
    );

    expect(quest).toBeNull();
    expect(getSpaceQuestBySlug).not.toHaveBeenCalled();
  });

  it('falls back to the stored quest when proposal sync throws', async () => {
    syncSpaceQuestProposalStatuses.mockRejectedValueOnce(
      new Error('rpc timeout'),
    );
    getSpaceQuestBySlug.mockResolvedValueOnce(stored);

    const quest = await loadSpaceQuestDetailForRead(
      { spaceSlug: 'garden', questSlug: 'soil' },
      { db: {} as never },
    );

    expect(quest).toEqual(stored);
    expect(getSpaceQuestBySlug).toHaveBeenCalledWith(
      { spaceSlug: 'garden', questSlug: 'soil' },
      { db: {} },
    );
  });
});
