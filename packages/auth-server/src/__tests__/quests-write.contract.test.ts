import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { decodeJwt } from 'jose';
import * as h from '../testing/harness';
import { loadConsentRequest } from '../consent';
import { SPACE_GRANTS_CLAIM } from '../grants';

/**
 * `quests:write` (#2610 batch 4b) through the whole flow: offered unticked, needs `spaces:read`,
 * issued only on the MCP channel while MCP writes are on, held to each client kind's list. Also the
 * two ways existing clients get it: a registered client only once its row lists it (a manual step),
 * a metadata-document client when the library next fetches its document.
 */
const run = h.TEST_DB_URL ? describe : describe.skip;
const SECRET = 'quests-write-contract-secret-'.padEnd(48, 'x');
const MCP = 'http://localhost:4000/mcp';
const RESOURCES = `${h.RESOURCE},${MCP}`;
const APP = 'quests-writer-app';
const APP_CB = 'https://quests.example.com/callback';
const OLD_APP = 'quests-old-row-app';
const OLD_CB = 'https://old.example.com/callback';
const DCR_APP = 'quests-dcr-app';
const DCR_CB = 'https://dcr-quests.example.com/callback';
/** A scope list as stored before `quests:write` existed. */
const BEFORE = [
  'spaces:read',
  'agreements:vote',
  'signals:write',
  'offline_access',
];

