import { daoProposalsImplementationAddress } from '../generated';

export function daoProposalsContractAddress(): `0x${string}` {
  return daoProposalsImplementationAddress[8453];
}

function sameAddress(left: string, right: string) {
  return left.toLowerCase() === right.toLowerCase();
}

/**
 * Keep only logs emitted by DAOProposals on Base. Callers must fail closed
 * when this returns nothing rather than parsing a foreign ProposalCreated.
 */
export function logsEmittedByDaoProposals<T extends { address?: string }>(
  logs: readonly T[],
): T[] {
  const address = daoProposalsContractAddress();
  return logs.filter(
    (log) =>
      typeof log.address === 'string' && sameAddress(log.address, address),
  );
}
