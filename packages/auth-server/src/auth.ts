import { AsyncLocalStorage } from 'node:async_hooks';
import { betterAuth } from 'better-auth';
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
} from 'better-auth/api';
import { jwt } from 'better-auth/plugins';
import {
  oauthProvider,
  verifyOAuthQueryParams,
} from '@better-auth/oauth-provider';
import { cimd } from '@better-auth/cimd';
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import type { ClientMetadataResourceFetch } from '@better-auth/oauth-provider';
import {
  allowedScopesForResource,
  ACCESS_TOKEN_TTL_SECONDS,
  AUTH_CODE_TTL_SECONDS,
  AUTH_QUERY_TTL_SECONDS,
  AUTH_SERVER_API_BASE_PATH,
  AUTH_SERVER_CONSENT_PATH,
  AUTH_SERVER_JWKS_PATH,
  AUTH_SERVER_LOGIN_PATH,
  AUTH_SERVER_SCOPES,
  CLIENT_REGISTRATION_CEILING_SCOPES,
  channelSlugOfResource,
  declaredResources,
  defaultClientResources,
  kindOfResource,
  mcpOrigin,
  REFRESH_TOKEN_TTL_SECONDS,
  RETIRED_SCOPES,
  REFRESH_TOKEN_REUSE_INTERVAL_SECONDS,
  SCOPES_REQUIRING_SPACES_READ,
  type AuthServerConfig,
} from './config';
import {
  createAuthDbPool,
  resolvePersonForIdentity,
  type AuthDbPool,
} from './db';
import { isPersonAllowed } from './gate';
import { SPACE_GRANTS_CLAIM, grantClaimFor } from './grants';
import { CLIENT_NAME_CLAIM, clientNameClaim } from './client-name';
import { CALLER_CLAIM, type CallerKind } from './caller';
import { ensureDefaultClientProfile } from './client-profiles';
import {
  channelOfResources,
  checkTokenGrant,
  ensureOwnChannelGrant,
  healOwnChannelGrant,
  linkClientFromGrants,
  syncChannelResourceScopes,
} from './channel-grants';
import { redactingLog } from './redact';
import { createIdentityBridge } from './identity-bridge';
import { createPrivyProvider, type ProviderRegistry } from './providers';

export type AuthServerDeps = {
  pool?: AuthDbPool;
  /** Login providers by name; production registers Privy. */
  providers?: ProviderRegistry;
  /** Replaced in tests; production uses the pinned, redirect-refusing Node transport. */
  fetchClientMetadataResource?: ClientMetadataResourceFetch;
  /** Access token lifetime override (tests). */
  accessTokenExpiresIn?: number;
  /**
   * Resources new clients are linked to (tests). Production links the configured MCP resource
   * only (`defaultClientResources`).
   */
  clientDefaultResources?: readonly string[];
  /**
   * Whether every Space id exists in a channel's own data (#2781 PR 4): a channel's Spaces may
   * live in another database than this one, so the grant table has no foreign key to them. The
   * app wires the check against the channel's source. Not wired: only the Hypha channel's Spaces
   * (this database) can be named one by one; another channel's list is refused.
   */
  spacesExistInChannel?: (
    channelId: string,
    ids: readonly number[],
  ) => Promise<boolean>;
};

const FORBIDDEN = {
  error: 'access_denied',
  error_description: 'This account is not enabled for this service.',
} as const;

/**
 * True only for the app's own first request to the authorize endpoint: the incoming HTTP request
 * is for that path and carries no library signature. Anything else is a resume (after sign-in
 * the query is signed; after consent the library dispatches the endpoint from the consent request).
 */
export function isInitialAuthorizeRequest(
  request: Request | undefined,
  params: unknown,
): boolean {
  if (!request) return false;
  let path: string;
  try {
    path = new URL(request.url).pathname;
  } catch {
    return false;
  }
  if (!path.endsWith('/oauth2/authorize')) return false;
  const sig = (params as Record<string, unknown> | undefined)?.sig;
  return sig === undefined || sig === null || sig === '';
}

/** The client and resources of the authorization a request works on (see `readRequestTarget`). */
export type RequestTarget = { clientId: string; resources: string[] };

