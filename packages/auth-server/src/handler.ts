import {
  AUTH_SERVER_API_BASE_PATH,
  AUTH_SERVER_JWKS_PATH,
  CONNECTED_APPS_DISCONNECT_PATH,
  CONNECTED_APPS_SPACES_PATH,
  SCOPES_REQUIRING_SPACES_READ,
  type AuthServerConfig,
  type AuthServerDisabled,
} from './config';
import { blockUnlessAuthServerHost, isPersonAllowed, notFound } from './gate';
import { classifyClient } from './consent';
import { readGrantableScopes } from './grantable-scopes';
import type { AuthServer } from './auth';
import { redactingLog } from './redact';
import { corsPreflight, withCors } from './cors';
import { authServerErrorPage } from './error-page';
import { guardRegistration, narrowRegisteredClient } from './registration';
import {
  HYPHA_CHANNEL_ID,
  ensureDefaultClientProfile,
} from './client-profiles';
import {
  channelOfResources,
  ensureOwnChannelGrant,
  grantForRequest,
} from './channel-grants';
import { logOnboardingStep, onboardingStepOf } from './onboarding-log';
import { createHash } from 'node:crypto';
import { verifyOAuthQueryParams } from '@better-auth/oauth-provider';
import {
  GrantError,
  type GrantValue,
  assertChannelSpacesExist,
  parseGrantInput,
  writeGrant,
} from './grants';
import {
  changeConnectedAppSpaces,
  confirmStillConnected,
  disconnectConnectedApp,
} from './connected-apps';

/**
 * The only HTTP surface the server exposes. Everything else Better Auth ships (client
 * management, introspection, userinfo, session and account endpoints, ...) is unreachable
 * from outside, even though the library registers it. Paths are relative to the API base path.
 */
const REGISTER_PATH = '/oauth2/register';
const ALLOWED: ReadonlyArray<{ path: string; methods: readonly string[] }> = [
  { path: '/oauth2/authorize', methods: ['GET', 'POST'] },
  { path: '/oauth2/consent', methods: ['POST'] },
  { path: '/oauth2/continue', methods: ['POST'] },
  { path: '/oauth2/token', methods: ['POST'] },
  { path: '/oauth2/revoke', methods: ['POST'] },
  // Restricted dynamic client registration (guarded in registration.ts); served only when
  // AUTH_SERVER_DCR_ENABLED is "true" (see isAllowedAuthServerPath).
  { path: REGISTER_PATH, methods: ['POST'] },
  { path: AUTH_SERVER_JWKS_PATH, methods: ['GET'] },
  { path: '/provider/sign-in', methods: ['POST'] },
  { path: CONNECTED_APPS_DISCONNECT_PATH, methods: ['POST'] },
  { path: CONNECTED_APPS_SPACES_PATH, methods: ['POST'] },
];
const WELL_KNOWN = '/.well-known/oauth-authorization-server';
/** A channel id (uuid) as the connected-apps page sends it back. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A list that could not be checked now is a 503 (try again); every other grant error is a 400. */
function grantErrorStatus(error: GrantError): number {
  return error.code === 'space_check_unavailable' ? 503 : 400;
}

export function isAllowedAuthServerPath(
  pathname: string,
  method: string,
  dcrEnabled = false,
): boolean {
  if (pathname === WELL_KNOWN) return method === 'GET' || method === 'HEAD';
  if (!pathname.startsWith(`${AUTH_SERVER_API_BASE_PATH}/`)) return false;
  const rel = pathname.slice(AUTH_SERVER_API_BASE_PATH.length);
  if (rel === REGISTER_PATH && !dcrEnabled) return false;
  return ALLOWED.some((a) => a.path === rel && a.methods.includes(method));
}

/**
 * Builds the request handler used by the route files. `getServer` is lazy so that nothing
 * (database, keys) is touched until an allowed request arrives on the right host.
 */
