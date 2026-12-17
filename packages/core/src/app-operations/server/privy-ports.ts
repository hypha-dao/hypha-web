import 'server-only';

import { findPrivySmartWalletAddress } from '../../common/server/privy-smart-wallet';
import { verifyPrivyAuthToken } from '../../common/server/verify-privy-auth-token';
import type { SignerProofCheck, WalletResolver } from './ports';

/**
 * The Privy implementations of the wallet questions. A person's subject is their Privy user id
 * (`people.sub`, set by the sign-in bridge), so both are keyed by it directly.
 */

/** The smart wallet Privy has linked to the account. */
export const privyWalletResolver: WalletResolver = async (sub) => {
  const found = await findPrivySmartWalletAddress(sub);
  if (!found.ok) return { ok: false };
  return {
    ok: true,
    wallet: found.address
      ? { address: found.address, signer: 'privy-smart-wallet' }
      : null,
  };
};

/** A fresh Privy access token from the page, whose user must be the person. */
export const privySignerProofCheck: SignerProofCheck = async (proof, sub) => {
  const verified = await verifyPrivyAuthToken(proof.trim());
  if (!verified.ok) return 'invalid';
  return verified.userId === sub ? 'ok' : 'mismatch';
};
