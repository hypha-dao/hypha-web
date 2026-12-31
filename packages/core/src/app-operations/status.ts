import type {
  AppOperationResult,
  AppOperationStatus,
  AppOperationType,
} from '@hypha-platform/storage-postgres';
import type { FailureCode } from './server/approval-store';

/**
 * The life of an app operation (#3010).
 *
 * Stored: `pending` (prepared, waiting for the person) → `signing` (approved on the Hypha page;
 * the page is asking the wallet) → `submitted` (the wallet returned a user operation hash) →
 * `confirmed` (the server verified it on chain and wrote the result). Or `rejected` (the person
 * cancelled) and `failed` (the server refused what happened on chain, or could not write it).
 *
 * Read from the row and the clock, never stored:
 * - `expired`: pending past its expiry. A new prepare also ends older pending operations by moving
 *   their expiry to now.
 * - `unknown`: signing past its window with no hash reported (`unknown`: the wallet may or may not
 *   have sent it, and the person is told to check before trying again), or submitted past its end
 *   and not compared with the chain since (`not_checked`: a check settles it).
 * - `failed` with `not_reported`: approved 24 hours ago and still no hash.
 *
 * An approved operation ends 24 hours after its approval, whatever happened (`operationEndsAt`): its
 * slug is free from then on. A submitted one is stored as `failed` (`timed_out`) only by a check that
 * searched the chain past that time. `failed` is final: nothing looks for the transaction again.
 */
export type OperationStatus = AppOperationStatus | 'expired' | 'unknown';

/** How long a prepared operation waits for the person. */
export const PENDING_TTL_MS = 10 * 60_000;
/** How long after approval the page has to report the wallet's hash. */
export const SIGNING_WINDOW_MS = 10 * 60_000;
/** How long after its approval an operation ends, and its slug is free for anyone (#2784). */
export const SLUG_HOLD_MS = 24 * 60 * 60_000;
/** From how long after the approval of a sent operation the same person may take its slug again. */
export const SLUG_RETRY_MS = 60 * 60_000;

/** When an approved operation ends. */
export const operationEndsAt = (approvedAt: Date): Date =>
  new Date(approvedAt.getTime() + SLUG_HOLD_MS);

/** At most this many open operations (pending, signing or submitted) per app and person. */
export const MAX_OPEN_OPERATIONS = 5;

export type OperationRow = {
  id: string;
  clientId: string;
  personId: number;
  type: AppOperationType;
  input: Record<string, unknown>;
  status: AppOperationStatus;
  expiresAt: Date;
  approvedAt: Date | null;
  userOpHash: string | null;
  txHash: string | null;
  result: AppOperationResult | null;
  errorCode: string | null;
  createdAt: Date;
  /** When it was last compared with the chain; null before the first time. */
  checkedAt: Date | null;
};

/**
 * When the row stops being open. A submitted one by its approval, whatever `expiresAt` says: a row
 * sent while the previous version was still running kept the end of its signing window there.
 */
const endOf = (
  row: Pick<OperationRow, 'status' | 'expiresAt' | 'approvedAt'>,
): Date =>
  row.status === 'submitted' && row.approvedAt
    ? operationEndsAt(row.approvedAt)
    : row.expiresAt;

type StateRow = Pick<
  OperationRow,
  'status' | 'expiresAt' | 'approvedAt' | 'userOpHash' | 'txHash' | 'errorCode'
>;

/** The state now, from the row and the clock, with the code that explains `unknown` and `failed`. */
export function readOperationState(
  row: StateRow,
  now: Date,
): { status: OperationStatus; errorCode: string | null } {
  const past = now.getTime() >= endOf(row).getTime();
  if (row.status === 'pending' && past)
    return { status: 'expired', errorCode: null };
  if (row.status === 'signing' && past && !row.userOpHash && !row.txHash) {
    const ended =
      row.approvedAt !== null &&
      now.getTime() >= operationEndsAt(row.approvedAt).getTime();
    return ended
      ? { status: 'failed', errorCode: 'not_reported' }
      : { status: 'unknown', errorCode: 'unknown' };
  }
  if (row.status === 'submitted' && past)
    return { status: 'unknown', errorCode: 'not_checked' };
  return {
    status: row.status,
    errorCode: row.status === 'failed' ? row.errorCode : null,
  };
}

export function readOperationStatus(row: StateRow, now: Date): OperationStatus {
  return readOperationState(row, now).status;
}

/** Statuses that count against the open-operation cap. */
export function isOpen(status: OperationStatus): boolean {
  return status === 'pending' || status === 'signing' || status === 'submitted';
}