export function createAuthServerHandler(
  getConfig: () => AuthServerConfig | AuthServerDisabled,
  getServer: (config: AuthServerConfig) => AuthServer,
) {
  return async function handle(request: Request): Promise<Response> {
    const config = getConfig();
    const blocked = blockUnlessAuthServerHost(request, config);
    if (blocked || !config.enabled) return blocked ?? notFound();
    const url = new URL(request.url);
    if (request.method.toUpperCase() === 'OPTIONS') {
      // Preflight: answered only where cross-origin access is deliberate, plain 404 elsewhere.
      return corsPreflight(request, config) ?? notFound();
    }
    const method = request.method.toUpperCase();
    if (
      url.pathname === `${AUTH_SERVER_API_BASE_PATH}/error` &&
      (method === 'GET' || method === 'HEAD')
    ) {
      // Where the library sends errors it cannot return to the app; served here, never by the library.
      return authServerErrorPage(request);
    }
    if (
      !isAllowedAuthServerPath(
        url.pathname,
        request.method.toUpperCase(),
        config.dcrEnabled,
      )
    )
      return notFound();
    // One allow-listed log line per authorize / consent / token step (see onboarding-log.ts),
    // also when the step fails with a server error.
    const step = onboardingStepOf(url.pathname, method);
    const requestCopy = step ? request.clone() : null;
    let server: AuthServer | undefined;
    try {
      server = getServer(config);
      // The start-up sync of channel resource scopes must commit before a request can read them
      // (a write switch turned off must not leave a write scope on a channel row). Resolves at
      // once after a success; after a failure it is tried again here. While it fails with writes
      // off nothing is served (a stale row could offer a write scope); with writes on a stale
      // row can only lack them, so the request goes on. The refusal is logged and answered with
      // CORS like any other answer.
      const unsynced =
        (await server.ensureChannelResourceSync()) < 0 &&
        !config.mcpWritesEnabled;
      const rel = url.pathname.slice(AUTH_SERVER_API_BASE_PATH.length);
      if (
        !unsynced &&
        (rel === CONNECTED_APPS_DISCONNECT_PATH ||
          rel === CONNECTED_APPS_SPACES_PATH)
      ) {
        return await handleConnectedApps(server, config, request, rel);
      }
      const response = unsynced
        ? new Response(JSON.stringify({ error: 'temporarily_unavailable' }), {
            status: 503,
            headers: {
              'content-type': 'application/json',
              'cache-control': 'no-store',
              'retry-after': '5',
            },
          })
        : url.pathname === WELL_KNOWN
        ? await metadataWithoutDisabledEndpoints(
            server,
            request,
            config.dcrEnabled,
          )
        : url.pathname === `${AUTH_SERVER_API_BASE_PATH}/oauth2/register`
        ? await handleRegistration(server, request)
        : url.pathname === `${AUTH_SERVER_API_BASE_PATH}/oauth2/consent`
        ? await handleConsent(server, request)
        : url.pathname === `${AUTH_SERVER_API_BASE_PATH}/oauth2/token`
        ? await refuseTokenOfDisconnectedApp(
            server,
            await server.auth.handler(request),
          )
        : await server.auth.handler(request);
      if (step && requestCopy)
        await logOnboardingStep({
          step,
          requestCopy,
          response,
          pool: server.pool,
        });
      return withCors(request, response, config);
    } catch (error) {
      // Never echo the error: it can carry request data.
      redactingLog('error', 'request failed', error);
      const failure = new Response(JSON.stringify({ error: 'server_error' }), {
        status: 500,
        headers: {
          'content-type': 'application/json',
          'cache-control': 'no-store',
        },
      });
      // Only the step and the error code are logged, never the exception or the request.
      if (step && requestCopy)
        await logOnboardingStep({
          step,
          requestCopy,
          response: failure.clone(),
          pool: server?.pool,
        });
      // Through withCors like every other answer, so a browser client can read the error.
      return withCors(request, failure, config);
    }
  };
}

/**
 * The library advertises introspection, but that path is disabled and not in the allowlist. Do not
 * advertise endpoints this server does not serve.
 */
async function metadataWithoutDisabledEndpoints(
  server: AuthServer,
  request: Request,
  dcrEnabled: boolean,
): Promise<Response> {
  const res = await server.auth.handler(request);
  // HEAD answers 200 with an empty body: nothing to filter, and parsing it would fail.
  if (res.status !== 200 || request.method.toUpperCase() === 'HEAD') return res;
  const meta = (await res.json()) as Record<string, unknown>;
  for (const key of Object.keys(meta))
    if (key.startsWith('introspection_endpoint')) delete meta[key];
  // Belt and braces: never advertise registration unless it is on.
  if (!dcrEnabled) delete meta.registration_endpoint;
  const headers = new Headers(res.headers);
  headers.delete('content-length');
  return new Response(JSON.stringify(meta), { status: 200, headers });
}

/**
 * The person and client of a JWT access token this server just issued (read, not verified: it
 * comes from the library's own response). Null for anything else, an opaque token included.
 */