/**
 * The authorization a request to the library works on, read from the request itself: the query of
 * an authorize request (its body for a POST), or the signed `oauth_query` a consent, continue or
 * sign-in request carries (the library reads the authorization from the same field and refuses
 * one whose signature fails). Null for any other request. Never throws.
 */
export async function readRequestTarget(
  request: Request,
): Promise<RequestTarget | null> {
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return null;
  }
  const fromQuery = (query: URLSearchParams): RequestTarget | null => {
    const clientId = query.get('client_id');
    return clientId
      ? { clientId, resources: resourceParams(query.getAll('resource')) }
      : null;
  };
  const authorize = url.pathname.endsWith('/oauth2/authorize');
  if (request.method === 'GET')
    return authorize ? fromQuery(url.searchParams) : null;
  if (request.method !== 'POST') return null;
  let text: string;
  try {
    text = await request.clone().text();
  } catch {
    return null;
  }
  const type = request.headers.get('content-type') ?? '';
  if (type.includes('application/x-www-form-urlencoded'))
    return authorize ? fromQuery(new URLSearchParams(text)) : null;
  try {
    const body: unknown = JSON.parse(text);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    const record = body as Record<string, unknown>;
    if (typeof record.oauth_query === 'string')
      return fromQuery(new URLSearchParams(record.oauth_query));
    if (!authorize) return null;
    const clientId = record.client_id;
    return typeof clientId === 'string' && clientId
      ? { clientId, resources: resourceParams(record.resource) }
      : null;
  } catch {
    return null;
  }
}

/**
 * True for the app's own authorize request: no signature (see `isInitialAuthorizeRequest`), or a
 * `sig` that does not verify. The library drops an incoming `sig` and signs the query itself when
 * it sends the person to sign in, so a made-up `sig` would otherwise pass for a resume and get its
 * missing `resource` signed in. Only a signature made with this server's secret is a resume.
 */
export async function isUnverifiedAuthorizeRequest(
  request: Request | undefined,
  params: Record<string, unknown> | undefined,
  secret: string,
): Promise<boolean> {
  if (isInitialAuthorizeRequest(request, params)) return true;
  if (!request) return false;
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return false;
  }
  if (!url.pathname.endsWith('/oauth2/authorize')) return false;
  const query =
    request.method === 'POST'
      ? new URLSearchParams(
          Object.entries(params ?? {}).flatMap(([key, value]) =>
            (Array.isArray(value) ? value : [value])
              .filter((v): v is string => typeof v === 'string')
              .map((v): [string, string] => [key, v]),
          ),
        ).toString()
      : url.search.slice(1);
  return !(await verifyOAuthQueryParams(query, secret));
}

/** True when the authorize request names at least one non-empty `resource`. */
export function hasResourceParam(value: unknown): boolean {
  if (typeof value === 'string') return value.trim().length > 0;
  return (
    Array.isArray(value) &&
    value.some((v) => typeof v === 'string' && v.trim().length > 0)
  );
}

/**
 * Not a resource this server knows, on purpose: it stands in for a missing `resource` so the
 * library refuses the request with `invalid_target` (see `hypha-require-resource`).
 */
export const RESOURCE_REQUIRED_PLACEHOLDER = 'urn:hypha:resource-required';
/**
 * Stands in, the same way, for a request naming more than one MCP resource: a token is for one
 * channel only (K148 D7), never an audience list valid on two (see `hypha-one-mcp-resource`).
 */
export const ONE_MCP_RESOURCE_PLACEHOLDER = 'urn:hypha:one-mcp-resource-only';

/** The `resource` values of an authorize request (one or several). */
export function resourceParams(value: unknown): string[] {
  const values = Array.isArray(value) ? value : [value];
  return values.filter(
    (v): v is string => typeof v === 'string' && v.trim().length > 0,
  );
}

/**
 * True when an authorize request names MCP resources of more than one channel (the legacy `/mcp`
 * and `/mcp/hypha` are both Hypha's, so asking for both is one channel).
 */
export function namesSeveralMcpResources(value: unknown): boolean {
  return (
    new Set(
      resourceParams(value)
        .filter((r) => kindOfResource(r) === 'mcp')
        .map((r) => channelSlugOfResource(r)),
    ).size > 1
  );
}

