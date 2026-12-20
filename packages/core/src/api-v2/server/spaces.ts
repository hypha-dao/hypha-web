import 'server-only';

import { buildPaginatedResponse } from '../../common/pagination';
import type { PaginationMetadata } from '../../common/types';
import { listSpaces, type ListedSpace } from '../../features/list-spaces';
import {
  getSpace,
  type SharedSpaceDetail,
  type SpaceDetail,
} from '../../features/get-space';
import {
  SPACES_LIST_INCLUDE_BLOCKS,
  SPACE_INCLUDE_BLOCKS,
  parseInclude,
} from '../include';
import { toV2Failure, type V2Caller, type V2Failure } from '../failure';
import { badInclude, badLimits, pageOf, type V2BadRequest } from './request';
import { readOwnOrShared } from './shared';

export type SpacesListQuery = {
  web3SpaceIds?: number[];
  slugs?: string[];
  parentOnly?: boolean;
  omitArchived?: boolean;
  omitSandbox?: boolean;
  /** Only the spaces the person chose for this app; it narrows, never widens. */
  chosen?: boolean;
  /** Both absent = the full list, as v1. */
  page?: number;
  pageSize?: number;
  include?: string | null;
};

export type SpacesListV2 = {
  /**
   * The feature's spaces (`SpaceFacts`, the same model as one space) plus the
   * requested blocks. Never a person's wallet address (`memberCount` and
   * `memberships/me` instead), member rows, documents or the chat room.
   */
  data: ListedSpace[];
  /** `null` when neither `page` nor `pageSize` was sent (full list). */
  pagination: PaginationMetadata | null;
  asOf: string;
  asOfBlock: number | null;
};

/**
 * API presentation of the "list spaces" feature function: the viewer-aware list. The
 * feature applies the four-level discoverability rule for the token holder before paging
 * and returns ONLY the spaces the viewer may see (guests: level 0). The items depend on
 * the viewer; the  blocks on each item do not.
 */
export async function buildSpacesListV2(
  query: SpacesListQuery,
  caller: V2Caller,
  /** The channel the edge resolved for the request (#2781 PR 4). */
  channelId: string,
): Promise<{ ok: true; body: SpacesListV2 } | V2BadRequest | V2Failure> {
  const include = parseInclude(query.include, SPACES_LIST_INCLUDE_BLOCKS);
  if (!include.ok) return badInclude(include.unknown, include.allowed);
  const limits = badLimits({
    page: query.page,
    pageSize: query.pageSize,
    web3SpaceIds: query.web3SpaceIds,
    lists: { web3SpaceIds: query.web3SpaceIds, slugs: query.slugs },
  });
  if (limits) return limits;

  const paginated = query.page !== undefined || query.pageSize !== undefined;
  const { page, pageSize } = pageOf(query);

  const r = await listSpaces(
    {
      web3SpaceIds: query.web3SpaceIds,
      slugs: query.slugs,
      parentOnly: query.parentOnly,
      omitArchived: query.omitArchived,
      omitSandbox: query.omitSandbox,
      chosen: query.chosen,
      paging: paginated
        ? { offset: (page - 1) * pageSize, limit: pageSize }
        : undefined,
      with: {
        governance: include.blocks.has('governance'),
        visibility: include.blocks.has('visibility'),
      },
    },
    { actor: caller, channelId },
  );
  if (!r.ok) return toV2Failure(r);

  const { items, total, asOf, asOfBlock } = r.data;
  return {
    ok: true,
    body: {
      data: items,
      pagination: paginated
        ? buildPaginatedResponse(items, total, page, pageSize).pagination
        : null,
      asOf,
      asOfBlock,
    },
  };
}

/**
 * `channel` is there only for a space another channel shares (#2785) and names that channel; it is
 * added here and stored nowhere.
 */
export type SpaceV2 =
  | SpaceDetail
  | (SharedSpaceDetail & { channel: { slug: string; name: string } });

/**
 * API presentation of the "get space" feature function: the body is the feature's data as is;
 * `?include=visibility,governance,counts` asks for the optional blocks.
 */
export async function buildSpaceV2(
  query: { slug: string; include?: string | null },
  caller: V2Caller,
  channelId: string,
): Promise<{ ok: true; body: SpaceV2 } | V2BadRequest | V2Failure> {
  const include = parseInclude(query.include, SPACE_INCLUDE_BLOCKS);
  if (!include.ok) return badInclude(include.unknown, include.allowed);
  const input = {
    slug: query.slug,
    with: {
      visibility: include.blocks.has('visibility'),
      governance: include.blocks.has('governance'),
      counts: include.blocks.has('counts'),
    },
  };
  const r = await readOwnOrShared<SpaceV2, SpaceV2>(
    query.slug,
    { actor: caller, channelId },
    {
      own: (ctx) => getSpace(input, ctx),
      shared: async (ctx, channel) => {
        const found = await getSpace(input, ctx);
        return found.ok
          ? { ok: true, data: { ...found.data, channel } }
          : found;
      },
    },
  );
  if (!r.ok) return toV2Failure(r);
  return { ok: true, body: r.data };
}
