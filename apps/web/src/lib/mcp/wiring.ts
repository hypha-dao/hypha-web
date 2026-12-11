import 'server-only';
import { headers } from 'next/headers';
import { after } from 'next/server';
import { checkRateLimit } from '@vercel/firewall';
import {
  commentSignal,
  createQuestDraft,
  createSignal,
  determineEnvironment,
  failure,
  findChannelBySlug,
  getAbsoluteAppUrl,
  getMyMembership,
  getMyVote,
  getQuest,
  getQuestTask,
  getSignal,
  getSignalDiscussion,
  getSpace,
  getSpaceDhoPath,
  listProposals,
  listQuests,
  listQuestTasks,
  listMembers,
  listSignals,
  listSpaces,
  mcpClientOrigin,
  patchQuest,
  patchQuestTask,
  postQuestUpdate,
  removeQuest,
  recordSignalUpvoteOnChain,
  resolveCaller,
  updateSignal,
  voteSignals,
  writeQuestTask,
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
  type FirewallWindow,
} from '../write-rate-limit';
import { getMcpConfig } from './instance';
import { createMcpRequestHandlers } from './request-handler';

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

const voteDeps = () => ({
  rateLimiter: getSignalVoteLimiter(),
  mirror: scheduleVoteMirror,
});

/**
 * The edge names the path: an AI client through the authorization server. A write is always
 * attributed to a client; a token without one is refused, as the features do.
 */
function writeContext(caller: Extract<Caller, { kind: 'user' }>) {
  const clientId = caller.via?.clientId?.trim();
  if (!clientId) return null;
  return {
    actor: caller,
    origin: mcpClientOrigin({
      clientId,
      clientName: caller.via?.clientName ?? null,
    }),
  };
}
const notAllowed = (): Failure =>
  failure('forbidden', 'This app was not allowed to write.');

export const mcpHandlers = createMcpRequestHandlers({
  getConfig: getMcpConfig,
  resolve: (claims) => resolveCaller(claims),
  findChannel: (slug) => findChannelBySlug(slug),
  features: {
    listSpaces: (input, caller) => listSpaces(input, { actor: caller }),
    getSpace: (input, caller) => getSpace(input, { actor: caller }),
    listProposals: (input, caller) => listProposals(input, { actor: caller }),
    listSignals: (input, caller) =>
      listSignals(
        input,
        { actor: caller },
        { environment: matrixEnvironment() },
      ),
    getSignal: (input, caller) => getSignal(input, { actor: caller }),
    getSignalDiscussion: (input, caller) =>
      getSignalDiscussion(
        input,
        { actor: caller },
        { environment: matrixEnvironment() },
      ),
    listQuests: (input, caller) => listQuests(input, { actor: caller }),
    getQuest: (input, caller) => getQuest(input, { actor: caller }),
    listQuestTasks: (input, caller) => listQuestTasks(input, { actor: caller }),
    getQuestTask: (input, caller) => getQuestTask(input, { actor: caller }),
    getMyVote: ({ spaceSlug, documentSlug }, caller) =>
      getMyVote({ spaceSlug, documentSlug }, { actor: caller }),
    getMyMembership: ({ spaceSlug }, caller) =>
      getMyMembership({ spaceSlug }, { actor: caller }),
    listMembers: (input, caller) => listMembers(input, { actor: caller }),
    createSignal: async (input, caller) => {
      const ctx = writeContext(caller);
      if (!ctx) return notAllowed();
      return createSignal(input, ctx, {
        rateLimiter: getSignalCreateLimiter(),
        vote: voteDeps(),
        discussion: {
          environment: matrixEnvironment(),
          keepAlive: (work) => after(work),
        },
      });
    },
    updateSignal: async (input, caller) => {
      const ctx = writeContext(caller);
      if (!ctx) return notAllowed();
      return updateSignal(input, ctx, {
        rateLimiter: getSignalUpdateLimiter(),
      });
    },
    voteSignals: async (input, caller) => {
      const ctx = writeContext(caller);
      if (!ctx) return notAllowed();
      return voteSignals(input, ctx, voteDeps());
    },
    commentSignal: async (input, caller) => {
      const ctx = writeContext(caller);
      if (!ctx) return notAllowed();
      return commentSignal(input, ctx, {
        rateLimiter: getSignalCommentLimiter(),
        environment: matrixEnvironment(),
        keepAlive: (work) => after(work),
      });
    },
    createQuestDraft: async (input, caller) => {
      const ctx = writeContext(caller);
      if (!ctx) return notAllowed();
      return createQuestDraft(input, ctx, {
        rateLimiter: getQuestDraftLimiter(),
      });
    },
    postQuestUpdate: async (input, caller) => {
      const ctx = writeContext(caller);
      if (!ctx) return notAllowed();
      return postQuestUpdate(input, ctx, {
        rateLimiter: getQuestUpdateLimiter(),
      });
    },
    createQuestTask: async (input, caller) => {
      const ctx = writeContext(caller);
      if (!ctx) return notAllowed();
      return writeQuestTask(input, ctx, {
        rateLimiter: getQuestTaskLimiter(),
      });
    },
    updateQuestTask: async (input, caller) => {
      const ctx = writeContext(caller);
      if (!ctx) return notAllowed();
      return patchQuestTask(input, ctx, {
        rateLimiter: getQuestTaskLimiter(),
      });
    },
    updateQuest: async (input, caller) => {
      const ctx = writeContext(caller);
      if (!ctx) return notAllowed();
      return patchQuest(input, ctx, {
        rateLimiter: getQuestEditLimiter(),
      });
    },
    deleteQuest: async (input, caller) => {
      const ctx = writeContext(caller);
      if (!ctx) return notAllowed();
      return removeQuest(input, ctx, {
        rateLimiter: getQuestEditLimiter(),
      });
    },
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
    getAbsoluteAppUrl(
      `${getSpaceDhoPath(spaceSlug, 'coherence')}?signal=${encodeURIComponent(
        signalSlug,
      )}`,
    ),
  questDraftUrl: (spaceSlug, draftId) =>
    getAbsoluteAppUrl(
      `${getSpaceDhoPath(spaceSlug, 'quests/new')}?draft=${encodeURIComponent(
        String(draftId),
      )}`,
    ),
  personUrl: (personSlug) =>
    getAbsoluteAppUrl(`/en/profile/${encodeURIComponent(personSlug)}`),
  questUrl: (spaceSlug, questSlug) =>
    getAbsoluteAppUrl(
      getSpaceDhoPath(spaceSlug, `quests/${encodeURIComponent(questSlug)}`),
    ),
  questTaskUrl: (spaceSlug, questSlug, taskSlug) =>
    getAbsoluteAppUrl(
      getSpaceDhoPath(
        spaceSlug,
        `quests/${encodeURIComponent(questSlug)}/tasks/${encodeURIComponent(
          taskSlug,
        )}`,
      ),
    ),
  slot,
  // A write that outlives the tool deadline is still watched after the response, so its outcome
  // is logged; `after` keeps the function alive until then.
  keepAlive: (work) => after(work),
});
