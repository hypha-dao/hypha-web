import { randomBytes } from 'node:crypto';
import { parseKeyring } from '@hypha-platform/core/secrets/server';
import { HYPHA_CHANNEL_ID } from '../client-profiles';
import type { OpsContext } from '../ops/context';
import * as h from './harness';

/** Test fixtures for the ops commands (#2781 PR 3). Only for tests: nothing here is production code. */
export const MCP = 'https://resource.example.com/mcp';
/** The Hypha channel's MCP resource next to the legacy `/mcp` (the server declares it; 0115 creates it). */
export const MCP_HYPHA = `${MCP}/hypha`;
export const API = h.RESOURCE;
export const REDIRECT = 'https://ops-test.example.com/callback';
export const SCOPE = 'spaces:read offline_access';

const key = () => randomBytes(32).toString('base64');
export const testKeyrings = () => ({
  app: parseKeyring(`app1:${key()}`),
  ops: parseKeyring(`ops1:${key()}`),
});

export function opsContext(
  s: h.Harness,
  over: Partial<OpsContext> = {},
): OpsContext {
  return {
    pool: s.pool,
    actor: 'test-ops',
    keyrings: testKeyrings(),
    env: {},
    mcpResources: [MCP, MCP_HYPHA],
    ...over,
  };
}

/** Everything the ops commands may touch, as one comparable string (ordered, no timestamps). */
export async function snapshot(pool: h.Harness['pool']): Promise<string> {
  const tables: [string, string][] = [
    [
      'channels',
      'select id, slug, display_name, owner_person_id, status, revoked_at is null as live, publish_votes_onchain from channels order by id',
    ],
    [
      'client_profiles',
      'select client_id, channel_id, kind, display_name, owner_person_id, status, revoked_at is null as live from client_profiles order by client_id',
    ],
    [
      'channel_sources',
      'select id, channel_id, environment, level, status, secret_ref from channel_sources order by id',
    ],
    [
      'control_plane_secrets',
      'select id, tier, key_id, payload from control_plane_secrets order by id',
    ],
    [
      'control_plane_audit',
      'select id, actor, action, channel_id, client_id, source_id, detail from control_plane_audit order by id',
    ],
    [
      'as_oauth_client',
      `select "clientId", name, disabled, "clientSecret", jwks, scopes, "tokenEndpointAuthMethod" from as_oauth_client order by "clientId"`,
    ],
    [
      'channel_client_grants',
      'select id, channel_id, client_id, scope_ceiling, status, note, revoked_at is null as live from channel_client_grants order by id',
    ],
    [
      'channel_shares',
      'select id, channel_id, shared_with_channel_id, scope_ceiling, status, created_at, updated_at, ended_at from channel_shares order by id',
    ],
    [
      'channel_inclusions',
      'select id, channel_id, included_channel_id, status, created_at, updated_at, ended_at from channel_inclusions order by id',
    ],
    [
      'as_oauth_resource',
      'select identifier, disabled, "allowedScopes" from as_oauth_resource order by identifier',
    ],
    [
      'as_oauth_consent',
      'select id, "clientId", resources, scopes from as_oauth_consent order by id',
    ],
    [
      'as_client_grant',
      'select "userId", "clientId", channel_id, mode from as_client_grant order by 1, 2, 3',
    ],
    [
      'as_oauth_client_resource',
      'select "clientId", "resourceId" from as_oauth_client_resource order by 1, 2',
    ],
    [
      'as_oauth_refresh_token',
      'select id, "clientId" from as_oauth_refresh_token order by id',
    ],
    [
      'as_oauth_access_token',
      'select id, "clientId" from as_oauth_access_token order by id',
    ],
  ];
  const out: Record<string, unknown[]> = {};
  for (const [name, sql] of tables) out[name] = (await pool.query(sql)).rows;
  return JSON.stringify(out);
}

/** Back to the state the migrations leave: the Hypha channel and its source, nothing else. */
export async function resetOps(s: h.Harness) {
  await h.resetAsTables(s.pool);
  await s.pool.query('delete from client_profiles');
  await s.pool.query('delete from control_plane_secrets');
  await s.pool.query('delete from channel_sources where channel_id <> $1', [
    HYPHA_CHANNEL_ID,
  ]);
  await s.pool.query('delete from channel_shares');
  await s.pool.query('delete from channel_inclusions');
  await s.pool.query('delete from channels where id <> $1', [HYPHA_CHANNEL_ID]);
  await s.pool.query(
    `update channels set status = 'active', revoked_at = null where id = $1`,
    [HYPHA_CHANNEL_ID],
  );
  await s.pool.query(
    `update channel_sources set status = 'active' where channel_id = $1`,
    [HYPHA_CHANNEL_ID],
  );
  await s.pool.query(
    'delete from as_oauth_resource where identifier <> all($1::text[])',
    [[API, MCP, MCP_HYPHA]],
  );
  await s.pool.query(
    'update as_oauth_resource set disabled = false where identifier = any($1::text[])',
    [[API, MCP, MCP_HYPHA]],
  );
  for (const identifier of [API, MCP, MCP_HYPHA])
    await s.pool.query(
      `insert into as_oauth_resource (id, identifier, name) values ($1, $1, $1) on conflict (identifier) do nothing`,
      [identifier],
    );
}

