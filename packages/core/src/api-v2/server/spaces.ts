import 'server-only';

import {
  getSpace,
  type SharedSpaceDetail,
  type SpaceDetail,
} from '../../features/get-space';
import { SPACE_INCLUDE_BLOCKS, parseInclude } from '../include';
import { toV2Failure, type V2Caller, type V2Failure } from '../failure';
import { badInclude, type V2BadRequest } from './request';
import { readOwnOrShared } from './shared';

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
