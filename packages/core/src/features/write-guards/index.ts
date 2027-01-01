import { createHash } from 'node:crypto';

/**
 * Guards shared by the write features that AI clients reach (#2744): a rate limit per person and
 * the duplicate rule for retries. Signals are the first user; quests and the vote reuse them.
 */

/** One write taken, or refused with the seconds after which to try again. */
export type RateDecision =
  | { ok: true }
  | { ok: false; retryAfterSeconds: number };

/**
 * Take one write for `key`; `retryAfterSeconds` is set when a limit is hit. Asynchronous, so a
 * shared store (the platform firewall) can stand behind it.
 */
export type WriteRateLimiter = {
  take(key: string): Promise<RateDecision>;
};

/** The in-memory limiter answers at once; `asWriteRateLimiter` puts it behind the async contract. */
export type MemoryWriteRateLimiter = {
  take(key: string): RateDecision;
};

export function asWriteRateLimiter(
  limiter: MemoryWriteRateLimiter,
): WriteRateLimiter {
  return { take: async (key) => limiter.take(key) };
}

export type RateWindow = { limit: number; windowMs: number };

/**
 * Signal creation: at most 10 a minute and 100 an hour per person, across all of the person's AI
 * clients (two connected apps share one budget). Generous for a person, quick to stop a loop.
 */
export const SIGNAL_CREATE_LIMITS: readonly RateWindow[] = [
  { limit: 10, windowMs: 60_000 },
  { limit: 100, windowMs: 3_600_000 },
];

/** The key of one person's signal-creation budget. Ids only, never a name. */
export const signalCreateRateKey = (channelId: string, personId: number) =>
  `signals.create:${channelId}:${personId}`;

/**
 * Signal votes (#2775): at most 60 a minute and 600 an hour per person, across all of the person's
 * AI clients. A list counts one per item, so a full list of 20 leaves room for two more.
 */
export const SIGNAL_VOTE_LIMITS: readonly RateWindow[] = [
  { limit: 60, windowMs: 60_000 },
  { limit: 600, windowMs: 3_600_000 },
];

/** The key of one person's signal-vote budget. Ids only, never a name. */
export const signalVoteRateKey = (channelId: string, personId: number) =>
  `signals.vote:${channelId}:${personId}`;

/** Signal edits (#2775): at most 30 a minute and 300 an hour per person, across all AI clients. */
export const SIGNAL_UPDATE_LIMITS: readonly RateWindow[] = [
  { limit: 30, windowMs: 60_000 },
  { limit: 300, windowMs: 3_600_000 },
];

/** The key of one person's signal-edit budget. Ids only, never a name. */
export const signalUpdateRateKey = (channelId: string, personId: number) =>
  `signals.update:${channelId}:${personId}`;

/**
 * Comments on signals (#2610 batch 3): at most 10 a minute and 60 an hour per person, across all
 * AI clients. Each one is a message other people see.
 */
export const SIGNAL_COMMENT_LIMITS: readonly RateWindow[] = [
  { limit: 10, windowMs: 60_000 },
  { limit: 60, windowMs: 3_600_000 },
];

/** The key of one person's comment budget. Ids only, never a name. */
export const signalCommentRateKey = (channelId: string, personId: number) =>
  `signals.comment:${channelId}:${personId}`;

/**
 * Quest drafts (#2610 batch 4b): at most 5 a minute and 30 an hour per person, across all AI
 * clients. A draft is private to its author until they submit it, so the budget only stops a loop.
 */
export const QUEST_DRAFT_LIMITS: readonly RateWindow[] = [
  { limit: 5, windowMs: 60_000 },
  { limit: 30, windowMs: 3_600_000 },
];

/** The key of one person's quest-draft budget. Ids only, never a name. */
export const questDraftRateKey = (channelId: string, personId: number) =>
  `quests.draft:${channelId}:${personId}`;

/**
 * Proposal drafts: at most 10 a minute and 60 an hour per person, across all AI clients. Create,
 * update and delete share one budget. A draft is private to its author and is never submitted
 * by an AI client, so the budget only stops a loop.
 */
export const PROPOSAL_DRAFT_LIMITS: readonly RateWindow[] = [
  { limit: 10, windowMs: 60_000 },
  { limit: 60, windowMs: 3_600_000 },
];

/** The key of one person's proposal-draft budget. Ids only, never a name. */
export const proposalDraftRateKey = (channelId: string, personId: number) =>
  `proposals.draft:${channelId}:${personId}`;

