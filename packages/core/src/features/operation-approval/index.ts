import 'server-only';

import { SPACES_CREATE_SCOPE } from '../prepare-operation';
import {
  operationSummary,
  type OperationSummary,
} from '../../app-operations/summary';
import {
  claimOperationForSigning,
  isSpaceSlugTaken,
  recordOperationUserOpHash,
  recordOperationWalletError,
  rejectOperation,
  selectOperationById,
  selectEarlierTries,
} from '../../data-access/operations';
import {
  allowSlugRetry,
  releaseSlug,
  reserveSlug,
} from '../../data-access/space-index';
import {
  APP_OPERATIONS_ACTOR,
  confirmOperation,
  type ConfirmDeps,
  holdSlugWhileSubmitted,
} from '../confirm-operation';
import type { StoredOperation } from '../../app-operations/server/store';
import type {
  SignerProofCheck,
  WalletResolver,
} from '../../app-operations/server/ports';
import {
  SIGNING_WINDOW_MS,
  operationEndsAt,
  operationError,
  readOperationState,
  readOperationStatus,
  type OperationStatus,
} from '../../app-operations/status';
import {
  spaceCreateCall,
  type SpaceCreateStoredInput,
} from '../../app-operations/space-create';
import {
  isHash,
  type ChainCall,
  type SignerKind,
} from '../../app-operations/signing';
import type { ChannelAccess } from '../../control-plane/resolver';

/**
 * Feature functions of the approval page (#3010): the Hypha page, on the authorization server's
 * host, where a person approves and signs an operation an app prepared. The page is not an API
 * request: it has the person's session there (`sub`), the channel slug and the operation id from
 * its URL, and nothing from the app.
 *
 * Every step first opens the operation the same way (`openOperation`):
 * - the channel is served, and its data source opens;
 * - the operation exists there and its app belongs to that channel;
 * - the signed-in person is the operation's person (else `other_person`, and nothing about the
 *   operation is shown);
 * and approve also needs the app's grant on the channel to be active and still allow
 * `spaces:create` (a suspended app cannot have its operations approved).
 *
 * The wallet is the server's to decide (`WalletResolver`, by `sub`), and approve also checks that
 * the wallet session in the browser is the same person (`SignerProofCheck`). The page signs only
 * the call the server built from the stored input.
 */

const OPERATION_ID = /^op_[0-9a-hjkmnp-tv-z]{26}$/;

export type ApprovalClient = {
  displayName: string;
  channelId: string;
  status: string;
  /** Exact origins the app registered: the only targets of the page's result message. */
  allowedOrigins: string[];
};

export type ApprovalDeps = ConfirmDeps & {
  /**
   * Whether the integration API is switched on now. Off, nothing new can be approved; what was
   * already approved is still recorded and confirmed, as the wallet may have sent it.
   */
  apiEnabled(): Promise<boolean>;
  /** The channel a URL names, when it can be served (active, with an active source). */
  findChannel(slug: string): Promise<{ id: string; slug: string } | null>;
  /** Makes the channel's data reachable for the rest of the request. */
  openChannel(channelId: string): Promise<boolean>;
  /** The app's registered profile (operator-set name, channel, origins), never its own claim. */
  findClient(clientId: string): Promise<ApprovalClient | null>;
  /** The app's grant on the channel, read now. */
  channelAccess(clientId: string, channelSlug: string): Promise<ChannelAccess>;
  /** The person's row id in the channel, by subject; null when they have none there. */
  personIdOf(channelId: string, sub: string): Promise<number | null>;
  wallet: WalletResolver;
  signerProof: SignerProofCheck;
};

export type ApprovalRefusal =
  | 'not_found'
  | 'other_person'
  | 'unavailable'
  | 'app_not_allowed'
  | 'no_wallet'
  | 'signer_mismatch'
  | 'signer_invalid'
  | 'not_pending'
  | 'slug_taken'
  /** The person's own earlier try made the Space. */
  | 'already_created'
  | 'not_signing'
  | 'hash_in_use'
  | 'invalid_hash';

