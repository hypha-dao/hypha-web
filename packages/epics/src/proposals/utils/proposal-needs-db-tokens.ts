/**
 * Whether a proposal view reads the platform token list (`useDbTokens`).
 *
 * The list is every token on the platform, and most proposals show none of
 * it. These are exactly the cases in which `ProposalDetail` reads `dbTokens`:
 * the token sections under "More details" and the Issue New Token resubmit.
 * When in doubt it answers true: a list fetched for nothing costs time, a
 * list not fetched would show a token without its name or icon.
 */
export function proposalNeedsDbTokens({
  label,
  proposalDetails,
}: {
  label: string | null | undefined;
  proposalDetails:
    | {
        tokens?: readonly unknown[] | null;
        updateTokenData?: { address?: string | null } | null;
        redeemTokensData?: { amount?: unknown; token?: unknown } | null;
        tokenBackingVaultData?: object | null;
        spaceTokenPurchaseData?: unknown;
      }
    | null
    | undefined;
}): boolean {
  // Stakes and tokens of an exchange are read from the proposal text.
  if (label === 'Exchange') return true;
  // Resubmit rebuilds the token form from the list.
  if (label === 'Issue New Token') return true;
  if (!proposalDetails) return false;
  if ((proposalDetails.tokens?.length ?? 0) > 0) return true;
  if (proposalDetails.updateTokenData?.address) return true;
  if (
    proposalDetails.redeemTokensData?.amount &&
    proposalDetails.redeemTokensData?.token
  ) {
    return true;
  }
  if (label === 'Token Purchase' && proposalDetails.spaceTokenPurchaseData) {
    return true;
  }
  // Always an object; it shows something only when a field was decoded.
  const vault = proposalDetails.tokenBackingVaultData;
  if (vault && Object.values(vault).some((value) => value !== undefined)) {
    return true;
  }
  return false;
}
