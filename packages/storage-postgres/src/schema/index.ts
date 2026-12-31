import { memberships } from './membership';
import { people } from './people';
import { spaces } from './space';
import { documents } from './document';
import { spacesRelations } from './space.relations';
import { membershipRelation } from './membership.relations';
import { peopleRelations } from './people.relations';
import { documentRelation } from './document.relations';
import { tokenRelations, tokens } from './tokens';
import { eventRelations } from './event.relations';
import { events } from './event';
import { transfers } from './transfers';
import { coherences } from './coherence';
import { coherenceUpvotes } from './coherence-upvotes';
import { matrixUserLinks } from './matrix-user-link';
import { tokenUpdates, tokenUpdateRelations } from './token-updates';
import {
  energyCommunities,
  energyCommunitiesRelations,
} from './energy-community';
import { bankCustomers } from './bank-customer';
import {
  spaceCallRecordings,
  spaceCallTranscripts,
  spaceDiscussionSummaries,
} from './call-artifacts';
import {
  signalOrchestratorCooldowns,
  signalOrchestratorDispatches,
  signalOrchestratorQueue,
} from './signal-orchestrator';
import {
  spaceScheduledItems,
  spaceScheduledItemReminderDispatches,
  spaceScheduledItemInvitationDispatches,
} from './space-scheduled-item';
import { deals } from './deal';
import { pipelineSavedViews } from './pipeline-saved-view';
import { pipelineUserSettings } from './pipeline-user-settings';
import { spaceApiKeys } from './space-api-key';
import { integrationClients } from './integration-client';
import { integrationGrants } from './integration-grant';
import { notificationProcessedEvents } from './notification-processed-events';
import { spaceMemberInvites } from './space-member-invite';
import {
  spaceContextAgentMemories,
  spaceContextSectionMessages,
  spaceContextSections,
} from './space-context';
import {
  spaceQuests,
  spaceQuestDrafts,
  spaceQuestMilestones,
  spaceQuestMembers,
  spaceQuestDeliverables,
  spaceQuestUpdates,
  spaceQuestTasks,
  spaceQuestTaskAssignees,
  spaceQuestTaskChecklistItems,
  spaceQuestTaskActivity,
} from './space-quests';
import {
  spaceCoreContributors,
  spaceCoreContributorUpdates,
} from './space-core-contributors';
import { proposalDrafts } from './proposal-drafts';
import { channels } from './channels';
import { clientProfiles } from './client-profiles';
import { channelSources } from './channel-sources';
import { controlPlaneAudit } from './control-plane-audit';
import { controlPlaneSecrets } from './control-plane-secrets';
import { channelClientGrants } from './channel-client-grants';
import { channelInclusions, channelShares } from './channel-shares';
import { investorBankTransfers } from './investor-bank-transfers';
import { appOperations } from './app-operations';
import { spaceOwners, spaceSlugs } from './space-index';
import { referralCodes, rsvpEvents, rsvpRegistrations } from './rsvp';

export { SPACE_FLAGS } from './flags';
export { CATEGORIES } from './categories';
// TODO: Re-enable once coherence statuses are finalised and the enum is stable
// export { COHERENCE_STATUSES } from './coherence-statuses';

export * from './document';
export * from './membership';
export * from './people';
export * from './rsvp';
export * from './space';
export * from './tokens';
export * from './event';
export * from './transfers';
export * from './coherence';
export * from './origin';
export * from './coherence-upvotes';
export * from './matrix-user-link';
export * from './token-updates';
export * from './energy-community';
export * from './bank-customer';
export * from './call-artifacts';
export * from './signal-orchestrator';
export * from './space-scheduled-item';
export * from './deal';
export * from './pipeline-saved-view';
export * from './pipeline-user-settings';
export * from './space-api-key';
export * from './integration-client';
export * from './integration-grant';
export * from './notification-processed-events';
export * from './space-member-invite';
export * from './space-context';
export * from './space-quests';
export * from './space-core-contributors';
export * from './proposal-drafts';
export * from './channels';
export * from './client-profiles';
export * from './channel-sources';
export * from './control-plane-audit';
export * from './control-plane-secrets';
export * from './channel-client-grants';
export * from './channel-shares';
export * from './investor-bank-transfers';
export * from './app-operations';
export * from './space-index';

export const schema = {
  documents,
  memberships,
  people,
  spaces,
  spacesRelations,
  membershipRelation,
  peopleRelations,
  documentRelation,
  tokens,
  tokenRelations,
  events,
  eventRelations,
  transfers,
  coherences,
  coherenceUpvotes,
  matrixUserLinks,
  tokenUpdates,
  tokenUpdateRelations,
  energyCommunities,
  energyCommunitiesRelations,
  bankCustomers,
  spaceCallRecordings,
  spaceCallTranscripts,
  spaceDiscussionSummaries,
  signalOrchestratorQueue,
  signalOrchestratorCooldowns,
  signalOrchestratorDispatches,
  spaceScheduledItems,
  spaceScheduledItemReminderDispatches,
  spaceScheduledItemInvitationDispatches,
  deals,
  pipelineSavedViews,
  pipelineUserSettings,
  spaceApiKeys,
  integrationClients,
  integrationGrants,
  notificationProcessedEvents,
  spaceMemberInvites,
  spaceContextSections,
  spaceContextSectionMessages,
  spaceContextAgentMemories,
  spaceQuests,
  spaceQuestDrafts,
  spaceQuestMilestones,
  spaceQuestMembers,
  spaceQuestDeliverables,
  spaceQuestUpdates,
  spaceQuestTasks,
  spaceQuestTaskAssignees,
  spaceQuestTaskChecklistItems,
  spaceQuestTaskActivity,
  spaceCoreContributors,
  spaceCoreContributorUpdates,
  proposalDrafts,
  channels,
  clientProfiles,
  channelSources,
  controlPlaneAudit,
  controlPlaneSecrets,
  channelClientGrants,
  channelShares,
  channelInclusions,
  investorBankTransfers,
  appOperations,
  spaceSlugs,
  spaceOwners,
  rsvpEvents,
  rsvpRegistrations,
  referralCodes,
};
