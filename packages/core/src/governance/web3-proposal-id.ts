/**
 * PostgreSQL `integer` max. `documents.web3_proposal_id` is that column, so
 * an on-chain id above this cannot appear in Agreements On voting.
 */
export const PG_INTEGER_MAX = 2_147_483_647;

/**
 * An on-chain proposal id that can live on `documents.web3_proposal_id`
 * (PostgreSQL integer) and therefore appear in Agreements On voting.
 */
export function isPersistedWeb3ProposalId(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= PG_INTEGER_MAX
  );
}

/** Coerce a ProposalCreated `proposalId` (bigint or number) into a persistable id. */
export function persistedWeb3ProposalIdFrom(
  value: unknown,
): number | undefined {
  if (typeof value === 'bigint') {
    if (value <= 0n || value > BigInt(PG_INTEGER_MAX)) {
      return undefined;
    }
    return Number(value);
  }
  if (typeof value === 'string' && value.trim() !== '') {
    return persistedWeb3ProposalIdFrom(Number(value));
  }
  return isPersistedWeb3ProposalId(value) ? value : undefined;
}
