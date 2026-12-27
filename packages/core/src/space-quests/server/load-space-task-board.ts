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
 * the one the Quests screen uses, so both show the same quests. It is
 * best-effort here: a chain hiccup must not hide tasks that are stored.
 */
export async function loadSpaceTaskBoard(
  { spaceSlug }: { spaceSlug: string },
  { db }: { db: TransactionalDatabase },
): Promise<SpaceTaskBoard | null> {
  let overview: SpaceQuestsOverview | null;
  try {
    overview = await syncSpaceQuestProposalStatuses({ spaceSlug }, { db });
  } catch (error) {
    console.error('[space-task-board] proposal sync failed', error);
    overview = await listSpaceQuests({ spaceSlug }, { db });
  }
  if (!overview) return null;

  const questIds = overview.quests
    .filter((quest) => spaceTaskBoardQuestStatus(quest) !== null)
    .map((quest) => quest.id);
  const tasks = await listSpaceTaskBoardTasks({ questIds }, { db });
  return {
    spaceSlug: overview.spaceSlug,
    lanes: buildSpaceTaskBoardLanes(overview.quests, tasks),
  };
}
