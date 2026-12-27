import type { TransactionalDatabase } from '../../common/server/types';
import {
  buildSpaceTaskBoardLanes,
  spaceTaskBoardQuestStatus,
  type SpaceTaskBoard,
} from '../task-board';
import type { SpaceQuestsOverview } from '../types';
import { listSpaceQuests } from './queries';
import { syncSpaceQuestProposalStatuses } from './sync-proposal-status';
import { listSpaceTaskBoardTasks } from './task-queries';

/**
 * The tasks of a space's quests, one swimlane per quest. The proposal sync is
 * the one the Quests screen uses, so both show the same quests. When it fails,
 * the stored quests still show, except those in a vote: without the sync a
 * rejected one cannot be told apart from one still open.
 *
 * `spaceId` is the space the caller was allowed to read. The slug is looked up
 * again here and could belong to another space by then, whose quests are
 * dropped.
 */
export async function loadSpaceTaskBoard(
  { spaceId, spaceSlug }: { spaceId: number; spaceSlug: string },
  { db }: { db: TransactionalDatabase },
): Promise<SpaceTaskBoard | null> {
  let overview: SpaceQuestsOverview | null;
  try {
    overview = await syncSpaceQuestProposalStatuses({ spaceSlug }, { db });
  } catch (error) {
    console.error('[space-task-board] proposal sync failed', error);
    const stored = await listSpaceQuests({ spaceSlug }, { db });
    overview = stored && {
      ...stored,
      quests: stored.quests.filter((quest) => quest.status !== 'proposed'),
    };
  }
  if (!overview) return null;

  const quests = overview.quests.filter((quest) => quest.spaceId === spaceId);
  const questIds = quests
    .filter((quest) => spaceTaskBoardQuestStatus(quest) !== null)
    .map((quest) => quest.id);
  const tasks = await listSpaceTaskBoardTasks({ questIds }, { db });
  return {
    spaceSlug: overview.spaceSlug,
    lanes: buildSpaceTaskBoardLanes(quests, tasks),
  };
}
