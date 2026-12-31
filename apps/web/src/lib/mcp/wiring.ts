import 'server-only';
import { headers } from 'next/headers';
import { after } from 'next/server';
import { checkRateLimit } from '@vercel/firewall';
import {
  commentCompassSection,
  commentSignal,
  createCompassSection,
  createQuestDraft,
  createSignal,
  getDeal,
  getPipelineConfig,
  listDeals,
  patchDeal,
  removeDeal,
  writeDeal,
  determineEnvironment,
  failure,
  findServedChannel,
  getAbsoluteAppUrl,
  getMyMembership,
  getCompassSection,
  getCompassSectionDiscussion,
  getMyVote,
  getQuest,
  getQuestDraft,
  getQuestTask,
  listQuestDrafts,
  getSignal,
  getSignalDiscussion,
  getSpace,
  getSpaceDhoPath,
  signalPath,
  spaceQuestDetailPath,
  spaceCoreContributorDetailHref,
  listProposals,
  listQuests,
  listQuestTasks,
  listCompassSections,
  listMembers,
  listChats,
  listChatMessages,
  listSignals,
  listSpaces,
  listCoreContributors,
  listCoreContributorUpdates,
  mcpClientOrigin,
  patchQuest,
  patchQuestDraft,
  patchQuestTask,
  postQuestUpdate,
  postCoreContributorUpdate,
  listProposalDraftTypes,
  listProposalDrafts,
  getProposalDraft,
  createProposalDraft,
  updateProposalDraft,
  deleteProposalDraft,
  isProposalDraftTypeKey,
  proposalDraftResumePath,
  removeQuest,
  removeQuestDraft,
  recordSignalUpvoteOnChain,
  resolveCaller,
  bindCallerToChannel,
  resolveChannelAccess,
  updateSignal,
  voteSignals,
  writeQuestTask,
  updateCompassSection,
  deleteCompassSection,
  type Failure,
  type SignalVoteMirrorEvent,
  type Caller,
  type WriteRateLimiter,
} from '@hypha-platform/core/server';
import { createRateSlot } from '../authorize-request';
import {
  createFirewallWriteRateLimiter,
  questDraftWindows,
  questEditWindows,
  questTaskWindows,
  questUpdateWindows,
  signalCommentWindows,
  signalCreateWindows,
  signalUpdateWindows,
  signalVoteWindows,
  compassCreateWindows,
  compassEditWindows,
  compassCommentWindows,
  pipelineCreateWindows,
  pipelineEditWindows,
  coreContributorUpdateWindows,
  proposalDraftWindows,
  type FirewallWindow,
} from '../write-rate-limit';
import {
  authServerGrantableScopes,
  isAuthServerResourceEnabled,
} from '../../app/(auth)/auth/_lib/server';
import { getMcpConfig } from './instance';
import { createMcpRequestHandlers } from './request-handler';
import { voteMirrorFor } from './vote-mirror';

/**
 * The one place that wires the hosted MCP server into the app: configuration, the feature
 * functions with the caller's context, and the real links. Route files import the handlers from
 * here. No database handle passes through: features reach data through the data-access boundary.
 */
// A coarse per-instance safety net; the platform firewall rule is the real flood control.
const slot = createRateSlot({ limit: 120, windowMs: 60_000 });

// Writes have their own, much tighter budget per person (#2744): firewall rules where configured
// in production, else in memory per instance. Built on first use, so the environment is read at
// run time.
const limiters = new Map<string, WriteRateLimiter>();
function limiterFor(
  name: string,
  windows: (env: Record<string, string | undefined>) => FirewallWindow[],
): WriteRateLimiter {
  let limiter = limiters.get(name);
  if (!limiter) {
    limiter = createFirewallWriteRateLimiter(windows(process.env), {
      check: checkRateLimit,
      requestHeaders: headers,
      production: process.env.NODE_ENV === 'production',
    });
    limiters.set(name, limiter);
  }
  return limiter;
}
const getSignalCreateLimiter = () =>
  limiterFor('signals.create', signalCreateWindows);
const getSignalVoteLimiter = () =>
  limiterFor('signals.vote', signalVoteWindows);
const getSignalUpdateLimiter = () =>
  limiterFor('signals.update', signalUpdateWindows);
