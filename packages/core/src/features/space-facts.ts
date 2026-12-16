import type { Space } from '../space/types';

/**
 * A space as a feature returns it, in a list and alone: one model, so what is shown and what is
 * hidden is the same everywhere. A person's wallet address (the member list, the creator's
 * address), member rows and their local ids, the documents and the chat room are never part of
 * it; a presentation cannot forget to drop them. The space's own `address` (its executor
 * contract, public on chain) is a fact about the space and stays, like `web3SpaceId`.
 */
export type SpaceFacts = Omit<
  Space,
  | 'memberAddresses'
  | 'members'
  | 'memberPersonIds'
  | 'documents'
  | 'creatorAddress'
  | 'chatRoomId'
  | 'subspaces'
>;

export function toSpaceFacts(space: Space): SpaceFacts {
  const {
    memberAddresses: _a,
    members: _m,
    memberPersonIds: _p,
    documents: _d,
    creatorAddress: _c,
    chatRoomId: _r,
    subspaces: _s,
    ...facts
  } = space;
  void [_a, _m, _p, _d, _c, _r, _s];
  return facts;
}
