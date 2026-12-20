import type {
  AppOperationResult,
  AppOperationStatus,
  AppOperationType,
} from '@hypha-platform/storage-postgres';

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
 * - `unknown`: signing past its window with no hash reported. The wallet may or may not have sent
 *   it; nothing retries or looks for it, and the person is told to check before trying again.
 *
 * A submitted operation never expires: it is confirmed or failed.
 */
export type OperationStatus = AppOperationStatus | 'expired' | 'unknown';

/** How long a prepared operation waits for the person. */
export const PENDING_TTL_MS = 10 * 60_000;
/** How long after approval the page has to report the wallet's hash. */
export const SIGNING_WINDOW_MS = 10 * 60_000;
/** How long the slug stays reserved for an approved operation whose hash never arrives (#2784). */
export const SLUG_HOLD_MS = 24 * 60 * 60_000;

/** At most this many open operations (pending or signing) per app and person. */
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
};

export function readOperationStatus(
  row: Pick<OperationRow, 'status' | 'expiresAt' | 'userOpHash' | 'txHash'>,
  now: Date,
): OperationStatus {
  const past = now.getTime() >= row.expiresAt.getTime();
  if (row.status === 'pending' && past) return 'expired';
  if (row.status === 'signing' && past && !row.userOpHash && !row.txHash)
    return 'unknown';
  return row.status;
}

/** Statuses that count against the open-operation cap. */
export function isOpen(status: OperationStatus): boolean {
  return status === 'pending' || status === 'signing';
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

/** What a failed or unknown operation tells the app: a fixed code and plain words. */
export const OPERATION_ERROR_MESSAGES: Record<string, string> = {
  unknown:
    'The approval page did not report whether the wallet sent this. Check your wallet activity before trying again.',
  slug_taken:
    'The slug was taken before the Space was saved. The Space exists on chain; ask Hypha to finish it.',
  verification_failed:
    'What happened on chain does not match this operation. Nothing was saved.',
  chain_failed: 'The transaction failed on chain. Nothing was created.',
  space_exists:
    'A Space with this on-chain id is already saved here. Nothing more was saved.',
  write_failed:
    'The Space was created on chain but could not be saved. Hypha will finish it.',
};

/** The operation as an app sees it: no person id, no hash of its own request. */
export type OperationView = {
  id: string;
  type: AppOperationType;
  status: OperationStatus;
  input: Record<string, unknown>;
  /** The Hypha page where the person approves and signs it. */
  approvalUrl: string;
  /** Until when it can be approved (pending), or the hash can arrive (signing); else null. */
  expiresAt: string | null;
  createdAt: string;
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
  const status = readOperationStatus(row, now);
  const errorCode =
    status === 'unknown'
      ? 'unknown'
      : status === 'failed'
      ? row.errorCode
      : null;
  return {
    id: row.id,
    type: row.type,
    status,
    input: row.input,
    approvalUrl: approvalUrlOf(approvalBase, channelSlug, row.id),
    expiresAt: isOpen(status) ? row.expiresAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    txHash: row.txHash,
    result:
      status === 'confirmed' && row.result?.spaceSlug
        ? {
            spaceSlug: row.result.spaceSlug,
            web3SpaceId: row.result.web3SpaceId,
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