export type ApprovalWhere = {
  channelSlug: string;
  operationId: string;
  /** The page session's person (`people.sub`). */
  sub: string;
};

type Opened = {
  channel: { id: string; slug: string };
  client: ApprovalClient;
  personId: number;
  op: StoredOperation;
};

async function openOperation(
  where: ApprovalWhere,
  deps: ApprovalDeps,
): Promise<
  { ok: true; opened: Opened } | { ok: false; code: ApprovalRefusal }
> {
  if (!OPERATION_ID.test(where.operationId))
    return { ok: false, code: 'not_found' };
  const channel = await deps.findChannel(where.channelSlug);
  if (!channel) return { ok: false, code: 'not_found' };
  if (!(await deps.openChannel(channel.id)))
    return { ok: false, code: 'unavailable' };
  const request = { actor: APP_OPERATIONS_ACTOR, channelId: channel.id };
  const op = await selectOperationById(request, where.operationId);
  if (!op) return { ok: false, code: 'not_found' };
  const client = await deps.findClient(op.clientId);
  if (!client || client.channelId !== channel.id)
    return { ok: false, code: 'not_found' };
  const personId = await deps.personIdOf(channel.id, where.sub);
  if (personId === null || personId !== op.personId)
    return { ok: false, code: 'other_person' };
  return { ok: true, opened: { channel, client, personId, op } };
}

/** Whether the app may still have this operation approved: profile and grant active, scope kept. */
async function appAllowed(opened: Opened, deps: ApprovalDeps) {
  if (opened.client.status !== 'active') return false;
  const access = await deps.channelAccess(
    opened.op.clientId,
    opened.channel.slug,
  );
  return access.ok && access.ceiling.includes(SPACES_CREATE_SCOPE);
}

/** What the page shows: built from the stored row and the registered profile only. */
export type ApprovalView = {
  operationId: string;
  channelSlug: string;
  appName: string;
  /** Where the page may post the result: the app's registered origins. */
  appOrigins: string[];
  type: 'space.create';
  status: OperationStatus;
  input: SpaceCreateStoredInput;
  /** What the page shows for review: the operation and its fields, built here per type. */
  summary: OperationSummary;
  /** Until when it can be approved (pending), else null. */
  expiresAt: string | null;
  /** Whether the app may still have it approved (its grant on the channel). */
  appAllowed: boolean;
  /** The signer the page runs, or null: the person has no wallet that can sign yet. */
  signer: SignerKind | null;
  /** The wallet lookup could not answer now. */
  walletUnavailable: boolean;
  result: { spaceSlug: string; web3SpaceId: number } | null;
  error: { code: string; message: string } | null;
};

function viewOf(
  opened: Opened,
  {
    now,
    allowed,
    signer,
    walletUnavailable,
  }: {
    now: Date;
    allowed: boolean;
    signer: SignerKind | null;
    walletUnavailable: boolean;
  },
): ApprovalView {
  const { op } = opened;
  const { status, errorCode } = readOperationState(op, now);
  return {
    operationId: op.id,
    channelSlug: opened.channel.slug,
    appName: opened.client.displayName,
    appOrigins: [...opened.client.allowedOrigins],
    type: op.type,
    status,
    input: op.input as unknown as SpaceCreateStoredInput,
    summary: operationSummary(op.type, op.input),
    expiresAt: status === 'pending' ? op.expiresAt.toISOString() : null,
    appAllowed: allowed,
    signer,
    walletUnavailable,
    result:
      status === 'confirmed' && op.result?.spaceSlug
        ? {
            spaceSlug: op.result.spaceSlug,
            web3SpaceId: op.result.web3SpaceId,
          }
        : null,
    error: operationError(errorCode),
  };
}

export type ApprovalResult<T> =
  | ({ ok: true } & T)
  | { ok: false; code: ApprovalRefusal };

/** The page's view of the operation as it is saved: reads only, for the page's own request (a GET). */
export async function loadApproval(
  where: ApprovalWhere,
  deps: ApprovalDeps,
): Promise<ApprovalResult<{ view: ApprovalView }>> {
  const r = await openOperation(where, deps);
  return r.ok ? showOpened(r.opened, where, deps) : r;
}

