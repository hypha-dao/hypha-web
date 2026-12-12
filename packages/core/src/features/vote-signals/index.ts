import 'server-only';

import { z } from 'zod';

import type { WriteCtx } from '../../data-access/types';
import {
  castSignalVote,
  findSignalsInSpace,
  removeSignalVote,
  selectSignalUpvotes,
} from '../../data-access/signals';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import { failure, type Failure } from '../../access/failure';
import {
  decideSpaceWrite,
  type WriteAccessDeps,
} from '../../access/write-access';
import { getMemberVotingPower } from '../../coherence/server/web3/get-member-voting-power';
import { ONE_MEMBER_ONE_VOTE_SOURCE } from '../../coherence/signal-voting';
import type { SignalVoteDirection } from '../../coherence/types';
import {
  requireWriteClient,
  signalVoteRateKey,
  type WriteRateLimiter,
} from '../write-guards';
import { SIGNALS_WRITE_SCOPE } from '../create-signal/scope';

/** At most this many votes in one call (journeys A and B of K121: a batch, one space). */
export const VOTE_SIGNALS_MAX = 20;

export type SignalVoteChoice = 'up' | 'down' | 'remove';

const voteSchema = z.object({
  spaceSlug: z.string().trim().min(1).max(120),
  votes: z
    .array(
      z
        .object({
          signalSlug: z.string().trim().min(1).max(255),
          vote: z.enum(['up', 'down', 'remove']),
          share: z.number().int().min(1).max(100).optional(),
        })
        .refine((v) => !(v.vote === 'remove' && v.share !== undefined), {
          path: ['share'],
        }),
    )
    .min(1)
    .max(VOTE_SIGNALS_MAX)
    .refine(
      (votes) => new Set(votes.map((v) => v.signalSlug)).size === votes.length,
      {
        path: ['duplicate'],
      },
    ),
});

export type VoteSignalsInput = z.input<typeof voteSchema>;

const FIELD_RULES: Record<string, string> = {
  spaceSlug: 'The space slug is required.',
  votes: `Give 1 to ${VOTE_SIGNALS_MAX} votes, each with a signal slug and a vote of up, down or remove.`,
  share:
    'The share must be a whole number from 1 to 100, and is not given with remove.',
  duplicate: 'Each signal may appear only once in a call.',
};

/** One item's result. `signalId` is for the audit line only. */
export type SignalVoteOutcome =
  | 'ok'
  | 'not_found'
  | 'archived'
  | 'no_voting_power'
  | 'rate_limited'
  | 'failed'
  /** The voting power could not be read, so an up or down vote was not cast; voting later may work. */
  | 'voting_power_unavailable';

export type SignalVoteItem = {
  signalSlug: string;
  signalId: number | null;
  outcome: SignalVoteOutcome;
  /** True when this call changed the stored vote; false when it already was so, or on failure. */
  changed: boolean;
  /**
   * The person's vote after the call. `unknown` only when this call did not write the vote and
   * the totals could not be read, so an earlier vote may or may not exist.
   */
  vote: SignalVoteDirection | null | 'unknown';
  /** The share of the voting power used (100 in a one-member-one-vote space); null for remove. */
  share: number | null;
  upvotes: {
    upCount: number;
    downCount: number;
    netVoterCount: number;
    totalVotingPower: string;
    votingPowerDecimals: number;
  } | null;
};

export type VotedSignals = {
  /** For the audit line only; not shown to a client. */
  spaceId: number;
  spaceSlug: string;
  /** Null when the voting power could not be read (removals still ran). */
  votingMode: 'one-member-one-vote' | 'token' | null;
  items: SignalVoteItem[];
  counts: { ok: number; unchanged: number; failed: number };
};

/** The on-chain record of an upvote or its removal, made by the server relayer after the answer. */
export type SignalVoteMirrorEvent = {
  web3SpaceId: number;
  signalId: number;
  voter: `0x${string}`;
  amount?: bigint;
  kind: 'upvote' | 'removal';
};

export type VoteSignalsDeps = {
  rateLimiter: WriteRateLimiter;
  /**
   * Schedules the on-chain mirror; never awaited and never fails the vote. The edge wires it to the
   * relayer after the response; Postgres stays the source of truth.
   */
  mirror: (event: SignalVoteMirrorEvent) => void;
  /** Test seam for the membership chain read. */
  readMembership?: WriteAccessDeps['readMembership'];
  /** Test seam for the voting power chain read. */
  readVotingPower?: typeof getMemberVotingPower;
};

type Planned = { signalSlug: string; vote: SignalVoteChoice; share?: number };

/**
 * Cast already-authorised votes in one checked space, item by item, and read the new totals.
 * Shared by "vote on signals" and the initial vote of "create a signal". The caller has run the
 * write rule for this space and person; this function checks each signal (in this space, not
 * archived), the voting power and the rate budget, and never throws for one item.
 */
