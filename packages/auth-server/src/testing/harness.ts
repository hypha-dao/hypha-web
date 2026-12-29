import { createHash, randomBytes } from 'node:crypto';
import type { ClientMetadataResourceFetch } from '@better-auth/oauth-provider';
import { createAuthServer } from '../auth';
import {
  API_RESOURCE_SCOPES,
  loadAuthServerConfig,
  type AuthServerConfig,
  type AuthServerScope,
} from '../config';
import { createAuthDbPool } from '../db';
import { createAuthServerHandler } from '../handler';
import { ensureDefaultClientProfile } from '../client-profiles';
import { ensureOwnChannelGrant } from '../channel-grants';

export const TEST_DB_URL = process.env.AUTH_SERVER_TEST_DATABASE_URL;
export const ISSUER = 'http://auth.localhost:3000';
export const RESOURCE = 'https://resource.example.com/api';
export const CLIENT_ID = 'https://client.example.com/cimd.json';
export const REDIRECT_URI = 'https://client.example.com/callback';
export const PERSON = 'did:privy:allowed1';
export const OTHER_PERSON = 'did:privy:denied2';

export function b64url(buf: Buffer) {
  return buf.toString('base64url');
}
export function makePkce() {
  const verifier = b64url(randomBytes(32));
  const challenge = b64url(createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

export const cimdDocument = {
  client_id: CLIENT_ID,
  client_name: 'Test AI App',
  client_uri: 'https://client.example.com',
  redirect_uris: [REDIRECT_URI],
  grant_types: ['authorization_code', 'refresh_token'],
  response_types: ['code'],
  token_endpoint_auth_method: 'none',
  scope: 'spaces:read offline_access',
};

export const fakeMetadataFetch: ClientMetadataResourceFetch = async (url) => {
  if (String(url) === CLIENT_ID) {
    return new Response(JSON.stringify(cimdDocument), {
      status: 200,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'max-age=60',
      },
    });
  }
  return new Response('not found', { status: 404 });
};

export function testConfig(
  over: Record<string, string | undefined> = {},
): AuthServerConfig {
  const config = loadAuthServerConfig({
    AUTH_SERVER_ENABLED: 'true',
    AUTH_SERVER_ISSUER: ISSUER,
    AUTH_SERVER_SECRET: randomBytes(32).toString('hex'),
    DEFAULT_DB_URL: TEST_DB_URL,
    NEXT_PUBLIC_PRIVY_APP_ID: 'test-app',
    AUTH_SERVER_ALLOWED_PERSON_IDS: PERSON,
    AUTH_SERVER_RESOURCES: RESOURCE,
    ...over,
  });
  if (!config.enabled) throw new Error(config.reason);
  return config;
}

/** Fake login provider: tokens look like `ok:<provider user id>`. */
export const fakeProvider = (_name: string) => async (t: string) =>
  t.startsWith('ok:')
    ? ({ ok: true, providerUserId: t.slice(3) } as const)
    : ({ ok: false, reason: 'invalid token' } as const);

export async function makeServer(
  over: Record<string, string | undefined> = {},
  deps: Parameters<typeof createAuthServer>[1] = {},
) {
  const config = testConfig(over);
  // One pool for the server and the test: an injected one is also the one the test closes.
  const pool = deps.pool ?? createAuthDbPool(config.databaseUrl);
  const server = createAuthServer(config, {
    providers: { privy: fakeProvider('privy'), other: fakeProvider('other') },
    fetchClientMetadataResource: fakeMetadataFetch,
    // Per-client resources are enforced: clients the library registers in a test are linked to
    // every resource that test configures. Tests of the production default (MCP only) pass
    // their own list.
    clientDefaultResources: config.resources,
    ...deps,
    pool,
  });
  return {
    ...server,
    pool,
    handler: (req: Request) => server.auth.handler(req),
    /** The app's own request handler (consent and registration wrappers included). */
    appHandler: createAuthServerHandler(
      () => config,
      () => server,
    ),
  };
}
export type Harness = Awaited<ReturnType<typeof makeServer>>;

export async function seedPeople(pool: Harness['pool'], subs: string[]) {
  for (const sub of subs) {
    await pool.query(
      // Distinct names: on a database with the app's full schema a trigger derives the unique
      // people.slug from the name.
      `insert into people (sub, name, surname, email) values ($1,$2,'User',$3) on conflict (sub) do nothing`,
      [
        sub,
        `Test${sub.replace(/\W/g, '')}`,
        `${sub.replace(/\W/g, '')}@example.org`,
      ],
    );
  }
}

export class CookieJar {
  private cookies = new Map<string, string>();
  absorb(res: Response) {
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair!.indexOf('=');
      this.cookies.set(pair!.slice(0, i), pair!.slice(i + 1));
    }
  }
  header() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }
}

export function authorizeUrl(
  pkce: { challenge: string },
  over: Record<string, string> = {},
) {
  const u = new URL(`${ISSUER}/api/auth/oauth2/authorize`);
  const q: Record<string, string> = {
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    scope: 'spaces:read offline_access',
    state: 'st123',
    code_challenge: pkce.challenge,
    code_challenge_method: 'S256',
    resource: RESOURCE,
    ...over,
  };
  for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v);
  return u;
}

export function req(
  path: string,
  init: RequestInit & { jar?: CookieJar } = {},
) {
  const headers = new Headers(init.headers);
  headers.set('host', new URL(ISSUER).host);
  if (init.jar) {
    const c = init.jar.header();
    if (c) headers.set('cookie', c);
  }
  return new Request(`${ISSUER}${path}`, {
    ...init,
    headers,
    redirect: 'manual',
  } as RequestInit);
}

