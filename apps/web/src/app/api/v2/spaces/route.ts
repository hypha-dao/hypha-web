import { buildSpacesListV2 } from '@hypha-platform/core/server';
import { apiV2Route } from '../../../../lib/api-v2/wiring';
import { boolParam, intParam, listParam } from '../../../../lib/api-v2/query';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * The spaces of the app's channel the person may see (core feature "list spaces"). Query:
 * `web3SpaceIds`, `slugs`, `parentOnly` (default true), `omitArchived`, `omitSandbox`, `page`,
 * `pageSize` (no paging sent = the full list, `pagination: null`), `include=visibility,governance`.
 */
export const GET = apiV2Route(async ({ request, caller, channel }) => {
  const params = new URL(request.url).searchParams;
  return buildSpacesListV2(
    {
      web3SpaceIds: listParam(params, 'web3SpaceIds')
        ?.map(Number)
        .filter((id) => Number.isInteger(id)),
      slugs: listParam(params, 'slugs'),
      parentOnly: boolParam(params, 'parentOnly'),
      omitArchived: boolParam(params, 'omitArchived'),
      omitSandbox: boolParam(params, 'omitSandbox'),
      page: intParam(params, 'page'),
      pageSize: intParam(params, 'pageSize'),
      include: params.get('include'),
    },
    caller,
    channel.id,
  );
});
