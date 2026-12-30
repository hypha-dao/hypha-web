import type { Space } from '../space/types';

/**
 * The fields of a space a feature returns, in a list and alone: one model, so what is shown is the
 * same everywhere. A list of what is allowed, so a new column stays here until someone adds it.
 * Never a person's wallet address (the member list, the creator's address), member rows and their
 * local ids, the documents, the chat room, or the settings of the signal boards and the pipeline.
 * The space's own `address` (its executor contract, public on chain) is a fact about the space,
 * like `web3SpaceId`.
 */
export const SPACE_FIELDS = [
  'id',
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
  'parentId',
  'web3SpaceId',
  'address',
  'memberCount',
  'documentCount',
  'onChainDataMissing',
  'latitude',
  'longitude',
  'locationLabel',
  'locationSource',
  'locatedAt',
  'pipelineEnabled',
  'taskBoardEnabled',
  'energyEnabled',
  'screenLayout',
  'theme',
  'createdAt',
  'updatedAt',
] as const satisfies readonly (keyof Space)[];

export type SpaceFacts = Pick<Space, (typeof SPACE_FIELDS)[number]>;

function pick<K extends keyof Space>(
  space: Space,
  fields: readonly K[],
): Pick<Space, K> {
  return Object.fromEntries(
    fields
      .filter((field) => space[field] !== undefined)
      .map((field) => [field, space[field]]),
  ) as Pick<Space, K>;
}

export function toSpaceFacts(space: Space): SpaceFacts {
  return pick(space, SPACE_FIELDS);
}

/**
 * The fields of a space that another channel's apps may read when it is shared (#2785): a list of
 * what is allowed, so a new field stays here until someone adds it. Without `id` and `parentId`
 * (numbers of the sharing channel's database, which mean another space in the reader's), how
 * and when its location was set, and the settings of the sharing channel's own app.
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
  'latitude',
  'longitude',
  'locationLabel',
  'createdAt',
  'updatedAt',
] as const satisfies readonly (keyof SpaceFacts)[];

export type SharedSpaceFacts = Pick<
  SpaceFacts,
  (typeof SHARED_SPACE_FIELDS)[number]
>;

export function toSharedSpaceFacts(space: Space): SharedSpaceFacts {
  return pick(space, SHARED_SPACE_FIELDS);
}
