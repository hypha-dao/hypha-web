import type { TransactionalDatabase } from '../../common/server/types';
import type { QuestRecord } from '../types';
import { listQuestTasksForQuest } from './task-queries';
import { getSpaceQuestBySlug } from './queries';
import { syncSpaceQuestProposalStatuses } from './sync-proposal-status';

/**
 * Quest detail for a GET. Proposal sync (chain + Matrix room repair) is
 * best-effort: a hiccup there must not 500 a quest that already exists.
 * A missing quest after a successful sync is a real 404.
 */
export async function loadSpaceQuestDetailForRead(
  { spaceSlug, questSlug }: { spaceSlug: string; questSlug: string },
  { db }: { db: TransactionalDatabase },
): Promise<QuestRecord | null> {
  let overview: Awaited<ReturnType<typeof syncSpaceQuestProposalStatuses>> =
    null;
  try {
    overview = await syncSpaceQuestProposalStatuses({ spaceSlug }, { db });
  } catch (error) {
    console.error('[space-quests.detail] proposal sync failed', error);
  }

  if (overview) {
    const synced = overview.quests.find((item) => item.slug === questSlug);
    if (!synced) return null;
    const tasks = await listQuestTasksForQuest({ questId: synced.id }, { db });
    return { ...synced, tasks };
  }

  return getSpaceQuestBySlug({ spaceSlug, questSlug }, { db });
}
