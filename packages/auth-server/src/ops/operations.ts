import pg from 'pg';
import {
  SLUG_HOLD_MS,
  createOpsChainClient,
  finalizedBlock,
  isSpaceChain,
  readSentOperation,
  recheckConfirmedOperation,
  searchSentOperation,
  type ConfirmedRecheck,
  type FinalizedBlock,
  type OpsChainClient,
} from '@hypha-platform/core/app-operations/ops';
import { HYPHA_CHANNEL_ID } from '../client-profiles';
import {
  DEFAULT_SOURCE_ENVIRONMENT,
  LOCAL_HOSTS,
  MAIN_SOURCE_PURPOSE,
} from './constants';
import { OpsError, inTransaction, type OpsContext, type Tx } from './context';
import { writeAudit } from './audit';
import { createOpsSecretStore, withoutTimeoutParams } from './sources';

/**
 * App operations that did not finish by themselves (#3010). Names free themselves by their dates and
 * apps check their own operations, so what is left here is rare, and looked at on demand:
 *
 * - `operation list`: what needs a person (read-only);
 * - `operation settle`: ends what is not on chain or failed there, and frees the slugs of operations that failed;
 * - `operation recheck`: compares saved Spaces with final blocks of the chain (read-only);
 * - `operation purge`: deletes old operations and run-out reservations.
 *
 * Operations live in the database of their channel, the slugs in the platform's. Hypha's channel is
 * both; another channel's database is opened with its stored secret, and that read is audited. Nothing
 * here saves a Space: that needs the person's wallet, so the approval page or the app's check does it.
 * What is returned names operations, slugs and on-chain ids; never a person, a wallet or a hash.
 */
type Db = Pick<Tx, 'query'>;

type ChannelAccess = {
  channel: { id: string; slug: string };
  /** The channel's own database. */
  db: Db;
  /** The same, for a transaction; null when it is the platform's database, and one covers both. */
  pool: pg.Pool | null;
};

const CONNECT_TIMEOUT_MS = 8_000;
const QUERY_TIMEOUT_MS = 60_000;

/** The driver lets a `host` parameter override the URL's host. */
const isLocal = (value: string) => {
  const { hostname, searchParams } = new URL(value);
  return (
    LOCAL_HOSTS.has(hostname) &&
    !searchParams.has('host') &&
    !searchParams.has('hostaddr')
  );
};

async function withChannel<T>(
  ctx: OpsContext,
  channelSlug: string,
  run: (access: ChannelAccess) => Promise<T>,
): Promise<T> {
  const { rows } = await ctx.pool.query<{
    id: string;
    slug: string;
    status: string;
  }>('select id, slug, status from channels where slug = $1', [channelSlug]);
  const channel = rows[0];
  if (!channel) throw new OpsError('not_found', `no channel "${channelSlug}"`);
  if (channel.id === HYPHA_CHANNEL_ID)
    return run({ channel, db: ctx.pool, pool: null });

  const sources = await ctx.pool.query<{
    id: string;
    secret_ref: string;
    status: string;
  }>(
    `select id, secret_ref, status from channel_sources
      where channel_id = $1 and source_type = 'postgres' and environment = $2 and purpose = $3`,
    [channel.id, DEFAULT_SOURCE_ENVIRONMENT, MAIN_SOURCE_PURPOSE],
  );
  const source = sources.rows[0];
  if (!source)
    throw new OpsError(
      'not_found',
      `channel "${channel.slug}" has no ${MAIN_SOURCE_PURPOSE} ${DEFAULT_SOURCE_ENVIRONMENT} source`,
    );
  // As for requests: a source that is not active may be an old copy. Revoking a channel suspends its
  // source for good, and what it left must still be settled.
  if (source.status !== 'active' && channel.status !== 'revoked')
    throw new OpsError(
      'invalid',
      `the source of channel "${channel.slug}" is ${source.status}`,
    );
  const url = await createOpsSecretStore(ctx, {
    channelId: channel.id,
    sourceId: source.id,
  }).resolve(source.secret_ref, 'operations');
  if (ctx.remoteAllowed === false && !isLocal(url))
    throw new OpsError(
      'invalid',
      `the database of channel "${channel.slug}" is not on this computer: add --yes`,
    );
  const pool = new pg.Pool({
    connectionString: withoutTimeoutParams(url),
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    query_timeout: QUERY_TIMEOUT_MS,
    max: 2,
  });
  // An idle connection that drops must not end the process; the next query reports it.
  pool.on('error', () => undefined);
  try {
    return await run({ channel, db: pool, pool });
  } finally {
    await pool.end().catch(() => undefined);
  }
}

