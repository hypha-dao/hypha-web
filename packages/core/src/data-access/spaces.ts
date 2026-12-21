import 'server-only';

import {
  findAllSpaces,
  findAllSpacesBySlugs,
  findAllSpacesByWeb3SpaceIds,
  findExistingSlugs as findExistingSlugsQuery,
  findSpaceById as findSpaceByIdQuery,
  findSpaceHostFieldsBySlug as findSpaceHostFieldsBySlugQuery,
  findSpaceWithSubspacesBySlug as findSpaceWithSubspacesBySlugQuery,
} from '../space/server/queries';
import { mapDbSpaceToSpace } from '../space/server/map-db-space';
import { getAllSpaces } from '../space/server/web3/get-all-spaces';
import { getSpacesBySlugs } from '../space/server/web3/get-spaces-by-slugs';
import { getSpacesByWeb3Ids } from '../space/server/web3/get-spaces-by-web3-ids';
import { connectionFor } from './connection';
import type { Space } from '../space/types';
import type { DataRequest, SharedReadCtx, SharedSourceCtx } from './types';

/**
 * In a shared read, a slug names only the Space that was checked when the source was opened: if
 * the sharing channel's row now has another on-chain id, it is not found.
 */
function admitted<T extends { web3SpaceId?: number | null }>(
  request: DataRequest | SharedReadCtx,
  space: T | null,
): T | null {
  if (!space || request.actor.kind !== 'visitor') return space;
  const { web3SpaceId } = request as SharedReadCtx;
  return space.web3SpaceId === web3SpaceId ? space : null;
}

export async function findSpaceHostFieldsBySlug(
  request: DataRequest | SharedReadCtx,
  input: Parameters<typeof findSpaceHostFieldsBySlugQuery>[0],
) {
  return admitted(
    request,
    await findSpaceHostFieldsBySlugQuery(input, { db: connectionFor(request) }),
  );
}

export function findSpaceById(
  request: DataRequest | SharedReadCtx,
  input: Parameters<typeof findSpaceByIdQuery>[0],
) {
  return findSpaceByIdQuery(input, { db: connectionFor(request) });
}

export async function findSpaceWithSubspacesBySlug(
  request: DataRequest | SharedReadCtx,
  input: Parameters<typeof findSpaceWithSubspacesBySlugQuery>[0],
) {
  return admitted(
    request,
    await findSpaceWithSubspacesBySlugQuery(input, {
      db: connectionFor(request),
    }),
  );
}

export function listAllSpaces(
  request: DataRequest,
  props: Parameters<typeof getAllSpaces>[0],
) {
  return getAllSpaces(props, connectionFor(request));
}

export function listSpacesBySlugs(
  request: DataRequest,
  slugs: string[],
  options?: Parameters<typeof getSpacesBySlugs>[1],
) {
  return getSpacesBySlugs(slugs, options, connectionFor(request));
}

export function listSpacesByWeb3Ids(
  request: DataRequest,
  web3SpaceIds: number[],
  options?: Parameters<typeof getSpacesByWeb3Ids>[1],
) {
  return getSpacesByWeb3Ids(web3SpaceIds, options, connectionFor(request));
}

/** Which of the slugs the request's channel has a row for, whatever its state. */
export function findExistingSlugs(
  request: DataRequest,
  slugs: readonly string[],
): Promise<Set<string>> {
  return findExistingSlugsQuery(slugs, { db: connectionFor(request) });
}

/**
 * The Spaces of a sharing channel as its database has them, with nothing read from the chain: no
 * member or document count. The policy has not seen them yet.
 */
export async function listSharedSourceSpaces(
  request: SharedSourceCtx,
  filter: {
    web3SpaceIds?: number[];
    slugs?: string[];
    parentOnly?: boolean;
  },
): Promise<Space[]> {
  const config = { db: connectionFor(request) };
  const { parentOnly } = filter;
  const rows = filter.web3SpaceIds
    ? await findAllSpacesByWeb3SpaceIds(
        { web3SpaceIds: filter.web3SpaceIds, parentOnly },
        config,
      )
    : filter.slugs
    ? await findAllSpacesBySlugs({ slugs: filter.slugs, parentOnly }, config)
    : await findAllSpaces(config, { parentOnly });
  return rows.map((row) => mapDbSpaceToSpace(row) as Space);
}