export function tokenSubjectAndClient(
  accessToken: unknown,
): { personId: string; clientId: string } | null {
  if (typeof accessToken !== 'string') return null;
  const part = accessToken.split('.')[1];
  if (!part) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(part, 'base64url').toString('utf8'),
    ) as Record<string, unknown>;
    const clientId = payload.client_id ?? payload.azp;
    if (typeof payload.sub !== 'string' || typeof clientId !== 'string')
      return null;
    return { personId: payload.sub, clientId };
  } catch {
    return null;
  }
}

/**
 * The audience of a JWT access token this server just issued (read, not verified, as above): the
 * resources it was issued for. Empty for anything else.
 */
export function tokenAudience(accessToken: unknown): string[] {
  if (typeof accessToken !== 'string') return [];
  const part = accessToken.split('.')[1];
  if (!part) return [];
  try {
    const payload = JSON.parse(
      Buffer.from(part, 'base64url').toString('utf8'),
    ) as Record<string, unknown>;
    const aud = payload.aud;
    const list = Array.isArray(aud) ? aud : [aud];
    return list.filter((v): v is string => typeof v === 'string' && !!v);
  } catch {
    return [];
  }
}

/**
 * An opaque access token (issued when the request names no resource) is stored by the library
 * as its SHA-256 hash, base64url without padding (the library's default `storeTokens: 'hashed'`,
 * which this server does not change); its row names the person and the client.
 */
async function opaqueTokenPair(
  server: AuthServer,
  accessToken: unknown,
): Promise<{
  personId: string;
  clientId: string;
  channelId: string | null;
} | null> {
  if (typeof accessToken !== 'string' || !accessToken) return null;
  const stored = createHash('sha256').update(accessToken).digest('base64url');
  const { rows } = await server.pool.query<{
    userId: string | null;
    clientId: string;
    referenceId: string | null;
  }>(
    'select "userId", "clientId", "referenceId" from as_oauth_access_token where token = $1 limit 1',
    [stored],
  );
  const row = rows[0];
  return row?.userId
    ? {
        personId: row.userId,
        clientId: row.clientId,
        channelId: row.referenceId || null,
      }
    : null;
}

const tokenRefused = () =>
  new Response(
    JSON.stringify({
      error: 'invalid_grant',
      error_description: 'the app is not connected',
    }),
    {
      status: 400,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        pragma: 'no-cache',
      },
    },
  );

/**
 * A token is handed out only while the person still has the app connected on the token's channel
 * (see `confirmStillConnected`): a disconnect that lands while the library issues a token leaves
 * no usable token behind. The channel of a JWT is the one its audience names (`channelOfResources`,
 * the rule the consent reference was chosen by); an opaque token's row carries its reference. Fails
 * closed: a token whose person, app or channel cannot be read is refused, and a failed check
 * throws (500, nothing handed out).
 */
async function refuseTokenOfDisconnectedApp(
  server: AuthServer,
  response: Response,
): Promise<Response> {
  if (response.status !== 200) return response;
  const body = (await response.clone().json()) as Record<string, unknown>;
  const jwtPair = tokenSubjectAndClient(body.access_token);
  let pair: { personId: string; clientId: string; channelId: string | null };
  if (jwtPair) {
    const channel = await channelOfResources(
      server.pool,
      jwtPair.clientId,
      tokenAudience(body.access_token),
    );
    pair = { ...jwtPair, channelId: channel.ok ? channel.channelId : null };
  } else {
    const opaque = await opaqueTokenPair(server, body.access_token);
    if (!opaque) return tokenRefused();
    pair = opaque;
  }
  if (!pair.channelId) return tokenRefused();
  return (await confirmStillConnected(
    server.pool,
    pair.personId,
    pair.clientId,
    pair.channelId,
  ))
    ? response
    : tokenRefused();
}

/**
 * The connected-apps page's actions on the person's own apps. Same protections as the consent
 * approval: a same-origin JSON request (the `Origin` must be this server), the session's person
 * must be the one the page showed (`expected_person`) and on the allowlist, and the app is named
 * by the person's consent record id, never by a client id. Nothing from the body is logged.
 */
