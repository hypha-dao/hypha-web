import 'server-only';

import { and, eq, sql } from 'drizzle-orm';
import { coherenceUpvotes, coherences } from '@hypha-platform/storage-postgres';

import type { DbConfig } from '../../server';
import { signalVoteDirection } from '../coherence-upvote-summary';
import type { SignalVoteDirection } from '../types';

/**
 * The data layer of signal votes for AI clients (#2775): its own writes, not the app's
 * `applyCoherenceUpvote`. Each write runs in one transaction that holds a lock on this person's
 * vote for this signal and checks that the signal is not archived, so the previous direction it
 * returns is exact even when two calls race, and an unchanged vote writes nothing.
 */

/** Two-key advisory lock namespace for one person's vote on one signal (the issue number). */
const SIGNAL_VOTE_LOCK_NAMESPACE = 2775;

export type SignalVoteWrite =
  /** The signal is archived (or gone): nothing was written. */
  | { outcome: 'archived' }
  /** The same direction and power were already stored: nothing was written. */
  | { outcome: 'unchanged'; previous: SignalVoteDirection | null }
  | { outcome: 'written'; previous: SignalVoteDirection | null };

async function lockVote(
  tx: Parameters<Parameters<DbConfig['db']['transaction']>[0]>[0],
  signalId: number,
  personId: number,
) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(${SIGNAL_VOTE_LOCK_NAMESPACE}, hashtext(${`${signalId}:${personId}`}))`,
  );
  const [signal] = await tx
    .select({ archived: coherences.archived })
    .from(coherences)
    .where(eq(coherences.id, signalId))
    .for('share');
  return signal != null && signal.archived !== true;
}

/** Insert or replace this person's one vote on the signal, unless it is already exactly so. */
export async function castSignalVote(
  vote: {
    signalId: number;
    personId: number;
    direction: SignalVoteDirection;
    /** Raw units, as a decimal string (wei-scale for token sources, whole votes for 1m1v). */
    votingPower: string;
    maxVotingPower: string;
    tokenDecimals: number;
  },
  { db }: DbConfig,
): Promise<SignalVoteWrite> {
  return db.transaction(async (tx) => {
    if (!(await lockVote(tx, vote.signalId, vote.personId))) {
      return { outcome: 'archived' as const };
    }
    const [existing] = await tx
      .select({
        direction: coherenceUpvotes.direction,
        votingPower: coherenceUpvotes.votingPower,
      })
      .from(coherenceUpvotes)
      .where(
        and(
          eq(coherenceUpvotes.coherenceId, vote.signalId),
          eq(coherenceUpvotes.personId, vote.personId),
        ),
      );
    const previous = existing ? signalVoteDirection(existing.direction) : null;
    if (
      existing &&
      previous === vote.direction &&
      String(existing.votingPower) === vote.votingPower
    ) {
      return { outcome: 'unchanged' as const, previous };
    }
    await tx
      .insert(coherenceUpvotes)
      .values({
        coherenceId: vote.signalId,
        personId: vote.personId,
        votingPower: vote.votingPower,
        maxVotingPower: vote.maxVotingPower,
        tokenDecimals: vote.tokenDecimals,
        direction: vote.direction,
      })
      .onConflictDoUpdate({
        target: [coherenceUpvotes.coherenceId, coherenceUpvotes.personId],
        set: {
          votingPower: vote.votingPower,
          maxVotingPower: vote.maxVotingPower,
          tokenDecimals: vote.tokenDecimals,
          direction: vote.direction,
          updatedAt: sql`now()`,
        },
      });
    return { outcome: 'written' as const, previous };
  });
}

/** Remove this person's vote on the signal; `previous: null` when there was none. */
export async function removeSignalVote(
  { signalId, personId }: { signalId: number; personId: number },
  { db }: DbConfig,
): Promise<SignalVoteWrite> {
  return db.transaction(async (tx) => {
    if (!(await lockVote(tx, signalId, personId))) {
      return { outcome: 'archived' as const };
    }
    const deleted = await tx
      .delete(coherenceUpvotes)
      .where(
        and(
          eq(coherenceUpvotes.coherenceId, signalId),
          eq(coherenceUpvotes.personId, personId),
        ),
      )
      .returning();
    const row = deleted[0];
    return row
      ? {
          outcome: 'written' as const,
          previous: signalVoteDirection(row.direction),
        }
      : { outcome: 'unchanged' as const, previous: null };
  });
}
