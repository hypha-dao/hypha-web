import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { decodeJwt } from 'jose';
import * as h from '../testing/harness';
import { CALLER_CLAIM } from '../caller';
import { HYPHA_CHANNEL_ID } from '../client-profiles';
import { purgeUnusedRegisteredClients } from '../registration';

/**
 * #2781 PR 2 on a real database: per-client resource enforcement with the production default
 * (new clients linked to the MCP resource only), default client profiles written by the AS,
 * the backfill migration, and the `caller` claim.
 */
const run = h.TEST_DB_URL ? describe : describe.skip;
const SECRET = 'client-resources-test-secret-'.padEnd(48, 'x');
const MCP = 'https://resource.example.com/mcp';
/** The Hypha channel's MCP resource the server declares next to the legacy `/mcp` (PR 3b). */
const MCP_HYPHA = `${MCP}/hypha`;
const API = h.RESOURCE;
/** A new client's default links: the Hypha channel's MCP resources (sorted as `links` returns them). */
const DEFAULT_LINKS = [MCP, MCP_HYPHA].sort();

const BACKFILL = readFileSync(
  path.resolve(
    __dirname,
    '../../../storage-postgres/migrations/0112_backfill_client_links_profiles.sql',
  ),
  'utf8',
)
  .split('--> statement-breakpoint')
  .map((statement) => statement.trim())
  .filter(Boolean);

