import 'server-only';
import {
  QUEST_DRAFT_LIMITS,
  QUEST_EDIT_LIMITS,
  QUEST_TASK_WRITE_LIMITS,
  QUEST_UPDATE_LIMITS,
  SIGNAL_COMMENT_LIMITS,
  SIGNAL_CREATE_LIMITS,
  SIGNAL_UPDATE_LIMITS,
  SIGNAL_VOTE_LIMITS,
  COMPASS_CREATE_LIMITS,
  COMPASS_EDIT_LIMITS,
  COMPASS_COMMENT_LIMITS,
  PIPELINE_CREATE_LIMITS,
  PIPELINE_EDIT_LIMITS,
  CORE_CONTRIBUTOR_UPDATE_LIMITS,
  PROPOSAL_DRAFT_LIMITS,
  RSVP_WRITE_LIMITS,
  RSVP_EMAIL_LINK_LIMITS,
  PROFILE_CREATE_LIMITS,
  OPERATION_PREPARE_MINUTE,
  asWriteRateLimiter,
  createMemoryWriteRateLimiter,
  type RateDecision,
  type RateWindow,
  type WriteRateLimiter,
} from '@hypha-platform/core/server';

/**
 * Write rate limits backed by the platform firewall (#2745), one budget per person shared by the
 * app and every AI client. Each window is a firewall rule when its rule id is set and the app runs
 * in production; otherwise, and whenever the firewall cannot answer, that window is counted in
 * memory on this instance. It never blocks every write and never lets writes through unlimited.
 */

/** One window of a write budget. */
export type FirewallWindow = {
  /** A fixed name for logs. Never the rule id itself. */
  name: string;
  /** The firewall rule id; unset or empty keeps this window in memory. */
  ruleId: string | undefined;
  window: RateWindow;
};

/** The firewall check, shaped like `checkRateLimit` from `@vercel/firewall`. */
export type FirewallCheck = (
  ruleId: string,
  options: { rateLimitKey: string; headers: Headers; timeout: number },
) => Promise<{ rateLimited: boolean; error?: 'not-found' | 'blocked' }>;

export type FirewallLimiterDeps = {
  check: FirewallCheck;
  /** The current request's headers; only `host` and the client address headers are passed on. */
  requestHeaders: () => Promise<Headers>;
  production: boolean;
  timeoutMs?: number;
  now?: () => number;
  log?: (line: string, fields: { rule: string }) => void;
};

export const FIREWALL_TIMEOUT_MS = 1500;

/** The only request headers the firewall check sees. */
const FORWARDED_HEADERS = ['host', 'x-real-ip', 'x-forwarded-for'] as const;

function pickForwarded(source: Headers): Headers {
  const out = new Headers();
  for (const name of FORWARDED_HEADERS) {
    const value = source.get(name);
    if (value) out.set(name, value);
  }
  return out;
}

const cleanRuleId = (value: string | undefined) => {
  const id = value?.trim();
  return id ? id : undefined;
};

/** The two windows of signal votes (#2775), with their rule ids read from the environment. */
export function signalVoteWindows(
  env: Record<string, string | undefined>,
): FirewallWindow[] {
  const [minute, hour] = SIGNAL_VOTE_LIMITS;
  return [
    {
      name: 'signals-vote-minute',
      ruleId: env.WRITE_RATE_RULE_SIGNALS_VOTE_MINUTE,
      window: minute!,
    },
    {
      name: 'signals-vote-hour',
      ruleId: env.WRITE_RATE_RULE_SIGNALS_VOTE_HOUR,
      window: hour!,
    },
  ];
}

/** The two windows of signal edits (#2775), with their rule ids read from the environment. */
export function signalUpdateWindows(
  env: Record<string, string | undefined>,
): FirewallWindow[] {
  const [minute, hour] = SIGNAL_UPDATE_LIMITS;
  return [
    {
      name: 'signals-update-minute',
      ruleId: env.WRITE_RATE_RULE_SIGNALS_UPDATE_MINUTE,
      window: minute!,
    },
    {
      name: 'signals-update-hour',
      ruleId: env.WRITE_RATE_RULE_SIGNALS_UPDATE_HOUR,
      window: hour!,
    },
  ];
}