/**
 * The page asks how it is going: a submitted operation is compared with the chain first (also the
 * page opened again after it was closed before reporting the transaction).
 */
export async function checkApproval(
  where: ApprovalWhere,
  deps: ApprovalDeps,
): Promise<ApprovalResult<{ view: ApprovalView }>> {
  const r = await openOperation(where, deps);
  if (!r.ok) return r;
  const { opened } = r;
  opened.op = await confirmOperation(
    opened.op,
    { channelId: opened.channel.id, sub: where.sub },
    deps,
  );
  return showOpened(opened, where, deps);
}

async function showOpened(
  opened: Opened,
  where: ApprovalWhere,
  deps: ApprovalDeps,
): Promise<{ ok: true; view: ApprovalView }> {
  const now = deps.now?.() ?? new Date();
  const status = readOperationStatus(opened.op, now);
  const allowed = status === 'pending' ? await appAllowed(opened, deps) : true;
  let signer: SignerKind | null = null;
  let walletUnavailable = false;
  if (status === 'pending') {
    const wallet = await deps.wallet(where.sub);
    if (!wallet.ok) walletUnavailable = true;
    else signer = wallet.wallet?.signer ?? null;
  }
  return {
    ok: true,
    view: viewOf(opened, {
      // The lookups above take time: it may have expired meanwhile.
      now: deps.now?.() ?? new Date(),
      allowed,
      signer,
      walletUnavailable,
    }),
  };
}

/** Who holds the slug of an opened operation in the Space-to-channel index. */
const slugHolderOf = (opened: Opened, sub: string) => ({
  channelId: opened.channel.id,
  operationId: opened.op.id,
  sub,
});
const slugOf = (opened: Opened) =>
  (opened.op.input as unknown as SpaceCreateStoredInput).slug;

/**
 * A change to the slug's reservation that must not fail the step it follows: the step is already
 * recorded, and the reservation's own times, or the confirm, settle it.
 */
async function bestEffort(
  operationId: string,
  what: string,
  change: () => Promise<unknown>,
): Promise<void> {
  try {
    await change();
  } catch (error) {
    console.warn(`[app-operations] ${what}: slug reservation not updated`, {
      operationId,
      name: (error as Error)?.name,
    });
  }
}

/**
 * Compares this person's other sent operations for the slug, in this channel, with the chain.
 * - `unknown`: whether one of them is on chain could not be told now, so nothing may be signed under
 *   the slug. A search that did not get to the newest block goes on from there next time.
 * - `created`: one of them made its Space.
 * - `none`: none of them stands in the way.
 *
 * Only this channel has to be asked: the index lets nobody take a slug again from another channel
 * before its reservation has run out.
 */
async function settleEarlierTries(
  request: { actor: typeof APP_OPERATIONS_ACTOR; channelId: string },
  opened: Opened,
  slug: string,
  sub: string,
  deps: ApprovalDeps,
): Promise<'unknown' | 'created' | 'none'> {
  const earlier = await selectEarlierTries(request, {
    exceptId: opened.op.id,
    personId: opened.personId,
    slug,
  });
  let outcome: 'created' | 'none' = 'none';
  for (const op of earlier) {
    let absent = false;
    const settled = await confirmOperation(
      op,
      {
        channelId: opened.channel.id,
        sub,
        wide: true,
        onAbsent: () => {
          absent = true;
        },
      },
      deps,
    );
    if (settled.status === 'submitted' && !absent) return 'unknown';
    if (settled.status === 'confirmed') outcome = 'created';
  }
  return outcome;
}

/**
 * Approve: checks the app may still have it approved, the person has a wallet, and the browser's
 * wallet session is the same person; reserves the slug across all channels; then claims it
 * (pending → signing, once) and returns the call to sign and the signer to sign it with. The slug
 * is reserved and the operation is `signing` before the wallet is asked anything.
 */