/**
 * Quest updates (#2610 batch 4b): at most 10 a minute and 60 an hour per person, across all AI
 * clients. Each one is a post the quest's members see, and it cannot be edited or removed.
 */
export const QUEST_UPDATE_LIMITS: readonly RateWindow[] = [
  { limit: 10, windowMs: 60_000 },
  { limit: 60, windowMs: 3_600_000 },
];

/** The key of one person's quest-update budget. Ids only, never a name. */
export const questUpdateRateKey = (channelId: string, personId: number) =>
  `quests.update:${channelId}:${personId}`;

/**
 * Quest task writes: at most 10 a minute and 60 an hour per person, across all AI clients.
 * Create and update share one budget. Each write is visible to the quest's members.
 */
export const QUEST_TASK_WRITE_LIMITS: readonly RateWindow[] = [
  { limit: 10, windowMs: 60_000 },
  { limit: 60, windowMs: 3_600_000 },
];

/** The key of one person's quest-task write budget. Ids only, never a name. */
export const questTaskWriteRateKey = (personId: number) =>
  `quests.task:${personId}`;

/**
 * Quest edits and deletes: at most 30 a minute and 300 an hour per person, across all AI
 * clients. Update and delete share one budget. Each write is visible to the quest's members.
 */
export const QUEST_EDIT_LIMITS: readonly RateWindow[] = [
  { limit: 30, windowMs: 60_000 },
  { limit: 300, windowMs: 3_600_000 },
];

/** The key of one person's quest-edit budget. Ids only, never a name. */
export const questEditRateKey = (personId: number) => `quests.edit:${personId}`;

/**
 * Compass section creates (suggest a section or restore a removed one): at most 10 a minute and
 * 100 an hour per person, across all AI clients. A suggestion is a draft until the space votes.
 */
export const COMPASS_CREATE_LIMITS: readonly RateWindow[] = [
  { limit: 10, windowMs: 60_000 },
  { limit: 100, windowMs: 3_600_000 },
];

/** The key of one person's Compass-create budget. Ids only, never a name. */
export const compassCreateRateKey = (channelId: string, personId: number) =>
  `compass.create:${channelId}:${personId}`;

/**
 * Compass section edits and deletes: at most 30 a minute and 300 an hour per person, across all
 * AI clients. Update and delete share one budget. Each write is visible to the space's members.
 */
export const COMPASS_EDIT_LIMITS: readonly RateWindow[] = [
  { limit: 30, windowMs: 60_000 },
  { limit: 300, windowMs: 3_600_000 },
];

/** The key of one person's Compass-edit budget. Ids only, never a name. */
export const compassEditRateKey = (channelId: string, personId: number) =>
  `compass.edit:${channelId}:${personId}`;

/**
 * Comments on Compass sections: at most 10 a minute and 60 an hour per person, across all AI
 * clients. Each one is a message other people see.
 */
export const COMPASS_COMMENT_LIMITS: readonly RateWindow[] = [
  { limit: 10, windowMs: 60_000 },
  { limit: 60, windowMs: 3_600_000 },
];

/** The key of one person's Compass-comment budget. Ids only, never a name. */
export const compassCommentRateKey = (channelId: string, personId: number) =>
  `compass.comment:${channelId}:${personId}`;

/**
 * Pipeline creates: at most 10 a minute and 100 an hour per person, across all AI clients.
 * Same budget as Compass creates; each write is visible to the space's members.
 */
export const PIPELINE_CREATE_LIMITS: readonly RateWindow[] = [
  { limit: 10, windowMs: 60_000 },
  { limit: 100, windowMs: 3_600_000 },
];

/** The key of one person's Pipeline-create budget. Ids only, never a name. */
export const pipelineCreateRateKey = (channelId: string, personId: number) =>
  `pipeline.create:${channelId}:${personId}`;

/**
 * Pipeline edits and deletes: at most 30 a minute and 300 an hour per person, across all AI
 * clients. Update and delete share one budget.
 */
export const PIPELINE_EDIT_LIMITS: readonly RateWindow[] = [
  { limit: 30, windowMs: 60_000 },
  { limit: 300, windowMs: 3_600_000 },
];

/** The key of one person's Pipeline-edit budget. Ids only, never a name. */
export const pipelineEditRateKey = (channelId: string, personId: number) =>
  `pipeline.edit:${channelId}:${personId}`;