/** The two windows of signal comments (#2610), with their rule ids read from the environment. */
export function signalCommentWindows(
  env: Record<string, string | undefined>,
): FirewallWindow[] {
  const [minute, hour] = SIGNAL_COMMENT_LIMITS;
  return [
    {
      name: 'signals-comment-minute',
      ruleId: env.WRITE_RATE_RULE_SIGNALS_COMMENT_MINUTE,
      window: minute!,
    },
    {
      name: 'signals-comment-hour',
      ruleId: env.WRITE_RATE_RULE_SIGNALS_COMMENT_HOUR,
      window: hour!,
    },
  ];
}

/** The two windows of quest drafts (#2610 batch 4b), with their rule ids read from the environment. */
export function questDraftWindows(
  env: Record<string, string | undefined>,
): FirewallWindow[] {
  const [minute, hour] = QUEST_DRAFT_LIMITS;
  return [
    {
      name: 'quests-draft-minute',
      ruleId: env.WRITE_RATE_RULE_QUESTS_DRAFT_MINUTE,
      window: minute!,
    },
    {
      name: 'quests-draft-hour',
      ruleId: env.WRITE_RATE_RULE_QUESTS_DRAFT_HOUR,
      window: hour!,
    },
  ];
}

/** The two windows of quest edits and deletes, with their rule ids read from the environment. */
export function questEditWindows(
  env: Record<string, string | undefined>,
): FirewallWindow[] {
  const [minute, hour] = QUEST_EDIT_LIMITS;
  return [
    {
      name: 'quests-edit-minute',
      ruleId: env.WRITE_RATE_RULE_QUESTS_EDIT_MINUTE,
      window: minute!,
    },
    {
      name: 'quests-edit-hour',
      ruleId: env.WRITE_RATE_RULE_QUESTS_EDIT_HOUR,
      window: hour!,
    },
  ];
}

/** The two windows of quest task writes, with their rule ids read from the environment. */
export function questTaskWindows(
  env: Record<string, string | undefined>,
): FirewallWindow[] {
  const [minute, hour] = QUEST_TASK_WRITE_LIMITS;
  return [
    {
      name: 'quests-task-minute',
      ruleId: env.WRITE_RATE_RULE_QUESTS_TASK_MINUTE,
      window: minute!,
    },
    {
      name: 'quests-task-hour',
      ruleId: env.WRITE_RATE_RULE_QUESTS_TASK_HOUR,
      window: hour!,
    },
  ];
}

/** The two windows of quest updates (#2610 batch 4b), with their rule ids read from the environment. */
export function questUpdateWindows(
  env: Record<string, string | undefined>,
): FirewallWindow[] {
  const [minute, hour] = QUEST_UPDATE_LIMITS;
  return [
    {
      name: 'quests-update-minute',
      ruleId: env.WRITE_RATE_RULE_QUESTS_UPDATE_MINUTE,
      window: minute!,
    },
    {
      name: 'quests-update-hour',
      ruleId: env.WRITE_RATE_RULE_QUESTS_UPDATE_HOUR,
      window: hour!,
    },
  ];
}

/** The two windows of Compass creates. */
export function compassCreateWindows(
  env: Record<string, string | undefined>,
): FirewallWindow[] {
  const [minute, hour] = COMPASS_CREATE_LIMITS;
  return [
    {
      name: 'compass-create-minute',
      ruleId: env.WRITE_RATE_RULE_COMPASS_CREATE_MINUTE,
      window: minute!,
    },
    {
      name: 'compass-create-hour',
      ruleId: env.WRITE_RATE_RULE_COMPASS_CREATE_HOUR,
      window: hour!,
    },
  ];
}

/** The two windows of Compass edits and deletes. */
export function compassEditWindows(
  env: Record<string, string | undefined>,
): FirewallWindow[] {
  const [minute, hour] = COMPASS_EDIT_LIMITS;
  return [
    {
      name: 'compass-edit-minute',
      ruleId: env.WRITE_RATE_RULE_COMPASS_EDIT_MINUTE,
      window: minute!,
    },
    {
      name: 'compass-edit-hour',
      ruleId: env.WRITE_RATE_RULE_COMPASS_EDIT_HOUR,
      window: hour!,
    },
  ];
}

