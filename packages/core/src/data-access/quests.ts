import 'server-only';

import { selectQuestProposalDocuments as selectQuestProposalDocumentsQuery } from '../space-quests/server/list-quests-queries';
import {
  readQuestsListing as readQuestsListingQuery,
  readQuestUpdatesPage as readQuestUpdatesPageQuery,
} from '../space-quests/server/list-quests-read';
import { createQuestDraftUnlessDuplicate as createQuestDraftUnlessDuplicateQuery } from '../space-quests/server/draft-write-store';
import {
  deleteSpaceQuest as deleteSpaceQuestQuery,
  postSpaceQuestUpdate as postSpaceQuestUpdateQuery,
  updateSpaceQuest as updateSpaceQuestQuery,
} from '../space-quests/server/mutations';
import {
  getQuestTaskBySlug as getQuestTaskBySlugQuery,
  listQuestTasksForQuest as listQuestTasksForQuestQuery,
} from '../space-quests/server/task-queries';
import {
  createQuestTask as createQuestTaskQuery,
  updateQuestTask as updateQuestTaskQuery,
} from '../space-quests/server/task-mutations';
import { connectionFor } from './connection';
import type { DataRequest, WriteCtx } from './types';

export function readQuestsListing(
  request: DataRequest,
  filter: Parameters<typeof readQuestsListingQuery>[1],
) {
  return readQuestsListingQuery({ db: connectionFor(request) }, filter);
}

export function readQuestUpdatesPage(
  request: DataRequest,
  args: Parameters<typeof readQuestUpdatesPageQuery>[1],
) {
  return readQuestUpdatesPageQuery({ db: connectionFor(request) }, args);
}

export function selectQuestProposalDocuments(
  request: DataRequest,
  documentIds: number[],
) {
  return selectQuestProposalDocumentsQuery(
    { db: connectionFor(request) },
    documentIds,
  );
}

/** A quest draft of an AI client (#2610 batch 4b): one per content within the window, capped. */
export function createQuestDraftUnlessDuplicate(
  ctx: WriteCtx,
  draft: Parameters<typeof createQuestDraftUnlessDuplicateQuery>[0],
  rule: Parameters<typeof createQuestDraftUnlessDuplicateQuery>[1],
) {
  return createQuestDraftUnlessDuplicateQuery(draft, rule, {
    db: connectionFor(ctx),
  });
}

/**
 * The app's own update post, unchanged (it checks status and quest membership itself). The origin
 * comes from the write context the edge built, never from the input.
 */
/** Carries a refusal out of the transaction so the transaction rolls back. */
class QuestUpdateRolledBack {
  constructor(readonly result: QuestUpdateResult) {}
}
type QuestUpdateResult = Awaited<ReturnType<typeof postSpaceQuestUpdateQuery>>;

/**
 * The app's update function in one transaction: its insert, the quest's timestamp update and the
 * reload commit together. Any failure rolls the post back, a thrown error or a failure result
 * alike (the app answers `not_found` when the reload after the insert misses the quest), so a
 * caller that is told the update failed never leaves a post behind for a retry to repeat.
 */
export async function storeQuestUpdate(
  ctx: WriteCtx,
  args: Parameters<typeof postSpaceQuestUpdateQuery>[0],
): Promise<QuestUpdateResult> {
  try {
    return await connectionFor(ctx).transaction(async (tx) => {
      const result = await postSpaceQuestUpdateQuery(args, {
        db: tx,
        origin: ctx.origin,
      });
      if (!result.ok) throw new QuestUpdateRolledBack(result);
      return result;
    });
  } catch (error) {
    if (error instanceof QuestUpdateRolledBack) return error.result;
    throw error;
  }
}

export function listQuestTasksForQuest(
  request: DataRequest,
  args: Parameters<typeof listQuestTasksForQuestQuery>[0],
) {
  return listQuestTasksForQuestQuery(args, { db: connectionFor(request) });
}

export function getQuestTaskBySlug(
  request: DataRequest,
  args: Parameters<typeof getQuestTaskBySlugQuery>[0],
) {
  return getQuestTaskBySlugQuery(args, { db: connectionFor(request) });
}

/** The app's own task create, which checks status and quest membership itself. */
export function createQuestTaskRecord(
  ctx: WriteCtx,
  args: Parameters<typeof createQuestTaskQuery>[0],
) {
  return createQuestTaskQuery(args, { db: connectionFor(ctx) });
}

/** The app's own task update, which checks status and quest membership itself. */
export function updateQuestTaskRecord(
  ctx: WriteCtx,
  args: Parameters<typeof updateQuestTaskQuery>[0],
) {
  return updateQuestTaskQuery(args, { db: connectionFor(ctx) });
}

/** The app's own quest patch, which checks lead/member, archived and proposed itself. */
export function updateSpaceQuestRecord(
  ctx: WriteCtx,
  args: Parameters<typeof updateSpaceQuestQuery>[0],
) {
  return updateSpaceQuestQuery(args, {
    db: connectionFor(ctx),
    origin: ctx.origin,
  });
}

/** The app's own quest delete, which checks lead/creator and ratified itself. */
export function deleteSpaceQuestRecord(
  ctx: WriteCtx,
  args: Parameters<typeof deleteSpaceQuestQuery>[0],
) {
  return deleteSpaceQuestQuery(args, { db: connectionFor(ctx) });
}
