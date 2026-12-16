import {
  blockUnlessAuthServerHost,
  isPersonAllowed,
} from '@hypha-platform/auth-server/server';
import { getAuthServer, getAuthServerConfig } from '../../../../_lib/server';
import {
  isApiV2Configured,
  operationApprovalDeps,
} from '../../../../../../../lib/api-v2/wiring';
import { parseStepBody, runStep } from '../../../_lib/steps';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** A step's body is a few hashes or one credential. */
const MAX_BODY_BYTES = 12 * 1024;

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'private, no-store',
    },
  });

/**
 * The approval page's steps (#3010): only on the authorization server's host, only while the API
 * exists (404 otherwise, like the page), only from the page itself (its own origin, JSON), only
 * for the signed-in person. Each step's checks are the core feature's (`operation-approval`).
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ channel: string; operationId: string }> },
): Promise<Response> {
  const config = getAuthServerConfig();
  const blocked = blockUnlessAuthServerHost(request, config);
  if (blocked || !config.enabled || !isApiV2Configured())
    return json(404, { code: 'not_found' });

  // From the page only: the browser sends its origin on a POST, and JSON needs a preflight from
  // anywhere else.
  if (request.headers.get('origin') !== new URL(config.issuer).origin)
    return json(403, { code: 'forbidden' });
  const type = (request.headers.get('content-type') ?? '').toLowerCase();
  if (!/^application\/json(\s*;|$)/.test(type.trim()))
    return json(415, { code: 'unsupported_media_type' });
  const text = await readCapped(request);
  if (text === null) return json(413, { code: 'too_large' });
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return json(400, { code: 'invalid_body' });
  }
  const body = parseStepBody(raw);
  if (!body) return json(400, { code: 'invalid_body' });

  const session = await getAuthServer(config).auth.api.getSession({
    headers: request.headers,
  });
  if (!session) return json(401, { code: 'signed_out' });
  if (!isPersonAllowed(config, session.user.id))
    return json(403, { code: 'not_enabled' });

  const { channel, operationId } = await params;
  const answer = await runStep(
    { channelSlug: channel, operationId, sub: session.user.id },
    body,
    operationApprovalDeps,
  );
  return json(answer.status, answer.body);
}

/** The body as text, or null past MAX_BODY_BYTES: refused on its declared length, else read up to the cap. */
async function readCapped(request: Request): Promise<string | null> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return null;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}