/**
 * Core contributor activity posts: at most 10 a minute and 60 an hour per person, across all
 * AI clients. Each one is a post anyone who can see the detail page can read, and it cannot
 * be edited or removed.
 */
export const CORE_CONTRIBUTOR_UPDATE_LIMITS: readonly RateWindow[] = [
  { limit: 10, windowMs: 60_000 },
  { limit: 60, windowMs: 3_600_000 },
];

/** The key of one person's core-contributor-update budget. Ids only, never a name. */
export const coreContributorUpdateRateKey = (
  channelId: string,
  personId: number,
) => `core-contributors.update:${channelId}:${personId}`;

/**
 * Webinar RSVPs (#3086): at most 10 a minute and 60 an hour per account. The account may have no
 * profile yet, so the key is its Privy id, hashed because the key can reach the platform firewall.
 */
export const RSVP_WRITE_LIMITS: readonly RateWindow[] = [
  { limit: 10, windowMs: 60_000 },
  { limit: 60, windowMs: 3_600_000 },
];

/**
 * Links to confirm an address for the event emails (#3153): at most 3 an hour and 5 a day to one
 * address, whoever asks. Its owner may not know the guest. The key is `rsvpEmailRateKey`.
 */
export const RSVP_EMAIL_LINK_LIMITS: readonly RateWindow[] = [
  { limit: 3, windowMs: 3_600_000 },
  { limit: 5, windowMs: 86_400_000 },
];

/** The key of one account's RSVP budget, shared by all events. */
export const rsvpWriteRateKey = (sub: string) =>
  `rsvp.write:${createHash('sha256').update(sub).digest('hex')}`;

/**
 * Creating the profile of a signed-in account (#3087): at most 20 a minute and 100 an hour per
 * account. Wide enough for a page that asks again while the account's wallet is being made.
 */
export const PROFILE_CREATE_LIMITS: readonly RateWindow[] = [
  { limit: 20, windowMs: 60_000 },
  { limit: 100, windowMs: 3_600_000 },
];

/** The key of one account's profile budget: its hashed Privy id, as for RSVPs. */
export const profileCreateRateKey = (sub: string) =>
  `profile.create:${createHash('sha256').update(sub).digest('hex')}`;

/**
 * A limiter held in memory with fixed windows; every window must allow the write, and a refused
 * write spends nothing. It is per server instance, so it is a safety net against a runaway client,
 * not an exact quota; a shared store can replace it behind `WriteRateLimiter`.
 */
export function createMemoryWriteRateLimiter(
  windows: readonly RateWindow[],
  now: () => number = Date.now,
): MemoryWriteRateLimiter {
  const counters = windows.map(
    () => new Map<string, { start: number; count: number }>(),
  );
  const MAX_KEYS = 5000;
  return {
    take(key) {
      const t = now();
      let retryAfterMs = 0;
      const current = windows.map((w, i) => {
        const map = counters[i]!;
        let entry = map.get(key);
        if (!entry || t - entry.start >= w.windowMs) {
          entry = { start: t, count: 0 };
        }
        if (entry.count >= w.limit) {
          retryAfterMs = Math.max(retryAfterMs, entry.start + w.windowMs - t);
        }
        return entry;
      });
      if (retryAfterMs > 0) {
        return {
          ok: false,
          retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
        };
      }
      current.forEach((entry, i) => {
        const map = counters[i]!;
        entry.count += 1;
        map.set(key, entry);
        if (map.size > MAX_KEYS) {
          for (const [k, v] of map) {
            if (t - v.start >= windows[i]!.windowMs) map.delete(k);
          }
        }
      });
      return { ok: true };
    },
  };
}

/** A repeated create with the same content inside this window returns the first one. */
export const DUPLICATE_WINDOW_MS = 10 * 60_000;

/** Text compared for duplicates: Unicode-normalised, trimmed, whitespace collapsed, lower case. */
export function normaliseForDuplicate(text: string): string {
  return text.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Fingerprint of one write's content for one person, space and client. Used only as the lock
 * key that serialises identical writes; it is not stored.
 */
export function contentFingerprint(parts: {
  personId: number;
  spaceId: number;
  clientId: string;
  title: string;
  description: string;
}): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        parts.personId,
        parts.spaceId,
        parts.clientId,
        normaliseForDuplicate(parts.title),
        normaliseForDuplicate(parts.description),
      ]),
    )
    .digest('hex');
}
export * from './write-client';
