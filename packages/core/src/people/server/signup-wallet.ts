export type SignupWalletResult =
  | { ok: true; address: `0x${string}` }
  | { ok: false; error: 'wallet_not_ready' | 'wallet_mismatch' };

/**
 * Comparison key for a wallet address: trimmed, lower case, without the
 * optional `0x` prefix (the sign-up schema accepts both forms).
 */
export function walletAddressKey(address: string): string {
  return address.trim().toLowerCase().replace(/^0x/, '');
}

/** True when both values name the same wallet. */
export function isSameWalletAddress(a: string, b: string): boolean {
  return walletAddressKey(a) === walletAddressKey(b);
}

/**
 * The wallet address a sign-up may store: the smart wallet linked to the
 * signed-in account, never a value only the browser vouches for. A different
 * address from the browser is refused rather than replaced, so a client that
 * sends the wrong wallet fails visibly.
 */
export function bindSignupWallet({
  submitted,
  linked,
}: {
  submitted?: string | null;
  linked: `0x${string}` | null;
}): SignupWalletResult {
  if (!linked) return { ok: false, error: 'wallet_not_ready' };
  const claimed = submitted?.trim();
  if (claimed && !isSameWalletAddress(claimed, linked)) {
    return { ok: false, error: 'wallet_mismatch' };
  }
  return { ok: true, address: linked };
}

/** Thrown when a sign-up re-submit would move a profile to another wallet. */
export const WALLET_ADDRESS_CHANGE_ERROR = 'wallet_address_change';