run('per-client resources, default profiles and the caller claim', () => {
  let s: h.Harness;
  const backfill = async () => {
    for (const statement of BACKFILL) await s.pool.query(statement);
  };
  const links = async (clientId: string) =>
    (
      await s.pool.query(
        `select "resourceId" from as_oauth_client_resource where "clientId" = $1 order by 1`,
        [clientId],
      )
    ).rows.map((r) => r.resourceId as string);
  const profile = async (clientId: string) =>
    (
      await s.pool.query(
        `select channel_id, kind, display_name, status from client_profiles where client_id = $1`,
        [clientId],
      )
    ).rows[0] ?? null;

  beforeAll(async () => {
    // The production default: no `clientDefaultResources` override.
    s = await h.makeServer(
      {
        AUTH_SERVER_SECRET: SECRET,
        AUTH_SERVER_RESOURCES: `${API},${MCP}`,
        AUTH_SERVER_DCR_ENABLED: 'true',
      },
      { clientDefaultResources: undefined },
    );
    await h.seedPeople(s.pool, [h.PERSON]);
  });
  beforeEach(async () => {
    await h.resetAsTables(s.pool);
    await s.pool.query('delete from client_profiles');
    // Resource rows other suites seeded: production has the Hypha channel's MCP resources only
    // (the legacy /mcp and /mcp/hypha, which the server declares and migration 0115 creates).
    await s.pool.query(
      'delete from as_oauth_resource where identifier <> all($1::text[])',
      [[API, MCP, MCP_HYPHA]],
    );
    await s.pool.query(
      `insert into as_oauth_resource (id, identifier, name) values ($1, $1, $1) on conflict do nothing`,
      [MCP_HYPHA],
    );
  });
  afterAll(async () => {
    await s.pool.query('delete from client_profiles').catch(() => undefined);
    await s.pool.end();
  });

  it('a metadata-document client is linked to the Hypha MCP resources only and gets its default profile', async () => {
    const f = await h.fullFlow(s, { resource: MCP });
    expect(f.stage).toBe('done');
    expect((await links(h.CLIENT_ID)).sort()).toEqual(DEFAULT_LINKS);
    expect(await profile(h.CLIENT_ID)).toEqual({
      channel_id: HYPHA_CHANNEL_ID,
      kind: 'mcp_host',
      display_name: 'Test AI App',
      status: 'active',
    });
  });

  it('refuses a resource the client is not linked to, at authorize and at the code exchange', async () => {
    await h.fullFlow(s, { resource: MCP });
    const pkce = h.makePkce();
    const u = h.authorizeUrl(pkce, { resource: API });
    const res = await s.handler(h.req(u.pathname + u.search));
    expect(res.headers.get('location')).toContain('error=invalid_target');
  });

  it('person tokens carry caller=person; space_grants and client_name are unchanged', async () => {
    const f = await h.fullFlow(s, { resource: MCP });
    const claims = decodeJwt(f.token!.body.access_token);
    expect(claims[CALLER_CLAIM]).toBe('person');
    // The caller claim never changes the subject: the MCP looks the person up by the Privy id.
    expect(claims.sub).toBe(h.PERSON);
    expect(claims.space_grants).toBe('all');
    expect(claims.client_name).toBe('Test AI App');
    const r = await h.tokenRequest(s, {
      grant_type: 'refresh_token',
      refresh_token: f.token!.body.refresh_token,
      client_id: h.CLIENT_ID,
      resource: MCP,
    });
    expect(r.res.status).toBe(200);
    const refreshed = decodeJwt(r.body.access_token);
    expect(refreshed[CALLER_CLAIM]).toBe('person');
    expect(refreshed.sub).toBe(h.PERSON);
    expect(refreshed.space_grants).toBe('all');
    expect(refreshed.client_name).toBe('Test AI App');
  });

  it('refresh is checked against the links: an unlinked client is refused, the backfill restores it', async () => {
    const f = await h.fullFlow(s, { resource: MCP, tokenViaApp: true });
    // A client from before enforcement: no links and no profile.
    await s.pool.query(
      'delete from as_oauth_client_resource where "clientId" = $1',
      [h.CLIENT_ID],
    );
    await s.pool.query('delete from client_profiles where client_id = $1', [
      h.CLIENT_ID,
    ]);
    const refresh = () =>
      h.appTokenRequest(s, {
        grant_type: 'refresh_token',
        refresh_token: f.token!.body.refresh_token,
        client_id: h.CLIENT_ID,
      });
    const refused = await refresh();
    expect(refused.res.status).toBe(400);
    expect(refused.body.error).toBe('invalid_target');

    await backfill();
    expect(await links(h.CLIENT_ID)).toEqual([MCP]);
    expect((await profile(h.CLIENT_ID))?.kind).toBe('mcp_host');
    // The refused request did not spend the token: the backfilled client refreshes with it
    // (through the app's handler, so the connected-apps check runs after issuance too).
    const ok = await refresh();
    expect(ok.res.status).toBe(200);
    expect(decodeJwt(ok.body.access_token).aud).toBe(MCP);
  });

  it('the backfill is idempotent and names a client without a name by its client id', async () => {
    await s.pool.query(
      `insert into as_oauth_client (id, "clientId", "redirectUris", metadata, "createdAt", "updatedAt")
       values ('legacy1', 'legacy-client', '[]', '{"registration":"registered"}', now(), now()),
              ('legacy2', 'named-client', '[]', null, now(), now())`,
    );
    await s.pool.query(
      `update as_oauth_client set name = E'  Old\\nApp  ' where "clientId" = 'named-client'`,
    );
    // An existing profile is never replaced (an operator may have classified the client).
    await s.pool.query(
      `insert into client_profiles (client_id, channel_id, kind, display_name, status)
       values ('named-client', $1, 'integrator', 'Classified', 'active')`,
      [HYPHA_CHANNEL_ID],
    );
    await backfill();
    await backfill();
    const counts = (
      await s.pool.query(
        `select (select count(*)::int from as_oauth_client_resource) as links,
                (select count(*)::int from client_profiles) as profiles`,
      )
    ).rows[0];
    expect(counts).toEqual({ links: 2, profiles: 2 });
    expect(await links('legacy-client')).toEqual([MCP]);
    expect((await profile('legacy-client'))?.display_name).toBe(
      'legacy-client',
    );
    expect(await profile('named-client')).toMatchObject({
      kind: 'integrator',
      display_name: 'Classified',
    });
    await s.pool.query(`delete from client_profiles`);
    await backfill();
    expect((await profile('named-client'))?.display_name).toBe('Old App');
  });

  it('the backfill links an MCP resource whose identifier has a query, as the AS classifies it', async () => {
    const withQuery = `${MCP}?tenant=hypha`;
    await s.pool.query(
      `insert into as_oauth_resource (id, identifier, name) values ($1, $1, $1)`,
      [withQuery],
    );
    const upperScheme = 'HTTPS://upper.example.com/mcp';
    await s.pool.query(
      `insert into as_oauth_resource (id, identifier, name) values ($1, $1, $1)`,
      [upperScheme],
    );
    await s.pool.query(
      `insert into as_oauth_resource (id, identifier, name) values ($1, $1, $1), ($2, $2, $2)`,
      [
        'https://resource.example.com/mcp/other',
        'https://upper.example.com/MCP',
      ],
    );
    await s.pool.query(
      `insert into as_oauth_client (id, "clientId", "redirectUris", "createdAt", "updatedAt")
       values ('q1', 'query-client', '[]', now(), now())`,
    );
    await backfill();
    // Sorted on both sides: the database's collation may order them differently.
    expect((await links('query-client')).sort()).toEqual(
      [MCP, withQuery, upperScheme].sort(),
    );
    // #2781 PR 3b: 0112's exact-/mcp pattern never matches a channel resource (/mcp/hypha, which
    // exists here, or /mcp/other): channel links come from grants only.
    expect(await links('query-client')).not.toContain(MCP_HYPHA);
  });

  it('the backfill links every kind of client: a hand-registered one (like Cursor) and metadata-document ones (like ChatGPT, Claude Code)', async () => {
    await s.pool.query(
      `insert into as_oauth_client (id, "clientId", name, "redirectUris", metadata, "clientDiscoveryId", "createdAt", "updatedAt")
       values ('k1', 'hypha-cursor', 'Cursor', '[]', '{"registration":"registered"}', null, now(), now()),
              ('k2', 'https://chatgpt.example/client.json', 'ChatGPT', '[]', null, 'cimd', now(), now()),
              ('k3', 'https://claude.example/client.json', null, '[]', null, 'cimd', now(), now())`,
    );
    await backfill();
    for (const clientId of [
      'hypha-cursor',
      'https://chatgpt.example/client.json',
      'https://claude.example/client.json',
    ]) {
      expect(await links(clientId)).toEqual([MCP]);
      expect(await profile(clientId)).toMatchObject({
        channel_id: HYPHA_CHANNEL_ID,
        kind: 'mcp_host',
        status: 'active',
      });
    }
    expect((await profile('hypha-cursor'))?.display_name).toBe('Cursor');
  });

  it('the backfill never fails on a blank client id: it gets no profile, the rest do', async () => {
    await s.pool.query(
      `insert into as_oauth_client (id, "clientId", name, "redirectUris", "createdAt", "updatedAt")
       values ('b1', '   ', null, '[]', now(), now()),
              ('b2', '  padded-id  ', ' ', '[]', now(), now())`,
    );
    await backfill();
    expect(await profile('   ')).toBeNull();
    expect((await profile('  padded-id  '))?.display_name).toBe('padded-id');
  });

  it('a metadata-document client whose profile is missing gets it back when its document is fetched again', async () => {
    await h.fullFlow(s, { resource: MCP });
    await s.pool.query('delete from client_profiles where client_id = $1', [
      h.CLIENT_ID,
    ]);
    // A new server instance has no cached document, so it fetches it again (refresh hook).
    const other = await h.makeServer(
      { AUTH_SERVER_SECRET: SECRET, AUTH_SERVER_RESOURCES: `${API},${MCP}` },
      { clientDefaultResources: undefined, pool: s.pool },
    );
    const pkce = h.makePkce();
    const u = h.authorizeUrl(pkce, { resource: MCP });
    const res = await other.handler(h.req(u.pathname + u.search));
    expect(res.status).toBe(302);
    expect((await profile(h.CLIENT_ID))?.kind).toBe('mcp_host');
  });

  it('dynamic registration writes the profile and links the Hypha MCP resources; the purge removes both', async () => {
    const res = await s.appHandler(
      h.req('/api/auth/oauth2/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          redirect_uris: ['https://dcr.example.com/cb'],
          client_name: 'Registered Host',
        }),
      }),
    );
    expect(res.status).toBe(201);
    const { client_id: clientId } = (await res.json()) as {
      client_id: string;
    };
    expect((await links(clientId)).sort()).toEqual(DEFAULT_LINKS);
    expect(await profile(clientId)).toMatchObject({
      channel_id: HYPHA_CHANNEL_ID,
      kind: 'mcp_host',
      display_name: 'Registered Host',
      status: 'active',
    });

    // Unused past the TTL: the purge deletes the client and its profile in one statement.
    await s.pool.query(
      `update as_oauth_client set "createdAt" = now() - interval '30 days' where "clientId" = $1`,
      [clientId],
    );
    await s.pool.query(
      `insert into client_profiles (client_id, channel_id, kind, display_name, status)
       values ('kept-client', $1, 'mcp_host', 'Kept', 'active')`,
      [HYPHA_CHANNEL_ID],
    );
    await purgeUnusedRegisteredClients(s.pool);
    expect(await profile(clientId)).toBeNull();
    expect(await profile('kept-client')).not.toBeNull();
  });
});
