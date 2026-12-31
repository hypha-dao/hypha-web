import 'server-only';

import type { ServiceActor } from '../../data-access/types';
import {
  confirmSpaceCreate,
  failOperation,
  isSpaceSlugTaken,
  noteOperationWriteFailure,
  saveOperationCheck,
  selectOperationById,
} from '../../data-access/operations';
import {
  claimSpace,
  releaseSlug,
  reserveSlug,
  type SlugHolder,
} from '../../data-access/space-index';
import type { StoredOperation } from '../../app-operations/server/store';
import type { FailureCode } from '../../app-operations/server/approval-store';
import type { WalletResolver } from '../../app-operations/server/ports';
import {
  verifySpaceCreate,
  type ChainClient,
  type SpaceCreateFailure,
} from '../../app-operations/server/verify-space-create';
import { isHash } from '../../app-operations/signing';
import { SLUG_RETRY_MS, operationEndsAt } from '../../app-operations/status';
import type { SpaceCreateStoredInput } from '../../app-operations/space-create';

/** The approval page and the confirm run as a part of the platform, on the operation's channel. */
export const APP_OPERATIONS_ACTOR: ServiceActor = {
  kind: 'service',
  name: 'app-operations',
};

export type ConfirmDeps = {
  wallet: WalletResolver;
  chain: ChainClient;
  now?: () => Date;
};

/**
 * Holds the slug for a submitted operation until its end, 24 hours after the approval: the wallet
 * sent it. The same person may take the slug again an hour after the approval. Past the end nothing
 * is held. Never fails the step it runs in. Read again afterwards: an operation that ended meanwhile
 * (a confirm ran between) gives the hold back, so an ended operation never keeps a reservation. Only
 * a reservation is given back: a confirmed operation's owned slug stays.
 */
export async function holdSlugWhileSubmitted(
  request: { actor: ServiceActor; channelId: string },
  op: StoredOperation,
  holder: SlugHolder,
  now: Date,
): Promise<void> {
  const slug = (op.input as unknown as SpaceCreateStoredInput).slug;
  if (!op.approvedAt) return;
  const expiresAt = operationEndsAt(op.approvedAt);
  if (now >= expiresAt) return;
  try {
    const held = await reserveSlug(slug, holder, {
      now,
      until: {
        retryFrom: new Date(op.approvedAt.getTime() + SLUG_RETRY_MS),
        expiresAt,
      },
      sent: true,
    });
    const current = await selectOperationById(request, op.id);
    if (current && current.status !== 'submitted')
      await releaseSlug(slug, holder);
    else if (!held && current)
      // Another operation has the slug: this one cannot be saved if it lands on chain.
      console.warn('[app-operations] slug not held', { operationId: op.id });
  } catch (error) {
    console.warn('[app-operations] slug hold not updated', {
      operationId: op.id,
      name: (error as Error)?.name,
    });
  }
}

/** The on-chain id a failed operation may still have its claim on the slug by. */
const claimKeptBy = (op: StoredOperation): number | null =>
  op.status === 'failed'
    ? (op.result as { web3SpaceId?: number | null } | null)?.web3SpaceId ?? null
    : null;

/**
 * Gives back the claim of an operation that failed with its Space on chain, in case that did not go
 * through when it failed: a claim has no end of its own. Nothing to do otherwise. A Space that has
 * the slug in the channel keeps it. Never fails the step it runs in.
 */
async function releaseClaimOfFailed(
  op: StoredOperation,
  { channelId, sub }: { channelId: string; sub: string },
): Promise<void> {
  const web3SpaceId = claimKeptBy(op);
  if (web3SpaceId === null) return;
  const { slug } = op.input as unknown as SpaceCreateStoredInput;
  try {
    const request = { actor: APP_OPERATIONS_ACTOR, channelId };
    if (await isSpaceSlugTaken(request, slug)) return;
    await releaseSlug(
      slug,
      { channelId, operationId: op.id, sub },
      { web3SpaceId },
    );
  } catch (error) {
    console.error('[app-operations] slug of a failed operation not freed', {
      operationId: op.id,
      name: (error as Error)?.name,
    });
  }
}

/** The failure the app sees for a refusal of the on-chain checks. */
const failureCodeOf = (reason: SpaceCreateFailure): FailureCode =>
  reason === 'chain_failed' ? 'chain_failed' : 'verification_failed';