/**
 * One change in both databases, all of it or nothing. With two databases the platform's commits first,
 * so whatever changed in the channel's has its audit row; at worst a row names a change that was cut
 * off, and running the command again makes it.
 */
async function inBoth<T>(
  ctx: OpsContext,
  { pool }: ChannelAccess,
  fn: (tx: Tx, db: Db) => Promise<T>,
): Promise<T> {
  if (!pool) return inTransaction(ctx, (tx) => fn(tx, tx));
  const db = await pool.connect();
  try {
    await db.query('begin');
    const result = await inTransaction(ctx, (tx) => fn(tx, db));
    await db.query('commit');
    return result;
  } catch (error) {
    await db.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    db.release();
  }
}

/**
 * The chain to ask, once it is known to be Base; null while it does not answer. Another chain is
 * refused: it would look as if nothing had ever been sent.
 */
async function openChain(
  ctx: OpsContext,
  given?: OpsChainClient,
): Promise<OpsChainClient | null> {
  const client = given ?? createOpsChainClient(ctx.env.OPS_RPC_URL);
  const right = await isSpaceChain(client);
  if (right === false)
    throw new OpsError('invalid', 'OPS_RPC_URL is not an endpoint of Base');
  return right ? client : null;
}

/**
 * - `not_checked`: sent, an hour past its 24 hours, and nobody compared it with the chain since;
 * - `not_saved`: its Space was found on chain, could not be saved, and its time is over;
 * - `slug_kept`: it failed and still has its slug;
 * - `unknown_operation`: a slug is claimed for an operation the channel's database does not have.
 */
export type StuckReason =
  | 'not_checked'
  | 'not_saved'
  | 'slug_kept'
  | 'unknown_operation';

export type StuckOperation = {
  operationId: string;
  slug: string;
  reason: StuckReason;
  /** The approval, or when the slug was claimed. */
  since: string;
  web3SpaceId: number | null;
};

type SubmittedRow = {
  id: string;
  slug: string;
  error_code: string | null;
  approved_at: Date;
  user_op_hash: string | null;
  tx_hash: string | null;
  search_block: string | null;
};
type Stuck = StuckOperation & { row?: SubmittedRow };

const cutoff = (ms: number) => new Date(Date.now() - ms);

/**
 * An operation is looked at here an hour after its end, when its last block should be final; `settle`
 * asks the chain whether it is. `reconcile` counts from the same time.
 */
const SETTLE_AFTER_MS = SLUG_HOLD_MS + 60 * 60_000;

/**
 * How far `settle` goes back from where the last search stopped: an hour of blocks, one every 0.2 s.
 * The app searches blocks that are not final yet, and an hour later they are.
 */
const SEARCH_AGAIN_BLOCKS = 18_000;

async function findStuck(
  ctx: OpsContext,
  { channel, db }: ChannelAccess,
): Promise<Stuck[]> {
  const claims = (
    await ctx.pool.query<{
      slug: string;
      operation_id: string;
      web3_space_id: number | null;
      updated_at: Date;
    }>(
      `select slug, operation_id, web3_space_id, updated_at from space_slugs
        where channel_id = $1 and state = 'owned' and operation_id is not null`,
      [channel.id],
    )
  ).rows;
  const claimOf = new Map(claims.map((c) => [c.operation_id, c]));

  const submitted = (
    await db.query<SubmittedRow>(
      `select id, input->>'slug' as slug, error_code, approved_at, user_op_hash, tx_hash, search_block
         from app_operations where status = 'submitted' and approved_at <= $1
        order by approved_at, id`,
      [cutoff(SETTLE_AFTER_MS)],
    )
  ).rows;
  const stuck: Stuck[] = submitted.map((row) => ({
    operationId: row.id,
    slug: row.slug,
    reason: row.error_code === 'write_failed' ? 'not_saved' : 'not_checked',
    since: row.approved_at.toISOString(),
    web3SpaceId: claimOf.get(row.id)?.web3_space_id ?? null,
    row,
  }));
  if (claims.length === 0) return stuck;

  // Read after the claims: an operation that finished in between is seen as finished.
  const statuses = new Map(
    (
      await db.query<{ id: string; status: string }>(
        'select id, status from app_operations where id = any($1::text[])',
        [claims.map((c) => c.operation_id)],
      )
    ).rows.map((r) => [r.id, r.status]),
  );
  const saved = new Set(
    (
      await db.query<{ slug: string }>(
        'select slug from spaces where slug = any($1::text[])',
        [claims.map((c) => c.slug)],
      )
    ).rows.map((r) => r.slug),
  );
  for (const claim of claims) {
    const status = statuses.get(claim.operation_id);
    if (saved.has(claim.slug) || (status && status !== 'failed')) continue;
    stuck.push({
      operationId: claim.operation_id,
      slug: claim.slug,
      reason: status ? 'slug_kept' : 'unknown_operation',
      since: claim.updated_at.toISOString(),
      web3SpaceId: claim.web3_space_id,
    });
  }
  return stuck;
}

