import { buildMyMembershipV2 } from '@hypha-platform/core/server';
import { apiV2Route } from '../../../../../../../lib/api-v2/wiring';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The person's own membership of one space (core feature "get my membership"). */
export const GET = apiV2Route<{ spaceSlug: string }>(
  async ({ caller, channel }, { spaceSlug }) =>
    buildMyMembershipV2({ spaceSlug, caller, channelId: channel.id }),
);
