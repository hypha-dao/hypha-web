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
} from '../../data-access/operations';
import {
  APP_OPERATIONS_ACTOR,
  confirmOperation,
  type ConfirmDeps,
} from '../confirm-operation';
import type { StoredOperation } from '../../app-operations/server/store';
import type {
  SignerProofCheck,
  WalletResolver,
} from '../../app-operations/server/ports';
import {
  OPERATION_ERROR_MESSAGES,
  SIGNING_WINDOW_MS,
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
  const status = readOperationStatus(op, now);
  const errorCode =
    status === 'unknown'
      ? 'unknown'
      : status === 'failed'
      ? op.errorCode
      : null;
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
    error: errorCode
      ? {
          code: errorCode,
          message:
            OPERATION_ERROR_MESSAGES[errorCode] ?? 'The operation failed.',
        }
      : null,
  };
}

export type ApprovalResult<T> =
  | ({ ok: true } & T)
  | { ok: false; code: ApprovalRefusal };

/**
 * The page's view of the operation. A submitted operation is confirmed first (the page opened
 * again after it was closed before reporting the transaction).
 */
export async function loadApproval(
  where: ApprovalWhere,
  deps: ApprovalDeps,
): Promise<ApprovalResult<{ view: ApprovalView }>> {
  const r = await openOperation(where, deps);
  if (!r.ok) return r;
  const opened = r.opened;
  opened.op = await confirmOperation(
    opened.op,
    { channelId: opened.channel.id, sub: where.sub },
    deps,
  );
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

/**
 * Approve: checks the app may still have it approved, the person has a wallet, and the browser's
 * wallet session is the same person; then claims it (pending → signing, once) and returns the
 * call to sign and the signer to sign it with. The operation is `signing` before the wallet is
 * asked anything.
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
  // Checked again here: another Space may have taken the slug since the app asked, and a Space
  // created on chain under a taken slug could not be recorded.
  if (await isSpaceSlugTaken(request, input.slug))
    return { ok: false, code: 'slug_taken' };
  // The checks above take time: the expiry and the signing window count from the claim itself.
  const claimedAt = deps.now?.() ?? new Date();
  const claimed = await claimOperationForSigning(
    request,
    { id: opened.op.id, personId: opened.personId },
    {
      now: claimedAt,
      signingUntil: new Date(claimedAt.getTime() + SIGNING_WINDOW_MS),
    },
  );
  if (!claimed) return { ok: false, code: 'not_pending' };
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
  if (opened.op.userOpHash === hash)
    return { ok: true, status: readOperationStatus(opened.op, now) };
  const request = { actor: APP_OPERATIONS_ACTOR, channelId: opened.channel.id };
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
