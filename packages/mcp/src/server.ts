import { McpServer } from '@modelcontextprotocol/server';
import {
  DESCRIPTIONS_VERSION,
  SERVER_INSTRUCTIONS,
  SERVER_NAME,
  SERVER_TITLE,
  TOOL_ORDER,
  type ToolName,
} from './descriptions';
import type { McpDeps } from './deps';
import { registerCreateSignal } from './tools/create-signal';
import { registerUpdateSignal } from './tools/update-signal';
import { registerVoteSignal } from './tools/vote-signal';
import { registerCommentSignal } from './tools/comment-signal';
import { registerCreateQuestDraft } from './tools/create-quest-draft';
import { registerListQuestDrafts } from './tools/list-quest-drafts';
import { registerGetQuestDraft } from './tools/get-quest-draft';
import { registerUpdateQuestDraft } from './tools/update-quest-draft';
import { registerDeleteQuestDraft } from './tools/delete-quest-draft';
import { registerPostQuestUpdate } from './tools/post-quest-update';
import { registerCreateQuestTask } from './tools/create-quest-task';
import { registerUpdateQuestTask } from './tools/update-quest-task';
import { registerUpdateQuest } from './tools/update-quest';
import { registerDeleteQuest } from './tools/delete-quest';
import { registerGetSignalDiscussion } from './tools/get-signal-discussion';
import { registerGetQuest } from './tools/get-quest';
import { registerListQuestTasks } from './tools/list-quest-tasks';
import { registerGetQuestTask } from './tools/get-quest-task';
import { registerGetSignal } from './tools/get-signal';
import { registerGetSpace } from './tools/get-space';
import { registerGetMyMembership } from './tools/get-my-membership';
import { registerGetMyVote } from './tools/get-my-vote';
import { registerListProposals } from './tools/list-proposals';
import { registerListQuests } from './tools/list-quests';
import { registerListSignals } from './tools/list-signals';
import { registerListSpaces } from './tools/list-spaces';
import { registerListMembers } from './tools/list-members';
import { registerListChats } from './tools/list-chats';
import { registerListChatMessages } from './tools/list-chat-messages';
import { registerListCompassSections } from './tools/list-compass-sections';
import { registerGetCompassSection } from './tools/get-compass-section';
import { registerGetCompassSectionDiscussion } from './tools/get-compass-section-discussion';
import { registerCreateCompassSection } from './tools/create-compass-section';
import { registerUpdateCompassSection } from './tools/update-compass-section';
import { registerDeleteCompassSection } from './tools/delete-compass-section';
import { registerCommentCompassSection } from './tools/comment-compass-section';
import { registerGetPipelineConfig } from './tools/get-pipeline-config';
import { registerListDeals } from './tools/list-deals';
import { registerGetDeal } from './tools/get-deal';
import { registerCreateDeal } from './tools/create-deal';
import { registerUpdateDeal } from './tools/update-deal';
import { registerDeleteDeal } from './tools/delete-deal';
import { registerListCoreContributors } from './tools/list-core-contributors';
import { registerListCoreContributorUpdates } from './tools/list-core-contributor-updates';
import { registerPostCoreContributorUpdate } from './tools/post-core-contributor-update';
import { registerListProposalTypes } from './tools/list-proposal-types';
import { registerListProposalDrafts } from './tools/list-proposal-drafts';
import { registerGetProposalDraft } from './tools/get-proposal-draft';
import { registerCreateProposalDraft } from './tools/create-proposal-draft';
import { registerUpdateProposalDraft } from './tools/update-proposal-draft';
import { registerDeleteProposalDraft } from './tools/delete-proposal-draft';
import { registerAgentGuide } from './register-guide';