const shown = (s: Stuck): StuckOperation => ({
  operationId: s.operationId,
  slug: s.slug,
  reason: s.reason,
  since: s.since,
  web3SpaceId: s.web3SpaceId,
});

export async function listStuckOperations(
  ctx: OpsContext,
  input: { channelSlug: string },
): Promise<{ channel: string; operations: StuckOperation[] }> {
  return withChannel(ctx, input.channelSlug, async (access) => ({
    channel: access.channel.slug,
    operations: (await findStuck(ctx, access)).map(shown),
  }));
}

/**
 * - `ended`: it failed now (not on chain, or failed there; or given up when asked), its slug is free;
 * - `slug_freed`: it had failed before, and its slug is free now;
 * - `on_chain`: left as it is: the approval page or the app's check saves its Space;
 * - `not_final`: its last blocks could still be replaced, left as it is;
 * - `unfinished`, `unavailable`: the chain gave no answer now, left as it is;
 * - `left`: needs a decision, by naming it;
 * - `changed`: it was settled by someone else meanwhile.
 */
export type SettleOutcome =
  | 'ended'
  | 'slug_freed'
  | 'on_chain'
  | 'not_final'
  | 'unfinished'
  | 'unavailable'
  | 'left'
  | 'changed';

export type SettledOperation = StuckOperation & { outcome: SettleOutcome };

/** Nothing was changed after all: undoes the command's own transaction for this operation. */
class NothingToSettle extends Error {}

/** Whether a Space in the channel has the slug: then the claim on it is right. */
const SLUG_UNUSED = 'not exists (select 1 from spaces where slug = $1)';