/**
 * Feature function "confirm an operation" (#3010): finishes a submitted operation from the chain.
 * Runs when the page reports the transaction or asks how it is going, and when the app asks for a
 * check (`checkOperation`); never on a read. Never sends anything and never
 * retries a send: it looks for the user operation the wallet already returned, checks it on chain
 * (`verifySpaceCreate`), records the Space's owner channel and slug in the platform's index
 * (#2784), then writes the Space and `confirmed` in one transaction, or `failed`. When the chain
 * has nothing yet, cannot be read, or a write fails, the operation stays submitted and a later call
 * tries again. Idempotent. Returns the operation as it is afterwards.
 *
 * Past the operation's end (24 hours after the approval) a call settles it: found on chain, it is
 * saved as always, however late the call is; not found by a search that reached the end, it fails
 * (`timed_out`); verified, and its write failed before and fails again, it fails too
 * (`write_failed`) and gives its claim on the slug back. While the chain cannot be read, nothing is
 * decided. `failed` is final: a later call only gives the claim back if that did not go through.
 *
 * `sub` is the person's subject: the wallet is looked up by it, never stored in the channel.
 */
export async function confirmOperation(
  op: StoredOperation,
  {
    channelId,
    sub,
    reportedTxHash,
    wide,
    onAbsent,
  }: {
    channelId: string;
    sub: string;
    reportedTxHash?: string | null;
    /** Search more of the chain in this call, for a caller that needs the answer now. */
    wide?: boolean;
    /** Called when the whole chain up to now was searched and the operation is not on it. */
    onAbsent?: () => void;
  },
  deps: ConfirmDeps,
): Promise<StoredOperation> {
  if (op.status === 'failed') {
    await releaseClaimOfFailed(op, { channelId, sub });
    return op;
  }
  if (
    op.status !== 'submitted' ||
    op.type !== 'space.create' ||
    !op.approvedAt ||
    !isHash(op.userOpHash)
  )
    return op;
  const request = { actor: APP_OPERATIONS_ACTOR, channelId };
  const now = deps.now?.() ?? new Date();
  const reread = async () => (await selectOperationById(request, op.id)) ?? op;

  const endsAt = operationEndsAt(op.approvedAt);
  const pastEnd = now >= endsAt;
  const found = await deps.wallet(sub);
  if (!found.ok || (!found.wallet && !pastEnd)) {
    // No wallet now (lookup down, or unlinked): nothing to check against. Try again later.
    console.warn('[app-operations] confirm: wallet not resolved', {
      operationId: op.id,
      ok: found.ok,
    });
    return op;
  }
  // Past the end an unlinked wallet must not keep one open that is not on chain: it times out. One
  // that is on chain cannot be verified without a wallet, and stays open.
  const wallet = found.wallet?.address ?? null;
  const input = op.input as unknown as SpaceCreateStoredInput;
  const holder = { channelId, operationId: op.id, sub };
  // Each confirm holds the slug again, so a hold that was lost (the report's write failed) comes back.
  await holdSlugWhileSubmitted(request, op, holder, now);
  const check = await verifySpaceCreate(
    {
      userOpHash: op.userOpHash,
      knownTxHash: isHash(op.txHash) ? op.txHash : null,
      reportedTxHash: isHash(reportedTxHash) ? reportedTxHash : null,
      wallet,
      approvedAt: op.approvedAt,
      searchBlock: op.searchBlock,
      endedAt: pastEnd ? endsAt : null,
      wide,
      input,
    },
    deps.chain,
  );
  if (check.kind === 'unavailable') return op;
  // Verified before, and only its write failed: not finding it now proves nothing.
  const verifiedBefore = op.errorCode === 'write_failed';
  if (check.kind === 'pending' && check.atHead && !verifiedBefore) onAbsent?.();
  if (check.kind === 'pending' && (!check.ended || verifiedBefore)) {
    try {
      await saveOperationCheck(request, op.id, {
        checkedAt: now,
        searchBlock: check.nextBlock,
      });
    } catch (error) {
      // Not saved: the next check searches the same blocks again.
      console.warn('[app-operations] confirm: check not saved', {
        operationId: op.id,
        name: (error as Error)?.name,
      });
      return op;
    }
    return reread();
  }
  // Freed again once the operation has failed: a repeated report may have held the slug between
  // the first release and the failure, while it still read the operation as submitted.
  const releaseAfterFailure = async (which: { web3SpaceId?: number }) => {
    try {
      await releaseSlug(input.slug, holder, which);
    } catch (error) {
      console.error('[app-operations] confirm: slug not freed after failure', {
        operationId: op.id,
        name: (error as Error)?.name,
      });
    }
  };
  if (check.kind === 'pending' || check.kind === 'refused') {
    const refused = check.kind === 'refused';
    console.warn(
      refused
        ? '[app-operations] confirm: refused on chain'
        : '[app-operations] confirm: not found on chain in time',
      {
        operationId: op.id,
        ...(refused ? { reason: check.reason } : {}),
      },
    );
    try {
      // Freed first: if failing it does not go through, the next confirm does both again.
      await releaseSlug(input.slug, holder);
      await failOperation(request, op.id, {
        ...(refused
          ? {
              code: failureCodeOf(check.reason),
              txHash: check.txHash,
              web3SpaceId: check.web3SpaceId,
            }
          : { code: 'timed_out' as const, txHash: null }),
        now,
      });
    } catch (error) {
      // Not recorded: stays submitted, and the next confirm checks it again.
      console.error('[app-operations] confirm: failure not recorded', {
        operationId: op.id,
        name: (error as Error)?.name,
      });
      return op;
    }
    await releaseAfterFailure({});
    return reread();
  }

  const cannotSave = async (reason: 'slug_taken' | 'space_exists') => {
    // The Space exists on chain but cannot be saved here: kept by its on-chain id. Rare, as the
    // slug was reserved: the reservation had run out, or the Space is recorded.
    console.warn('[app-operations] confirm: cannot save', {
      operationId: op.id,
      reason,
      web3SpaceId: check.web3SpaceId,
    });
    await releaseSlug(input.slug, holder, { web3SpaceId: check.web3SpaceId });
    await failOperation(request, op.id, {
      code: reason,
      txHash: check.txHash,
      web3SpaceId: check.web3SpaceId,
      now,
    });
    await releaseAfterFailure({ web3SpaceId: check.web3SpaceId });
  };
  // Verified means the sender is the person's wallet: there is one.
  if (!wallet) return op;
  let claimed = false;
  try {
    // The platform's index first, then the channel's database: if the second write fails, the index
    // keeps the slug and the Space for this operation, and the next confirm goes on from there.
    const claim = await claimSpace(input.slug, holder, {
      web3SpaceId: check.web3SpaceId,
      now,
    });
    if (claim !== 'claimed') {
      await cannotSave(claim === 'slug_taken' ? 'slug_taken' : 'space_exists');
      return reread();
    }
    claimed = true;
    const written = await confirmSpaceCreate(
      request,
      { id: op.id },
      {
        title: input.title,
        description: input.description,
        slug: input.slug,
        sandbox: input.sandbox,
        web3SpaceId: check.web3SpaceId,
        executor: check.executor,
        creator: wallet,
        txHash: check.txHash,
      },
      { now },
    );
    if (written.kind === 'slug_taken' || written.kind === 'space_exists')
      await cannotSave(written.kind);
    if (written.kind === 'not_submitted') {
      // Another check ended it meanwhile. If it failed, the claim just made must not stay.
      const current = await reread();
      if (current.status === 'failed')
        await releaseAfterFailure({ web3SpaceId: check.web3SpaceId });
      return current;
    }
  } catch (error) {
    // Verified on chain, not written: stays submitted, and the next confirm writes it.
    // The one line to match for an alert: a fixed text and code, ids only.
    console.error('[app-operations] needs attention', {
      code: 'write_failed',
      operationId: op.id,
      channelId,
      web3SpaceId: check.web3SpaceId,
      name: (error as Error)?.name,
    });
    // Only the channel's own write counts: without the claim there is nothing to give back.
    if (!claimed) return op;
    try {
      if (!pastEnd || op.errorCode !== 'write_failed') {
        await noteOperationWriteFailure(request, op.id, {
          txHash: check.txHash,
          now,
        });
        return reread();
      }
      // It failed before and again after the end: the operation ends. Its claim is given back only
      // when this call ended it: another one may have saved the Space meanwhile.
      const ended = await failOperation(request, op.id, {
        code: 'write_failed',
        txHash: check.txHash,
        web3SpaceId: check.web3SpaceId,
        now,
      });
      if (ended) await releaseAfterFailure({ web3SpaceId: check.web3SpaceId });
    } catch (failed) {
      console.error('[app-operations] confirm: failure not recorded', {
        operationId: op.id,
        name: (failed as Error)?.name,
      });
      return op;
    }
  }
  return reread();
}

/** Checks asked by apps run at most this often per operation and instance (each one reads the chain). */
const CHECK_INTERVAL_MS = 4_000;
const lastCheck = new Map<string, number>();

/**
 * `confirmOperation` for an app's check: skipped when the same operation was tried on this
 * instance moments ago, so an app polling fast does not turn into chain and wallet lookups.
 */
export async function checkOperation(
  op: StoredOperation,
  at: { channelId: string; sub: string },
  deps: ConfirmDeps,
): Promise<StoredOperation> {
  if (op.status !== 'submitted' && !claimKeptBy(op)) return op;
  const now = (deps.now?.() ?? new Date()).getTime();
  const last = lastCheck.get(op.id);
  if (last !== undefined && now - last < CHECK_INTERVAL_MS) return op;
  lastCheck.set(op.id, now);
  if (lastCheck.size > 1_000) {
    for (const [id, at] of lastCheck)
      if (now - at > CHECK_INTERVAL_MS) lastCheck.delete(id);
  }
  return confirmOperation(op, at, deps);
}
