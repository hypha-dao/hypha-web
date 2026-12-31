import { and, desc, eq, gt, inArray, ne, or, sql } from 'drizzle-orm';
import { appOperations, spaces } from '@hypha-platform/storage-postgres';
import type { AppOperationType } from '@hypha-platform/storage-postgres';
import type { DbConfig } from '../../common/server/types';
import { SLUG_HOLD_MS } from '../status';
import type { OperationRow } from '../status';

/** Serialises one person's prepares, so the hour's limit, the cap and supersede cannot be raced. */
const OPERATION_PREPARE_LOCK_NAMESPACE = 3010;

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

export type StoredOperation = OperationRow & {
  requestHash: string;
  /** The next block to look for the user operation in; null before the first search. */
  searchBlock: number | null;
};

/** The columns of a full row that the flow reads. */
function toStored(row: typeof appOperations.$inferSelect): StoredOperation {
  return {
    id: row.id,
    clientId: row.clientId,
    personId: row.personId,
    type: row.type,
    input: row.input,
    status: row.status,
    expiresAt: row.expiresAt,
    approvedAt: row.approvedAt,
    userOpHash: row.userOpHash,
    txHash: row.txHash,
    result: row.result,
    errorCode: row.errorCode,
    createdAt: row.createdAt,
    searchBlock: row.searchBlock,
    checkedAt: row.checkedAt,
    requestHash: row.requestHash,
  };
}

/** One app's operation for one person, or null. Another app's or person's reads as missing. */
export async function selectOperation(
  where: { id: string; clientId: string; personId: number },
  { db }: DbConfig,
): Promise<StoredOperation | null> {
  const [row] = await db
    .select(columns)
    .from(appOperations)
    .where(
      and(
        eq(appOperations.id, where.id),
        eq(appOperations.clientId, where.clientId),
        eq(appOperations.personId, where.personId),
      ),
    )
    .limit(1);
  return (row as StoredOperation | undefined) ?? null;
}

export async function selectOperationByKey(
  where: { clientId: string; personId: number; idempotencyKey: string },
  { db }: DbConfig,
): Promise<StoredOperation | null> {
  const [row] = await db
    .select(columns)
    .from(appOperations)
    .where(
      and(
        eq(appOperations.clientId, where.clientId),
        eq(appOperations.personId, where.personId),
        eq(appOperations.idempotencyKey, where.idempotencyKey),
      ),
    )
    .limit(1);
  return (row as StoredOperation | undefined) ?? null;
}

/** Whether a Space in this database already uses the slug (case as stored). */
export async function isSpaceSlugTaken(
  slug: string,
  { db }: DbConfig,
): Promise<boolean> {
  const [row] = await db
    .select({ id: spaces.id })
    .from(spaces)
    .where(eq(spaces.slug, slug))
    .limit(1);
  return Boolean(row);
}

export type NewOperation = {
  id: string;
  clientId: string;
  personId: number;
  type: AppOperationType;
  input: Record<string, unknown>;
  idempotencyKey: string;
  requestHash: string;
  expiresAt: Date;
};

export type PrepareWriteResult =
  | { kind: 'created'; row: StoredOperation }
  | { kind: 'replay'; row: StoredOperation }
  | { kind: 'limit' }
  | { kind: 'rate_limited'; retryAfterSeconds: number };

/**
 * Store a prepared operation, in one transaction under a lock per person:
 * - the same idempotency key again returns the stored operation (the caller compares the
 *   request hash);
 * - at most `perWindow` operations are stored for the person in a window, across their apps and every
 *   instance of the server: the rows themselves are the count;
 * - older pending operations of the same type by the same app and person end now (supersede); an
 *   operation being signed or submitted is never superseded;
 * - at most `maxOpen` operations stay open (pending, signing or submitted, before their end).
 */
export async function insertOperation(
  op: NewOperation,
  {
    maxOpen,
    perWindow,
    now,
  }: {
    maxOpen: number;
    perWindow: { limit: number; windowMs: number };
    now: Date;
  },
  { db }: DbConfig,
): Promise<PrepareWriteResult> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(${OPERATION_PREPARE_LOCK_NAMESPACE}, ${op.personId}::int)`,
    );

    const [keyed] = await tx
      .select(columns)
      .from(appOperations)
      .where(
        and(
          eq(appOperations.clientId, op.clientId),
          eq(appOperations.personId, op.personId),
          eq(appOperations.idempotencyKey, op.idempotencyKey),
        ),
      )
      .limit(1);
    if (keyed) return { kind: 'replay', row: keyed as StoredOperation };

    // The newest ones first: the last of a full window is the one that has to leave it.
    const recent = await tx
      .select({ createdAt: appOperations.createdAt })
      .from(appOperations)
      .where(
        and(
          eq(appOperations.personId, op.personId),
          gt(
            appOperations.createdAt,
            new Date(now.getTime() - perWindow.windowMs),
          ),
        ),
      )
      .orderBy(desc(appOperations.createdAt))
      .limit(perWindow.limit);
    const oldest = recent[perWindow.limit - 1];
    if (oldest)
      return {
        kind: 'rate_limited',
        retryAfterSeconds: Math.max(
          1,
          Math.ceil(
            (oldest.createdAt.getTime() + perWindow.windowMs - now.getTime()) /
              1000,
          ),
        ),
      };

    const mine = and(
      eq(appOperations.clientId, op.clientId),
      eq(appOperations.personId, op.personId),
    );

    const live = gt(appOperations.expiresAt, now);
    const replaced = and(
      eq(appOperations.type, op.type),
      eq(appOperations.status, 'pending'),
    );

    // Counted before anything is replaced: a refused prepare leaves every operation as it was.
    // The pending one of this type is not counted, since the new one replaces it.
    const open = await tx
      .select({ id: appOperations.id })
      .from(appOperations)
      .where(
        and(
          mine,
          or(
            and(inArray(appOperations.status, ['pending', 'signing']), live),
            // A sent one by its approval, as `readOperationState` does.
            and(
              eq(appOperations.status, 'submitted'),
              gt(
                appOperations.approvedAt,
                new Date(now.getTime() - SLUG_HOLD_MS),
              ),
            ),
          ),
          or(
            ne(appOperations.type, op.type),
            ne(appOperations.status, 'pending'),
          ),
        ),
      )
      .limit(maxOpen);
    if (open.length >= maxOpen) return { kind: 'limit' };

    await tx
      .update(appOperations)
      .set({ expiresAt: now, updatedAt: now })
      .where(and(mine, replaced, live));

    const [row] = await tx
      .insert(appOperations)
      .values({
        ...op,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    if (!row) throw new Error('app operation insert returned no row');
    return { kind: 'created', row: toStored(row) };
  });
}
