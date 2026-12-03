import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { decodeJwt } from 'jose';
import * as h from '../testing/harness';
import { hasResourceParam } from '../auth';

const run = h.TEST_DB_URL ? describe : describe.skip;
const SECRET = 'require-resource-secret-'.padEnd(48, 'x');
const MCP = 'http://localhost:4000/mcp';
const APP = 'require-resource-app';
const CB = 'https://rr.example.com/callback';

describe('hasResourceParam', () => {
  it('is true only for a non-empty resource, as a string or in a list', () => {
    expect(hasResourceParam(MCP)).toBe(true);
    expect(hasResourceParam([MCP])).toBe(true);
    expect(hasResourceParam(['', MCP])).toBe(true);
    for (const empty of [undefined, null, '', '  ', [], [''], 5, {}])
      expect(hasResourceParam(empty)).toBe(false);
  });
});

run('authorize without resource is rejected (invalid_target)', () => {
  let s: h.Harness;

  beforeAll(async () => {
    s = await h.makeServer({
      AUTH_SERVER_SECRET: SECRET,
      AUTH_SERVER_RESOURCES: `${h.RESOURCE},${MCP}`,
    });
    await h.resetAsTables(s.pool);
    await h.seedPeople(s.pool, [h.PERSON]);
    await s.pool.query(
      `insert into as_oauth_client (id, "clientId", name, "redirectUris", scopes, "tokenEndpointAuthMethod",
       "grantTypes", "responseTypes", "requirePKCE", "skipConsent", "createdAt", "updatedAt", metadata)
     values ('rr1', $1, 'RR', $2::jsonb, $3::jsonb, 'none',
       '["authorization_code","refresh_token"]', '["code"]', true, false, now(), now(),
       '{"registration":"registered"}'::jsonb)`,
      [
        APP,
        JSON.stringify([CB]),
        JSON.stringify(['spaces:read', 'offline_access']),
      ],
    );
    await h.linkClientResources(s.pool, APP, s.config.resources);
  });
  afterAll(async () => {
    await s.pool.end();
  });

  const authorize = (
    over: Record<string, string>,
    drop: string[] = ['resource'],
  ) => {
    const u = h.authorizeUrl(h.makePkce(), {
      client_id: APP,
      redirect_uri: CB,
      ...over,
    });
    for (const k of drop) u.searchParams.delete(k);
    return s.handler(h.req(u.pathname + u.search));
  };

  it('a known app and registered redirect address: sent back with error=invalid_target and its state', async () => {
    const res = await authorize({});
    expect(res.status).toBe(302);
    const loc = new URL(res.headers.get('location')!);
    expect(`${loc.origin}${loc.pathname}`).toBe(CB);
    expect(loc.searchParams.get('error')).toBe('invalid_target');
    expect(loc.searchParams.get('state')).toBe('st123');
    expect(loc.searchParams.get('iss')).toBe(h.ISSUER);
  });

  it('an empty resource counts as missing', async () => {
    const res = await authorize({ resource: '' }, []);
    expect(
      new URL(res.headers.get('location')!).searchParams.get('error'),
    ).toBe('invalid_target');
  });

  it('an unknown app or an unregistered redirect address is never redirected to', async () => {
    const cases: Record<string, string>[] = [
      { client_id: 'nobody' },
      { redirect_uri: 'https://evil.example.com/cb' },
    ];
    for (const over of cases) {
      const res = await authorize(over);
      const location = res.headers.get('location') ?? '';
      expect(location).not.toContain('evil.example.com');
      expect(location).not.toContain(CB);
      expect(res.status).not.toBe(200);
    }
  });

  it('a disabled app is not redirected to either', async () => {
    await s.pool.query(
      'update as_oauth_client set disabled = true where "clientId" = $1',
      [APP],
    );
    try {
      const res = await authorize({});
      expect(res.headers.get('location') ?? '').not.toContain(CB);
    } finally {
      await s.pool.query(
        'update as_oauth_client set disabled = false where "clientId" = $1',
        [APP],
      );
    }
  });

  it('a POST authorize (form body) is checked the same way: refused without a resource, accepted with one', async () => {
    const post = (withResource: boolean) => {
      const u = h.authorizeUrl(h.makePkce(), {
        client_id: APP,
        redirect_uri: CB,
        resource: MCP,
      });
      if (!withResource) u.searchParams.delete('resource');
      return s.handler(
        h.req(u.pathname, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: u.searchParams.toString(),
        }),
      );
    };
    const refused = await post(false);
    expect(
      new URL(refused.headers.get('location')!).searchParams.get('error'),
    ).toBe('invalid_target');
    const ok = await post(true);
    const loc = new URL(ok.headers.get('location')!, h.ISSUER);
    expect(loc.searchParams.get('error')).toBeNull();
    expect(`${loc.origin}${loc.pathname}`).not.toBe(CB);
  });

  it('a made-up sig does not pass for a signed resume: GET and POST without a resource are still refused', async () => {
    for (const method of ['GET', 'POST']) {
      const u = h.authorizeUrl(h.makePkce(), {
        client_id: APP,
        redirect_uri: CB,
        sig: 'forged',
        exp: String(Math.floor(Date.now() / 1000) + 600),
      });
      u.searchParams.delete('resource');
      const res =
        method === 'GET'
          ? await s.handler(h.req(u.pathname + u.search))
          : await s.handler(
              h.req(u.pathname, {
                method: 'POST',
                headers: {
                  'content-type': 'application/x-www-form-urlencoded',
                },
                body: u.searchParams.toString(),
              }),
            );
      expect(
        new URL(res.headers.get('location')!).searchParams.get('error'),
      ).toBe('invalid_target');
    }
  });

  it('the MCP resource and the API resource are unchanged: the request goes on to sign-in', async () => {
    for (const resource of [MCP, h.RESOURCE]) {
      const res = await authorize({ resource }, []);
      const loc = new URL(res.headers.get('location')!, h.ISSUER);
      expect(loc.searchParams.get('error')).toBeNull();
      expect(loc.pathname).not.toBe('/callback');
    }
  });

  it('token and refresh requests without resource still work for a request that named it', async () => {
    const pkce = h.makePkce();
    const jar = new h.CookieJar();
    const u = h.authorizeUrl(pkce, {
      client_id: APP,
      redirect_uri: CB,
      resource: MCP,
    });
    const a = await s.handler(h.req(u.pathname + u.search, { jar }));
    const loc = new URL(a.headers.get('location')!, h.ISSUER);
    const login = await h.signIn(s, jar, loc.search.slice(1));
    const next = new URL(login.body.url, h.ISSUER);
    const c = await h.consent(
      s,
      jar,
      next.search.slice(1),
      'spaces:read offline_access',
      h.PERSON,
      'all',
    );
    const token = await h.tokenRequest(s, {
      grant_type: 'authorization_code',
      code: new URL(c.body.url).searchParams.get('code')!,
      code_verifier: pkce.verifier,
      client_id: APP,
      redirect_uri: CB,
    });
    expect(token.res.status).toBe(200);
    expect(decodeJwt(token.body.access_token).aud).toContain(MCP);
    const refreshed = await h.tokenRequest(s, {
      grant_type: 'refresh_token',
      refresh_token: token.body.refresh_token,
      client_id: APP,
    });
    expect(refreshed.res.status).toBe(200);
    expect(decodeJwt(refreshed.body.access_token).aud).toContain(MCP);
  });
});