export async function json(res: Response) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export async function signIn(
  s: Harness,
  jar: CookieJar,
  oauthQuery: string,
  person = PERSON,
) {
  const res = await s.handler(
    req('/api/auth/provider/sign-in', {
      method: 'POST',
      jar,
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        origin: ISSUER,
      },
      body: JSON.stringify({
        provider: 'privy',
        token: `ok:${person}`,
        oauth_query: oauthQuery,
      }),
    }),
  );
  jar.absorb(res);
  return { res, body: await json(res) };
}

export async function consent(
  s: Harness,
  jar: CookieJar,
  oauthQuery: string,
  scope: string,
  expectedPerson: string = PERSON,
  /** The space choice of the page: 'all' or space ids. */
  spaceGrants: unknown = 'all',
) {
  const res = await s.appHandler(
    req('/api/auth/oauth2/consent', {
      method: 'POST',
      jar,
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        origin: ISSUER,
      },
      body: JSON.stringify({
        accept: true,
        scope,
        space_grants: spaceGrants,
        oauth_query: oauthQuery,
        expected_person: expectedPerson,
      }),
    }),
  );
  return { res, body: await json(res) };
}

export async function tokenRequest(s: Harness, params: Record<string, string>) {
  const res = await s.handler(
    req('/api/auth/oauth2/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params).toString(),
    }),
  );
  return { res, body: await json(res) };
}

/** A token request through the app's handler, as production serves it (checks after issuance). */
export async function appTokenRequest(
  s: Harness,
  params: Record<string, string>,
) {
  const res = await s.appHandler(
    req('/api/auth/oauth2/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params).toString(),
    }),
  );
  return { res, body: await json(res) };
}

/** Full happy path: authorize -> login -> consent -> code exchange. Returns tokens and the jar. */
export async function fullFlow(
  s: Harness,
  opts: {
    person?: string;
    scope?: string;
    resource?: string;
    spaceGrants?: unknown;
    /** Exchange the code through the app's handler instead of the library directly. */
    tokenViaApp?: boolean;
  } = {},
) {
  const scope = opts.scope ?? 'spaces:read offline_access';
  const resource = opts.resource ?? RESOURCE;
  const pkce = makePkce();
  const jar = new CookieJar();
  const u = authorizeUrl(pkce, { scope, resource });
  const a = await s.handler(req(u.pathname + u.search));
  const loginLoc = new URL(a.headers.get('location')!, ISSUER);
  const login = await signIn(s, jar, loginLoc.search.slice(1), opts.person);
  if (login.res.status !== 200)
    return { pkce, jar, login, stage: 'login' as const };
  let c: Awaited<ReturnType<typeof consent>> | undefined;
  let cbUrl: URL;
  const next = new URL(login.body.url, ISSUER);
  if (next.origin === new URL(REDIRECT_URI).origin) {
    cbUrl = next; // consent already given earlier: straight to the callback
  } else {
    c = await consent(
      s,
      jar,
      next.search.slice(1),
      scope,
      opts.person ?? PERSON,
      opts.spaceGrants === undefined ? 'all' : opts.spaceGrants,
    );
    if (!c.body?.url)
      return { pkce, jar, login, consent: c, stage: 'consent' as const };
    cbUrl = new URL(c.body.url);
  }
  const code = cbUrl.searchParams.get('code')!;
  const t = await (opts.tokenViaApp ? appTokenRequest : tokenRequest)(s, {
    grant_type: 'authorization_code',
    code,
    code_verifier: pkce.verifier,
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    resource,
  });
  return {
    pkce,
    jar,
    login,
    consent: c,
    cbUrl,
    token: t,
    stage: 'done' as const,
  };
}

/**
 * Links a hand-inserted client to resources, as an operator does for a registered client
 * (per-client resources are enforced), and gives it what the operator's `client create` gives it:
 * a profile and the grant on its own channel (Hypha), its ceiling being the client's scopes
 * (unless it has them already). Creates a resource row the server has not seeded yet; the server's
 * seed then merges its declaration into it.
 */
export async function linkClientResources(
  pool: Harness['pool'],
  clientId: string,
  identifiers: readonly string[],
) {
  await ensureDefaultClientProfile(pool, { clientId });
  await ensureOwnChannelGrant(pool, clientId);
  for (const identifier of identifiers) {
    await pool.query(
      `insert into as_oauth_resource (id, identifier, name) values ($1, $1, $1)
       on conflict (identifier) do nothing`,
      [identifier],
    );
    await pool.query(
      `insert into as_oauth_client_resource (id, "clientId", "resourceId", "createdAt")
       values (gen_random_uuid()::text, $1, $2, now())
       on conflict ("clientId", "resourceId") do nothing`,
      [clientId, identifier],
    );
  }
}

export async function resetAsTables(pool: Harness['pool']) {
  // Grants have no foreign key to the client rows (on purpose), so the truncate does not reach them.
  await pool.query('delete from channel_client_grants');
  await pool.query(
    'truncate as_registration_slot, as_client_grant_space, as_client_grant, as_identity, as_jwks, as_oauth_consent, as_oauth_access_token, as_oauth_refresh_token, as_oauth_client, as_session, as_account, as_user, as_verification restart identity cascade',
  );
}

/**
 * No resource accepts `agreements:vote` (`RETIRED_SCOPES`), and it is the only write scope that
 * does not always start unticked. The consent tests put it back into the API's list, as bringing
 * it back would, to keep covering that rule. Each test file loads its own copy of the list.
 */
export function acceptRetiredScope() {
  (API_RESOURCE_SCOPES as AuthServerScope[]).push('agreements:vote');
}
