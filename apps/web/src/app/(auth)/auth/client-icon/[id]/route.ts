import {
  blockUnlessAuthServerHost,
  fetchIconResource,
  handleClientIconRequest,
} from '@hypha-platform/auth-server/server';
import { getAuthServer, getAuthServerConfig } from '../../_lib/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * The app's icon for the consent and connected-apps pages (#2610), served from our own host: the
 * server fetches the stored icon of a registered or CIMD app, checks it and serves a copy, so the
 * person's browser never loads anything from the app's host. A 404 on any other host, and for
 * anything that is not a checked icon of a known app (the page then shows the app's initial).
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const config = getAuthServerConfig();
  const blocked = blockUnlessAuthServerHost(request, config);
  if (blocked || !config.enabled)
    return blocked ?? new Response(null, { status: 404 });
  const { id } = await params;
  return handleClientIconRequest(request, id, {
    pool: getAuthServer(config).pool,
    fetchResource: fetchIconResource,
  });
}
