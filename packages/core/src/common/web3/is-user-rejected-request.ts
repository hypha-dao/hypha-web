/**
 * Wallet / Privy signature cancelled by the person. Not a chain revert —
 * callers should dismiss loading UI and leave the prior screen interactive.
 */
export function isUserRejectedRequest(error: unknown): boolean {
  if (error == null) return false;

  if (typeof error === 'string') {
    return USER_REJECTED_MESSAGE.test(error);
  }

  if (typeof error !== 'object') return false;

  const err = error as {
    code?: string | number;
    name?: string;
    message?: string;
    shortMessage?: string;
    details?: string;
    cause?: unknown;
  };

  if (err.code === 4001 || err.code === 'ACTION_REJECTED') return true;
  if (err.name === 'UserRejectedRequestError') return true;

  const text = [err.message, err.shortMessage, err.details]
    .filter(
      (part): part is string => typeof part === 'string' && part.length > 0,
    )
    .join(' ');
  if (text && USER_REJECTED_MESSAGE.test(text)) return true;

  if (err.cause && err.cause !== error) {
    return isUserRejectedRequest(err.cause);
  }

  return false;
}

const USER_REJECTED_MESSAGE =
  /user rejected|user denied|rejected the request|request rejected|user cancelled|user canceled|denied transaction signature/i;
