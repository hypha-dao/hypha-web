/**
 * The signer check a delivery can ask for before a transfer: the wallet that
 * would sign must be the wallet on the signed-in person's profile. Used on
 * white-label hosts (#2904), where a transfer is refused unless both
 * addresses are known and equal.
 */

const ADDRESS = /^0x[a-fA-F0-9]{40}$/;

export type SignerCheckFailure =
  /** No signing wallet (no smart-wallet client, or it has no address). */
  | 'signer-missing'
  /** The profile has no valid wallet address. */
  | 'profile-missing'
  /** Both are known and differ. */
  | 'mismatch';

/** Pure: `null` when the signer is the profile's wallet, else why not. */
export function checkSignerAddress(
  signer: string | null | undefined,
  profile: string | null | undefined,
): SignerCheckFailure | null {
  const signerAddress = (signer ?? '').trim();
  const profileAddress = (profile ?? '').trim();
  if (!ADDRESS.test(signerAddress)) return 'signer-missing';
  if (!ADDRESS.test(profileAddress)) return 'profile-missing';
  return signerAddress.toLowerCase() === profileAddress.toLowerCase()
    ? null
    : 'mismatch';
}

const MESSAGES: Record<SignerCheckFailure, string> = {
  'signer-missing': 'The signing wallet is not available.',
  'profile-missing': 'Your profile has no wallet address.',
  mismatch: 'The signing wallet is not the wallet on your profile.',
};

/** Thrown before a transfer is built when the signer check fails. */
export class SignerMismatchError extends Error {
  readonly reason: SignerCheckFailure;

  constructor(reason: SignerCheckFailure) {
    super(MESSAGES[reason]);
    this.name = 'SignerMismatchError';
    this.reason = reason;
  }
}

/** The failure of a signer check, if `error` is one. */
export function signerCheckFailureOf(
  error: unknown,
): SignerCheckFailure | null {
  if (error instanceof SignerMismatchError) return error.reason;
  if (
    error instanceof Error &&
    error.name === 'SignerMismatchError' &&
    'reason' in error &&
    (error.reason === 'signer-missing' ||
      error.reason === 'profile-missing' ||
      error.reason === 'mismatch')
  ) {
    return error.reason;
  }
  return null;
}

/** Throws `SignerMismatchError` unless the signer is the profile's wallet. */
export function assertSignerIsProfileWallet(
  signer: string | null | undefined,
  profile: string | null | undefined,
): void {
  const failure = checkSignerAddress(signer, profile);
  if (failure) throw new SignerMismatchError(failure);
}