export async function castVotesInSpace(
  ctx: WriteCtx,
  {
    space,
    personId,
    address,
    votes,
  }: {
    space: { id: number; slug: string; web3SpaceId: number };
    personId: number;
    address: `0x${string}`;
    votes: Planned[];
  },
  {
    rateLimiter,
    mirror,
    readVotingPower = getMemberVotingPower,
  }: Omit<VoteSignalsDeps, 'readMembership'>,
): Promise<VotedSignals> {
  const rows = await findSignalsInSpace(ctx, {
    spaceId: space.id,
    slugs: votes.map((v) => v.signalSlug),
  });
  const bySlug = new Map(rows.map((r) => [r.slug, r]));

  // One space per call, so the voting power is read once (three chain reads). A failed read stops
  // only the up and down votes: a removal does not need the voting power.
  let power: Awaited<ReturnType<typeof getMemberVotingPower>> | null = null;
  try {
    power = await readVotingPower({
      memberAddress: address,
      web3SpaceId: space.web3SpaceId,
    });
  } catch (error) {
    console.error('[features] signal vote power read failed', {
      spaceId: space.id,
      error: error instanceof Error ? error.name : 'unknown',
    });
  }
  const oneMemberOneVote =
    power !== null &&
    Number(power.votingPowerSource) === ONE_MEMBER_ONE_VOTE_SOURCE;

  /**
   * The on-chain record is scheduled after the vote is stored; a scheduling error is logged and
   * never changes the stored vote's result.
   */
  const scheduleMirror = (event: SignalVoteMirrorEvent) => {
    try {
      mirror(event);
    } catch (error) {
      console.error('[features] signal vote mirror scheduling failed', {
        spaceId: space.id,
        signalId: event.signalId,
        error: error instanceof Error ? error.name : 'unknown',
      });
    }
  };

  const items: SignalVoteItem[] = [];
  let budgetSpent = false;
  for (const planned of votes) {
    const row = bySlug.get(planned.signalSlug);
    const base = {
      signalSlug: planned.signalSlug,
      signalId: row?.id ?? null,
      changed: false,
      vote: null,
      share: null,
      upvotes: null,
    };
    if (!row) {
      items.push({ ...base, outcome: 'not_found' });
      continue;
    }
    if (row.archived) {
      items.push({ ...base, outcome: 'archived' });
      continue;
    }
    if (planned.vote !== 'remove' && power === null) {
      items.push({ ...base, outcome: 'voting_power_unavailable' });
      continue;
    }
    if (
      planned.vote !== 'remove' &&
      power !== null &&
      power.votingPower <= 0n
    ) {
      items.push({ ...base, outcome: 'no_voting_power' });
      continue;
    }
    // Once the budget is spent, the rest of the list is not tried. A limiter that fails fails
    // only this item; the next one asks again.
    let slot: { ok: boolean };
    try {
      slot = budgetSpent
        ? { ok: false }
        : await rateLimiter.take(signalVoteRateKey(ctx.channelId, personId));
    } catch (error) {
      console.error('[features] signal vote rate check failed', {
        spaceId: space.id,
        signalId: row.id,
        error: error instanceof Error ? error.name : 'unknown',
      });
      items.push({ ...base, outcome: 'failed' });
      continue;
    }
    if (!slot.ok) {
      budgetSpent = true;
      items.push({ ...base, outcome: 'rate_limited' });
      continue;
    }

    try {
      if (planned.vote === 'remove') {
        const r = await removeSignalVote(ctx, { signalId: row.id, personId });
        if (r.outcome === 'archived') {
          items.push({ ...base, outcome: 'archived' });
          continue;
        }
        if (r.outcome === 'written' && r.previous === 'up') {
          scheduleMirror({
            web3SpaceId: space.web3SpaceId,
            signalId: row.id,
            voter: address,
            kind: 'removal',
          });
        }
        items.push({
          ...base,
          outcome: 'ok',
          changed: r.outcome === 'written',
          vote: null,
        });
        continue;
      }

      // Up and down votes reach this point only with a voting power (checked above).
      if (power === null) throw new Error('voting power missing');
      const share = oneMemberOneVote ? 100 : planned.share ?? 100;
      let votingPower = oneMemberOneVote
        ? power.votingPower
        : (power.votingPower * BigInt(share)) / 100n;
      if (votingPower <= 0n) votingPower = 1n;
      const direction: SignalVoteDirection = planned.vote;
      const r = await castSignalVote(ctx, {
        signalId: row.id,
        personId,
        direction,
        votingPower: votingPower.toString(),
        maxVotingPower: power.votingPower.toString(),
        tokenDecimals: power.tokenDecimals,
      });
      if (r.outcome === 'archived') {
        items.push({ ...base, outcome: 'archived' });
        continue;
      }
      // The contract records upvotes only: an upvote is recorded, and leaving an upvote for a
      // downvote records its removal. Nothing is sent when nothing changed.
      if (r.outcome === 'written') {
        if (direction === 'up') {
          scheduleMirror({
            web3SpaceId: space.web3SpaceId,
            signalId: row.id,
            voter: address,
            amount: votingPower,
            kind: 'upvote',
          });
        } else if (r.previous === 'up') {
          scheduleMirror({
            web3SpaceId: space.web3SpaceId,
            signalId: row.id,
            voter: address,
            kind: 'removal',
          });
        }
      }
      items.push({
        ...base,
        outcome: 'ok',
        changed: r.outcome === 'written',
        vote: direction,
        share,
      });
    } catch (error) {
      console.error('[features] signal vote failed', {
        spaceId: space.id,
        signalId: row.id,
        error: error instanceof Error ? error.name : 'unknown',
      });
      items.push({ ...base, outcome: 'failed' });
    }
  }

  // The totals and the person's own vote after the writes, for every signal that exists.
  const ids = items
    .map((i) => i.signalId)
    .filter((id): id is number => id !== null);
  // A failed read of the totals keeps every item's outcome; the totals are then null, never zero.
  let totals: Awaited<ReturnType<typeof selectSignalUpvotes>> | null = null;
  try {
    totals = await selectSignalUpvotes(ctx, ids, personId);
  } catch (error) {
    console.error('[features] signal vote totals read failed', {
      spaceId: space.id,
      error: error instanceof Error ? error.name : 'unknown',
    });
  }
  if (!totals) {
    // What this call wrote is known; for any other item an earlier vote may exist.
    for (const item of items) {
      if (item.outcome !== 'ok') item.vote = 'unknown';
    }
  }
  for (const item of totals ? items : []) {
    if (item.signalId === null || !totals) continue;
    const t = totals.get(item.signalId);
    item.upvotes = {
      upCount: t?.upCount ?? 0,
      downCount: t?.downCount ?? 0,
      netVoterCount: (t?.upCount ?? 0) - (t?.downCount ?? 0),
      totalVotingPower: t?.totalVotingPower ?? '0',
      votingPowerDecimals: t?.tokenDecimals ?? 0,
    };
    item.vote = t?.myDirection ?? null;
  }

  const ok = items.filter((i) => i.outcome === 'ok');
  return {
    spaceId: space.id,
    spaceSlug: space.slug,
    votingMode:
      power === null
        ? null
        : oneMemberOneVote
        ? 'one-member-one-vote'
        : 'token',
    items,
    counts: {
      ok: ok.filter((i) => i.changed).length,
      unchanged: ok.filter((i) => !i.changed).length,
      failed: items.length - ok.length,
    },
  };
}

