import { buildSpaceV2 } from '@hypha-platform/core/server';
import { apiV2Route } from '../../../../../lib/api-v2/wiring';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * One space of the app's channel (core feature "get space"). Query:
 * `include=visibility,governance,counts`.
 */
export const GET = apiV2Route<{ spaceSlug: string }>(
  async ({ request, caller, channel }, { spaceSlug }) =>
    buildSpaceV2(
      {
        slug: spaceSlug,
        include: new URL(request.url).searchParams.get('include'),
      },
      caller,
      channel.id,
    ),
);