const getSignalCommentLimiter = () =>
  limiterFor('signals.comment', signalCommentWindows);
const getQuestDraftLimiter = () =>
  limiterFor('quests.draft', questDraftWindows);
const getQuestUpdateLimiter = () =>
  limiterFor('quests.update', questUpdateWindows);
const getQuestTaskLimiter = () => limiterFor('quests.task', questTaskWindows);
const getQuestEditLimiter = () => limiterFor('quests.edit', questEditWindows);
const getCompassCreateLimiter = () =>
  limiterFor('compass.create', compassCreateWindows);
const getCompassEditLimiter = () =>
  limiterFor('compass.edit', compassEditWindows);
const getCompassCommentLimiter = () =>
  limiterFor('compass.comment', compassCommentWindows);
const getPipelineCreateLimiter = () =>
  limiterFor('pipeline.create', pipelineCreateWindows);
const getPipelineEditLimiter = () =>
  limiterFor('pipeline.edit', pipelineEditWindows);
const getCoreContributorUpdateLimiter = () =>
  limiterFor('core-contributors.update', coreContributorUpdateWindows);
const getProposalDraftLimiter = () =>
  limiterFor('proposals.draft', proposalDraftWindows);

/**
 * The Matrix environment of the person's account link: that of the configured MCP host, never of
 * the request. Null when the host is not a known one (then nobody has a link here).
 */
function matrixEnvironment() {
  const origin = getMcpConfig().active?.origin;
  return (origin && determineEnvironment(origin)) || null;
}

/**
 * The on-chain record of a vote: sent by the server relayer after the response (best effort; the
 * vote is already stored and the relayer logs and swallows its own errors).
 */
function scheduleVoteMirror(event: SignalVoteMirrorEvent) {
  after(() => recordSignalUpvoteOnChain(event));
}

const voteDeps = (channel: { publishVotesOnChain: boolean }) => ({
  rateLimiter: getSignalVoteLimiter(),
  mirror: voteMirrorFor(channel, scheduleVoteMirror),
});

/**
 * The edge names the path: an AI client through the authorization server. A write is always
 * attributed to a client; a token without one is refused, as the features do.
 */
function writeContext(
  caller: Extract<Caller, { kind: 'user' }>,
  channelId: string,
) {
  const clientId = caller.via?.clientId?.trim();
  if (!clientId) return null;
  return {
    actor: caller,
    channelId,
    origin: mcpClientOrigin({
      clientId,
      clientName: caller.via?.clientName ?? null,
    }),
  };
}

/**
 * The environment of the channel sources requests read: production, named on purpose (K120). The
 * hosted MCP server runs in production only; the Hypha channel keeps the app's own database
 * whatever this says (a preview keeps its branch database).
 */
const SOURCE_ENVIRONMENT = 'production';

/**
 * The channel a URL names, when it is served: the channel can be (active, an active main source)
 * and its MCP resource row is enabled on the authorization server. Both read on every request,
 * never cached (D4, D6), at once.
 */
export async function findServedMcpChannel(input: {
  slug: string;
  resource: string;
}) {
  const [channel, enabled] = await Promise.all([
    findServedChannel({ slug: input.slug, environment: SOURCE_ENVIRONMENT }),
    isAuthServerResourceEnabled(input.resource),
  ]);
  return channel && enabled ? channel : null;
}

const notAllowed = (): Failure =>
  failure('forbidden', 'This app was not allowed to write.');

