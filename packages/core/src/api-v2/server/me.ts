import 'server-only';

import { getMe, type Me } from '../../features/get-me';
import { getMyVote, type MyVote } from '../../features/get-my-vote';
import { ME_INCLUDE_BLOCKS, parseInclude } from '../include';
import { toV2Failure, type V2Caller, type V2Failure } from '../failure';
import { badInclude, type V2BadRequest } from './request';
import { readOwnOrShared } from './shared';

export type MeV2 = Me;

/**
 * API presentation of the "get me" feature function (route `people/me`): the
 * caller's own subject and public profile; `?include=address` adds the wallet
 * address. The one v2 body that carries `sub`: it is the caller's own.
 */
export async function buildMeV2(
  query: { include?: string | null },
  caller: V2Caller,
  channelId: string,
): Promise<{ ok: true; body: MeV2 } | V2BadRequest | V2Failure> {
  const include = parseInclude(query.include, ME_INCLUDE_BLOCKS);
  if (!include.ok) return badInclude(include.unknown, include.allowed);
  const r = await getMe(
    { with: { address: include.blocks.has('address') } },
    { actor: caller, channelId },
  );
  if (!r.ok) return toV2Failure(r);
  return { ok: true, body: r.data };
}

export type MyVoteV2 = MyVote;

/**
 * API presentation of the "get my vote" feature function (route
 * `documents/{documentSlug}/voting/me`): the body is the feature's data as is.
 */
export async function buildMyVoteV2(
  query: { spaceSlug: string; documentSlug: string },
  caller: V2Caller,
  channelId: string,
): Promise<{ ok: true; body: MyVoteV2 } | V2Failure> {
  const r = await readOwnOrShared(
    query.spaceSlug,
    { actor: caller, channelId },
    {
      own: (ctx) => getMyVote(query, ctx),
      shared: (ctx) => getMyVote(query, ctx),
    },
  );
  if (!r.ok) return toV2Failure(r);
  return { ok: true, body: r.data };
}
