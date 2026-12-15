/**
 * An on-chain proposal id that can live on `documents.web3_proposal_id`
 * (PostgreSQL integer) and therefore appear in Agreements On voting.
 */
export function isPersistedWeb3ProposalId(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isSafeInteger(value) &&
    value > 0
  );
}

/** Coerce a ProposalCreated `proposalId` (bigint or number) into a persistable id. */
export function persistedWeb3ProposalIdFrom(
  value: unknown,
): number | undefined {
  if (typeof value === 'bigint') {
    if (value <= 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) {
      return undefined;
    }
    return Number(value);
  }
  if (typeof value === 'string' && value.trim() !== '') {
    return persistedWeb3ProposalIdFrom(Number(value));
  }
  return isPersistedWeb3ProposalId(value) ? value : undefined;
}