/** The two windows of Compass comments. */
export function compassCommentWindows(
  env: Record<string, string | undefined>,
): FirewallWindow[] {
  const [minute, hour] = COMPASS_COMMENT_LIMITS;
  return [
    {
      name: 'compass-comment-minute',
      ruleId: env.WRITE_RATE_RULE_COMPASS_COMMENT_MINUTE,
      window: minute!,
    },
    {
      name: 'compass-comment-hour',
      ruleId: env.WRITE_RATE_RULE_COMPASS_COMMENT_HOUR,
      window: hour!,
    },
  ];
}

/** The two windows of Pipeline creates. */
export function pipelineCreateWindows(
  env: Record<string, string | undefined>,
): FirewallWindow[] {
  const [minute, hour] = PIPELINE_CREATE_LIMITS;
  return [
    {
      name: 'pipeline-create-minute',
      ruleId: env.WRITE_RATE_RULE_PIPELINE_CREATE_MINUTE,
      window: minute!,
    },
    {
      name: 'pipeline-create-hour',
      ruleId: env.WRITE_RATE_RULE_PIPELINE_CREATE_HOUR,
      window: hour!,
    },
  ];
}

/** The two windows of Pipeline edits and deletes. */
export function pipelineEditWindows(
  env: Record<string, string | undefined>,
): FirewallWindow[] {
  const [minute, hour] = PIPELINE_EDIT_LIMITS;
  return [
    {
      name: 'pipeline-edit-minute',
      ruleId: env.WRITE_RATE_RULE_PIPELINE_EDIT_MINUTE,
      window: minute!,
    },
    {
      name: 'pipeline-edit-hour',
      ruleId: env.WRITE_RATE_RULE_PIPELINE_EDIT_HOUR,
      window: hour!,
    },
  ];
}

/** The two windows of core contributor activity posts. */
export function coreContributorUpdateWindows(
  env: Record<string, string | undefined>,
): FirewallWindow[] {
  const [minute, hour] = CORE_CONTRIBUTOR_UPDATE_LIMITS;
  return [
    {
      name: 'core-contributors-update-minute',
      ruleId: env.WRITE_RATE_RULE_CORE_CONTRIBUTORS_UPDATE_MINUTE,
      window: minute!,
    },
    {
      name: 'core-contributors-update-hour',
      ruleId: env.WRITE_RATE_RULE_CORE_CONTRIBUTORS_UPDATE_HOUR,
      window: hour!,
    },
  ];
}

/** The two windows of proposal draft writes (create, update, delete share them). */
export function proposalDraftWindows(
  env: Record<string, string | undefined>,
): FirewallWindow[] {
  const [minute, hour] = PROPOSAL_DRAFT_LIMITS;
  return [
    {
      name: 'proposals-draft-minute',
      ruleId: env.WRITE_RATE_RULE_PROPOSALS_DRAFT_MINUTE,
      window: minute!,
    },
    {
      name: 'proposals-draft-hour',
      ruleId: env.WRITE_RATE_RULE_PROPOSALS_DRAFT_HOUR,
      window: hour!,
    },
  ];
}

/** The two windows of webinar RSVPs (#3086), with their rule ids read from the environment. */
export function rsvpWriteWindows(
  env: Record<string, string | undefined>,
): FirewallWindow[] {
  const [minute, hour] = RSVP_WRITE_LIMITS;
  return [
    {
      name: 'rsvp-write-minute',
      ruleId: env.WRITE_RATE_RULE_RSVP_WRITE_MINUTE,
      window: minute!,
    },
    {
      name: 'rsvp-write-hour',
      ruleId: env.WRITE_RATE_RULE_RSVP_WRITE_HOUR,
      window: hour!,
    },
  ];
}

/** The two windows of links to one address (#3153), with their rule ids read from the environment. */
export function rsvpEmailLinkWindows(
  env: Record<string, string | undefined>,
): FirewallWindow[] {
  const [hour, day] = RSVP_EMAIL_LINK_LIMITS;
  return [
    {
      name: 'rsvp-email-link-hour',
      ruleId: env.WRITE_RATE_RULE_RSVP_EMAIL_LINK_HOUR,
      window: hour!,
    },
    {
      name: 'rsvp-email-link-day',
      ruleId: env.WRITE_RATE_RULE_RSVP_EMAIL_LINK_DAY,
      window: day!,
    },
  ];
}

