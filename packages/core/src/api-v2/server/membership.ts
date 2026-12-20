import 'server-only';

import {
  getMyMembership,
  type MyMembership,
} from '../../features/get-my-membership';
import { readOwnOrShared } from './shared';
import { toV2Failure, type V2Caller, type V2Failure } from '../failure';

export type MyMembershipV2 = MyMembership;

/**
 * API presentation of the "get my membership" feature function (route
 * `memberships/me`): the body is the feature's data as is; failures map to HTTP.
 */
export async function buildMyMembershipV2({
  spaceSlug,
  caller,
  channelId,
}: {
  spaceSlug: string;
  caller: V2Caller;
  /** The channel the edge resolved for the request (#2781 PR 4). */
  channelId: string;
}): Promise<{ ok: true; body: MyMembershipV2 } | V2Failure> {
  const r = await readOwnOrShared(
    spaceSlug,
    { actor: caller, channelId },
    {
      own: (ctx) => getMyMembership({ spaceSlug }, ctx),
      shared: (ctx) => getMyMembership({ spaceSlug }, ctx),
    },
  );
  if (!r.ok) return toV2Failure(r);
  return { ok: true, body: r.data };
}
