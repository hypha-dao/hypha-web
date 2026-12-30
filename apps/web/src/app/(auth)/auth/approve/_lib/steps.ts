import 'server-only';
import {
  approveOperation,
  cancelOperation,
  checkApproval,
  reportTransaction,
  reportUserOperation,
  reportWalletError,
  type ApprovalDeps,
  type ApprovalRefusal,
} from '@hypha-platform/core/server';

/**
 * The approval page's steps (#3010), one `POST` each, from the page only:
 * - `approve` with a fresh wallet credential: the call to sign;
 * - `user_operation` with the hash the wallet returned, saved before anything waits;
 * - `transaction` with the hash of the transaction that included it: confirm now;
 * - `wallet_error` when the wallet failed before returning a hash;
 * - `cancel` while it waits for approval;
 * - `status`: the page's view as it is now (a submitted operation is compared with the chain first).
 */
export type StepBody =
  | { step: 'approve'; signerProof: string }
  | { step: 'user_operation'; userOpHash: string }
  | { step: 'transaction'; txHash: string }
  | { step: 'wallet_error' }
  | { step: 'cancel' }
  | { step: 'status' };

const MAX_PROOF = 8_192;

/** The body as one of the steps, or null. Nothing else is accepted. */
export function parseStepBody(raw: unknown): StepBody | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const body = raw as Record<string, unknown>;
  const keys = Object.keys(body).sort().join(',');
  const text = (key: string, max = 80) =>
    typeof body[key] === 'string' && (body[key] as string).length <= max
      ? (body[key] as string)
      : null;
  switch (body.step) {
    case 'approve': {
      const signerProof = text('signerProof', MAX_PROOF);
      return keys === 'signerProof,step' && signerProof
        ? { step: 'approve', signerProof }
        : null;
    }
    case 'user_operation': {
      const userOpHash = text('userOpHash');
      return keys === 'step,userOpHash' && userOpHash
        ? { step: 'user_operation', userOpHash }
        : null;
    }
    case 'transaction': {
      const txHash = text('txHash');
      return keys === 'step,txHash' && txHash
        ? { step: 'transaction', txHash }
        : null;
    }
    case 'wallet_error':
    case 'cancel':
    case 'status':
      return keys === 'step' ? { step: body.step } : null;
    default:
      return null;
  }
}

/** HTTP status of each refusal. */
export const REFUSAL_STATUS: Record<ApprovalRefusal, number> = {
  not_found: 404,
  other_person: 403,
  unavailable: 503,
  app_not_allowed: 403,
  no_wallet: 409,
  signer_mismatch: 403,
  signer_invalid: 401,
  not_pending: 409,
  slug_taken: 409,
  already_created: 409,
  not_signing: 409,
  hash_in_use: 409,
  invalid_hash: 400,
};

export type StepWhere = {
  channelSlug: string;
  operationId: string;
  sub: string;
};

/** Runs one step; the answer is a status and a JSON body. */
export async function runStep(
  where: StepWhere,
  body: StepBody,
  deps: ApprovalDeps,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const r =
    body.step === 'approve'
      ? await approveOperation(
          { ...where, signerProof: body.signerProof },
          deps,
        )
      : body.step === 'user_operation'
      ? await reportUserOperation(
          { ...where, userOpHash: body.userOpHash },
          deps,
        )
      : body.step === 'transaction'
      ? await reportTransaction({ ...where, txHash: body.txHash }, deps)
      : body.step === 'wallet_error'
      ? await reportWalletError(where, deps)
      : body.step === 'status'
      ? await checkApproval(where, deps)
      : await cancelOperation(where, deps);
  if (!r.ok) return { status: REFUSAL_STATUS[r.code], body: { code: r.code } };
  const body200: Record<string, unknown> = { ...r };
  delete body200.ok;
  return { status: 200, body: body200 };
}