/** Refusal of an authorization whose channel cannot be told (#2981): no consent can be kept for it. */
const NO_CHANNEL = {
  error: 'invalid_target',
  error_description:
    'The requested resources do not name one channel this app can use.',
} as const;

/** Refusal of a token by the channel grant check: the app reconnects, or is not allowed there. */
const NOT_GRANTED = {
  error: 'invalid_grant',
  error_description:
    'This app is not allowed on this channel, or not with these permissions.',
} as const;

/**
 * The parameters of an authorize request, from where the library reads them: the body of a
 * POST, the query of a GET (better-call sets `query` to `{}` for a POST, so it never falls
 * back to the body).
 */
function authorizeParams(ctx: {
  method?: string;
  body?: unknown;
  query?: unknown;
}): Record<string, unknown> | undefined {
  const source = ctx.method === 'POST' ? ctx.body : ctx.query;
  return source && typeof source === 'object'
    ? (source as Record<string, unknown>)
    : undefined;
}

/**
 * The scopes of the app's first authorize request with the implied ones added: `offline_access`
 * always (see `hypha-offline-access`), and `spaces:read` next to a scope that acts in the spaces
 * chosen under it (`signals:write`, `quests:write`), so the page can show the space picker for it. The person can
 * still untick them; an approval with the write scope but without `spaces:read` is refused.
 */
export function withImpliedScopes(scopes: readonly string[]): string[] {
  const out = [...scopes];
  const needsRead = scopes.some((scope) =>
    (SCOPES_REQUIRING_SPACES_READ as readonly string[]).includes(scope),
  );
  if (needsRead && !out.includes('spaces:read')) out.push('spaces:read');
  if (!out.includes('offline_access')) out.push('offline_access');
  return out;
}

/**
 * Runs `attempt` once now; `ensure()` returns its result, or after a failure (-1, `onFailure`
 * called) starts a new attempt, so a transient error heals at the next caller. Concurrent callers
 * share one attempt. Never rejects.
 */
export function retryUntilSuccess(
  attempt: () => Promise<number>,
  onFailure: () => void,
): { first: Promise<number>; ensure: () => Promise<number> } {
  let current: Promise<number>;
  let failed = false;
  const run = () => {
    failed = false;
    current = attempt().catch(() => {
      failed = true;
      onFailure();
      return -1;
    });
    return current;
  };
  const first = run();
  return { first, ensure: () => (failed ? run() : current) };
}

