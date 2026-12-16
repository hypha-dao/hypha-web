import { buildMyVoteV2 } from '@hypha-platform/core/server';
import { apiV2Route } from '../../../../../../../../../lib/api-v2/wiring';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The person's own vote on one proposal and whether they can vote (core feature "get my vote"). */
export const GET = apiV2Route<{ spaceSlug: string; documentSlug: string }>(
  async ({ caller, channel }, { spaceSlug, documentSlug }) =>
    buildMyVoteV2({ spaceSlug, documentSlug }, caller, channel.id),
);
