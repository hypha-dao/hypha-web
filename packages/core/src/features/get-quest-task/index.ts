import 'server-only';

import type { ReadCtx } from '../../data-access/types';
import { getQuestTaskBySlug } from '../../data-access/quests';
import { failure, type Failure } from '../../access/failure';
import {
  loadVisibleQuest,
  milestoneByTaskId,
  presentQuestTaskDetail,
  type QuestTaskDetail,
} from '../list-quest-tasks';

export type GetQuestTaskInput = {
  spaceSlug: string;
  questSlug: string;
  taskSlug: string;
};

/**
 * Feature function "get quest task": one task of one quest of one space, with its checklist,
 * assignees (display names) and activity. Access matches `getQuest`. Person ids, avatars and
 * chat rooms are never returned. Nothing is written.
 */
export async function getQuestTask(
  input: GetQuestTaskInput,
  ctx: ReadCtx,
): Promise<{ ok: true; data: QuestTaskDetail } | Failure> {
  try {
    const loaded = await loadVisibleQuest(
      ctx,
      input.spaceSlug,
      input.questSlug,
    );
    if (!loaded.ok) return loaded;

    const task = await getQuestTaskBySlug(ctx, {
      questId: loaded.quest.id,
      taskSlug: input.taskSlug,
    });
    if (!task || task.slug !== input.taskSlug) {
      return failure('not_found', 'Task not found');
    }
    return {
      ok: true,
      data: presentQuestTaskDetail(task, milestoneByTaskId(loaded.quest)),
    };
  } catch (error) {
    console.error('[features] get quest task failed', error);
    return failure(
      'access_check_failed',
      'The quest task could not be read right now.',
    );
  }
}
