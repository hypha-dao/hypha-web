/** A proposal was requested for a Space that has no on-chain id. */
export class SpaceNotOnChainError extends Error {
  readonly code = 'space-not-on-chain' as const;

  constructor() {
    super(
      'The proposal was not created because the space is not set up on chain yet.',
    );
    this.name = 'SpaceNotOnChainError';
  }
}

export const isOnChainSpaceId = (web3SpaceId: unknown): web3SpaceId is number =>
  typeof web3SpaceId === 'number' &&
  Number.isInteger(web3SpaceId) &&
  web3SpaceId > 0;

/**
 * Call before the first write of a proposal flow. Returns the on-chain Space id,
 * or throws when the proposal cannot be created on chain.
 */
export function requireOnChainProposal(
  config: unknown,
  web3SpaceId: unknown,
): number {
  if (!isOnChainSpaceId(web3SpaceId)) throw new SpaceNotOnChainError();
  if (!config) {
    throw new Error(
      'The proposal was not created because the wallet connection is not ready.',
    );
  }
  return web3SpaceId;
}