export const mcpHandlers = createMcpRequestHandlers({
  getConfig: getMcpConfig,
  resolve: (claims) => resolveCaller(claims),
  // The request passed the token, channel, grant and consent checks: a person with no row in the
  // channel's database yet gets one now (K155), read-only tokens included (the row grants nothing).
  bindPerson: (caller, channelId) =>
    bindCallerToChannel(caller, channelId, { onMissing: 'create' }),
  grantableScopes: authServerGrantableScopes,
  // Read on every request, never cached (D4, D6); the source environment is named (K120).
  findServedChannel: findServedMcpChannel,
  resolveChannel: (input) =>
    resolveChannelAccess({ ...input, environment: SOURCE_ENVIRONMENT }),
  // Every feature runs in the channel the request resolved to: its id picks the data source.
  featuresFor: (channel) => {
    const channelId = channel.id;
    return {
      listSpaces: (input, caller) =>
        listSpaces(input, { actor: caller, channelId }),
      getSpace: (input, caller) =>
        getSpace(input, { actor: caller, channelId }),
      listProposals: (input, caller) =>
        listProposals(input, { actor: caller, channelId }),
      listSignals: (input, caller) =>
        listSignals(
          input,
          { actor: caller, channelId },
          { environment: matrixEnvironment() },
        ),
      getSignal: (input, caller) =>
        getSignal(input, { actor: caller, channelId }),
      getSignalDiscussion: (input, caller) =>
        getSignalDiscussion(
          input,
          { actor: caller, channelId },
          { environment: matrixEnvironment() },
        ),
      listQuests: (input, caller) =>
        listQuests(input, { actor: caller, channelId }),
      getQuest: (input, caller) =>
        getQuest(input, { actor: caller, channelId }),
      listQuestTasks: (input, caller) =>
        listQuestTasks(input, { actor: caller, channelId }),
      getQuestTask: (input, caller) =>
        getQuestTask(input, { actor: caller, channelId }),
      listQuestDrafts: (input, caller) =>
        listQuestDrafts(input, { actor: caller, channelId }),
      getQuestDraft: (input, caller) =>
        getQuestDraft(input, { actor: caller, channelId }),
      getMyVote: ({ spaceSlug, documentSlug }, caller) =>
        getMyVote({ spaceSlug, documentSlug }, { actor: caller, channelId }),
      getMyMembership: ({ spaceSlug }, caller) =>
        getMyMembership({ spaceSlug }, { actor: caller, channelId }),
      listMembers: (input, caller) =>
        listMembers(input, { actor: caller, channelId }),
      listChats: (input, caller) =>
        listChats(
          input,
          { actor: caller, channelId },
          {
            environment: matrixEnvironment(),
          },
        ),
      listChatMessages: (input, caller) =>
        listChatMessages(
          input,
          { actor: caller, channelId },
          {
            environment: matrixEnvironment(),
          },
        ),
      listCompassSections: (input, caller) =>
        listCompassSections(input, { actor: caller, channelId }),
      getCompassSection: (input, caller) =>
        getCompassSection(input, { actor: caller, channelId }),
      getCompassSectionDiscussion: (input, caller) =>
        getCompassSectionDiscussion(
          input,
          { actor: caller, channelId },
          { environment: matrixEnvironment() },
        ),
      createSignal: async (input, caller) => {
        const ctx = writeContext(caller, channelId);
        if (!ctx) return notAllowed();
        return createSignal(input, ctx, {
          rateLimiter: getSignalCreateLimiter(),
          vote: voteDeps(channel),
          discussion: {
            environment: matrixEnvironment(),
            keepAlive: (work) => after(work),
          },
        });
      },
      updateSignal: async (input, caller) => {
        const ctx = writeContext(caller, channelId);
        if (!ctx) return notAllowed();
        return updateSignal(input, ctx, {
          rateLimiter: getSignalUpdateLimiter(),
        });
      },
      voteSignals: async (input, caller) => {
        const ctx = writeContext(caller, channelId);
        if (!ctx) return notAllowed();
        return voteSignals(input, ctx, voteDeps(channel));
      },
      commentSignal: async (input, caller) => {
        const ctx = writeContext(caller, channelId);
        if (!ctx) return notAllowed();
        return commentSignal(input, ctx, {
          rateLimiter: getSignalCommentLimiter(),
          environment: matrixEnvironment(),
          keepAlive: (work) => after(work),
        });
      },
      createQuestDraft: async (input, caller) => {
        const ctx = writeContext(caller, channelId);
        if (!ctx) return notAllowed();
        return createQuestDraft(input, ctx, {
          rateLimiter: getQuestDraftLimiter(),
        });
      },
      updateQuestDraft: async (input, caller) => {
        const ctx = writeContext(caller, channelId);
        if (!ctx) return notAllowed();
        return patchQuestDraft(input, ctx, {
          rateLimiter: getQuestDraftLimiter(),
        });
      },
      deleteQuestDraft: async (input, caller) => {
        const ctx = writeContext(caller, channelId);
        if (!ctx) return notAllowed();
        return removeQuestDraft(input, ctx, {
          rateLimiter: getQuestDraftLimiter(),
        });
      },
      postQuestUpdate: async (input, caller) => {
        const ctx = writeContext(caller, channelId);
        if (!ctx) return notAllowed();
        return postQuestUpdate(input, ctx, {
          rateLimiter: getQuestUpdateLimiter(),
        });
      },
      createQuestTask: async (input, caller) => {
        const ctx = writeContext(caller, channelId);
        if (!ctx) return notAllowed();
        return writeQuestTask(input, ctx, {
          rateLimiter: getQuestTaskLimiter(),
        });
      },
      updateQuestTask: async (input, caller) => {
        const ctx = writeContext(caller, channelId);
        if (!ctx) return notAllowed();
        return patchQuestTask(input, ctx, {
          rateLimiter: getQuestTaskLimiter(),
        });
      },
      updateQuest: async (input, caller) => {
        const ctx = writeContext(caller, channelId);
        if (!ctx) return notAllowed();
        return patchQuest(input, ctx, {
          rateLimiter: getQuestEditLimiter(),
        });
      },
      deleteQuest: async (input, caller) => {
        const ctx = writeContext(caller, channelId);
        if (!ctx) return notAllowed();
        return removeQuest(input, ctx, {
          rateLimiter: getQuestEditLimiter(),
        });
      },
      createCompassSection: async (input, caller) => {
        const ctx = writeContext(caller, channelId);
        if (!ctx) return notAllowed();
        return createCompassSection(input, ctx, {
          rateLimiter: getCompassCreateLimiter(),
        });
      },
      updateCompassSection: async (input, caller) => {
        const ctx = writeContext(caller, channelId);
        if (!ctx) return notAllowed();
        return updateCompassSection(input, ctx, {
          rateLimiter: getCompassEditLimiter(),
        });
      },
      deleteCompassSection: async (input, caller) => {
        const ctx = writeContext(caller, channelId);
        if (!ctx) return notAllowed();
        return deleteCompassSection(input, ctx, {
          rateLimiter: getCompassEditLimiter(),
        });
      },
      commentCompassSection: async (input, caller) => {
        const ctx = writeContext(caller, channelId);
        if (!ctx) return notAllowed();
        return commentCompassSection(input, ctx, {
          rateLimiter: getCompassCommentLimiter(),
          environment: matrixEnvironment(),
          keepAlive: (work) => after(work),
        });
      },
      listDeals: (input, caller) =>
        listDeals(input, { actor: caller, channelId }),
      getDeal: (input, caller) => getDeal(input, { actor: caller, channelId }),
      getPipelineConfig: (input, caller) =>
        getPipelineConfig(input, { actor: caller, channelId }),
      createDeal: async (input, caller) => {
        const ctx = writeContext(caller, channelId);
        if (!ctx) return notAllowed();
        return writeDeal(input, ctx, {
          rateLimiter: getPipelineCreateLimiter(),
        });
      },
      updateDeal: async (input, caller) => {
        const ctx = writeContext(caller, channelId);
        if (!ctx) return notAllowed();
        return patchDeal(input, ctx, {
          rateLimiter: getPipelineEditLimiter(),
        });
      },
      deleteDeal: async (input, caller) => {
        const ctx = writeContext(caller, channelId);
        if (!ctx) return notAllowed();
        return removeDeal(input, ctx, {
          rateLimiter: getPipelineEditLimiter(),
        });
      },
      listCoreContributors: (input, caller) =>
        listCoreContributors(input, { actor: caller, channelId }),
      listCoreContributorUpdates: (input, caller) =>
        listCoreContributorUpdates(input, { actor: caller, channelId }),
      postCoreContributorUpdate: async (input, caller) => {
        const ctx = writeContext(caller, channelId);
        if (!ctx) return notAllowed();
        return postCoreContributorUpdate(input, ctx, {
          rateLimiter: getCoreContributorUpdateLimiter(),
        });
      },
      listProposalDraftTypes: (input, caller) =>
        listProposalDraftTypes(input, { actor: caller, channelId }),
      listProposalDrafts: (input, caller) =>
        listProposalDrafts(input, { actor: caller, channelId }),
      getProposalDraft: (input, caller) =>
        getProposalDraft(input, { actor: caller, channelId }),
      // Proposal drafts only: nothing here creates a proposal or sends a transaction.
      createProposalDraft: async (input, caller) => {
        const ctx = writeContext(caller, channelId);
        if (!ctx) return notAllowed();
        return createProposalDraft(input, ctx, {
          rateLimiter: getProposalDraftLimiter(),
        });
      },
      updateProposalDraft: async (input, caller) => {
        const ctx = writeContext(caller, channelId);
        if (!ctx) return notAllowed();
        return updateProposalDraft(input, ctx, {
          rateLimiter: getProposalDraftLimiter(),
        });
      },
      deleteProposalDraft: async (input, caller) => {
        const ctx = writeContext(caller, channelId);
        if (!ctx) return notAllowed();
        return deleteProposalDraft(input, ctx, {
          rateLimiter: getProposalDraftLimiter(),
        });
      },
    };
  },
  spaceUrl: (slug) => getAbsoluteAppUrl(getSpaceDhoPath(slug, 'overview')),
  proposalUrl: (spaceSlug, proposalSlug) =>
    getAbsoluteAppUrl(
      getSpaceDhoPath(
        spaceSlug,
        `agreements/proposal/${encodeURIComponent(proposalSlug)}`,
      ),
    ),
  signalUrl: (spaceSlug, signalSlug) =>
    getAbsoluteAppUrl(signalPath('en', spaceSlug, signalSlug)),
  questDraftUrl: (spaceSlug, draftId) =>
    getAbsoluteAppUrl(
      `${getSpaceDhoPath(spaceSlug, 'quests/new')}?draft=${encodeURIComponent(
        String(draftId),
      )}`,
    ),
  personUrl: (personSlug) =>
    getAbsoluteAppUrl(`/en/profile/${encodeURIComponent(personSlug)}`),
  chatUrl: (roomId, messageId) => {
    const params = new URLSearchParams();
    params.set('chat', roomId);
    if (messageId) params.set('msg', messageId);
    return getAbsoluteAppUrl(`/en/messages?${params.toString()}`);
  },
  questUrl: (spaceSlug, questSlug) =>
    getAbsoluteAppUrl(
      getSpaceDhoPath(spaceSlug, spaceQuestDetailPath(questSlug)),
    ),
  questTaskUrl: (spaceSlug, questSlug, taskSlug) =>
    getAbsoluteAppUrl(
      getSpaceDhoPath(
        spaceSlug,
        spaceQuestDetailPath(questSlug, 'tasks', encodeURIComponent(taskSlug)),
      ),
    ),
  compassUrl: (spaceSlug, sectionKey) =>
    getAbsoluteAppUrl(
      `${getSpaceDhoPath(spaceSlug, 'compass')}${
        sectionKey ? `?section=${encodeURIComponent(sectionKey)}` : ''
      }`,
    ),
  compassProposeUrl: (spaceSlug, sectionKeys) =>
    getAbsoluteAppUrl(
      `${getSpaceDhoPath(spaceSlug, 'compass/create')}${
        sectionKeys && sectionKeys.length > 0
          ? `?sections=${encodeURIComponent(sectionKeys.join(','))}`
          : ''
      }`,
    ),
  pipelineUrl: (spaceSlug) =>
    getAbsoluteAppUrl(getSpaceDhoPath(spaceSlug, 'pipeline')),
  dealUrl: (spaceSlug, dealId) =>
    getAbsoluteAppUrl(
      getSpaceDhoPath(
        spaceSlug,
        `pipeline/deal/${encodeURIComponent(String(dealId))}`,
      ),
    ),
  coreContributorUrl: (spaceSlug, personSlug) =>
    getAbsoluteAppUrl(
      spaceCoreContributorDetailHref('en', spaceSlug, personSlug),
    ),
  proposalDraftUrl: (spaceSlug, proposalType, draftId) =>
    getAbsoluteAppUrl(
      getSpaceDhoPath(
        spaceSlug,
        isProposalDraftTypeKey(proposalType)
          ? proposalDraftResumePath(proposalType, draftId)
          : 'agreements',
      ),
    ),
  slot,
  // A write that outlives the tool deadline is still watched after the response, so its outcome
  // is logged; `after` keeps the function alive until then.
  keepAlive: (work) => after(work),
});
