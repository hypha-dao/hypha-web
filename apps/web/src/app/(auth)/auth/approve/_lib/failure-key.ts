import type { OperationErrorCode } from '@hypha-platform/core/client';

/** `unknown` and `not_checked` are not failures: the page has a state of its own for each. */
type FailureCode = Exclude<OperationErrorCode, 'unknown' | 'not_checked'>;

/** Copy key of each way an operation can fail, under `AuthServer.operation`. */
const FAILURE_KEYS: Record<FailureCode, string> = {
  not_reported: 'failure.notReported',
  timed_out: 'failure.timedOut',
  write_failed: 'failure.writeFailed',
  chain_failed: 'failure.chainFailed',
  verification_failed: 'failure.verificationFailed',
  slug_taken: 'failure.slugTaken',
  space_exists: 'failure.spaceExists',
};

/** The text for a failed operation; a code this page does not know gets the general one. */
export function failureKey(code: string | undefined): string {
  return code && Object.prototype.hasOwnProperty.call(FAILURE_KEYS, code)
    ? FAILURE_KEYS[code as FailureCode]
    : 'state.failed';
}