run('quests:write: offered, issued and held to each client kind', () => {
  let s: h.Harness;
  let space: number;

  const insertClient = async (
    id: string,
    clientId: string,
    redirect: string,
    scopes: string[],
    registration: 'registered' | 'dcr',
  ) => {
    await s.pool.query(
      `insert into as_oauth_client (id, "clientId", name, "redirectUris", scopes, "tokenEndpointAuthMethod",
       "grantTypes", "responseTypes", "requirePKCE", "skipConsent", "createdAt", "updatedAt", metadata)
       values ($1, $2, $2, $3::jsonb, $4::jsonb, 'none',
       '["authorization_code","refresh_token"]', '["code"]', true, false, now(), now(), $5::jsonb)`,
      [
        id,
        clientId,
        JSON.stringify([redirect]),
        JSON.stringify(scopes),
        JSON.stringify({ registration }),
      ],
    );
    await h.linkClientResources(s.pool, clientId, s.config.resources);
  };

  beforeAll(async () => {
    s = await h.makeServer({
      AUTH_SERVER_SECRET: SECRET,
      AUTH_SERVER_RESOURCES: RESOURCES,
      MCP_WRITES_ENABLED: 'true',
    });
    await h.resetAsTables(s.pool);
    await h.seedPeople(s.pool, [h.PERSON]);
    await insertClient(
      'qw1',
      APP,
      APP_CB,
      [...BEFORE, 'quests:write'],
      'registered',
    );
    await insertClient('qw2', OLD_APP, OLD_CB, BEFORE, 'registered');
    await insertClient(
      'qw3',
      DCR_APP,
      DCR_CB,
      [...BEFORE, 'quests:write'],
      'dcr',
    );
    const { rows } = await s.pool.query(
      `insert into spaces (title, slug) values ('quests-write-space', 'quests-write-space')
       on conflict (slug) do update set title = excluded.title returning id`,
    );
    space = rows[0].id;
  });
  afterAll(async () => {
    await s.pool.end();
  });
  beforeEach(async () => {
    await s.pool.query('delete from as_oauth_consent');
    await s.pool.query('delete from as_client_grant');
  });

  const toConsent = async (
    server: h.Harness,
    scope: string,
    client: { client_id: string; redirect_uri: string },
    resource = MCP,
  ) => {
    const pkce = h.makePkce();
    const jar = new h.CookieJar();
    const u = h.authorizeUrl(pkce, { ...client, scope, resource });
    const a = await server.handler(h.req(u.pathname + u.search, { jar }));
    const loc = new URL(a.headers.get('location')!, h.ISSUER);
    if (loc.searchParams.get('error')) return { pkce, jar, error: loc };
    const login = await h.signIn(server, jar, loc.search.slice(1));
    return { pkce, jar, next: new URL(login.body.url, h.ISSUER) };
  };
  const view = async (
    server: h.Harness,
    f: Awaited<ReturnType<typeof toConsent>>,
  ) =>
    (await loadConsentRequest(
      server,
      new Headers({ cookie: f.jar.header() }),
      f.next!.search,
    ))!;
  const app = { client_id: APP, redirect_uri: APP_CB };

  const connect = async (ask: string, approve: string, resource = MCP) => {
    const f = await toConsent(s, ask, app, resource);
    const c = await h.consent(
      s,
      f.jar,
      f.next!.search.slice(1),
      approve,
      h.PERSON,
      [space],
    );
    if (!c.body?.url) return { consent: c, token: undefined };
    const token = await h.tokenRequest(s, {
      grant_type: 'authorization_code',
      code: new URL(c.body.url).searchParams.get('code')!,
      code_verifier: f.pkce.verifier,
      client_id: APP,
      redirect_uri: APP_CB,
      resource,
    });
    return { consent: c, token };
  };

  it('the consent page offers quests:write unticked even for a pre-approved client', async () => {
    const v = await view(
      s,
      await toConsent(s, 'spaces:read quests:write', app),
    );
    expect(v.client.kind).toBe('registered');
    const by = Object.fromEntries(v.scopes.map((x) => [x.scope, x]));
    expect(by['quests:write']).toMatchObject({
      copyKey: 'questsWrite',
      defaultGranted: false,
      warn: false,
    });
  });

  it('asking for quests:write alone also asks for spaces:read', async () => {
    const v = await view(s, await toConsent(s, 'quests:write', app));
    expect(v.scopes.map((x) => x.scope).sort()).toEqual([
      'offline_access',
      'quests:write',
      'spaces:read',
    ]);
  });

  it('an approval of quests:write without spaces:read is refused', async () => {
    const r = await connect('spaces:read quests:write', 'quests:write');
    expect(r.consent.res.status).toBe(400);
    expect(r.consent.body.error).toBe('invalid_request');
  });

  it('approved: the token carries both write scopes and the chosen spaces', async () => {
    const r = await connect(
      'spaces:read signals:write quests:write',
      'spaces:read signals:write quests:write offline_access',
    );
    expect(r.token!.res.status).toBe(200);
    const claims = decodeJwt(r.token!.body.access_token);
    expect(String(claims.scope).split(' ').sort()).toEqual([
      'offline_access',
      'quests:write',
      'signals:write',
      'spaces:read',
    ]);
    expect(claims[SPACE_GRANTS_CLAIM]).toEqual([space]);
  });

  it('the API channel never issues quests:write', async () => {
    const r = await connect(
      'spaces:read quests:write',
      'spaces:read quests:write offline_access',
      h.RESOURCE,
    );
    expect(r.token!.res.status).toBe(200);
    expect(String(decodeJwt(r.token!.body.access_token).scope)).not.toContain(
      'quests:write',
    );
  });

  it('a registered client whose row does not list it cannot ask for it (the manual step)', async () => {
    const f = await toConsent(s, 'spaces:read quests:write', {
      client_id: OLD_APP,
      redirect_uri: OLD_CB,
    });
    expect(f.error?.searchParams.get('error')).toBe('invalid_scope');
  });

  it('a DCR client is never offered quests:write, even when its row lists it', async () => {
    const f = await toConsent(s, 'spaces:read quests:write', {
      client_id: DCR_APP,
      redirect_uri: DCR_CB,
    });
    expect(f.error).toBeUndefined();
    const v = await view(s, f);
    expect(v.client.kind).toBe('dcr');
    expect(v.scopes.map((x) => x.scope)).not.toContain('quests:write');
  });

  it('an existing metadata-document client gets it when its document is fetched again', async () => {
    const cimd = { client_id: h.CLIENT_ID, redirect_uri: h.REDIRECT_URI };
    // The row exists (first authorize), then is set back to the list stored before the scope.
    await toConsent(s, 'spaces:read', cimd);
    await s.pool.query(
      'update as_oauth_client set scopes = $2::jsonb where "clientId" = $1',
      [h.CLIENT_ID, JSON.stringify(BEFORE)],
    );
    // A new instance has no cached document, so the next authorize fetches and stores it again.
    const fresh = await h.makeServer({
      AUTH_SERVER_SECRET: SECRET,
      AUTH_SERVER_RESOURCES: RESOURCES,
      MCP_WRITES_ENABLED: 'true',
    });
    try {
      const f = await toConsent(fresh, 'spaces:read quests:write', cimd);
      expect(f.error).toBeUndefined();
      const { rows } = await fresh.pool.query(
        'select scopes from as_oauth_client where "clientId" = $1',
        [h.CLIENT_ID],
      );
      expect(rows[0].scopes).toContain('quests:write');
      const v = await view(fresh, f);
      expect(v.client.kind).toBe('cimd');
      expect(v.scopes.map((x) => x.scope)).toContain('quests:write');
    } finally {
      await fresh.pool.end();
    }
  });
});