export async function approveOperation(
  where: ApprovalWhere & { signerProof: string },
  deps: ApprovalDeps,
): Promise<ApprovalResult<{ call: ChainCall; signer: SignerKind }>> {
  const r = await openOperation(where, deps);
  if (!r.ok) return r;
  const { opened } = r;
  const now = deps.now?.() ?? new Date();
  if (readOperationStatus(opened.op, now) !== 'pending')
    return { ok: false, code: 'not_pending' };
  if (!(await deps.apiEnabled())) return { ok: false, code: 'unavailable' };
  if (!(await appAllowed(opened, deps)))
    return { ok: false, code: 'app_not_allowed' };
  const wallet = await deps.wallet(where.sub);
  if (!wallet.ok) return { ok: false, code: 'unavailable' };
  if (!wallet.wallet) return { ok: false, code: 'no_wallet' };
  const proof = await deps.signerProof(where.signerProof, where.sub);
  if (proof === 'mismatch') return { ok: false, code: 'signer_mismatch' };
  if (proof !== 'ok') return { ok: false, code: 'signer_invalid' };
  const request = { actor: APP_OPERATIONS_ACTOR, channelId: opened.channel.id };
  const input = opened.op.input as unknown as SpaceCreateStoredInput;
  // An earlier try of this person may have landed with nobody checking it: settled first, so that its
  // Space is saved (and has the slug) instead of a second one being created.
  const earlier = await settleEarlierTries(
    request,
    opened,
    input.slug,
    where.sub,
    deps,
  );
  if (earlier === 'unknown') return { ok: false, code: 'unavailable' };
  // Checked again here: another Space may have taken the slug since the app asked, and a Space
  // created on chain under a taken slug could not be recorded.
  if (await isSpaceSlugTaken(request, input.slug))
    return {
      ok: false,
      code: earlier === 'created' ? 'already_created' : 'slug_taken',
    };
  // The checks above take time: the expiry and the signing window count from the claim itself.
  const claimedAt = deps.now?.() ?? new Date();
  const signingUntil = new Date(claimedAt.getTime() + SIGNING_WINDOW_MS);
  const holder = slugHolderOf(opened, where.sub);
  let reserved: boolean;
  try {
    reserved = await reserveSlug(input.slug, holder, {
      now: claimedAt,
      until: {
        retryFrom: signingUntil,
        expiresAt: operationEndsAt(claimedAt),
      },
    });
  } catch (error) {
    console.error('[app-operations] approve: slug not reserved', {
      operationId: opened.op.id,
      name: (error as Error)?.name,
    });
    return { ok: false, code: 'unavailable' };
  }
  if (!reserved) return { ok: false, code: 'slug_taken' };
  // Reserving takes time too: the expiry is checked with the time from now, so an operation that
  // expired meanwhile is refused. The signing window still ends when the reservation's retry
  // starts, so the same person cannot try again while this one may still be signed.
  const claimed = await claimOperationForSigning(
    request,
    { id: opened.op.id, personId: opened.personId },
    { now: deps.now?.() ?? new Date(), signingUntil },
  );
  if (!claimed) {
    // Approved twice at once: the other one has it, and the reservation is the operation's. Ended
    // meanwhile (cancelled, expired): nothing will use the slug.
    await bestEffort(opened.op.id, 'approve', async () => {
      const current = await selectOperationById(request, opened.op.id);
      if (current?.status === 'pending' || current?.status === 'rejected')
        await releaseSlug(input.slug, holder);
    });
    return { ok: false, code: 'not_pending' };
  }
  return {
    ok: true,
    call: spaceCreateCall(input),
    signer: wallet.wallet.signer,
  };
}

/**
 * The wallet returned its user operation hash: saved before the page waits for anything
 * (signing → submitted). Sent again with the same hash, it changes nothing, also after the
 * operation ended (the first answer was lost).
 */