/** The two windows of the profile step (#3087), with their rule ids read from the environment. */
export function profileCreateWindows(
  env: Record<string, string | undefined>,
): FirewallWindow[] {
  const [minute, hour] = PROFILE_CREATE_LIMITS;
  return [
    {
      name: 'profile-create-minute',
      ruleId: env.WRITE_RATE_RULE_PROFILE_CREATE_MINUTE,
      window: minute!,
    },
    {
      name: 'profile-create-hour',
      ruleId: env.WRITE_RATE_RULE_PROFILE_CREATE_HOUR,
      window: hour!,
    },
  ];
}

/**
 * The minute of preparing app operations (#3010), with its rule id read from the environment. The hour
 * is not here: it is counted from the stored operations.
 */
export function operationPrepareWindows(
  env: Record<string, string | undefined>,
): FirewallWindow[] {
  return [
    {
      name: 'operations-prepare-minute',
      ruleId: env.WRITE_RATE_RULE_OPERATIONS_PREPARE_MINUTE,
      window: OPERATION_PREPARE_MINUTE,
    },
  ];
}

/** The two windows of signal creation, with their rule ids read from the environment. */
export function signalCreateWindows(
  env: Record<string, string | undefined>,
): FirewallWindow[] {
  const [minute, hour] = SIGNAL_CREATE_LIMITS;
  return [
    {
      name: 'signals-create-minute',
      ruleId: env.WRITE_RATE_RULE_SIGNALS_CREATE_MINUTE,
      window: minute!,
    },
    {
      name: 'signals-create-hour',
      ruleId: env.WRITE_RATE_RULE_SIGNALS_CREATE_HOUR,
      window: hour!,
    },
  ];
}

type FirewallAnswer = 'ok' | 'limited' | 'fallback';

/**
 * A `WriteRateLimiter` over firewall rules, window by window in order:
 *   - limited or `blocked` -> refused, retry after the window length (the firewall gives none);
 *   - `not-found`, an error or the timeout -> that window falls back to memory, one log line;
 *     writes the firewall admitted are counted in memory too, so the fallback shares the budget;
 *   - a window without a rule id, or outside production -> memory.
 * Without any firewall window it is exactly the in-memory limiter. The firewall counts every
 * check, so a refusal by a later window still spends a slot of an earlier one.
 */
export function createFirewallWriteRateLimiter(
  windows: readonly FirewallWindow[],
  deps: FirewallLimiterDeps,
): WriteRateLimiter {
  const rules = windows.map((w) =>
    deps.production ? cleanRuleId(w.ruleId) : undefined,
  );
  if (rules.every((rule) => rule === undefined)) {
    return asWriteRateLimiter(
      createMemoryWriteRateLimiter(
        windows.map((w) => w.window),
        deps.now,
      ),
    );
  }

  const memory = windows.map((w) =>
    createMemoryWriteRateLimiter([w.window], deps.now),
  );
  const timeout = deps.timeoutMs ?? FIREWALL_TIMEOUT_MS;
  const log =
    deps.log ??
    ((line: string, fields: { rule: string }) => console.warn(line, fields));

  async function ask(ruleId: string, key: string): Promise<FirewallAnswer> {
    try {
      const headers = pickForwarded(await deps.requestHeaders());
      const result = await deps.check(ruleId, {
        rateLimitKey: key,
        headers,
        timeout,
      });
      if (result.rateLimited || result.error === 'blocked') return 'limited';
      if (result.error === 'not-found') return 'fallback';
      return 'ok';
    } catch {
      return 'fallback';
    }
  }

  return {
    async take(key): Promise<RateDecision> {
      for (const [i, w] of windows.entries()) {
        const rule = rules[i];
        if (rule !== undefined) {
          const answer = await ask(rule, key);
          if (answer === 'limited') {
            return {
              ok: false,
              retryAfterSeconds: Math.max(
                1,
                Math.ceil(w.window.windowMs / 1000),
              ),
            };
          }
          if (answer === 'ok') {
            // The firewall decides; the write is also counted here, so a fallback later in the
            // same window starts from what this instance already admitted, not from zero.
            memory[i]!.take(key);
            continue;
          }
          log('[rate] fallback', { rule: w.name });
        }
        const slot = memory[i]!.take(key);
        if (!slot.ok) return slot;
      }
      return { ok: true };
    },
  };
}
