/**
 * Ratchet: the exported functions of a core `server/actions.ts` that do NOT yet call
 * `requireSignedInPerson` as their first statement. The list may only shrink: a new action
 * must start with the guard, and an action that gains it must be removed from this list.
 * Each module that owns a list entry follows in its own change.
 */
export const UNGUARDED_ACTIONS: readonly string[] = [
  'coherence/server/actions.ts::createCoherenceAction',
  'coherence/server/actions.ts::updateCoherenceBySlugAction',
  'coherence/server/actions.ts::deleteCoherenceBySlugAction',
  'coherence/server/actions.ts::ensureSignalRoomAction',
  'coherence/server/actions.ts::updateCoherenceSignalBySlugAction',
  'coherence/server/actions.ts::patchCoherenceTaskBySlugAction',
  'coherence/server/actions.ts::mergeCoherenceTagsAction',
  'coherence/server/actions.ts::acknowledgeCoherenceAssignmentAction',
  'coherence/server/actions.ts::upvoteCoherenceAction',
  'coherence/server/actions.ts::removeCoherenceUpvoteAction',
  'coherence/server/actions.ts::getMySignalVotingPowerAction',
  'coherence/server/actions.ts::getSignalWorkflowConfigAction',
  'coherence/server/actions.ts::updateSignalWorkflowConfigAction',
  'governance/server/actions.ts::findExchangeDepositEscrowIdsBySpaceIdAction',
  'governance/server/actions.ts::deleteChangeEntryMethodBySlugAction',
  'governance/server/actions.ts::getTokenUpdateByAddressAction',
  'governance/server/actions.ts::getTokenUpdateByDocumentIdAction',
  'governance/server/actions.ts::getTokenUpdateForSpaceTokenAddressAction',
  'matrix/server/actions.ts::createMatrixUserLinkAction',
  'matrix/server/actions.ts::updateEncryptedAccessTokenAction',
  'matrix/server/actions.ts::getMatrixUserLinkAction',
  'matrix/server/actions.ts::getAdminUserNameAction',
  'matrix/server/actions.ts::getMatrixUserIdsByPrivySubsAction',
  'matrix/server/actions.ts::getMatrixUserIdsByPersonIdsAction',
  'matrix/server/actions.ts::getLinkByMatrixUserIdAction',
  'matrix/server/actions.ts::renameGroupRoomAction',
  'matrix/server/actions.ts::archiveGroupRoomAction',
  'matrix/server/actions.ts::unarchiveGroupRoomAction',
  'matrix/server/actions.ts::listBoundChatRoomIdsAmongAction',
  'people/server/actions.ts::getPersonById',
  'people/server/actions.ts::listTransferRecipientPeople',
  'people/server/actions.ts::getPersonBySub',
  'people/server/actions.ts::getPeopleBySubs',
  'schedule/server/actions.ts::createScheduledItemAction',
  'schedule/server/actions.ts::updateScheduledItemAction',
  'schedule/server/actions.ts::deleteScheduledItemAction',
];