export async function reportUserOperation(
  where: ApprovalWhere & { userOpHash: string },
  deps: ApprovalDeps,
): Promise<ApprovalResult<{ status: OperationStatus }>> {
  if (!isHash(where.userOpHash)) return { ok: false, code: 'invalid_hash' };
  const r = await openOperation(where, deps);
  if (!r.ok) return r;
  const { opened } = r;
  const now = deps.now?.() ?? new Date();
  const hash = where.userOpHash.toLowerCase();
  const request = { actor: APP_OPERATIONS_ACTOR, channelId: opened.channel.id };
  const holder = slugHolderOf(opened, where.sub);
  if (opened.op.userOpHash === hash) {
    // Reported again (the first answer was lost): hold the slug again too, in case that write failed.
    if (opened.op.status === 'submitted')
      await holdSlugWhileSubmitted(request, opened.op, holder, now);
    return { ok: true, status: readOperationStatus(opened.op, now) };
  }
  const recorded = await recordOperationUserOpHash(
    request,
    { id: opened.op.id, personId: opened.personId },
    { hash: where.userOpHash, now },
  );
  if (recorded === 'hash_in_use') return { ok: false, code: 'hash_in_use' };
  if (recorded === 'not_signing') {
    // The same report may have arrived twice at once.
    const current = await selectOperationById(request, opened.op.id);
    if (current?.userOpHash === hash)
      return { ok: true, status: readOperationStatus(current, now) };
    return { ok: false, code: 'not_signing' };
  }
  // It may exist on chain from now on: the slug is held until the operation ends.
  await holdSlugWhileSubmitted(request, opened.op, holder, now);
  return { ok: true, status: 'submitted' };
}

/**
 * The page saw the transaction: confirm now. The hash is a hint for the lookup; the server uses
 * it only if its receipt carries the operation's user operation.
 */
export async function reportTransaction(
  where: ApprovalWhere & { txHash: string },
  deps: ApprovalDeps,
): Promise<ApprovalResult<{ view: ApprovalView }>> {
  if (!isHash(where.txHash)) return { ok: false, code: 'invalid_hash' };
  const r = await openOperation(where, deps);
  if (!r.ok) return r;
  const { opened } = r;
  opened.op = await confirmOperation(
    opened.op,
    {
      channelId: opened.channel.id,
      sub: where.sub,
      reportedTxHash: where.txHash,
    },
    deps,
  );
  const now = deps.now?.() ?? new Date();
  return {
    ok: true,
    view: viewOf(opened, {
      now,
      allowed: true,
      signer: null,
      walletUnavailable: false,
    }),
  };
}

/** The wallet failed before it returned a hash: the operation reads `unknown` from now on. */
export async function reportWalletError(
  where: ApprovalWhere,
  deps: ApprovalDeps,
): Promise<ApprovalResult<{ status: OperationStatus }>> {
  const r = await openOperation(where, deps);
  if (!r.ok) return r;
  const { opened } = r;
  const now = deps.now?.() ?? new Date();
  const done = await recordOperationWalletError(
    { actor: APP_OPERATIONS_ACTOR, channelId: opened.channel.id },
    { id: opened.op.id, personId: opened.personId },
    { now },
  );
  if (!done) return { ok: false, code: 'not_signing' };
  // Nobody else gets the slug yet (the wallet may have sent it), but the person can try again.
  await bestEffort(opened.op.id, 'wallet error', () =>
    allowSlugRetry(slugOf(opened), slugHolderOf(opened, where.sub), { now }),
  );
  return { ok: true, status: 'unknown' };
}

/** Cancel: only while pending. */
export async function cancelOperation(
  where: ApprovalWhere,
  deps: ApprovalDeps,
): Promise<ApprovalResult<{ status: OperationStatus }>> {
  const r = await openOperation(where, deps);
  if (!r.ok) return r;
  const { opened } = r;
  const now = deps.now?.() ?? new Date();
  const done = await rejectOperation(
    { actor: APP_OPERATIONS_ACTOR, channelId: opened.channel.id },
    { id: opened.op.id, personId: opened.personId },
    { now },
  );
  if (!done) return { ok: false, code: 'not_pending' };
  return { ok: true, status: 'rejected' };
}