export async function settleOperations(
  ctx: OpsContext,
  input: {
    channelSlug: string;
    /** Only this one. Without it, every stuck one whose answer is certain. */
    operationId?: string;
    /** Give up on a Space that is on chain and not saved. Only with `operationId`. */
    endUnsaved?: boolean;
  },
  chain?: OpsChainClient,
): Promise<{ channel: string; operations: SettledOperation[] }> {
  if (input.endUnsaved && !input.operationId)
    throw new OpsError('invalid', 'ending an unsaved one needs --operation');
  return withChannel(ctx, input.channelSlug, async (access) => {
    const { channel } = access;
    const all = await findStuck(ctx, access);
    const chosen = input.operationId
      ? all.filter((s) => s.operationId === input.operationId)
      : all;
    if (input.operationId && chosen.length === 0)
      throw new OpsError(
        'not_found',
        `no such operation needs attention on channel "${channel.slug}"`,
      );
    let client: OpsChainClient | null | undefined;
    let finalized: FinalizedBlock | null = null;

    /** Asks the chain, and saves how far it got: a run that is cut short is not lost. */
    const search = async (row: SubmittedRow, on: OpsChainClient) => {
      // bigint: the driver gives it as text.
      const from = row.search_block === null ? null : Number(row.search_block);
      const found = await searchSentOperation(
        {
          userOpHash: row.user_op_hash,
          approvedAt: row.approved_at,
          searchBlock: from && Math.max(0, from - SEARCH_AGAIN_BLOCKS),
        },
        on,
      );
      if (found.searchBlock !== null && found.searchBlock !== from)
        await access.db.query(
          `update app_operations set search_block = greatest(coalesce(search_block, 0), $2::bigint)
            where id = $1 and status = 'submitted'`,
          [row.id, found.searchBlock],
        );
      return found;
    };

    type End = {
      code:
        | 'timed_out'
        | 'chain_failed'
        | 'write_failed'
        | 'verification_failed';
      txHash: string | null;
      web3SpaceId: number | null;
    };
    /** How a sent operation ends now, or why it does not. */
    const endOf = async (
      item: Stuck,
      row: SubmittedRow,
    ): Promise<
      End | 'on_chain' | 'not_final' | 'unfinished' | 'unavailable'
    > => {
      const givenUp = (web3SpaceId: number | null, txHash: string | null) =>
        input.endUnsaved
          ? ({ code: 'write_failed', txHash, web3SpaceId } as const)
          : 'on_chain';
      // Verified before, with its id in the claim: nothing to ask, unless it is given up. That is for
      // good, so then the chain says again what it is.
      if (
        !input.endUnsaved &&
        item.reason === 'not_saved' &&
        item.web3SpaceId !== null
      )
        return 'on_chain';
      if (client === undefined) {
        client = await openChain(ctx, chain);
        finalized = client && (await finalizedBlock(client).catch(() => null));
      }
      if (!client || !finalized) return 'unavailable';
      if (finalized.at.getTime() < row.approved_at.getTime() + SLUG_HOLD_MS)
        return 'not_final';
      let txHash = row.tx_hash;
      if (!txHash) {
        const found = await search(row, client);
        if (found.outcome === 'absent')
          return { code: 'timed_out', txHash: null, web3SpaceId: null };
        if (found.outcome !== 'on_chain') return found.outcome;
        txHash = found.txHash ?? null;
      }
      const result = await readSentOperation(
        { userOpHash: row.user_op_hash, txHash },
        finalized,
        client,
      );
      if (result.kind === 'unavailable' || result.kind === 'not_final')
        return result.kind;
      if (result.kind === 'chain_failed')
        return { code: 'chain_failed', txHash, web3SpaceId: null };
      if (result.kind === 'no_space')
        return input.endUnsaved
          ? { code: 'verification_failed', txHash, web3SpaceId: null }
          : 'on_chain';
      return givenUp(result.web3SpaceId, txHash);
    };

    /** Unless a Space in the channel has it. */
    const freeSlug = async (
      tx: Tx,
      db: Db,
      item: Stuck,
      web3SpaceId: number | null,
    ) => {
      const unused = await db.query(`select 1 where ${SLUG_UNUSED}`, [
        item.slug,
      ]);
      if (unused.rowCount !== 1) return 0;
      const freed = await tx.query(
        `delete from space_slugs
          where slug = $1 and channel_id = $2 and operation_id = $3
            and (state = 'reserved' or web3_space_id is not distinct from $4::int)`,
        [item.slug, channel.id, item.operationId, web3SpaceId],
      );
      return freed.rowCount ?? 0;
    };

    const settle = async (item: Stuck): Promise<SettleOutcome> => {
      if (item.reason === 'unknown_operation' && !input.operationId)
        return 'left';
      const end = item.row ? await endOf(item, item.row) : null;
      if (typeof end === 'string') return end;
      const web3SpaceId = end?.web3SpaceId ?? item.web3SpaceId;
      try {
        await inBoth(ctx, access, async (tx, db) => {
          await writeAudit(tx, ctx.actor, {
            action: 'operation.settle',
            channelId: channel.id,
            detail: {
              channel: channel.slug,
              operation: item.operationId,
              slug: item.slug,
              reason: item.reason,
              outcome: end?.code ?? 'slug_freed',
              web3SpaceId,
            },
          });
          // The operation first: whoever saves its Space meanwhile finds it ended and gives up.
          if (end) {
            const ended = await db.query(
              `update app_operations
                  set status = 'failed', error_code = $2, updated_at = now(),
                      checked_at = greatest(checked_at, now()),
                      tx_hash = coalesce($4, tx_hash),
                      result = case when $3::int is null then result else
                        jsonb_build_object('spaceId', null, 'spaceSlug', null, 'web3SpaceId', $3::int) end
                where id = $1 and status = 'submitted' and error_code is not distinct from $5`,
              [
                item.operationId,
                end.code,
                end.web3SpaceId,
                end.txHash,
                item.row?.error_code ?? null,
              ],
            );
            if (ended.rowCount !== 1) throw new NothingToSettle();
          }
          // In two databases the slug waits until the end is saved: without it, whoever saves the
          // Space meanwhile would do so without its slug.
          if (end && access.pool) return;
          const freed = await freeSlug(tx, db, item, web3SpaceId);
          if (!end && !freed) throw new NothingToSettle();
        });
        // If this fails the slug is kept by a failed operation, which `list` shows and `settle` frees.
        if (end && access.pool)
          await inTransaction(ctx, (tx) =>
            freeSlug(tx, access.db, item, web3SpaceId),
          );
      } catch (error) {
        if (error instanceof NothingToSettle) return 'changed';
        throw error;
      }
      return end ? 'ended' : 'slug_freed';
    };

    const operations: SettledOperation[] = [];
    for (const item of chosen)
      operations.push({ ...shown(item), outcome: await settle(item) });
    return { channel: channel.slug, operations };
  });
}

