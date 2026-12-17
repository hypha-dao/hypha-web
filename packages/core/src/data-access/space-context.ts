import 'server-only';

import {
  discardSpaceContextSectionSuggestion as discardSpaceContextSectionSuggestionQuery,
  getSpaceContextSection as getSpaceContextSectionQuery,
  listSpaceContextSections as listSpaceContextSectionsQuery,
  saveSpaceContextSectionDraft as saveSpaceContextSectionDraftQuery,
  setSpaceContextSectionChatRoom as setSpaceContextSectionChatRoomQuery,
  setSpaceContextSectionRemovalSuggested as setSpaceContextSectionRemovalSuggestedQuery,
  suggestSpaceContextSection as suggestSpaceContextSectionQuery,
  updateSpaceContextSection as updateSpaceContextSectionQuery,
  syncSpaceContextProposalStatuses as syncSpaceContextProposalStatusesQuery,
} from '../space-context/server';
import { connectionFor } from './connection';
import type { DataRequest } from './types';

/** Official Compass sections of one space, plus suggested additions and removed ones. */
export function listSpaceContextSections(
  request: DataRequest,
  input: Parameters<typeof listSpaceContextSectionsQuery>[0],
) {
  return listSpaceContextSectionsQuery(input, {
    db: connectionFor(request),
  });
}

/** One Compass section of a checked space, including a removed one that can be restored. */
export function getSpaceContextSection(
  request: DataRequest,
  input: Parameters<typeof getSpaceContextSectionQuery>[0],
) {
  return getSpaceContextSectionQuery(input, { db: connectionFor(request) });
}

/** Align Compass card status with the linked Agreements proposal on-chain. */
export function syncSpaceContextProposalStatuses(
  request: DataRequest,
  input: Parameters<typeof syncSpaceContextProposalStatusesQuery>[0],
) {
  return syncSpaceContextProposalStatusesQuery(input, {
    db: connectionFor(request),
  });
}

/** Write the working draft of a Compass section. The ratified text is untouched. */
export function saveSpaceContextSectionDraft(
  request: DataRequest,
  input: Parameters<typeof saveSpaceContextSectionDraftQuery>[0],
) {
  return saveSpaceContextSectionDraftQuery(input, {
    db: connectionFor(request),
  });
}

/** Suggest a new Compass section, or restoring one a passed proposal removed. */
export function suggestSpaceContextSection(
  request: DataRequest,
  input: Parameters<typeof suggestSpaceContextSectionQuery>[0],
) {
  return suggestSpaceContextSectionQuery(input, {
    db: connectionFor(request),
  });
}

/** Suggest removing a Compass section from the official set, or withdraw that suggestion. */
export function setSpaceContextSectionRemovalSuggested(
  request: DataRequest,
  input: Parameters<typeof setSpaceContextSectionRemovalSuggestedQuery>[0],
) {
  return setSpaceContextSectionRemovalSuggestedQuery(input, {
    db: connectionFor(request),
  });
}

/** Write the working draft and/or the removal flag, in one transaction when both are given. */
export function updateSpaceContextSection(
  request: DataRequest,
  input: Parameters<typeof updateSpaceContextSectionQuery>[0],
) {
  return updateSpaceContextSectionQuery(input, {
    db: connectionFor(request),
  });
}

/** Withdraw a suggested Compass addition (delete a never-ratified one, or leave a restore removed). */
export function discardSpaceContextSectionSuggestion(
  request: DataRequest,
  input: Parameters<typeof discardSpaceContextSectionSuggestionQuery>[0],
) {
  return discardSpaceContextSectionSuggestionQuery(input, {
    db: connectionFor(request),
  });
}

/** Keep the first discussion room stored for a Compass section (first writer wins). */
export function setSpaceContextSectionChatRoom(
  request: DataRequest,
  input: Parameters<typeof setSpaceContextSectionChatRoomQuery>[0],
) {
  return setSpaceContextSectionChatRoomQuery(input, {
    db: connectionFor(request),
  });
}
