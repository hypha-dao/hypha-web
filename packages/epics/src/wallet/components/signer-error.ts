import { signerCheckFailureOf } from '@hypha-platform/core/client';

type SpaceWalletT = (
  key: 'signerMismatch' | 'signerMissing' | 'signerProfileMissing',
) => string;

/**
 * The message for a transfer refused by the signer check (the signing wallet
 * is not the wallet on the person's profile), or `null` for any other error.
 * `t` is the `SpaceWallet` translator.
 */
export function signerErrorMessage(
  error: unknown,
  t: SpaceWalletT,
): string | null {
  switch (signerCheckFailureOf(error)) {
    case 'mismatch':
      return t('signerMismatch');
    case 'signer-missing':
      return t('signerMissing');
    case 'profile-missing':
      return t('signerProfileMissing');
    default:
      return null;
  }
}