const REGISTRARS: Record<ToolName, (server: McpServer, deps: McpDeps) => void> =
  {
    hypha_list_spaces: registerListSpaces,
    hypha_get_space: registerGetSpace,
    hypha_list_proposals: registerListProposals,
    hypha_get_my_vote: registerGetMyVote,
    hypha_get_my_membership: registerGetMyMembership,
    hypha_list_members: registerListMembers,
    hypha_list_chats: registerListChats,
    hypha_list_chat_messages: registerListChatMessages,
    hypha_list_signals: registerListSignals,
    hypha_get_signal: registerGetSignal,
    hypha_get_signal_discussion: registerGetSignalDiscussion,
    hypha_list_quests: registerListQuests,
    hypha_get_quest: registerGetQuest,
    hypha_list_quest_tasks: registerListQuestTasks,
    hypha_get_quest_task: registerGetQuestTask,
    hypha_list_quest_drafts: registerListQuestDrafts,
    hypha_get_quest_draft: registerGetQuestDraft,
    hypha_list_compass_sections: registerListCompassSections,
    hypha_get_compass_section: registerGetCompassSection,
    hypha_get_compass_section_discussion: registerGetCompassSectionDiscussion,
    hypha_get_pipeline_config: registerGetPipelineConfig,
    hypha_list_deals: registerListDeals,
    hypha_get_deal: registerGetDeal,
    hypha_list_core_contributors: registerListCoreContributors,
    hypha_list_core_contributor_updates: registerListCoreContributorUpdates,
    hypha_create_signal: registerCreateSignal,
    hypha_update_signal: registerUpdateSignal,
    hypha_vote_signal: registerVoteSignal,
    hypha_comment_signal: registerCommentSignal,
    hypha_create_quest_draft: registerCreateQuestDraft,
    hypha_update_quest_draft: registerUpdateQuestDraft,
    hypha_delete_quest_draft: registerDeleteQuestDraft,
    hypha_post_quest_update: registerPostQuestUpdate,
    hypha_create_quest_task: registerCreateQuestTask,
    hypha_update_quest_task: registerUpdateQuestTask,
    hypha_update_quest: registerUpdateQuest,
    hypha_delete_quest: registerDeleteQuest,
    hypha_create_compass_section: registerCreateCompassSection,
    hypha_update_compass_section: registerUpdateCompassSection,
    hypha_delete_compass_section: registerDeleteCompassSection,
    hypha_comment_compass_section: registerCommentCompassSection,
    hypha_create_deal: registerCreateDeal,
    hypha_update_deal: registerUpdateDeal,
    hypha_delete_deal: registerDeleteDeal,
    hypha_post_core_contributor_update: registerPostCoreContributorUpdate,
    hypha_list_proposal_types: registerListProposalTypes,
    hypha_list_proposal_drafts: registerListProposalDrafts,
    hypha_get_proposal_draft: registerGetProposalDraft,
    hypha_create_proposal_draft: registerCreateProposalDraft,
    hypha_update_proposal_draft: registerUpdateProposalDraft,
    hypha_delete_proposal_draft: registerDeleteProposalDraft,
  };

/**
 * Tools that write, with the scope each needs. They are registered only while writes are switched
 * on (`McpDeps.writesEnabled`); the route answers a call without the scope with a step-up 403.
 */
export const WRITE_TOOL_SCOPES: Readonly<Partial<Record<ToolName, string>>> = {
  hypha_create_signal: 'signals:write',
  hypha_update_signal: 'signals:write',
  hypha_vote_signal: 'signals:write',
  hypha_comment_signal: 'signals:write',
  hypha_create_quest_draft: 'quests:write',
  hypha_update_quest_draft: 'quests:write',
  hypha_delete_quest_draft: 'quests:write',
  hypha_post_quest_update: 'quests:write',
  hypha_create_quest_task: 'quests:write',
  hypha_update_quest_task: 'quests:write',
  hypha_update_quest: 'quests:write',
  hypha_delete_quest: 'quests:write',
  hypha_create_compass_section: 'compass:write',
  hypha_update_compass_section: 'compass:write',
  hypha_delete_compass_section: 'compass:write',
  hypha_comment_compass_section: 'compass:write',
  hypha_create_deal: 'pipeline:write',
  hypha_update_deal: 'pipeline:write',
  hypha_delete_deal: 'pipeline:write',
  hypha_post_core_contributor_update: 'core-contributors:write',
  hypha_create_proposal_draft: 'proposals:write',
  hypha_update_proposal_draft: 'proposals:write',
  hypha_delete_proposal_draft: 'proposals:write',
};

/**
 * One server per request (the SDK handler calls the factory for every HTTP request), built
 * for exactly one resolved caller. Tools are registered in the fixed `TOOL_ORDER`, so
 * `tools/list` is deterministic (K34); write tools are left out entirely while writes are off. Cache hints are the conservative default on purpose:
 * `ttlMs: 0`, `cacheScope: 'private'` (every answer is per user).
 */
export function createHyphaMcpServer(deps: McpDeps): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, title: SERVER_TITLE, version: DESCRIPTIONS_VERSION },
    {
      instructions: SERVER_INSTRUCTIONS,
      // The tool, resource and prompt lists never change on a live connection (one server
      // per request), so a `subscriptions/listen` request has nothing to wait for and
      // ends at once (#2998).
      capabilities: {
        tools: { listChanged: false },
        resources: { listChanged: false },
        prompts: { listChanged: false },
      },
      cacheHints: {
        'tools/list': { ttlMs: 0, cacheScope: 'private' },
        'resources/list': { ttlMs: 0, cacheScope: 'private' },
        'prompts/list': { ttlMs: 0, cacheScope: 'private' },
      },
    },
  );
  for (const name of TOOL_ORDER) {
    if (WRITE_TOOL_SCOPES[name] && deps.writesEnabled !== true) continue;
    REGISTRARS[name](server, deps);
  }
  registerAgentGuide(server);
  return server;
}