/**
 * Feature function "vote on signals" for a person acting through an AI client (#2775). In order:
 * the client and origin, the input, the space, the write rule (scope, grant, visibility, on-chain
 * member or delegate, a wallet address), then each vote as `castVotesInSpace` describes. A
 * whole-call failure writes nothing; one item's failure does not stop the others.
 */
export async function voteSignals(
  input: VoteSignalsInput,
  ctx: WriteCtx,
  { readMembership, ...deps }: VoteSignalsDeps,
): Promise<{ ok: true; data: VotedSignals } | Failure> {
  const who = requireWriteClient(ctx);
  if (!who.ok) return who;

  const parsed = voteSchema.safeParse(input);
  if (!parsed.success) {
    const path = parsed.error.issues[0]?.path ?? [];
    const key = String(path[path.length - 1] ?? path[0] ?? '');
    return failure(
      'invalid_input',
      FIELD_RULES[key] ?? FIELD_RULES.votes ?? 'Invalid input.',
    );
  }

  const space = await findSpaceHostFieldsBySlug(ctx, {
    slug: parsed.data.spaceSlug,
  });
  if (!space) return failure('not_found', 'Space not found');

  const allowed = await decideSpaceWrite(
    space,
    ctx,
    { scope: SIGNALS_WRITE_SCOPE },
    { readMembership },
  );
  if (!allowed.ok) return allowed;
  // The write rule needs both; repeated so this function never depends on that detail.
  if (typeof space.web3SpaceId !== 'number') {
    return failure('not_found', 'Space not found');
  }
  if (!who.address) {
    return failure('invalid_identity', 'Could not verify your identity.');
  }

  const voted = await castVotesInSpace(
    ctx,
    {
      space: { id: space.id, slug: space.slug, web3SpaceId: space.web3SpaceId },
      personId: who.personId,
      address: who.address,
      votes: parsed.data.votes,
    },
    deps,
  );
  return { ok: true, data: voted };
}
