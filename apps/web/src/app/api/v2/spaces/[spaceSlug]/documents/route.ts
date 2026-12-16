import { buildDocumentsListV2 } from '@hypha-platform/core/server';
import { apiV2Route } from '../../../../../../lib/api-v2/wiring';
import { intParam, textParam } from '../../../../../../lib/api-v2/query';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * The proposals and agreements of one space (core feature "list proposals"). Query: `page`,
 * `pageSize` (default 20, at most 100), `state` (`proposal`, `agreement`, `both`), `searchTerm`,
 * `direction` (`asc`, `desc`), `include=tally`.
 */
export const GET = apiV2Route<{ spaceSlug: string }>(
  async ({ request, caller, channel }, { spaceSlug }) => {
    const params = new URL(request.url).searchParams;
    return buildDocumentsListV2(
      {
        spaceSlug,
        page: intParam(params, 'page'),
        pageSize: intParam(params, 'pageSize'),
        state: textParam(params, 'state'),
        searchTerm: textParam(params, 'searchTerm'),
        direction: textParam(params, 'direction'),
        include: params.get('include'),
      },
      caller,
      channel.id,
    );
  },
);
