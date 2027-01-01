import { and, eq, gt, inArray, like, ne, sql } from 'drizzle-orm';
import {
  HYPHA_CHANNEL_ID,
  spaceOwners,
  spaceSlugs,
} from '@hypha-platform/storage-postgres';
import type { DbConfig } from '../../common/server/types';

/**
 * The Space-to-channel index (#2784), in the platform database: the one place a Space's slug is
 * taken, for every channel, and the record of which channel owns an on-chain Space. Hypha's own
 * Spaces are written by a database trigger (migration 0133); these functions are for a channel with
 * its own database, whose app operations take a slug here before that database is written:
 *
 * approve ──reserve──▶ reserved, for 24 hours ──confirm──▶ owned
 *                          │              └──failed──▶ free
 *                          └── not ended by then: free for anyone after the 24 hours, and for the
 *                              same person in the same channel before: once the signing window is over with no hash,
 *                              or an hour after the approval when the wallet sent it
 *
 * Every reservation has an end. One that has run out stays in the table, counts as free, and is taken
 * over by the next one: nothing has to clean it up.
 *
 * Each step is one conditional write, so two channels asking at once get one answer.
 */

/**
 * A hold of the Hypha app's own create form starts its `operation_id` with this: it has no app
 * operation, and is never turned into an `owned` row.
 */
export const FORM_HOLD_PREFIX = 'hypha-form:';

/** The reservations of this person that the Hypha create form made. */
const formHoldsOf = (sub: string) =>
  and(
    eq(spaceSlugs.state, 'reserved'),
    eq(spaceSlugs.channelId, HYPHA_CHANNEL_ID),
    eq(spaceSlugs.reservedForSub, sub),
    like(spaceSlugs.operationId, `${FORM_HOLD_PREFIX}%`),
  );

/** How many names the create form holds for this person now, leaving `except` out. */
export async function countFormHolds(
  sub: string,
  { now, except }: { now: Date; except: string },
  { db }: DbConfig,
): Promise<number> {
  const [row] = await db
    .select({ held: sql<number>`count(*)::int` })
    .from(spaceSlugs)
    .where(
      and(
        formHoldsOf(sub),
        gt(spaceSlugs.expiresAt, now),
        ne(spaceSlugs.slug, except),
      ),
    );
  return row?.held ?? 0;
}

/**
 * Reserve the slug for this person's create form, unless it already holds `max` other names. One person's
 * requests take turns, so the count cannot be passed by asking many at once.
 */
