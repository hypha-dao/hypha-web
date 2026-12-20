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

/**
 * The fields of a space that another channel's apps may read when it is shared (#2785): a list of
 * what is allowed, so a new field stays here until someone adds it. Without `id` and `parentId`
 * (numbers of the sharing channel's database, which mean another space in the reader's), the
 * location, and the settings of the sharing channel's own app.
 */
export const SHARED_SPACE_FIELDS = [
  'slug',
  'title',
  'description',
  'logoUrl',
  'ecosystemLogoUrlLight',
  'ecosystemLogoUrlDark',
  'leadImage',
  'links',
  'categories',
  'flags',
  'web3SpaceId',
  'address',
  'memberCount',
  'documentCount',
  'createdAt',
  'updatedAt',
] as const satisfies readonly (keyof SpaceFacts)[];

export type SharedSpaceFacts = Pick<
  SpaceFacts,
  (typeof SHARED_SPACE_FIELDS)[number]
>;

export function toSharedSpaceFacts(space: Space): SharedSpaceFacts {
  return Object.fromEntries(
    SHARED_SPACE_FIELDS.filter((field) => space[field] !== undefined).map(
      (field) => [field, space[field]],
    ),
  ) as SharedSpaceFacts;
}