/** Statuses after which nothing more happens. */
export function isFinal(status: OperationStatus): boolean {
  return (
    status === 'confirmed' ||
    status === 'rejected' ||
    status === 'failed' ||
    status === 'expired'
  );
}

/** Every code an `unknown` or `failed` operation can carry. */
export type OperationErrorCode =
  | 'unknown'
  | 'not_checked'
  | 'not_reported'
  | FailureCode;

/** What a failed or unknown operation tells the app: a fixed code and plain words. */
export const OPERATION_ERROR_MESSAGES: Record<OperationErrorCode, string> = {
  unknown:
    'The approval page did not report whether the wallet sent this. Check your wallet activity before trying again.',
  not_checked:
    'This was sent, and its result has not been checked yet. Check it before trying again.',
  not_reported:
    'Hypha never heard whether the wallet sent this, and the time is over. The link name should be free again. Check the wallet activity before trying again.',
  timed_out:
    'This did not go through in time, and nothing was saved. The link name should be free again. Check the wallet activity before trying again.',
  slug_taken:
    'The Space was created on the Base network, but its link name is taken, so it was not saved in Hypha. That Space stays unused.',
  verification_failed:
    'What was sent does not match this operation, so nothing was saved. The link name should be free again. Check the wallet activity before trying again.',
  chain_failed:
    'This did not go through, and nothing was created. The link name should be free again.',
  space_exists:
    'This Space already exists, so nothing more was saved. It may not show in Hypha.',
  write_failed:
    'The Space was created on the Base network, but Hypha could not save it. That Space stays unused. The link name should be free again.',
};

/** The error an operation shows for its code, or null without one. */
export function operationError(
  errorCode: string | null,
): { code: string; message: string } | null {
  return errorCode
    ? {
        code: errorCode,
        message:
          OPERATION_ERROR_MESSAGES[errorCode as OperationErrorCode] ??
          'The operation failed.',
      }
    : null;
}

/**
 * Something the app can do with the operation now, as Siren describes actions (`name`, `method`,
 * `href`). `href` is a path on the API's own origin, without the host. A hint, never a permission:
 * the server checks everything again on each call.
 */
export type OperationAction = { name: 'check'; method: 'POST'; href: string };

/** `check` while the chain can still change the answer: sent, and not settled. */
export function operationActions(
  row: StateRow & Pick<OperationRow, 'id'>,
): OperationAction[] {
  if (row.status !== 'submitted') return [];
  return [
    {
      name: 'check',
      method: 'POST',
      href: `/api/v2/operations/${encodeURIComponent(row.id)}/check`,
    },
  ];
}

/** The operation as an app sees it: no person id, no hash of its own request. */
export type OperationView = {
  id: string;
  type: AppOperationType;
  status: OperationStatus;
  input: Record<string, unknown>;
  /** The Hypha page where the person approves and signs it. */
  approvalUrl: string;
  /** Until when it can be approved (pending) or is waited for (signing, submitted); else null. */
  expiresAt: string | null;
  createdAt: string;
  /** When Hypha last compared it with the chain: what is shown may be older than the chain. */
  checkedAt: string | null;
  /** What can be done with it now; empty when nothing can. */
  actions: OperationAction[];
  txHash: string | null;
  result: { spaceSlug: string; web3SpaceId: number } | null;
  error: { code: string; message: string } | null;
};

export function approvalUrlOf(
  approvalBase: string,
  channelSlug: string,
  id: string,
): string {
  let base = approvalBase;
  while (base.endsWith('/')) base = base.slice(0, -1);
  return `${base}/auth/approve/${encodeURIComponent(
    channelSlug,
  )}/${encodeURIComponent(id)}`;
}

export function viewOperation(
  row: OperationRow,
  {
    now,
    approvalBase,
    channelSlug,
  }: {
    now: Date;
    approvalBase: string;
    channelSlug: string;
  },
): OperationView {
  const { status, errorCode } = readOperationState(row, now);
  return {
    id: row.id,
    type: row.type,
    status,
    input: row.input,
    approvalUrl: approvalUrlOf(approvalBase, channelSlug, row.id),
    expiresAt: isOpen(status) ? endOf(row).toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    checkedAt: row.checkedAt?.toISOString() ?? null,
    actions: operationActions(row),
    txHash: row.txHash,
    result:
      status === 'confirmed' && row.result?.spaceSlug
        ? {
            spaceSlug: row.result.spaceSlug,
            web3SpaceId: row.result.web3SpaceId,
          }
        : null,
    error: operationError(errorCode),
  };
}