async function handleConnectedApps(
  server: AuthServer,
  config: AuthServerConfig,
  request: Request,
  rel: string,
): Promise<Response> {
  const answer = (status: number, body: Record<string, unknown>) =>
    new Response(JSON.stringify(body), {
      status,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'no-store',
      },
    });
  if (request.headers.get('origin') !== config.issuer)
    return answer(403, { error: 'forbidden' });
  if (
    !(request.headers.get('content-type') ?? '')
      .toLowerCase()
      .startsWith('application/json')
  )
    return answer(415, { error: 'invalid_request' });
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(await request.text());
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
      return answer(400, { error: 'invalid_request' });
    body = parsed as Record<string, unknown>;
  } catch {
    return answer(400, { error: 'invalid_request' });
  }
  const session = await server.auth.api.getSession({
    headers: request.headers,
  });
  if (!session) return answer(401, { error: 'unauthorized' });
  if (
    typeof body.expected_person !== 'string' ||
    body.expected_person !== session.user.id
  )
    return answer(409, { error: 'account_changed' });
  if (!isPersonAllowed(config, session.user.id))
    return answer(403, { error: 'forbidden' });
  const appId = body.app;
  if (typeof appId !== 'string' || !appId || appId.length > 128)
    return answer(400, { error: 'invalid_request' });

  if (rel === CONNECTED_APPS_DISCONNECT_PATH) {
    const done = await disconnectConnectedApp(
      server.pool,
      session.user.id,
      appId,
    );
    return done
      ? answer(200, { ok: true })
      : answer(404, { error: 'not_found' });
  }
  try {
    const value = parseGrantInput(body.space_grants);
    // The channel the page showed for the app (optional for a page served before PR 4).
    const shownChannel = body.channel;
    if (
      shownChannel !== undefined &&
      (typeof shownChannel !== 'string' || !UUID.test(shownChannel))
    )
      return answer(400, { error: 'invalid_request' });
    const result = await changeConnectedAppSpaces(
      server.pool,
      session.user.id,
      appId,
      value,
      (channelId, ids) =>
        assertChannelSpacesExist(
          server.pool,
          channelId,
          ids,
          server.spacesExistInChannel,
        ),
      shownChannel,
    );
    if (result === 'not_found') return answer(404, { error: 'not_found' });
    if (result === 'no_read_scope')
      return answer(400, { error: 'invalid_request' });
    // The choice the page showed is gone (see `changeConnectedAppSpaces`): reload the page.
    if (result === 'not_editable') return answer(409, { error: 'app_changed' });
    return answer(200, { ok: true });
  } catch (error) {
    if (error instanceof GrantError)
      return answer(grantErrorStatus(error), { error: error.code });
    throw error;
  }
}

async function handleRegistration(
  server: AuthServer,
  request: Request,
): Promise<Response> {
  const verdict = await guardRegistration(request, server.pool);
  if (!verdict.ok) return verdict.response;
  const res = await server.auth.handler(verdict.request);
  if (res.status !== 201) return res;
  // Narrow what was stored and what is reported to the scopes the profile granted.
  const body = (await res.json()) as Record<string, unknown>;
  if (typeof body.client_id === 'string') {
    await narrowRegisteredClient(server.pool, body.client_id, verdict.scopes);
    body.scope = verdict.scopes.join(' ');
    // Its profile and its grant on the Hypha channel. A failure is logged, not answered: the
    // client exists either way, and one without a profile or grant is reported by reconcile.
    await ensureDefaultClientProfile(server.pool, {
      clientId: body.client_id,
      name: typeof body.client_name === 'string' ? body.client_name : null,
    }).catch(() => redactingLog('error', 'client profile write failed'));
    await ensureOwnChannelGrant(server.pool, body.client_id).catch(() =>
      redactingLog('error', 'client channel grant write failed'),
    );
  }
  const headers = new Headers(res.headers);
  headers.delete('content-length');
  return new Response(JSON.stringify(body), { status: 201, headers });
}

/**
 * An approval grants access to the account that submits it. The page shows one account; a sign-in
 * in another tab can swap the session cookie before the person clicks. The page therefore sends
 * the id of the account it showed, and an approval from any other session is refused before
 * anything is stored. The field is required and never reaches the library.
 */