/** The audit rows written since `mark` (the highest id before the command). */
export async function auditSince(pool: h.Harness['pool'], mark: number) {
  const { rows } = await pool.query(
    `select action, actor, channel_id, client_id, source_id, detail from control_plane_audit where id > $1 order by id`,
    [mark],
  );
  return rows as {
    action: string;
    actor: string;
    channel_id: string | null;
    client_id: string | null;
    source_id: string | null;
    detail: Record<string, unknown>;
  }[];
}
export async function auditMark(pool: h.Harness['pool']): Promise<number> {
  const { rows } = await pool.query(
    'select coalesce(max(id), 0)::int as mark from control_plane_audit',
  );
  return rows[0].mark;
}

/** An authorize + sign-in + consent walk for any client; returns the code or why not. */
export async function codeFor(
  s: h.Harness,
  c: {
    clientId: string;
    redirectUri?: string;
    scope?: string;
    resource?: string;
  },
) {
  const redirectUri = c.redirectUri ?? REDIRECT;
  const scope = c.scope ?? SCOPE;
  const resource = c.resource ?? MCP;
  const pkce = h.makePkce();
  const jar = new h.CookieJar();
  const u = h.authorizeUrl(pkce, {
    client_id: c.clientId,
    redirect_uri: redirectUri,
    scope,
    resource,
  });
  const a = await s.handler(h.req(u.pathname + u.search));
  const location = a.headers.get('location');
  if (!location || !new URL(location, h.ISSUER).search.includes('sig='))
    return { stage: 'authorize' as const, status: a.status, location };
  const login = await h.signIn(
    s,
    jar,
    new URL(location, h.ISSUER).search.slice(1),
  );
  const next = new URL(login.body.url, h.ISSUER);
  let callback: URL;
  if (next.origin === new URL(redirectUri).origin) callback = next;
  else {
    const consent = await h.consent(
      s,
      jar,
      next.search.slice(1),
      scope,
      h.PERSON,
      'all',
    );
    if (!consent.body?.url)
      return { stage: 'consent' as const, body: consent.body };
    callback = new URL(consent.body.url);
  }
  return {
    stage: 'code' as const,
    code: callback.searchParams.get('code')!,
    pkce,
    redirectUri,
    resource,
  };
}

export type ClientAuth =
  | { kind: 'basic'; secret: string }
  | { kind: 'post'; secret: string }
  | { kind: 'none' }
  | { kind: 'assertion'; assertion: string };

async function tokenCall(
  s: h.Harness,
  clientId: string,
  auth: ClientAuth,
  params: Record<string, string>,
) {
  const body = new URLSearchParams(params);
  const headers: Record<string, string> = {
    'content-type': 'application/x-www-form-urlencoded',
  };
  if (auth.kind === 'basic')
    headers.authorization = `Basic ${Buffer.from(
      `${encodeURIComponent(clientId)}:${encodeURIComponent(auth.secret)}`,
    ).toString('base64')}`;
  else body.set('client_id', clientId);
  if (auth.kind === 'post') body.set('client_secret', auth.secret);
  if (auth.kind === 'assertion') {
    body.set('client_assertion', auth.assertion);
    body.set(
      'client_assertion_type',
      'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
    );
  }
  const res = await s.handler(
    h.req('/api/auth/oauth2/token', {
      method: 'POST',
      headers,
      body: body.toString(),
    }),
  );
  return { status: res.status, body: await h.json(res) };
}

export const exchangeCode = (
  s: h.Harness,
  clientId: string,
  auth: ClientAuth,
  walk: Extract<Awaited<ReturnType<typeof codeFor>>, { stage: 'code' }>,
) =>
  tokenCall(s, clientId, auth, {
    grant_type: 'authorization_code',
    code: walk.code,
    code_verifier: walk.pkce.verifier,
    redirect_uri: walk.redirectUri,
    resource: walk.resource,
  });

export const refreshWith = (
  s: h.Harness,
  clientId: string,
  auth: ClientAuth,
  refreshToken: string,
  resource = MCP,
) =>
  tokenCall(s, clientId, auth, {
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    resource,
  });