/** How far back `recheck` looks without `--days`. */
export const RECHECK_DAYS = 7;

export type RecheckedOperation = {
  operationId: string;
  slug: string | null;
  web3SpaceId: number | null;
  outcome: ConfirmedRecheck;
};

/** Compares the Spaces saved in the last days with final blocks (K170). Changes nothing. */
export async function recheckOperations(
  ctx: OpsContext,
  input: { channelSlug: string; days?: number },
  chain?: OpsChainClient,
): Promise<{
  channel: string;
  days: number;
  checked: number;
  /** Saved so recently that their block is not final: nothing is wrong, look again later. */
  notFinal: number;
  /** The ones that are not as expected, or could not be read. */
  operations: RecheckedOperation[];
}> {
  const days = input.days ?? RECHECK_DAYS;
  return withChannel(ctx, input.channelSlug, async ({ channel, db }) => {
    const { rows } = await db.query<{
      id: string;
      slug: string | null;
      user_op_hash: string | null;
      tx_hash: string | null;
      web3_space_id: number | null;
    }>(
      `select id, result->>'spaceSlug' as slug, user_op_hash, tx_hash,
              (result->>'web3SpaceId')::int as web3_space_id
         from app_operations
        where status = 'confirmed' and updated_at > $1 order by updated_at, id`,
      [cutoff(days * 86_400_000)],
    );
    const base = { channel: channel.slug, days, checked: rows.length };
    if (rows.length === 0) return { ...base, notFinal: 0, operations: [] };
    let finalized: FinalizedBlock;
    const client = await openChain(ctx, chain);
    try {
      if (!client) throw new Error('no answer');
      finalized = await finalizedBlock(client);
    } catch {
      throw new OpsError('state', 'the chain could not be read, try again');
    }
    let notFinal = 0;
    const operations: RecheckedOperation[] = [];
    for (const row of rows) {
      const outcome = await recheckConfirmedOperation(
        {
          userOpHash: row.user_op_hash,
          txHash: row.tx_hash,
          web3SpaceId: row.web3_space_id,
        },
        finalized,
        client,
      );
      if (outcome === 'not_final') notFinal += 1;
      else if (outcome !== 'ok')
        operations.push({
          operationId: row.id,
          slug: row.slug,
          web3SpaceId: row.web3_space_id,
          outcome,
        });
    }
    return { ...base, notFinal, operations };
  });
}

/** What `purge` keeps without `--older-than-days`, and the least it accepts. */
export const PURGE_DAYS = 90;
export const PURGE_MIN_DAYS = 7;

/**
 * Deletes operations that ended long ago without a Space, and reservations that ran out as long ago.
 * Kept whatever their age: confirmed operations, ones still sent, and any with an on-chain id, in its
 * result or in its claim on the slug.
 */
export async function purgeOperations(
  ctx: OpsContext,
  input: { channelSlug: string; olderThanDays?: number },
): Promise<{
  channel: string;
  olderThanDays: number;
  operations: number;
  reservations: number;
}> {
  const olderThanDays = input.olderThanDays ?? PURGE_DAYS;
  if (olderThanDays < PURGE_MIN_DAYS)
    throw new OpsError(
      'invalid',
      `--older-than-days must be at least ${PURGE_MIN_DAYS}`,
    );
  return withChannel(ctx, input.channelSlug, async (access) => {
    const { channel } = access;
    const before = cutoff(olderThanDays * 86_400_000);
    return inBoth(ctx, access, async (tx, db) => {
      const claimed = (
        await tx.query<{ operation_id: string }>(
          `select operation_id from space_slugs
            where channel_id = $1 and state = 'owned' and operation_id is not null`,
          [channel.id],
        )
      ).rows.map((r) => r.operation_id);
      const reservations =
        (
          await tx.query(
            `delete from space_slugs where channel_id = $1 and state = 'reserved' and expires_at < $2`,
            [channel.id, before],
          )
        ).rowCount ?? 0;
      const operations =
        (
          await db.query(
            `delete from app_operations
              where status in ('pending', 'signing', 'rejected', 'failed') and result is null
                and greatest(expires_at, updated_at) < $1 and id <> all($2::text[])`,
            [before, claimed],
          )
        ).rowCount ?? 0;
      if (operations || reservations)
        await writeAudit(tx, ctx.actor, {
          action: 'operation.purge',
          channelId: channel.id,
          detail: {
            channel: channel.slug,
            olderThanDays,
            operations,
            reservations,
          },
        });
      return { channel: channel.slug, olderThanDays, operations, reservations };
    });
  });
}
