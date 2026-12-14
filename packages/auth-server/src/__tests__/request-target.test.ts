import { describe, expect, it } from 'vitest';
import { readRequestTarget } from '../auth';

const BASE = 'http://auth.localhost:3000/api/auth';
const MCP = 'https://hypha.example/mcp/hypha';
const API = 'https://hypha.example/api/v2';

describe('readRequestTarget (#2981: the authorization a request works on)', () => {
  it('an authorize GET: client and every resource of the query', async () => {
    const u = new URL(`${BASE}/oauth2/authorize`);
    u.searchParams.set('client_id', 'app-1');
    u.searchParams.append('resource', MCP);
    u.searchParams.append('resource', API);
    expect(await readRequestTarget(new Request(u))).toEqual({
      clientId: 'app-1',
      resources: [MCP, API],
    });
  });

  it('an authorize POST, form or JSON body', async () => {
    const form = new URLSearchParams({ client_id: 'app-1', resource: MCP });
    expect(
      await readRequestTarget(
        new Request(`${BASE}/oauth2/authorize`, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: form.toString(),
        }),
      ),
    ).toEqual({ clientId: 'app-1', resources: [MCP] });
    expect(
      await readRequestTarget(
        new Request(`${BASE}/oauth2/authorize`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ client_id: 'app-1', resource: [MCP] }),
        }),
      ),
    ).toEqual({ clientId: 'app-1', resources: [MCP] });
  });

  it('a consent, continue or sign-in POST: the signed oauth_query it carries', async () => {
    const oauthQuery = new URLSearchParams({
      client_id: 'app-2',
      resource: MCP,
      sig: 'x',
    }).toString();
    for (const path of [
      '/oauth2/consent',
      '/oauth2/continue',
      '/provider/sign-in',
    ])
      expect(
        await readRequestTarget(
          new Request(`${BASE}${path}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ accept: true, oauth_query: oauthQuery }),
          }),
        ),
      ).toEqual({ clientId: 'app-2', resources: [MCP] });
  });

  it('the request itself stays readable by the library', async () => {
    const request = new Request(`${BASE}/oauth2/consent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ oauth_query: 'client_id=a' }),
    });
    await readRequestTarget(request);
    expect(await request.json()).toEqual({ oauth_query: 'client_id=a' });
  });

  it('anything else: none', async () => {
    expect(
      await readRequestTarget(
        new Request(`${BASE}/oauth2/token`, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: 'grant_type=refresh_token&client_id=a',
        }),
      ),
    ).toBeNull();
    expect(await readRequestTarget(new Request(`${BASE}/jwks`))).toBeNull();
    expect(
      await readRequestTarget(
        new Request(`${BASE}/oauth2/consent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: 'not json',
        }),
      ),
    ).toBeNull();
    expect(
      await readRequestTarget(
        new Request(`${BASE}/oauth2/authorize?resource=${MCP}`),
      ),
    ).toBeNull();
  });
});
