import 'server-only';

import {
  findProposalDraft as findProposalDraftQuery,
  findProposalDrafts as findProposalDraftsQuery,
  insertProposalDraftUnlessDuplicate as insertProposalDraftUnlessDuplicateQuery,
  mergeProposalDraftFields as mergeProposalDraftFieldsQuery,
  removeProposalDraft as removeProposalDraftQuery,
} from '../proposal-drafts/server/store';
import { connectionFor } from './connection';
import type { DataRequest, WriteCtx } from './types';

/** One draft of the given person, or null: someone else's draft is not found. */
export function findOwnProposalDraft(
  request: DataRequest,
  args: Parameters<typeof findProposalDraftQuery>[0],
) {
  return findProposalDraftQuery(args, { db: connectionFor(request) });
}

/** The given person's drafts, newest first. */
export function findOwnProposalDrafts(
  request: DataRequest,
  args: Parameters<typeof findProposalDraftsQuery>[0],
) {
  return findProposalDraftsQuery(args, { db: connectionFor(request) });
}

/** A proposal draft of an AI client: one per content within the window, capped per space. */
export function createProposalDraftUnlessDuplicate(
  ctx: WriteCtx,
  draft: Parameters<typeof insertProposalDraftUnlessDuplicateQuery>[0],
  rule: Parameters<typeof insertProposalDraftUnlessDuplicateQuery>[1],
) {
  return insertProposalDraftUnlessDuplicateQuery(draft, rule, {
    db: connectionFor(ctx),
  });
}

/** Sets and clears fields of the given person's draft; the rest stays as stored. */
export function mergeOwnProposalDraftFields(
  ctx: WriteCtx,
  args: Parameters<typeof mergeProposalDraftFieldsQuery>[0],
) {
  return mergeProposalDraftFieldsQuery(args, { db: connectionFor(ctx) });
}

/** Removes the given person's draft. */
export function removeOwnProposalDraft(
  ctx: WriteCtx,
  args: Parameters<typeof removeProposalDraftQuery>[0],
) {
  return removeProposalDraftQuery(args, { db: connectionFor(ctx) });
}
