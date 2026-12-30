import { and, eq, gt, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import {
  appOperations,
  events,
  spaces,
} from '@hypha-platform/storage-postgres';
import type { AppOperationResult } from '@hypha-platform/storage-postgres';
import type { DbConfig } from '../../common/server/types';
import { createSpace } from '../../space/server/mutations';
import type { CreateSpaceInput } from '../../space/types';
import { SLUG_HOLD_MS } from '../status';
import type { StoredOperation } from './store';

/**
 * The approval page's writes to an operation (#3010). Each one is a single conditional update, so
 * a step taken twice, or out of order, changes nothing and the caller re-reads the row:
 *
 * pending ──approve──▶ signing ──user operation hash──▶ submitted ──confirm──▶ confirmed
 *    │                    │                                  └──refused, or not found in time──▶ failed
 *    └──cancel──▶ rejected └──wallet error──▶ (signing, window closed: reads `unknown`)
 */

const columns = {
  id: appOperations.id,
  clientId: appOperations.clientId,
  personId: appOperations.personId,
  type: appOperations.type,
  input: appOperations.input,
  status: appOperations.status,
  expiresAt: appOperations.expiresAt,
  approvedAt: appOperations.approvedAt,
  userOpHash: appOperations.userOpHash,
  txHash: appOperations.txHash,
  result: appOperations.result,
  errorCode: appOperations.errorCode,
  createdAt: appOperations.createdAt,
  searchBlock: appOperations.searchBlock,
  checkedAt: appOperations.checkedAt,
  requestHash: appOperations.requestHash,
};

/** The operation by id alone, for the approval page (it checks the person itself). */
export async function selectOperationById(
  id: string,
  { db }: DbConfig,
): Promise<StoredOperation | null> {
  const [row] = await db
    .select(columns)
    .from(appOperations)
    .where(eq(appOperations.id, id))
    .limit(1);
  return (row as StoredOperation | undefined) ?? null;
}

/** This person's other operations for the slug that the wallet sent: open still, or confirmed. */
export async function selectEarlierTries(
  {
    exceptId,
    personId,
    slug,
  }: { exceptId: string; personId: number; slug: string },
  { db }: DbConfig,
): Promise<StoredOperation[]> {
  const rows = await db
    .select(columns)
    .from(appOperations)
    .where(
      and(
        eq(appOperations.personId, personId),
        inArray(appOperations.status, ['submitted', 'confirmed']),
        eq(appOperations.type, 'space.create'),
        ne(appOperations.id, exceptId),
        sql`${appOperations.input}->>'slug' = ${slug}`,
      ),
    );
  return rows as StoredOperation[];
}

/**
 * Approve: the single-use claim. A pending operation of this person, within its expiry, becomes
 * `signing`, with the approval time and the window for the wallet's hash. Null when it was not
 * pending (claimed already, cancelled, expired).
 */
export async function claimForSigning(
  where: { id: string; personId: number },
  { now, signingUntil }: { now: Date; signingUntil: Date },
  { db }: DbConfig,
): Promise<boolean> {
  const rows = await db
    .update(appOperations)
    .set({
      status: 'signing',
      approvedAt: now,
      expiresAt: signingUntil,
      updatedAt: now,
    })
    .where(
      and(
        eq(appOperations.id, where.id),
        eq(appOperations.personId, where.personId),
        eq(appOperations.status, 'pending'),
        gt(appOperations.expiresAt, now),
      ),
    )
    .returning();
  return rows.length === 1;
}

/** Cancel on the page: only while pending and within its expiry. */
export async function rejectOperation(
  where: { id: string; personId: number },
  { now }: { now: Date },
  { db }: DbConfig,
): Promise<boolean> {
  const rows = await db
    .update(appOperations)
    .set({ status: 'rejected', updatedAt: now })
    .where(
      and(
        eq(appOperations.id, where.id),
        eq(appOperations.personId, where.personId),
        eq(appOperations.status, 'pending'),
        gt(appOperations.expiresAt, now),
      ),
    )
    .returning();
  return rows.length === 1;
}

export type HashRecord = 'recorded' | 'not_signing' | 'hash_in_use';

/**
 * The wallet returned its user operation hash: saved at once, before anything waits for the
 * receipt, and the operation becomes `submitted`, until 24 hours after its approval. Accepted after
 * the signing window too, until that end. It is a lookup handle, not a claim: the same hash on two operations is
 * settled by the chain checks (sender and Space), and only a confirmed one keeps it for itself.
 */
export async function recordUserOpHash(
  where: { id: string; personId: number },
  { hash, now }: { hash: `0x${string}`; now: Date },
  { db }: DbConfig,
): Promise<HashRecord> {
  const lowered = hash.toLowerCase();
  const [other] = await db
    .select({ id: appOperations.id })
    .from(appOperations)
    .where(
      and(
        ne(appOperations.id, where.id),
        eq(appOperations.userOpHash, lowered),
        eq(appOperations.status, 'confirmed'),
      ),
    )
    .limit(1);
  if (other) return 'hash_in_use';
  const rows = await db
    .update(appOperations)
    .set({
      status: 'submitted',
      userOpHash: lowered,
      expiresAt: sql`${appOperations.approvedAt} + make_interval(secs => ${
        SLUG_HOLD_MS / 1000
      })`,
      updatedAt: now,
    })
    .where(
      and(
        eq(appOperations.id, where.id),
        eq(appOperations.personId, where.personId),
        eq(appOperations.status, 'signing'),
        isNull(appOperations.userOpHash),
        isNull(appOperations.txHash),
        gt(appOperations.approvedAt, new Date(now.getTime() - SLUG_HOLD_MS)),
      ),
    )
    .returning();
  return rows.length === 1 ? 'recorded' : 'not_signing';
}

/** Checks may overlap: an older one that is saved last does not move the time back. */
const latest = (at: Date) =>
  sql`greatest(${appOperations.checkedAt}, ${at.toISOString()}::timestamptz)`;

/**
 * A comparison with the chain that settled nothing: when it was made, and where the next search for
 * the user operation starts (only moves forward).
 */
export async function saveCheck(
  id: string,
  { checkedAt, searchBlock }: { checkedAt: Date; searchBlock?: number },
  { db }: DbConfig,
): Promise<void> {
  await db
    .update(appOperations)
    .set({
      checkedAt: latest(checkedAt),
      ...(searchBlock !== undefined
        ? {
            searchBlock: sql`greatest(coalesce(${appOperations.searchBlock}, 0), ${searchBlock}::bigint)`,
          }
        : {}),
    })
    .where(and(eq(appOperations.id, id), eq(appOperations.status, 'submitted')))
    .returning();
}

/**
 * The Space was verified on chain and its write failed: noted on the submitted operation, so that
 * past its end a second failure, and not the first one, ends it. With the transaction, so that the
 * next check goes straight to it instead of searching the chain again.
 */
export async function noteWriteFailure(
  id: string,
  { txHash, now }: { txHash: `0x${string}`; now: Date },
  { db }: DbConfig,
): Promise<void> {
  await db
    .update(appOperations)
    .set({
      errorCode: 'write_failed',
      txHash: txHash.toLowerCase(),
      checkedAt: latest(now),
    })
    .where(and(eq(appOperations.id, id), eq(appOperations.status, 'submitted')))
    .returning();
}

/**
 * The wallet failed before it returned a hash. Whether it sent anything is not known, so the
 * operation is not ended: its window closes now and it reads `unknown` (no retry, nothing looks
 * for it). The code is kept for whoever checks it by hand.
 */
export async function recordWalletError(
  where: { id: string; personId: number },
  { now }: { now: Date },
  { db }: DbConfig,
): Promise<boolean> {
  const rows = await db
    .update(appOperations)
    .set({ expiresAt: now, errorCode: 'wallet_error', updatedAt: now })
    .where(
      and(
        eq(appOperations.id, where.id),
        eq(appOperations.personId, where.personId),
        eq(appOperations.status, 'signing'),
        isNull(appOperations.userOpHash),
        isNull(appOperations.txHash),
      ),
    )
    .returning();
  return rows.length === 1;
}

export type FailureCode =
  | 'chain_failed'
  | 'verification_failed'
  | 'slug_taken'
  | 'space_exists'
  /** Not found on chain by its end. */
  | 'timed_out'
  /** Verified on chain, and still not saved after its end. */
  | 'write_failed';

/**
 * A submitted operation that ends without a Space here: the chain checks refused it, its Space cannot
 * be saved, or it was not found on chain in time. `failed` is final.
 */
export async function failOperation(
  id: string,
  {
    code,
    txHash,
    web3SpaceId,
    now,
  }: {
    code: FailureCode;
    txHash: `0x${string}` | null;
    web3SpaceId?: number;
    now: Date;
  },
  { db }: DbConfig,
): Promise<boolean> {
  const set = {
    status: 'failed' as const,
    errorCode: code,
    checkedAt: latest(now),
    updatedAt: now,
    // The on-chain id is kept for whoever finishes it by hand.
    ...(web3SpaceId !== undefined
      ? {
          result: {
            spaceId: null,
            spaceSlug: null,
            web3SpaceId,
          } satisfies AppOperationResult,
        }
      : {}),
  };
  const rows = await db
    .update(appOperations)
    .set(txHash ? { ...set, txHash: txHash.toLowerCase() } : set)
    .where(and(eq(appOperations.id, id), eq(appOperations.status, 'submitted')))
    .returning();
  return rows.length === 1;
}

export type ConfirmWrite =
  | { kind: 'confirmed'; result: AppOperationResult }
  | { kind: 'not_submitted' }
  | { kind: 'slug_taken' }
  | { kind: 'space_exists' };

/**
 * The verified Space, written: in one transaction of the channel's database, with the operation
 * row locked, the Space row and its creator's join event are inserted (as the Hypha app's create
 * flow does) and the operation becomes `confirmed`. Nothing is written when the operation is no
 * longer submitted, or the slug or the on-chain id is taken in the channel; a failed write leaves
 * it submitted, to be confirmed again. Another operation may have the same transaction (a bundle):
 * the on-chain id is what tells two Spaces apart.
 */
export async function confirmSpaceCreate(
  op: { id: string },
  space: {
    title: string;
    description: string;
    slug: string;
    sandbox: boolean;
    web3SpaceId: number;
    executor: `0x${string}`;
    /** The person's wallet: the Space's first member on chain. */
    creator: `0x${string}`;
    txHash: `0x${string}`;
  },
  { now }: { now: Date },
  { db }: DbConfig,
): Promise<ConfirmWrite> {
  return db.transaction(async (tx) => {
    const locked = await tx.execute(
      sql`select status from app_operations where id = ${op.id} for update`,
    );
    const status = ((locked as { rows?: Array<{ status?: string }> }).rows ??
      [])[0]?.status;
    if (status !== 'submitted') return { kind: 'not_submitted' };

    const txHash = space.txHash.toLowerCase();
    const [existing] = await tx
      .select({ id: spaces.id })
      .from(spaces)
      .where(
        or(
          eq(spaces.web3SpaceId, space.web3SpaceId),
          sql`lower(${spaces.address}) = ${space.executor.toLowerCase()}`,
        ),
      )
      .limit(1);
    if (existing) return { kind: 'space_exists' };
    const [slugRow] = await tx
      .select({ id: spaces.id })
      .from(spaces)
      .where(eq(spaces.slug, space.slug))
      .limit(1);
    if (slugRow) return { kind: 'slug_taken' };

    // The on-chain id and address go in with the input, as the Hypha app's create path does.
    const row: CreateSpaceInput & { web3SpaceId: number; address: string } = {
      title: space.title,
      description: space.description,
      slug: space.slug,
      flags: space.sandbox ? ['sandbox'] : [],
      web3SpaceId: space.web3SpaceId,
      address: space.executor,
    };
    const created = await createSpace(row, {
      db: tx as unknown as DbConfig['db'],
    });
    await tx.insert(events).values({
      type: 'joinSpace',
      referenceEntity: 'space',
      referenceId: created.id,
      parameters: { memberAddress: space.creator },
      createdAt: now,
    });
    const result: AppOperationResult = {
      spaceId: created.id,
      spaceSlug: created.slug,
      web3SpaceId: space.web3SpaceId,
    };
    await tx
      .update(appOperations)
      .set({
        status: 'confirmed',
        txHash,
        result,
        errorCode: null,
        checkedAt: latest(now),
        updatedAt: now,
      })
      .where(eq(appOperations.id, op.id));
    return { kind: 'confirmed', result };
  });
}
