import 'server-only';

import { selectQuestProposalDocuments as selectQuestProposalDocumentsQuery } from '../space-quests/server/list-quests-queries';
import {
  readQuestsListing as readQuestsListingQuery,
  readQuestUpdatesPage as readQuestUpdatesPageQuery,
} from '../space-quests/server/list-quests-read';
import { createQuestDraftUnlessDuplicate as createQuestDraftUnlessDuplicateQuery } from '../space-quests/server/draft-write-store';
import { postSpaceQuestUpdate as postSpaceQuestUpdateQuery } from '../space-quests/server/mutations';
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
/**
 * The app's update function in one transaction: its insert, the quest's timestamp update and the
 * reload commit together, so a failure after the insert leaves no post behind for a retry to repeat.
 */
export function storeQuestUpdate(
  ctx: WriteCtx,
  args: Parameters<typeof postSpaceQuestUpdateQuery>[0],
) {
  return connectionFor(ctx).transaction((tx) =>
    postSpaceQuestUpdateQuery(args, { db: tx, origin: ctx.origin }),
  );
}