export function createAuthServer(
  config: AuthServerConfig,
  deps: AuthServerDeps = {},
) {
  const pool = deps.pool ?? createAuthDbPool(config.databaseUrl);
  const providers: ProviderRegistry = deps.providers ?? {
    privy: createPrivyProvider(config.privyAppId, config.privyJwksUrlOverride),
  };

  const gate = (personId: string | null | undefined) =>
    isPersonAllowed(config, personId);

  // #2981: the authorization each request to the library works on, so the consent reference (the
  // channel) can be resolved where the library asks for it without being handed the request.
  const requestTarget = new AsyncLocalStorage<RequestTarget | null>();

  const origin = mcpOrigin(config.resources);
  // A metadata-document client gets its default profile and the grant on its own channel when the
  // library creates its row, and again whenever the document is re-fetched (the library swallows
  // hook errors, so a failed first write heals on the next refresh), then a link to the MCP
  // resource of every channel that already granted it (a channel may approve a client before its
  // first connection, K147). Never fails the registration itself; a failure is logged loudly.
  const writeDefaultRecords = async (client: {
    clientId: string;
    name?: string | null;
  }) => {
    try {
      await ensureDefaultClientProfile(pool, client);
    } catch {
      redactingLog('error', 'client profile write failed');
    }
    try {
      await ensureOwnChannelGrant(pool, client.clientId);
    } catch {
      redactingLog('error', 'client channel grant write failed');
    }
    if (!origin) return;
    try {
      await linkClientFromGrants(pool, client.clientId, origin);
    } catch {
      redactingLog(
        'error',
        'client resource link from channel grants failed: its first connection to a granted channel is refused until the next metadata refresh',
      );
    }
  };

  // Channel resource rows live only in the database (the ops script writes them), so the seed
  // below never updates them: bring their allowed scopes in line with the MCP write switch once per
  // server start. The request handler waits for it before serving (`ensureChannelResourceSync`):
  // after a failure each request tries again, and while it keeps failing with writes off the
  // handler refuses to serve (a row could still offer a write scope). With writes on a stale row
  // can only lack write scopes, so requests are served.
  const channelResourceSync = retryUntilSuccess(
    () => syncChannelResourceScopes(pool, config),
    () =>
      redactingLog(
        'error',
        'channel resource scope sync failed: retried at the next request',
      ),
  );

  const auth = betterAuth({
    baseURL: config.issuer,
    basePath: AUTH_SERVER_API_BASE_PATH,
    secret: config.secret,
    database: pool,
    // Tables are prefixed so they cannot collide with the app's own tables.
    user: { modelName: 'as_user' },
    session: { modelName: 'as_session', expiresIn: 60 * 60 * 24 },
    account: { modelName: 'as_account' },
    verification: { modelName: 'as_verification' },
    emailAndPassword: { enabled: false },
    // Second layer behind the HTTP allowlist in handler.ts: library endpoints this server must
    // never serve (client management, userinfo/introspection, sessions listing). Registration is
    // open only when AUTH_SERVER_DCR_ENABLED is "true" (restricted, see registration.ts).
    disabledPaths: [
      ...(config.dcrEnabled ? [] : ['/oauth2/register']),
      '/oauth2/create-client',
      '/oauth2/get-clients',
      '/oauth2/get-client',
      '/oauth2/update-client',
      '/oauth2/delete-client',
      '/oauth2/introspect',
      '/oauth2/userinfo',
      '/sign-up/email',
      '/sign-in/email',
      '/get-session',
      '/list-sessions',
      '/token',
    ],
    logger: { log: redactingLog },
    advanced: {
      useSecureCookies: config.issuer.startsWith('https://'),
      cookiePrefix: 'hypha_as',
      // Address tracking stays on (the library's own rate limits use it), but the client address is
      // read only from the platform header on Vercel, which the caller cannot set. Everywhere else
      // no header is trusted (the library falls back to localhost in development only).
      ipAddress: {
        disableIpTracking: false,
        ipAddressHeaders: process.env.VERCEL ? ['x-vercel-forwarded-for'] : [],
      },
    },
    trustedOrigins: [config.issuer],
    plugins: [
      jwt({
        jwks: {
          // Own key set, published under the issuer, separate from the main host's Neon aggregator.
          jwksPath: AUTH_SERVER_JWKS_PATH,
          keyPairConfig: { alg: 'ES256' },
          rotationInterval: 60 * 60 * 24 * 90,
          gracePeriod: 60 * 60 * 24 * 30,
        },
        schema: { jwks: { modelName: 'as_jwks' } },
        jwt: {
          issuer: config.issuer,
          expirationTime: ACCESS_TOKEN_TTL_SECONDS,
          // sub is the Privy user id (= people.sub), never a separate id.
          getSubject: ({ user }) => user.id,
        },
      }),
      oauthProvider({
        loginPage: AUTH_SERVER_LOGIN_PATH,
        consentPage: AUTH_SERVER_CONSENT_PATH,
        // #2981: consent is kept per channel. The library stores one consent row per reference and
        // copies the reference to the code and to every token issued under it; the reference is the
        // channel id of the request's resources (`channelOfResources`, the token check's rule), for
        // every channel alike. The connected-apps page shows one entry per row, and a disconnect in
        // one channel deletes that row and its tokens only. No page is added after sign-in: the
        // library requires `page` and `shouldRedirect` with this option, and `shouldRedirect` is
        // always false. Fails closed: a request whose channel cannot be told gets no consent.
        postLogin: {
          page: AUTH_SERVER_CONSENT_PATH,
          shouldRedirect: () => false,
          consentReferenceId: async () => {
            const target = requestTarget.getStore();
            if (!target) throw new APIError('BAD_REQUEST', NO_CHANNEL);
            const channel = await channelOfResources(
              pool,
              target.clientId,
              target.resources,
            );
            if (!channel.ok) {
              redactingLog('warn', `consent refused: ${channel.reason}`);
              throw new APIError('BAD_REQUEST', NO_CHANNEL);
            }
            return channel.channelId;
          },
        },
        scopes: [...AUTH_SERVER_SCOPES],
        advertisedMetadata: {
          scopes_supported: AUTH_SERVER_SCOPES.filter(
            (scope) => !RETIRED_SCOPES.includes(scope),
          ),
        },
        clientRegistrationDefaultScopes: ['spaces:read'],
        // The ceiling for clients the library registers itself; each kind is narrowed to its own
        // list (DCR at registration, every kind at consent). See `CLIENT_REGISTRATION_CEILING_SCOPES`.
        clientRegistrationAllowedScopes: [
          ...CLIENT_REGISTRATION_CEILING_SCOPES,
        ],
        grantTypes: ['authorization_code', 'refresh_token'],
        // No client management over HTTP for anyone. Anonymous registration (below) never reaches
        // this hook: the handler strips cookies from register requests, so it only ever sees
        // management calls, which stay denied.
        clientPrivileges: () => false,
        resourcePrivileges: () => false,
        // Restricted dynamic registration, behind AUTH_SERVER_DCR_ENABLED: anonymous, public
        // clients only; body rules in registration.ts. Off means the library does not advertise it.
        allowDynamicClientRegistration: config.dcrEnabled,
        allowUnauthenticatedClientRegistration: config.dcrEnabled,
        // loopback http redirects make a client native, https ones web; registration.ts bounds both.
        clientRegistrationDefaultApplicationType: 'infer',
        accessTokenExpiresIn:
          deps.accessTokenExpiresIn ?? ACCESS_TOKEN_TTL_SECONDS,
        refreshTokenExpiresIn: REFRESH_TOKEN_TTL_SECONDS,
        refreshTokenReuseInterval: REFRESH_TOKEN_REUSE_INTERVAL_SECONDS,
        // The library uses this one option for the signed login/consent query AND the code row's
        // expiry. It carries the (longer) query lifetime; the code is cut back to
        // AUTH_CODE_TTL_SECONDS at the token endpoint by the `hypha-code-ttl` hook below.
        codeExpiresIn: AUTH_QUERY_TTL_SECONDS,
        // Declared with the allowed scopes of their kind (E52: MCP or API). `merge` so a
        // resource row that already exists picks the declaration up (the default only inserts
        // missing rows), which is also how a change of the MCP write switch reaches the row.
        // Includes the Hypha channel's `/mcp/hypha` next to a configured legacy `/mcp`.
        resources: declaredResources(config.resources).map((identifier) => ({
          identifier,
          allowedScopes: allowedScopesForResource(identifier, config),
        })),
        resourceSeedMode: 'merge',
        extensions: [
          {
            // The per-space grant the person gave this client, minted at the code exchange and
            // on every refresh (read live, so an edit applies at the next refresh). Fail
            // closed: no row means an empty list, never "all"; a person outside the allowlist
            // gets no token. The library hands this hook the client; the plugin hook below does not.
            claims: {
              accessToken: async ({ user, client, scopes, resources }) => {
                if (!user || !gate(user.id)) {
                  throw new APIError('FORBIDDEN', FORBIDDEN);
                }
                // The channel grant (K145): the channel of the token's resource must allow the
                // client, with every scope within its ceiling. Read live at the code exchange and
                // at every refresh, so a suspended or revoked grant stops the next refresh. It
                // can only refuse (the issued scopes are the library's).
                // A client registered by the previous version (between migration 0115 and the
                // deploy) has no grant row yet: it gets its default own-channel grant here.
                const verdict = await healOwnChannelGrant(
                  pool,
                  client.clientId,
                  () =>
                    checkTokenGrant(pool, {
                      clientId: client.clientId,
                      resources: resources ?? [],
                      scopes: scopes ?? [],
                    }),
                  (v) =>
                    !v.ok &&
                    (v.reason === 'no_channel' ||
                      v.reason === 'no_active_grant'),
                );
                if (!verdict.ok) {
                  redactingLog('warn', `token refused: ${verdict.reason}`);
                  throw new APIError('BAD_REQUEST', NOT_GRANTED);
                }
                const clientName = clientNameClaim(client.name);
                const caller: CallerKind = 'person';
                return {
                  // A person's token (code exchange and refresh): who the token acts for.
                  [CALLER_CLAIM]: caller,
                  // The spaces the person chose for this app on the token's channel only.
                  [SPACE_GRANTS_CLAIM]: await grantClaimFor(
                    pool,
                    user.id,
                    client.clientId,
                    verdict.channelId,
                  ),
                  // The app learns the client's name from the token, never from this server's tables.
                  ...(clientName ? { [CLIENT_NAME_CLAIM]: clientName } : {}),
                };
              },
            },
          },
        ],
        // A client gets a token only for a resource it is linked to (at authorize, code exchange
        // and every refresh). Clients the library registers itself are linked to the defaults;
        // existing clients were linked by migration 0112.
        enforcePerClientResources: true,
        clientRegistrationDefaultResources: [
          ...(deps.clientDefaultResources ??
            defaultClientResources(config.resources)),
        ],
        // Consent is shown by our page and remembered per client and scope (the library's standard
        // behaviour): it is asked again only when a request needs a scope that was not approved yet,
        // or after the person disconnects the app. `skip_consent` cannot be set: registration drops
        // it and stored rows are written with skipConsent = false.
        customAccessTokenClaims: async ({ user }) => {
          // Runs for the code exchange and for every refresh: the whitelist re-check at refresh.
          if (!user || !gate(user.id)) {
            throw new APIError('FORBIDDEN', FORBIDDEN);
          }
          return {};
        },
        schema: {
          oauthClient: { modelName: 'as_oauth_client' },
          oauthAccessToken: { modelName: 'as_oauth_access_token' },
          oauthRefreshToken: { modelName: 'as_oauth_refresh_token' },
          oauthConsent: { modelName: 'as_oauth_consent' },
          oauthResource: { modelName: 'as_oauth_resource' },
          oauthClientResource: { modelName: 'as_oauth_client_resource' },
          oauthClientAssertion: { modelName: 'as_oauth_client_assertion' },
        },
      }),
      cimd({
        fetchClientMetadataResource:
          deps.fetchClientMetadataResource ?? fetchClientMetadataResource,
        metadataProfile: 'mcp-2026-07-28',
        onClientCreated: ({ client }) => writeDefaultRecords(client),
        onClientRefreshed: ({ client }) => writeDefaultRecords(client),
      }),
      createIdentityBridge({
        providers,
        gate,
        resolvePerson: (provider, id) =>
          resolvePersonForIdentity(pool, provider, id),
      }),
      {
        // The app's first authorize request must name its resource (RFC 8707). Without one the
        // library applies no per-resource scope list and issues an opaque token with no audience,
        // which neither /mcp nor the v2 API accepts; worse, the consent page then offered write
        // scopes while MCP writes were off (#2610). Rejected here because no supported client
        // needs an audience-less token; re-open if a real host appears (kit decision K140).
        // Fallback if one does: default to the MCP resource only for clients with exactly one
        // resource. Only the first request is checked: a resume after sign-in or consent carries
        // the signed query, which already holds the resource.
        id: 'hypha-require-resource',
        hooks: {
          before: [
            {
              matcher: (ctx) => ctx.path === '/oauth2/authorize',
              handler: createAuthMiddleware(async (ctx) => {
                const params = authorizeParams(ctx);
                if (
                  !(await isUnverifiedAuthorizeRequest(
                    ctx.request,
                    params,
                    config.secret,
                  ))
                )
                  return;
                if (hasResourceParam(params?.resource)) return;
                // Name a resource that is never configured: the library then runs its own
                // checks (client, grant type, redirect address, metadata document) and answers
                // `invalid_target` the way it does for any unknown resource: a redirect to the
                // app where it would redirect, a plain error where it would not.
                if (params) params.resource = RESOURCE_REQUIRED_PLACEHOLDER;
              }),
            },
          ],
        },
      },
      {
        // One MCP resource per authorization (K148 D7): two would give an audience list that each
        // MCP channel accepts, so one token would work on two channels. Refused the same way as a
        // missing resource (`invalid_target`). The claims hook refuses such a token too.
        id: 'hypha-one-mcp-resource',
        hooks: {
          before: [
            {
              matcher: (ctx) => ctx.path === '/oauth2/authorize',
              handler: createAuthMiddleware(async (ctx) => {
                const params = authorizeParams(ctx);
                if (
                  !(await isUnverifiedAuthorizeRequest(
                    ctx.request,
                    params,
                    config.secret,
                  ))
                )
                  return;
                if (params && namesSeveralMcpResources(params.resource))
                  params.resource = ONE_MCP_RESOURCE_PLACEHOLDER;
              }),
            },
          ],
        },
      },
      {
        // Every client is an AI host that should stay connected, so a refresh token is always
        // offered: `offline_access` is added to the scopes of the app's first, unsigned authorize
        // request (the person can still untick it on the consent page). The library re-dispatches
        // the authorize endpoint after consent with the scope the person ticked, and resumes with
        // a signed query; neither may get the default back, or a declined `offline_access` would
        // reappear. The library only issues a refresh token when it is part of the granted scope.
        id: 'hypha-offline-access',
        hooks: {
          before: [
            {
              matcher: (ctx) => ctx.path === '/oauth2/authorize',
              handler: createAuthMiddleware(async (ctx) => {
                const target = authorizeParams(ctx);
                if (
                  !(await isUnverifiedAuthorizeRequest(
                    ctx.request,
                    target,
                    config.secret,
                  ))
                )
                  return;
                const requested = target?.scope;
                if (
                  !target ||
                  typeof requested !== 'string' ||
                  !requested.trim()
                )
                  return;
                target.scope = withImpliedScopes(
                  requested.split(/\s+/).filter(Boolean),
                ).join(' ');
              }),
            },
          ],
        },
      },
      {
        // Authorization codes live AUTH_CODE_TTL_SECONDS, not the query lifetime the library gave the
        // row. Before every token request, cap each code row's expiry at issue time + 60 s (the
        // row's updatedAt is its issue time). Idempotent; only ever shortens.
        id: 'hypha-code-ttl',
        hooks: {
          before: [
            {
              matcher: (ctx) => ctx.path === '/oauth2/token',
              handler: createAuthMiddleware(async () => {
                await pool.query(
                  `update as_verification
                      set "expiresAt" = "updatedAt" + ($1::int * interval '1 second')
                    where value like '{"type":"authorization_code"%'
                      and "expiresAt" > "updatedAt" + ($1::int * interval '1 second')`,
                  [AUTH_CODE_TTL_SECONDS],
                );
              }),
            },
          ],
        },
      },
      {
        // The library treats an omitted `scope` on consent as "grant everything requested". The
        // granted scope must be exactly what the person ticked, so an accept without one is refused.
        id: 'hypha-explicit-consent',
        hooks: {
          before: [
            {
              matcher: (ctx) => ctx.path === '/oauth2/consent',
              handler: createAuthMiddleware(async (ctx) => {
                const body = ctx.body as
                  | { accept?: unknown; scope?: unknown }
                  | undefined;
                if (body?.accept === true && typeof body.scope !== 'string') {
                  throw new APIError('BAD_REQUEST', {
                    error: 'invalid_request',
                    error_description: 'scope is required when approving',
                  });
                }
              }),
            },
          ],
        },
      },
      {
        id: 'hypha-gate',
        hooks: {
          before: [
            {
              matcher: (ctx) =>
                ctx.path === '/oauth2/authorize' ||
                ctx.path === '/oauth2/consent' ||
                ctx.path === '/oauth2/continue',
              handler: createAuthMiddleware(async (ctx) => {
                const session = await getSessionFromCtx(ctx);
                // No session yet: the library sends the person to the login page first.
                if (session && !gate(session.user.id)) {
                  throw new APIError('FORBIDDEN', FORBIDDEN);
                }
              }),
            },
          ],
        },
      },
    ],
  });

  // Every request reaches the library with the authorization it works on (`readRequestTarget`),
  // for the consent reference above. Requests that name none run with none.
  const libraryHandler = auth.handler;
  auth.handler = async (request: Request) =>
    requestTarget.run(await readRequestTarget(request), () =>
      libraryHandler(request),
    );

  return {
    auth,
    pool,
    config,
    spacesExistInChannel: deps.spacesExistInChannel,
    /** The start-up sync of channel resource rows (tests await it); never rejects, -1 on failure. */
    channelResourceSync: channelResourceSync.first,
    /** The sync's result, trying again when the last attempt failed; never rejects. */
    ensureChannelResourceSync: channelResourceSync.ensure,
  };
}

export type AuthServer = ReturnType<typeof createAuthServer>;