export async function reserveFormSlug(
  slug: string,
  sub: string,
  {
    now,
    until,
    max,
    operationId,
  }: {
    now: Date;
    until: { retryFrom: Date; expiresAt: Date };
    max: number;
    operationId: string;
  },
  { db }: DbConfig,
): Promise<'held' | 'taken' | 'skipped'> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`${FORM_HOLD_PREFIX}${sub}`}))`,
    );
    const on = { db: tx as unknown as DbConfig['db'] };
    if ((await countFormHolds(sub, { now, except: slug }, on)) >= max)
      return 'skipped';
    const reserved = await reserveSlug(
      slug,
      { channelId: HYPHA_CHANNEL_ID, operationId, sub },
      { now, until },
      on,
    );
    return reserved ? 'held' : 'taken';
  });
}

/**
 * Give up any hold of the slug that this person's create form made, whichever try made it: for the
 * transaction that writes their Space. A try that ends releases only its own (`releaseSlug`).
 */
export async function releaseFormHold(
  slug: string,
  sub: string,
  { db }: DbConfig,
): Promise<void> {
  await db
    .delete(spaceSlugs)
    .where(and(eq(spaceSlugs.slug, slug), formHoldsOf(sub)));
}

/** An app operation of a channel, and the person it is for. */
export type SlugHolder = {
  channelId: string;
  operationId: string;
  sub: string;
};

/**
 * SQL: the reservation in `space_slugs` aliased by its table name may be taken by this holder: its own,
 * one that has run out, or one the same person may take again from the same channel, where the
 * operation that has it can be looked at first. `sub` null leaves the last one out.
 */
const takeable = (
  by: SlugHolder | { sub: string | null; channelId: string },
  now: Date,
) => {
  const at = now.toISOString();
  const operationId = 'operationId' in by ? by.operationId : null;
  return sql`${spaceSlugs.state} = 'reserved' and (
    (${operationId}::text is not null and ${spaceSlugs.operationId} = ${operationId}::text
      and ${spaceSlugs.channelId} = ${by.channelId}::uuid)
    or ${spaceSlugs.expiresAt} <= ${at}::timestamptz
    or (${spaceSlugs.retryFrom} <= ${at}::timestamptz
      and ${spaceSlugs.channelId} = ${by.channelId}::uuid
      and ${spaceSlugs.reservedForSub} = ${by.sub}::text))`;
};

/**
 * Whether the slug can be reserved now by this person (null: by anyone) in this channel. A hint for
 * a form or a prepare: only `reserveSlug` takes it.
 */
export async function isSlugFree(
  slug: string,
  { sub, channelId, now }: { sub: string | null; channelId: string; now: Date },
  { db }: DbConfig,
): Promise<boolean> {
  const [row] = await db
    .select({ free: sql<boolean>`${takeable({ sub, channelId }, now)}` })
    .from(spaceSlugs)
    .where(eq(spaceSlugs.slug, slug))
    .limit(1);
  return row ? row.free === true : true;
}

/**
 * Reserve the slug for an approved operation; false when it is taken. Again for the same operation it
 * is renewed, and a late repeat never moves the person's retry later or the end earlier.
 *
 * `sent`: the wallet sent it, so its own times replace the earlier ones (the person's retry starts
 * later). Such a renewal takes nothing back: not even a slug the same person took again meanwhile.
 */
export async function reserveSlug(
  slug: string,
  holder: SlugHolder,
  {
    now,
    until,
    sent = false,
  }: { now: Date; until: { retryFrom: Date; expiresAt: Date }; sent?: boolean },
  { db }: DbConfig,
): Promise<boolean> {
  const same = sql`${spaceSlugs.operationId} = ${holder.operationId} and ${spaceSlugs.channelId} = ${holder.channelId}::uuid`;
  const rows = await db
    .insert(spaceSlugs)
    .values({
      slug,
      channelId: holder.channelId,
      state: 'reserved',
      operationId: holder.operationId,
      reservedForSub: holder.sub,
      retryFrom: until.retryFrom,
      expiresAt: until.expiresAt,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: spaceSlugs.slug,
      set: {
        channelId: holder.channelId,
        operationId: holder.operationId,
        reservedForSub: holder.sub,
        web3SpaceId: null,
        retryFrom: sent
          ? sql`excluded.retry_from`
          : sql`case when ${same} then least(${spaceSlugs.retryFrom}, excluded.retry_from)
              else excluded.retry_from end`,
        expiresAt: sent
          ? sql`excluded.expires_at`
          : sql`case when ${same} then greatest(${spaceSlugs.expiresAt}, excluded.expires_at)
              else excluded.expires_at end`,
        updatedAt: now,
      },
      setWhere: takeable(sent ? { ...holder, sub: null } : holder, now),
    })
    .returning();
  return rows.length === 1;
}

/** The wallet failed before it returned a hash: the same person may take the slug again now. */
export async function allowSlugRetry(
  slug: string,
  holder: SlugHolder,
  { now }: { now: Date },
  { db }: DbConfig,
): Promise<void> {
  await db
    .update(spaceSlugs)
    .set({ retryFrom: now, updatedAt: now })
    .where(
      and(
        eq(spaceSlugs.slug, slug),
        eq(spaceSlugs.state, 'reserved'),
        eq(spaceSlugs.channelId, holder.channelId),
        eq(spaceSlugs.operationId, holder.operationId),
      ),
    );
}

/**
 * Give up what this operation has of the slug: its reservation, or, given the Space's on-chain id,
 * its claim when the Space could not be saved in the channel after all. Another operation's, and
 * any other Space's, stays.
 */
export async function releaseSlug(
  slug: string,
  holder: SlugHolder,
  { web3SpaceId }: { web3SpaceId?: number },
  { db }: DbConfig,
): Promise<void> {
  await db
    .delete(spaceSlugs)
    .where(
      and(
        eq(spaceSlugs.slug, slug),
        eq(spaceSlugs.channelId, holder.channelId),
        eq(spaceSlugs.operationId, holder.operationId),
        web3SpaceId === undefined
          ? eq(spaceSlugs.state, 'reserved')
          : sql`(${spaceSlugs.state} = 'reserved' or ${spaceSlugs.web3SpaceId} = ${web3SpaceId})`,
      ),
    );
}

export type SpaceClaim = 'claimed' | 'slug_taken' | 'other_channel';

class ClaimRefused extends Error {
  constructor(readonly reason: Exclude<SpaceClaim, 'claimed'>) {
    super(reason);
  }
}

/**
 * The Space is verified on chain: record its owner channel and its slug, both or neither, before
 * the channel's own database is written. Repeated for the same operation it answers the same.
 */
export async function claimSpace(
  slug: string,
  holder: SlugHolder,
  { web3SpaceId, now }: { web3SpaceId: number; now: Date },
  { db }: DbConfig,
): Promise<SpaceClaim> {
  try {
    return await db.transaction(async (tx): Promise<SpaceClaim> => {
      const owner = await tx
        .insert(spaceOwners)
        .values({
          web3SpaceId,
          channelId: holder.channelId,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: spaceOwners.web3SpaceId,
          set: { updatedAt: now },
          setWhere: eq(spaceOwners.channelId, holder.channelId),
        })
        .returning();
      if (owner.length !== 1) throw new ClaimRefused('other_channel');
      const claimed = await tx
        .insert(spaceSlugs)
        .values({
          slug,
          channelId: holder.channelId,
          state: 'owned',
          web3SpaceId,
          operationId: holder.operationId,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: spaceSlugs.slug,
          set: {
            channelId: holder.channelId,
            state: 'owned',
            web3SpaceId,
            operationId: holder.operationId,
            reservedForSub: null,
            retryFrom: null,
            expiresAt: null,
            updatedAt: now,
          },
          setWhere: sql`(${takeable(holder, now)}) or (
            ${spaceSlugs.state} = 'owned' and ${spaceSlugs.channelId} = ${
            holder.channelId
          }::uuid
            and ${spaceSlugs.operationId} = ${holder.operationId}
            and ${spaceSlugs.web3SpaceId} = ${web3SpaceId})`,
        })
        .returning();
      if (claimed.length !== 1) throw new ClaimRefused('slug_taken');
      return 'claimed';
    });
  } catch (error) {
    if (error instanceof ClaimRefused) return error.reason;
    throw error;
  }
}

/**
 * Whether a slug no Hypha Space has is taken all the same: by a Space of another channel, by an
 * app operation's claim whose Space is not saved yet, or by a live reservation. For the Hypha app's
 * own check before a Space is created or renamed.
 *
 * `sub`: the person asking. A hold their own create form left behind does not count once they may
 * take the slug again.
 */
export async function isSlugTakenBeyondHypha(
  slug: string,
  { now, sub = null }: { now: Date; sub?: string | null },
  { db }: DbConfig,
): Promise<boolean> {
  const at = now.toISOString();
  const [row] = await db
    .select({
      taken: sql<boolean>`(${spaceSlugs.state} = 'owned' and (${
        spaceSlugs.channelId
      } <> ${HYPHA_CHANNEL_ID}::uuid or ${spaceSlugs.operationId} is not null))
        or (${spaceSlugs.state} = 'reserved'
          and ${spaceSlugs.expiresAt} > ${at}::timestamptz
          and not coalesce(${spaceSlugs.reservedForSub} = ${sub}::text
            and ${spaceSlugs.channelId} = ${HYPHA_CHANNEL_ID}::uuid
            and ${spaceSlugs.operationId} like ${`${FORM_HOLD_PREFIX}%`}
            and ${spaceSlugs.retryFrom} <= ${at}::timestamptz, false))`,
    })
    .from(spaceSlugs)
    .where(eq(spaceSlugs.slug, slug))
    .limit(1);
  return row?.taken === true;
}

/** Which of the slugs a Space of the channel has, with the on-chain id recorded for it. */
export async function findOwnedSlugs(
  channelId: string,
  slugs: readonly string[],
  { db }: DbConfig,
): Promise<Map<string, number | null>> {
  if (slugs.length === 0) return new Map();
  const rows = await db
    .select({ slug: spaceSlugs.slug, web3SpaceId: spaceSlugs.web3SpaceId })
    .from(spaceSlugs)
    .where(
      and(
        inArray(spaceSlugs.slug, [...slugs]),
        eq(spaceSlugs.channelId, channelId),
        eq(spaceSlugs.state, 'owned'),
      ),
    );
  return new Map(rows.map((row) => [row.slug, row.web3SpaceId]));
}
