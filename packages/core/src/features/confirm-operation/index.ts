import 'server-only';

import type { ServiceActor } from '../../data-access/types';
import {
  confirmSpaceCreate,
  failOperation,
  saveOperationSearchBlock,
  selectOperationById,
} from '../../data-access/operations';
import type { StoredOperation } from '../../app-operations/server/store';
import type { FailureCode } from '../../app-operations/server/approval-store';
import type { WalletResolver } from '../../app-operations/server/ports';
import {
  verifySpaceCreate,
  type ChainClient,
  type SpaceCreateFailure,
} from '../../app-operations/server/verify-space-create';
import { isHash } from '../../app-operations/signing';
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

/** The failure the app sees for a refusal of the on-chain checks. */
const failureCodeOf = (reason: SpaceCreateFailure): FailureCode =>
  reason === 'chain_failed' ? 'chain_failed' : 'verification_failed';

/**
 * Feature function "confirm an operation" (#3010): finishes a submitted operation from the chain.
 * Runs when the page reports the transaction, when the app reads the operation while it is
 * submitted, and later from the reconciliation sweep (PR 4). Never sends anything and never
 * retries a send: it looks for the user operation the wallet already returned, checks it on chain
 * (`verifySpaceCreate`), then writes the Space and `confirmed` in one transaction, or `failed`.
 * When the chain has nothing yet, cannot be read, or the write fails, the operation stays
 * submitted and a later call tries again. Idempotent. Returns the operation as it is afterwards.
 *
 * `sub` is the person's subject: the wallet is looked up by it, never stored in the channel.
 */
export async function confirmOperation(
  op: StoredOperation,
  {
    channelId,
    sub,
    reportedTxHash,
  }: {
    channelId: string;
    sub: string;
    reportedTxHash?: string | null;
  },
  deps: ConfirmDeps,
): Promise<StoredOperation> {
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

  const found = await deps.wallet(sub);
  if (!found.ok || !found.wallet) {
    // No wallet now (lookup down, or unlinked): nothing to check against. Try again later.
    console.warn('[app-operations] confirm: wallet not resolved', {
      operationId: op.id,
      ok: found.ok,
    });
    return op;
  }
  const input = op.input as unknown as SpaceCreateStoredInput;
  const check = await verifySpaceCreate(
    {
      userOpHash: op.userOpHash,
      knownTxHash: isHash(op.txHash) ? op.txHash : null,
      reportedTxHash: isHash(reportedTxHash) ? reportedTxHash : null,
      wallet: found.wallet.address,
      approvedAt: op.approvedAt,
      searchBlock: op.searchBlock,
      input,
    },
    deps.chain,
  );
  if (check.kind === 'pending' && check.nextBlock !== undefined) {
    try {
      await saveOperationSearchBlock(request, op.id, check.nextBlock);
    } catch (error) {
      // Not saved: the next read searches the same blocks again.
      console.warn('[app-operations] confirm: search position not saved', {
        operationId: op.id,
        name: (error as Error)?.name,
      });
    }
  }
  if (check.kind === 'pending' || check.kind === 'unavailable') return op;
  if (check.kind === 'refused') {
    console.warn('[app-operations] confirm: refused on chain', {
      operationId: op.id,
      reason: check.reason,
    });
    try {
      await failOperation(request, op.id, {
        code: failureCodeOf(check.reason),
        txHash: check.txHash,
        web3SpaceId: check.web3SpaceId,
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
    return reread();
  }

  try {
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
        creator: found.wallet.address,
        txHash: check.txHash,
      },
      { now },
    );
    if (written.kind === 'slug_taken' || written.kind === 'space_exists') {
      // The Space exists on chain but cannot be saved here: kept by its on-chain id, for a person
      // to finish (the slug reservation of PR 3 removes the slug case).
      console.warn('[app-operations] confirm: cannot save', {
        operationId: op.id,
        reason: written.kind,
        web3SpaceId: check.web3SpaceId,
      });
      await failOperation(request, op.id, {
        code: written.kind,
        txHash: check.txHash,
        web3SpaceId: check.web3SpaceId,
        now,
      });
    }
  } catch (error) {
    // Verified on chain, not written: stays submitted, and the next confirm writes it.
    console.error('[app-operations] confirm: write failed', {
      operationId: op.id,
      name: (error as Error)?.name,
    });
    return op;
  }
  return reread();
}

/** Confirms read by apps at most this often per operation and instance (each one reads the chain). */
const READ_CONFIRM_INTERVAL_MS = 4_000;
const lastReadConfirm = new Map<string, number>();

/**
 * `confirmOperation` for a status read: skipped when the same operation was tried on this
 * instance moments ago, so an app polling fast does not turn into chain and wallet lookups.
 */
export async function confirmOnRead(
  op: StoredOperation,
  at: { channelId: string; sub: string },
  deps: ConfirmDeps,
): Promise<StoredOperation> {
  if (op.status !== 'submitted') return op;
  const now = (deps.now?.() ?? new Date()).getTime();
  const last = lastReadConfirm.get(op.id);
  if (last !== undefined && now - last < READ_CONFIRM_INTERVAL_MS) return op;
  lastReadConfirm.set(op.id, now);
  if (lastReadConfirm.size > 1_000) {
    for (const [id, at] of lastReadConfirm)
      if (now - at > READ_CONFIRM_INTERVAL_MS) lastReadConfirm.delete(id);
  }
  return confirmOperation(op, at, deps);
}
