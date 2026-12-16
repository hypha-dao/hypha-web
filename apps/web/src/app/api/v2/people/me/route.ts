import { buildMeV2 } from '@hypha-platform/core/server';
import { apiV2Route } from '../../../../../lib/api-v2/wiring';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * The signed-in person (core feature "get me"): subject and public profile. Query:
 * `include=address` adds the wallet address.
 */
export const GET = apiV2Route(async ({ request, caller, channel }) =>
  buildMeV2(
    { include: new URL(request.url).searchParams.get('include') },
    caller,
    channel.id,
  ),
);