async function handleConsent(
  server: AuthServer,
  request: Request,
): Promise<Response> {
  const refuse = (status: number, error: string) =>
    new Response(JSON.stringify({ error }), {
      status,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'no-store',
      },
    });
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(await request.text());
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
      return refuse(400, 'invalid_request');
    body = parsed as Record<string, unknown>;
  } catch {
    return refuse(400, 'invalid_request');
  }
  const expected = body.expected_person;
  if (typeof expected !== 'string' || !expected)
    return refuse(400, 'invalid_request');
  const session = await server.auth.api.getSession({
    headers: request.headers,
  });
  if (!session || session.user.id !== expected)
    return refuse(409, 'account_changed');
  delete body.expected_person;
  const spaceGrants = body.space_grants;
  delete body.space_grants;

  // Which spaces the app may read. Only an approval carries one, and the choice is stored for
  // the person of the session and the client of the SIGNED authorization query: the app cannot
  // choose or change it (it is not part of the query) and a body naming another person or
  // client is not read. The choice is checked before the library runs but only written once the
  // library has accepted the consent, and before the response (which carries the code) is
  // returned: a refused approval never touches the stored grant, and the code cannot be
  // exchanged before the browser has received it.
  let pending: {
    personId: string;
    clientId: string;
    channelId: string;
    value: GrantValue;
  } | null = null;
  if (body.accept === true) {
    const oauthQuery =
      typeof body.oauth_query === 'string' ? body.oauth_query : '';
    const clientId = new URLSearchParams(oauthQuery).get('client_id') ?? '';
    if (!clientId) return refuse(400, 'invalid_request');
    // The choice only means something next to the scope that is approved: an approval has to
    // name it (the library would otherwise grant everything the query asked for).
    if (typeof body.scope !== 'string' || !body.scope.trim())
      return refuse(400, 'invalid_request');
    const approved = body.scope.split(/\s+/).filter(Boolean);
    // A write scope that acts in the chosen spaces is approved only together with the read scope
    // the spaces are chosen under: without it there would be no choice to act in.
    if (
      approved.some((scope) =>
        (SCOPES_REQUIRING_SPACES_READ as readonly string[]).includes(scope),
      ) &&
      !approved.includes('spaces:read')
    )
      return refuse(400, 'invalid_request');
    if (!(await verifyOAuthQueryParams(oauthQuery, server.config.secret)))
      return refuse(400, 'invalid_signature');
    // Fail closed: an unknown client is refused.
    const known = await server.pool.query(
      `select 1 from as_oauth_client where "clientId" = $1 limit 1`,
      [clientId],
    );
    if (!known.rows[0]) return refuse(400, 'invalid_request');
    // The channel of the signed request must allow the client, within its ceiling (the page only
    // offers that; this refuses a forged approval before the library stores a consent).
    const grant = await grantForRequest(
      server.pool,
      clientId,
      new URLSearchParams(oauthQuery).getAll('resource'),
      HYPHA_CHANNEL_ID,
    );
    if (!grant || grant.status !== 'active')
      return refuse(403, 'access_denied');
    // Only what the app can finally be granted is approved (the page only offers that; this
    // refuses a forged approval before the library stores a consent): its kind, its registration
    // and the grant's ceiling.
    const grantable = await readGrantableScopes(
      server.pool,
      {
        clientId,
        // Not limited by the resources here: the library drops a scope a resource does not
        // accept from the token (E52), as before; the page never offers it.
        resources: [],
        ceiling: grant.ceiling,
        mcpWritesEnabled: server.config.mcpWritesEnabled,
      },
      classifyClient,
    );
    if (approved.some((scope) => !grantable.includes(scope)))
      return refuse(400, 'invalid_scope');
    try {
      const value = parseGrantInput(spaceGrants);
      // The ids must be Spaces of the request's channel (its own source for another channel).
      if (value !== 'all')
        await assertChannelSpacesExist(
          server.pool,
          grant.channelId,
          value,
          server.spacesExistInChannel,
        );
      // Without the read scope there is nothing to limit, and an existing refresh token may
      // still carry it: leave the stored grant alone rather than replace it.
      const approvesRead = approved.includes('spaces:read');
      if (approvesRead)
        pending = {
          personId: session.user.id,
          clientId,
          channelId: grant.channelId,
          value,
        };
    } catch (error) {
      if (error instanceof GrantError)
        return refuse(grantErrorStatus(error), error.code);
      throw error;
    }
  }

  const headers = new Headers(request.headers);
  headers.delete('content-length');
  const response = await server.auth.handler(
    new Request(request.url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    }),
  );
  if (pending && response.ok) {
    try {
      await writeGrant(
        server.pool,
        pending.personId,
        pending.clientId,
        pending.channelId,
        pending.value,
      );
    } catch {
      // The code in this response is never delivered and the previous grant stays in force. The
      // library has already stored the consent, which would let the next authorization skip the
      // picker and use that previous grant: drop it (best effort) so the person is asked again.
      // Only this channel's consent: the app's other channels keep theirs (#2981).
      await server.pool
        .query(
          'delete from as_oauth_consent where "userId" = $1 and "clientId" = $2 and "referenceId" = $3',
          [pending.personId, pending.clientId, pending.channelId],
        )
        .catch(() => undefined);
      return refuse(500, 'server_error');
    }
  }
  return response;
}
