import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { decodeJwt } from 'jose';
import * as h from '../testing/harness';
import * as t from '../testing/ops';
import { HYPHA_CHANNEL_ID } from '../client-profiles';
import { loadConsentRequest } from '../consent';
import { readGrant } from '../grants';
import { linkAfterCommit } from '../ops/grants';
import {
  activateChannel,
  addSource,
  approveGrant,
  createChannel,
  createClient,
  createGrant,
  reactivateChannel,
  reactivateGrant,
  reconcile,
  revokeChannel,
  revokeClient,
  revokeGrant,
  suspendChannel,
  suspendGrant,
  updateGrantCeiling,
  type OpsContext,
} from '../ops';

/**
 * #2781 PR 3b on a real database (K145, K147, K148): a channel's MCP resource `<origin>/mcp/<slug>`
 * is written by the channel commands; a grant per (channel, client) with a scope ceiling and a
 * status decides whether the client gets the consent page and a token there; space grants are kept
 * per channel; migration 0115's data statements carry live clients over.
 */
const run = h.TEST_DB_URL ? describe : describe.skip;
const SECRET = 'channel-grants-test-secret-'.padEnd(48, 'x');
const CONN = 'postgresql://u:pw@h.example.test/db';
const AMS = `${t.MCP}/amsterdam`;
const APP = 'grants-app';
const CB = 'https://grants-app.example.com/callback';
const ALL = [
  'spaces:read',
  'agreements:vote',
  'signals:write',
  'quests:write',
  'offline_access',
];
const READ = 'spaces:read offline_access';

const DATA_STATEMENTS = readFileSync(
  path.resolve(
    __dirname,
    '../../../storage-postgres/migrations/0115_channel_client_grants.sql',
  ),
  'utf8',
)
  .split('--> statement-breakpoint')
  .map((statement) => statement.trim())
  .filter((statement) => /^-- 4[a-d]\./.test(statement));

run('channel grants and channel MCP resources', () => {
  let s: h.Harness;
  let ctx: OpsContext;
  let failing: OpsContext;

  const q = async <T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ) => (await s.pool.query(sql, params)).rows as T[];
  const resourceRow = async (identifier: string) =>
    (
      await q<{ disabled: boolean | null; allowedScopes: string[] }>(
        `select disabled, "allowedScopes" from as_oauth_resource where identifier = $1`,
        [identifier],
      )
    )[0] ?? null;
  const linksOf = async (clientId = APP) =>
    (
      await q<{ resourceId: string }>(
        `select "resourceId" from as_oauth_client_resource where "clientId" = $1 order by 1`,
        [clientId],
      )
    ).map((r) => r.resourceId);
  /**
   * Barrier for the concurrency tests: resolves once another session is blocked on a lock of the
   * given type ('advisory' or 'transactionid' for a row lock), so the interleaving is certain.
   */
  const lockWaiter = async (locktype: 'advisory' | 'transactionid') => {
    for (let i = 0; i < 500; i++) {
      const rows = await q(
        `select 1 from pg_locks where locktype = $1 and not granted`,
        [locktype],
      );
      if (rows.length) return;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error(`no session waited on a ${locktype} lock`);
  };
  const grantOf = async (slug: string, clientId = APP) =>
    (
      await q<{ status: string; scope_ceiling: string[] }>(
        `select g.status, g.scope_ceiling from channel_client_grants g
           join channels ch on ch.id = g.channel_id where ch.slug = $1 and g.client_id = $2`,
        [slug, clientId],
      )
    )[0] ?? null;

  /** A hand-registered app with every scope, on the Hypha channel (profile and grant, as `client create`). */
  const addApp = async () => {
    await s.pool.query(
      `insert into as_oauth_client (id, "clientId", name, "redirectUris", scopes, "tokenEndpointAuthMethod",
         "grantTypes", "responseTypes", "requirePKCE", "skipConsent", "createdAt", "updatedAt", metadata)
       values ($1, $1, 'Grants App', $2::jsonb, $3::jsonb, 'none',
         '["authorization_code","refresh_token"]', '["code"]', true, false, now(), now(),
         '{"registration":"registered"}'::jsonb)`,
      [APP, JSON.stringify([CB]), JSON.stringify(ALL)],
    );
    await h.linkClientResources(s.pool, APP, [t.MCP, t.MCP_HYPHA]);
  };

  /** authorize -> sign in; a refusal on the way is returned as the callback's query. */
  const start = async (resources: string[], scope = READ) => {
    const pkce = h.makePkce();
    const jar = new h.CookieJar();
    const u = h.authorizeUrl(pkce, { client_id: APP, redirect_uri: CB, scope });
    u.searchParams.delete('resource');
    for (const r of resources) u.searchParams.append('resource', r);
    const a = await s.handler(h.req(u.pathname + u.search, { jar }));
    const loc = new URL(a.headers.get('location')!, h.ISSUER);
    if (loc.origin === new URL(CB).origin)
      return { refused: Object.fromEntries(loc.searchParams) };
    const login = await h.signIn(s, jar, loc.search.slice(1));
    const next = new URL(login.body.url, h.ISSUER);
    if (next.origin === new URL(CB).origin)
      return next.searchParams.get('code')
        ? // Consent already covers the request: no page.
          { pkce, jar, next, code: next.searchParams.get('code')! }
        : { refused: Object.fromEntries(next.searchParams) };
    return { pkce, jar, next, code: null as string | null };
  };
  const token = async (params: Record<string, string>, resources: string[]) => {
    const body = new URLSearchParams(params);
    for (const r of resources) body.append('resource', r);
    const res = await s.handler(
      h.req('/api/auth/oauth2/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      }),
    );
    return { status: res.status, body: await h.json(res) };
  };
  /** A whole connection: authorize, sign in, approve (`spaces`), exchange the code. */
  const connect = async (
    resource: string,
    scope = READ,
    spaces: unknown = 'all',
  ) => {
    const f = await start([resource], scope);
    if ('refused' in f) return { refused: f.refused };
    let code = f.code;
    if (!code) {
      const c = await h.consent(
        s,
        f.jar,
        f.next.search.slice(1),
        scope,
        h.PERSON,
        spaces,
      );
      if (!c.body?.url) return { consent: c };
      code = new URL(c.body.url).searchParams.get('code')!;
    }
    const r = await token(
      {
        grant_type: 'authorization_code',
        code,
        code_verifier: f.pkce.verifier,
        client_id: APP,
        redirect_uri: CB,
      },
      [resource],
    );
    return { token: r };
  };
  const refresh = (refreshToken: string, resources: string[] = []) =>
    token(
      {
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: APP,
      },
      resources,
    );

  beforeAll(async () => {
    s = await h.makeServer({
      AUTH_SERVER_SECRET: SECRET,
      AUTH_SERVER_RESOURCES: `${t.API},${t.MCP}`,
    });
    await h.seedPeople(s.pool, [h.PERSON]);
  });
  beforeEach(async () => {
    await t.resetOps(s);
    ctx = t.opsContext(s);
    failing = {
      ...ctx,
      beforeCommit: () => {
        throw new Error('forced failure');
      },
    };
    await addApp();
    await createChannel(ctx, { slug: 'amsterdam', displayName: 'Amsterdam' });
    await addSource(ctx, {
      channelSlug: 'amsterdam',
      secret: CONN,
      level: 'L1',
    });
  });
  afterAll(async () => {
    await t.resetOps(s).catch(() => undefined);
    await s.pool.end();
  });

  describe('channel resource rows', () => {
    it('activate writes the row and returns the connector URL; suspend disables it, reactivate enables it, revoke disables it', async () => {
      expect(await resourceRow(AMS)).toBeNull();
      const mark = await t.auditMark(s.pool);
      const activated = await activateChannel(ctx, { slug: 'amsterdam' });
      expect(activated.connectorUrl).toBe(AMS);
      expect(await resourceRow(AMS)).toEqual({
        disabled: false,
        allowedScopes: ['spaces:read', 'offline_access'],
      });
      expect((await t.auditSince(s.pool, mark)).map((a) => a.action)).toContain(
        'channel.resource',
      );

      await suspendChannel(ctx, { slug: 'amsterdam' });
      expect((await resourceRow(AMS))!.disabled).toBe(true);
      expect(
        (await reactivateChannel(ctx, { slug: 'amsterdam' })).connectorUrl,
      ).toBe(AMS);
      expect((await resourceRow(AMS))!.disabled).toBe(false);

      await createGrant(ctx, { channelSlug: 'amsterdam', clientId: APP });
      const revoked = await revokeChannel(ctx, { slug: 'amsterdam' });
      expect(revoked).toMatchObject({ status: 'revoked' });
      expect((await resourceRow(AMS))!.disabled).toBe(true);
      expect(await grantOf('amsterdam')).toMatchObject({ status: 'revoked' });
      expect(await linksOf()).not.toContain(AMS);
      expect((await reconcile(ctx)).drift).toBe(0);
    });

    it("isResourceEnabled answers the app's MCP gate from the same row: enabled, disabled, missing (PR 4)", async () => {
      const { isResourceEnabled } = await import('../resource-status');
      expect(await isResourceEnabled(s.pool, AMS)).toBe(false); // no row yet
      await activateChannel(ctx, { slug: 'amsterdam' });
      expect(await isResourceEnabled(s.pool, AMS)).toBe(true);
      await suspendChannel(ctx, { slug: 'amsterdam' });
      expect(await isResourceEnabled(s.pool, AMS)).toBe(false);
      await reactivateChannel(ctx, { slug: 'amsterdam' });
      expect(await isResourceEnabled(s.pool, AMS)).toBe(true);
      expect(await isResourceEnabled(s.pool, t.MCP_HYPHA)).toBe(true);
      expect(await isResourceEnabled(s.pool, `${t.MCP}/nowhere`)).toBe(false);
    });

    it("a new channel row takes its allowed scopes from the server's Hypha row, not the script's switch", async () => {
      // The running server has writes on (its seed wrote them to the Hypha rows); the script
      // runs without MCP_WRITES_ENABLED.
      const withWrites = [
        'spaces:read',
        'signals:write',
        'quests:write',
        'offline_access',
      ];
      const before = (await resourceRow(t.MCP_HYPHA))!.allowedScopes;
      await s.pool.query(
        `update as_oauth_resource set "allowedScopes" = $2::jsonb where identifier = $1`,
        [t.MCP_HYPHA, JSON.stringify(withWrites)],
      );
      try {
        await activateChannel(
          { ...ctx, mcpWritesEnabled: false },
          { slug: 'amsterdam' },
        );
        expect((await resourceRow(AMS))!.allowedScopes).toEqual(withWrites);
      } finally {
        await s.pool.query(
          `update as_oauth_resource set "allowedScopes" = $2::jsonb where identifier = $1`,
          [t.MCP_HYPHA, JSON.stringify(before)],
        );
      }
    });

    it('activation and the boot sync never leave a channel row on the other list, in either order', async () => {
      const { CHANNEL_RESOURCE_LOCK, syncChannelResourceScopes } = await import(
        '../channel-grants'
      );
      const before = (await resourceRow(t.MCP_HYPHA))!.allowedScopes;
      const withWrites = [
        'spaces:read',
        'signals:write',
        'quests:write',
        'offline_access',
      ];
      try {
        // A sync in progress (writes on) holds the lock: activation waits, then copies its list.
        const sync = await s.pool.connect();
        await sync.query('begin');
        await sync.query('select pg_advisory_xact_lock($1)', [
          CHANNEL_RESOURCE_LOCK,
        ]);
        await sync.query(
          `update as_oauth_resource set "allowedScopes" = $2::jsonb where identifier = $1`,
          [t.MCP_HYPHA, JSON.stringify(withWrites)],
        );
        const activating = activateChannel(
          { ...ctx, mcpWritesEnabled: false },
          { slug: 'amsterdam' },
        );
        await lockWaiter('advisory');
        expect(await resourceRow(AMS)).toBeNull();
        await sync.query('commit');
        sync.release();
        await activating;
        expect((await resourceRow(AMS))!.allowedScopes).toEqual(withWrites);

        // The script first (it writes the row again on reactivation), a sync (writes off)
        // starting before it commits: the sync waits, then updates the new row too.
        await suspendChannel(ctx, { slug: 'amsterdam' });
        await s.pool.query(
          `delete from as_oauth_resource where identifier = $1`,
          [AMS],
        );
        let later: Promise<number> | undefined;
        await reactivateChannel(
          {
            ...ctx,
            // The row is written and the lock held: commit only once the sync waits on it.
            beforeCommit: async () => {
              later = syncChannelResourceScopes(s.pool, {
                mcpWritesEnabled: false,
              });
              await lockWaiter('advisory');
            },
          },
          { slug: 'amsterdam' },
        );
        expect(await later).toBeGreaterThanOrEqual(1);
        expect((await resourceRow(AMS))!.allowedScopes).toEqual([
          'spaces:read',
          'offline_access',
        ]);
      } finally {
        await s.pool.query(
          `update as_oauth_resource set "allowedScopes" = $2::jsonb where identifier = $1`,
          [t.MCP_HYPHA, JSON.stringify(before)],
        );
      }
    });

    it('the Hypha channel keeps its resources and its clients (migration and seed made /mcp/hypha)', async () => {
      expect((await resourceRow(t.MCP_HYPHA))!.disabled).toBeFalsy();
      expect(await linksOf()).toEqual([t.MCP, t.MCP_HYPHA].sort());
      expect(await grantOf('hypha')).toEqual({
        status: 'active',
        scope_ceiling: ALL,
      });
    });
  });

  describe('tokens follow the grant', () => {
    beforeEach(async () => {
      await activateChannel(ctx, { slug: 'amsterdam' });
    });

    it('a Hypha client connects on /mcp/hypha and on the legacy /mcp; its space grant is the Hypha channel', async () => {
      for (const resource of [t.MCP_HYPHA, t.MCP]) {
        const r = await connect(resource);
        expect(r.token?.status).toBe(200);
        expect(decodeJwt(r.token!.body.access_token).aud).toBe(resource);
      }
      expect(await readGrant(s.pool, h.PERSON, APP, HYPHA_CHANNEL_ID)).toBe(
        'all',
      );
    });

    it('no grant on a channel: no link, refused at authorize', async () => {
      const r = await connect(AMS);
      expect(r.refused?.error).toBe('invalid_target');
    });

    it('a grant links the client; the token is for that channel, and only "all" spaces can be chosen there', async () => {
      const g = await createGrant(ctx, {
        channelSlug: 'amsterdam',
        clientId: APP,
        scopes: ['spaces:read'],
      });
      expect(g).toMatchObject({
        status: 'active',
        ceiling: ['spaces:read', 'offline_access'],
        linked: [AMS],
      });
      // This server has no way to read Amsterdam's Spaces: a list cannot be checked (503).
      const listed = await connect(AMS, READ, [1]);
      expect(listed.consent?.res.status).toBe(503);
      const r = await connect(AMS);
      expect(r.token?.status).toBe(200);
      const claims = decodeJwt(r.token!.body.access_token);
      expect(claims.aud).toBe(AMS);
      expect(claims.space_grants).toBe('all');
      const channelId = (
        await q<{ id: string }>(
          `select id from channels where slug = 'amsterdam'`,
        )
      )[0]!.id;
      expect(await readGrant(s.pool, h.PERSON, APP, channelId)).toBe('all');
      // The Hypha grant of the same person and app is a separate row.
      expect(
        await readGrant(s.pool, h.PERSON, APP, HYPHA_CHANNEL_ID),
      ).toBeNull();
    });

    it('the consent page filters to the ceiling and is refused while the grant is not active', async () => {
      await createGrant(ctx, {
        channelSlug: 'amsterdam',
        clientId: APP,
        scopes: ['spaces:read'],
      });
      const view = async (scope = READ) => {
        const f = await start([AMS], scope);
        if ('refused' in f) throw new Error(JSON.stringify(f.refused));
        return loadConsentRequest(
          s,
          new Headers({ cookie: f.jar.header() }),
          f.next.search,
        );
      };
      // With MCP writes on, the resource allows signals:write: only the grant's ceiling
      // (spaces:read) can take it off the page. The shared resource rows are put back after.
      const { rows: savedRows } = await s.pool.query<{
        identifier: string;
        allowedScopes: unknown;
      }>(`select identifier, "allowedScopes" from as_oauth_resource`);
      const readOnly = s;
      try {
        s = await h.makeServer(
          {
            AUTH_SERVER_SECRET: SECRET,
            AUTH_SERVER_RESOURCES: `${t.API},${t.MCP}`,
            MCP_WRITES_ENABLED: 'true',
          },
          { pool: readOnly.pool },
        );
        await s.channelResourceSync;
        await s.handler(h.req('/.well-known/oauth-authorization-server'));
        const page = await view('spaces:read signals:write offline_access');
        expect(page!.scopes.map((x) => x.scope ?? x).sort()).toEqual([
          'offline_access',
          'spaces:read',
        ]);
        expect(page!.channel).toMatchObject({
          slug: 'amsterdam',
          isHypha: false,
        });
      } finally {
        s = readOnly;
        for (const row of savedRows)
          await s.pool.query(
            `update as_oauth_resource set "allowedScopes" = $2::jsonb where identifier = $1`,
            [row.identifier, JSON.stringify(row.allowedScopes)],
          );
      }
      await suspendGrant(ctx, { channelSlug: 'amsterdam', clientId: APP });
      expect(await view()).toBeNull();
    });

    it('refresh is refused while the grant is suspended, works again after; scopes above the ceiling are refused', async () => {
      await createGrant(ctx, { channelSlug: 'amsterdam', clientId: APP });
      const r = await connect(
        AMS,
        'spaces:read agreements:vote offline_access',
      );
      expect(r.token?.status).toBe(200);
      let rt = r.token!.body.refresh_token as string;

      await suspendGrant(ctx, { channelSlug: 'amsterdam', clientId: APP });
      const suspended = await refresh(rt);
      expect(suspended.status).toBe(400);
      expect(suspended.body.error).toBe('invalid_grant');
      await reactivateGrant(ctx, { channelSlug: 'amsterdam', clientId: APP });
      const back = await refresh(rt);
      expect(back.status).toBe(200);
      rt = back.body.refresh_token as string;

      const narrowed = await updateGrantCeiling(ctx, {
        channelSlug: 'amsterdam',
        clientId: APP,
        scopes: ['spaces:read'],
      });
      expect(narrowed.ceiling).toEqual(['spaces:read', 'offline_access']);
      expect((await refresh(rt)).status).toBe(200);
      // A token scope outside the ceiling is refused (with MCP writes off no write scope is issued
      // here, so the check is called as the claims hook calls it).
      const { checkTokenGrant } = await import('../channel-grants');
      expect(
        await checkTokenGrant(s.pool, {
          clientId: APP,
          resources: [AMS],
          scopes: ['spaces:read', 'signals:write'],
        }),
      ).toEqual({ ok: false, reason: 'above_ceiling' });
      expect(
        await checkTokenGrant(s.pool, {
          clientId: APP,
          resources: [t.MCP_HYPHA, AMS],
          scopes: ['spaces:read'],
        }),
      ).toEqual({ ok: false, reason: 'two_mcp_resources' });
      // The narrowed consent asks again; a new connection within the ceiling works.
      const again = await connect(AMS);
      expect(again.token?.status).toBe(200);
    });

    it('an approval above the ceiling is refused at the consent endpoint', async () => {
      await createGrant(ctx, {
        channelSlug: 'amsterdam',
        clientId: APP,
        scopes: ['spaces:read'],
      });
      const r = await connect(
        AMS,
        'spaces:read agreements:vote offline_access',
      );
      expect(r.consent?.res.status).toBe(400);
      expect(r.consent?.body.error).toBe('invalid_scope');
    });

    it('a request naming two MCP resources is refused', async () => {
      await createGrant(ctx, { channelSlug: 'amsterdam', clientId: APP });
      const f = await start([t.MCP_HYPHA, AMS]);
      expect('refused' in f && f.refused?.error).toBe('invalid_target');
    });

    it('revoke takes the channel away: link, refresh tokens, consent and space grants; Hypha is untouched', async () => {
      await createGrant(ctx, { channelSlug: 'amsterdam', clientId: APP });
      const ams = await connect(AMS);
      const hypha = await connect(t.MCP_HYPHA);
      expect(ams.token?.status).toBe(200);
      expect(hypha.token?.status).toBe(200);
      const mark = await t.auditMark(s.pool);
      const r = await revokeGrant(ctx, {
        channelSlug: 'amsterdam',
        clientId: APP,
      });
      expect(r.status).toBe('revoked');
      const audit = await t.auditSince(s.pool, mark);
      expect(audit.map((a) => a.action)).toEqual(['grant.revoke']);
      expect(await linksOf()).not.toContain(AMS);
      expect((await refresh(ams.token!.body.refresh_token)).status).toBe(400);
      expect((await refresh(hypha.token!.body.refresh_token)).status).toBe(200);
      const left = await q<{ resources: string[] }>(
        `select resources from as_oauth_consent where "clientId" = $1`,
        [APP],
      );
      for (const row of left) expect(row.resources).not.toContain(AMS);
      expect(
        (
          await q(
            `select 1 from as_client_grant g join channels ch on ch.id = g.channel_id
              where g."clientId" = $1 and ch.slug = 'amsterdam'`,
            [APP],
          )
        ).length,
      ).toBe(0);
      expect(await readGrant(s.pool, h.PERSON, APP, HYPHA_CHANNEL_ID)).toBe(
        'all',
      );
      // A revoked grant can be made again.
      expect(
        (await createGrant(ctx, { channelSlug: 'amsterdam', clientId: APP }))
          .status,
      ).toBe('active');
      expect((await reconcile(ctx)).drift).toBe(0);
    });

    it('a pending grant gives nothing until approved', async () => {
      await createGrant(ctx, {
        channelSlug: 'amsterdam',
        clientId: APP,
        pending: true,
      });
      expect(await linksOf()).not.toContain(AMS);
      expect((await connect(AMS)).refused?.error).toBe('invalid_target');
      await approveGrant(ctx, { channelSlug: 'amsterdam', clientId: APP });
      expect((await connect(AMS)).token?.status).toBe(200);
    });

    it('a client registered while its grant is being written is linked once the grant commits', async () => {
      const late = 'https://late.example.com/client.json';
      const { linkClientFromGrants } = await import('../channel-grants');
      let fromRegistration: number | undefined;
      await createGrant(
        {
          ...ctx,
          // Inside the grant's transaction: the client registers on another connection and its
          // hook looks for grants, which it cannot see yet.
          beforeCommit: async () => {
            await s.pool.query(
              `insert into as_oauth_client (id, "clientId", "redirectUris", "createdAt", "updatedAt")
               values ('late1', $1, '[]', now(), now())`,
              [late],
            );
            fromRegistration = await linkClientFromGrants(
              s.pool,
              late,
              new URL(t.MCP).origin,
            );
          },
        },
        { channelSlug: 'amsterdam', clientId: late, scopes: ['spaces:read'] },
      );
      expect(fromRegistration).toBe(0);
      expect(await linksOf(late)).toEqual([AMS]);
    });

    describe('the link made again after a grant command, against a revoke', () => {
      const target = { channelSlug: 'amsterdam', clientId: APP };
      const unlinked = async () => {
        await createGrant(ctx, target);
        await s.pool.query(
          `delete from as_oauth_client_resource where "clientId" = $1 and "resourceId" = $2`,
          [APP, AMS],
        );
      };

      it('revoke committed first: nothing is linked', async () => {
        await unlinked();
        await revokeGrant(ctx, target);
        expect(await linkAfterCommit(ctx, 'amsterdam', APP)).toBe(true);
        expect(await linksOf()).not.toContain(AMS);
      });

      it('revoke in progress: the relink waits, then links nothing', async () => {
        await unlinked();
        let relink: Promise<boolean> | undefined;
        await revokeGrant(
          {
            ...ctx,
            beforeCommit: async () => {
              relink = linkAfterCommit(ctx, 'amsterdam', APP);
              await lockWaiter('transactionid');
            },
          },
          target,
        );
        expect(await relink).toBe(true);
        expect(await linksOf()).not.toContain(AMS);
      });

      it('relink in progress: the revoke waits, then removes the link', async () => {
        await unlinked();
        let revoking: Promise<unknown> | undefined;
        expect(
          await linkAfterCommit(ctx, 'amsterdam', APP, {
            beforeCommit: async () => {
              revoking = revokeGrant(ctx, target);
              await lockWaiter('transactionid');
            },
          }),
        ).toBe(true);
        await revoking;
        expect(await linksOf()).not.toContain(AMS);
      });
    });

    it('a grant made before the client exists is linked at its first connection', async () => {
      const future = 'https://future.example.com/client.json';
      await expect(
        createGrant(ctx, { channelSlug: 'amsterdam', clientId: future }),
      ).rejects.toMatchObject({ code: 'invalid' });
      await createGrant(ctx, {
        channelSlug: 'amsterdam',
        clientId: future,
        scopes: ['spaces:read'],
      });
      expect(await linksOf(future)).toEqual([]);
      // As the library does at a first connection, then the hook.
      await s.pool.query(
        `insert into as_oauth_client (id, "clientId", "redirectUris", "createdAt", "updatedAt")
         values ('future1', $1, '[]', now(), now())`,
        [future],
      );
      const { linkClientFromGrants } = await import('../channel-grants');
      expect(
        await linkClientFromGrants(s.pool, future, new URL(t.MCP).origin),
      ).toBe(1);
      expect(await linksOf(future)).toEqual([AMS]);
    });
  });

  describe('grant commands', () => {
    beforeEach(async () => {
      await activateChannel(ctx, { slug: 'amsterdam' });
    });

    it('each command is one transaction: a forced failure leaves nothing behind', async () => {
      const target = { channelSlug: 'amsterdam', clientId: APP };
      const steps: [string, (c: OpsContext) => Promise<unknown>][] = [
        ['grant create', (c) => createGrant(c, target)],
        ['grant suspend', (c) => suspendGrant(c, target)],
        ['grant reactivate', (c) => reactivateGrant(c, target)],
        [
          'grant update-ceiling',
          (c) => updateGrantCeiling(c, { ...target, scopes: ['spaces:read'] }),
        ],
        ['grant revoke', (c) => revokeGrant(c, target)],
      ];
      for (const [name, step] of steps) {
        const before = await t.snapshot(s.pool);
        await expect(step(failing), name).rejects.toThrow('forced failure');
        expect(await t.snapshot(s.pool), name).toBe(before);
        await step(ctx);
      }
    });

    it('refuses a ceiling wider than the client, a revoked channel and a second live grant', async () => {
      await s.pool.query(
        `update as_oauth_client set scopes = $2::jsonb where "clientId" = $1`,
        [APP, JSON.stringify(['spaces:read', 'offline_access'])],
      );
      await expect(
        createGrant(ctx, {
          channelSlug: 'amsterdam',
          clientId: APP,
          scopes: ['signals:write'],
        }),
      ).rejects.toMatchObject({ code: 'invalid' });
      await createGrant(ctx, { channelSlug: 'amsterdam', clientId: APP });
      await expect(
        createGrant(ctx, { channelSlug: 'amsterdam', clientId: APP }),
      ).rejects.toMatchObject({ code: 'conflict' });
      await revokeChannel(ctx, { slug: 'amsterdam' });
      await expect(
        createGrant(ctx, { channelSlug: 'amsterdam', clientId: 'other' }),
      ).rejects.toMatchObject({ code: 'state' });
    });
  });

  describe('own channel, API resource and the consent page agree with the token check', () => {
    beforeEach(async () => {
      await activateChannel(ctx, { slug: 'amsterdam' });
    });
    const linkApi = () =>
      s.pool.query(
        `insert into as_oauth_client_resource (id, "clientId", "resourceId", "createdAt")
         values (gen_random_uuid()::text, $1, $2, now()) on conflict do nothing`,
        [APP, t.API],
      );
    const consentRows = () =>
      q<{ scopes: string[]; resources: string[] }>(
        `select scopes, resources from as_oauth_consent where "clientId" = $1`,
        [APP],
      );

    it('narrowing the own-channel ceiling narrows an API consent too, so the page is shown again', async () => {
      await linkApi();
      const r = await connect(
        t.API,
        'spaces:read agreements:vote offline_access',
      );
      expect(r.token?.status).toBe(200);
      expect((await consentRows())[0]!.scopes).toContain('agreements:vote');
      await updateGrantCeiling(ctx, {
        channelSlug: 'hypha',
        clientId: APP,
        scopes: ['spaces:read'],
      });
      expect((await consentRows())[0]!.scopes).not.toContain('agreements:vote');
    });

    it('revoking the own-channel grant takes the API resource away too', async () => {
      await linkApi();
      expect((await connect(t.API)).token?.status).toBe(200);
      await revokeGrant(ctx, { channelSlug: 'hypha', clientId: APP });
      expect(await linksOf()).not.toContain(t.API);
      for (const row of await consentRows())
        expect(row.resources).not.toContain(t.API);
    });

    it('no page for an MCP resource with the API resource of another channel; the legacy /mcp and /mcp/hypha are one channel', async () => {
      await createGrant(ctx, { channelSlug: 'amsterdam', clientId: APP });
      const { checkTokenGrant, grantForRequest } = await import(
        '../channel-grants'
      );
      const { namesSeveralMcpResources } = await import('../auth');
      expect(
        await grantForRequest(s.pool, APP, [AMS, t.API], HYPHA_CHANNEL_ID),
      ).toBeNull();
      expect(
        await checkTokenGrant(s.pool, {
          clientId: APP,
          resources: [AMS, t.API],
          scopes: ['spaces:read'],
        }),
      ).toEqual({ ok: false, reason: 'mixed_channels' });
      expect(
        (await grantForRequest(s.pool, APP, [AMS], HYPHA_CHANNEL_ID))?.slug,
      ).toBe('amsterdam');
      expect(namesSeveralMcpResources([t.MCP, t.MCP_HYPHA])).toBe(false);
      expect(namesSeveralMcpResources([t.MCP, AMS])).toBe(true);
      expect(
        await checkTokenGrant(s.pool, {
          clientId: APP,
          resources: [t.MCP, t.MCP_HYPHA],
          scopes: ['spaces:read'],
        }),
      ).toEqual({ ok: true, channelId: HYPHA_CHANNEL_ID });
    });

    it('a client without a grant row on its own channel (registered by the previous version) gets one at its first token; a revoked one stays revoked', async () => {
      await s.pool.query(
        `delete from channel_client_grants where client_id = $1`,
        [APP],
      );
      expect((await connect(t.MCP_HYPHA)).token?.status).toBe(200);
      expect(await grantOf('hypha')).toEqual({
        status: 'active',
        scope_ceiling: ALL,
      });
      await s.pool.query(
        `update channel_client_grants set status = 'revoked' where client_id = $1`,
        [APP],
      );
      const { grantForRequest } = await import('../channel-grants');
      expect(
        (await grantForRequest(s.pool, APP, [t.MCP_HYPHA], HYPHA_CHANNEL_ID))
          ?.status,
      ).toBe('revoked');
    });

    it('client revoke revokes its grants on every channel; its kept space choices are not drift', async () => {
      await createGrant(ctx, { channelSlug: 'amsterdam', clientId: APP });
      expect((await connect(t.MCP_HYPHA)).token?.status).toBe(200);
      await revokeClient(ctx, { clientId: APP });
      expect((await grantOf('hypha'))?.status).toBe('revoked');
      expect((await grantOf('amsterdam'))?.status).toBe('revoked');
      expect((await reconcile(ctx)).findings.map((f) => f.code)).not.toContain(
        'space_grant_without_channel_grant',
      );
    });

    it('a Hypha mcp_host linked to the legacy /mcp only is not missing its own-channel link', async () => {
      await s.pool.query(
        `delete from as_oauth_client_resource where "clientId" = $1 and "resourceId" = $2`,
        [APP, t.MCP_HYPHA],
      );
      expect((await reconcile(ctx)).findings.map((f) => f.code)).not.toContain(
        'active_grant_without_link',
      );
    });

    it('client create keeps a grant made for it before, and refuses a client that could never be granted', async () => {
      const PRE = 'pre-granted-app';
      await createGrant(ctx, {
        channelSlug: 'hypha',
        clientId: PRE,
        scopes: ['spaces:read'],
        pending: true,
      });
      const base = {
        channelSlug: 'hypha',
        kind: 'integrator' as const,
        auth: 'public' as const,
        displayName: 'Pre-granted app',
        redirectUris: [CB],
        resources: [t.MCP_HYPHA],
      };
      await expect(
        createClient(ctx, {
          ...base,
          clientId: 'never-granted',
          scopes: ['agreements:vote'],
        }),
      ).rejects.toMatchObject({ code: 'invalid' });
      await createClient(ctx, { ...base, clientId: PRE });
      expect(await grantOf('hypha', PRE)).toEqual({
        status: 'pending',
        scope_ceiling: ['spaces:read', 'offline_access'],
      });
    });

    it("the connected-apps page works on the app's channel, any channel, its Spaces checked against that channel", async () => {
      await createGrant(ctx, { channelSlug: 'amsterdam', clientId: APP });
      expect((await connect(AMS)).token?.status).toBe(200);
      const { changeConnectedAppSpaces, listConnectedApps } = await import(
        '../connected-apps'
      );
      const { assertChannelSpacesExist } = await import('../grants');
      const amsterdamId = (
        await q<{ id: string }>(
          `select id from channels where slug = 'amsterdam'`,
        )
      )[0]!.id;
      // The check the handler wires: Hypha in this database, another channel through the app.
      const checkWith =
        (
          other:
            | ((id: string, ids: readonly number[]) => Promise<boolean>)
            | undefined,
        ) =>
        (channelId: string, ids: number[]) =>
          assertChannelSpacesExist(s.pool, channelId, ids, other);
      const allowAll = checkWith(async () => true);
      const [app] = await listConnectedApps(s.pool, h.PERSON);
      expect(app).toMatchObject({
        spaces: 'all',
        spacesEditable: true,
        channelId: amsterdamId,
      });
      // No way to read Amsterdam's Spaces, it cannot answer, or they lack the id: refused, nothing
      // is written; only a missing id is the person's to change.
      await expect(
        changeConnectedAppSpaces(
          s.pool,
          h.PERSON,
          app!.id,
          [1],
          checkWith(undefined),
          amsterdamId,
        ),
      ).rejects.toMatchObject({ code: 'space_check_unavailable' });
      await expect(
        changeConnectedAppSpaces(
          s.pool,
          h.PERSON,
          app!.id,
          [1],
          checkWith(async () => {
            throw new Error('down');
          }),
          amsterdamId,
        ),
      ).rejects.toMatchObject({ code: 'space_check_unavailable' });
      await expect(
        changeConnectedAppSpaces(
          s.pool,
          h.PERSON,
          app!.id,
          [1],
          checkWith(async () => false),
          amsterdamId,
        ),
      ).rejects.toMatchObject({ code: 'unknown_space' });
      // The page names the channel it showed: another one is not this row's, nothing is written.
      expect(
        await changeConnectedAppSpaces(
          s.pool,
          h.PERSON,
          app!.id,
          [1],
          checkWith(async () => true),
          HYPHA_CHANNEL_ID,
        ),
      ).toBe('not_editable');
      expect(await readGrant(s.pool, h.PERSON, APP, amsterdamId)).toBe('all');
      // Amsterdam's source has the Space: stored on Amsterdam, Hypha untouched. A request that does
      // not name the channel works on the row's own channel.
      const seen: { channelId: string; ids: readonly number[] }[] = [];
      expect(
        await changeConnectedAppSpaces(
          s.pool,
          h.PERSON,
          app!.id,
          [1],
          checkWith(async (channelId, ids) => {
            seen.push({ channelId, ids });
            return true;
          }),
        ),
      ).toBe('ok');
      expect(seen).toEqual([{ channelId: amsterdamId, ids: [1] }]);
      expect(await readGrant(s.pool, h.PERSON, APP, amsterdamId)).toEqual([1]);
      expect(
        await readGrant(s.pool, h.PERSON, APP, HYPHA_CHANNEL_ID),
      ).toBeNull();
      // A Space is named by id only (its title is in the channel's own data, read by the page).
      const [listed] = await listConnectedApps(s.pool, h.PERSON);
      expect(listed!.spaces).toEqual([{ id: 1, title: null, slug: null }]);
      // #2981: the same app approved on Hypha is a second entry, on its own channel; Amsterdam's
      // entry and choice stay.
      expect((await connect(t.MCP_HYPHA)).token?.status).toBe(200);
      const both = await listConnectedApps(s.pool, h.PERSON);
      expect(both.map((a) => a.channelId).sort()).toEqual(
        [amsterdamId, HYPHA_CHANNEL_ID].sort(),
      );
      const hypha = both.find((a) => a.channelId === HYPHA_CHANNEL_ID)!;
      const amsterdam = both.find((a) => a.channelId === amsterdamId)!;
      expect(hypha).toMatchObject({ spaces: 'all', channelName: 'Hypha' });
      expect(amsterdam.spaces).toEqual([{ id: 1, title: null, slug: null }]);
      expect(hypha.id).not.toBe(amsterdam.id);
      // Approving on Amsterdam again is covered by its own consent: no page, nothing replaced.
      const again = await start([AMS]);
      expect('code' in again && again.code).toBeTruthy();
      expect(await listConnectedApps(s.pool, h.PERSON)).toHaveLength(2);
      // Approving on Amsterdam without spaces:read narrows only Amsterdam's scopes; the stored
      // Amsterdam choice stays readable and editable, Hypha's scopes are unchanged.
      await s.pool.query(`delete from as_oauth_consent where id = $1`, [
        amsterdam.id,
      ]);
      expect((await connect(AMS, 'offline_access')).token?.status).toBe(200);
      const after = await listConnectedApps(s.pool, h.PERSON);
      const ams2 = after.find((a) => a.channelId === amsterdamId)!;
      const hypha2 = after.find((a) => a.channelId === HYPHA_CHANNEL_ID)!;
      expect(ams2.scopes).not.toContain('spaces:read');
      expect(ams2).toMatchObject({ readsSpaces: true, spacesEditable: true });
      expect(hypha2.scopes).toContain('spaces:read');
      expect(
        await changeConnectedAppSpaces(
          s.pool,
          h.PERSON,
          ams2.id,
          'all',
          allowAll,
          amsterdamId,
        ),
      ).toBe('ok');
      expect(await readGrant(s.pool, h.PERSON, APP, amsterdamId)).toBe('all');
      expect(await readGrant(s.pool, h.PERSON, APP, HYPHA_CHANNEL_ID)).toBe(
        'all',
      );
    });

    it('#2981: disconnect in one channel ends the app there only; the last one is the full disconnect', async () => {
      await createGrant(ctx, { channelSlug: 'amsterdam', clientId: APP });
      const { disconnectConnectedApp, listConnectedApps } = await import(
        '../connected-apps'
      );
      const amsterdamId = (
        await q<{ id: string }>(
          `select id from channels where slug = 'amsterdam'`,
        )
      )[0]!.id;
      const onAms = await connect(AMS);
      // A Space of its own: a grant on the Hypha channel names Spaces that exist there.
      const [space] = await q<{ id: number }>(
        `insert into spaces (title, slug) values ('grants-disconnect', 'grants-disconnect')
         on conflict (slug) do update set title = excluded.title returning id`,
      );
      const onHypha = await connect(t.MCP_HYPHA, READ, [space!.id]);
      expect(onAms.token?.status).toBe(200);
      expect(onHypha.token?.status).toBe(200);
      // Each token row carries its channel (the consent reference).
      const refs = await q<{ ref: string; n: string }>(
        `select "referenceId" as ref, count(*)::text as n from as_oauth_refresh_token
          where "clientId" = $1 group by 1 order by 1`,
        [APP],
      );
      expect(refs.map((r) => r.ref).sort()).toEqual(
        [amsterdamId, HYPHA_CHANNEL_ID].sort(),
      );
      const apps = await listConnectedApps(s.pool, h.PERSON);
      const ams = apps.find((a) => a.channelId === amsterdamId)!;
      expect(await disconnectConnectedApp(s.pool, h.OTHER_PERSON, ams.id)).toBe(
        false,
      );
      expect(await disconnectConnectedApp(s.pool, h.PERSON, ams.id)).toBe(true);
      // Amsterdam: refresh ends, the choice is gone, the app asks again there.
      expect(
        (await refresh(onAms.token!.body.refresh_token, [AMS])).status,
      ).toBe(400);
      expect(await readGrant(s.pool, h.PERSON, APP, amsterdamId)).toBeNull();
      const askAgain = await start([AMS]);
      expect('code' in askAgain ? askAgain.code : null).toBeNull();
      // Hypha keeps working: its refresh, its choice, its entry.
      const r = await refresh(onHypha.token!.body.refresh_token, [t.MCP_HYPHA]);
      expect(r.status).toBe(200);
      expect(await readGrant(s.pool, h.PERSON, APP, HYPHA_CHANNEL_ID)).toEqual([
        space!.id,
      ]);
      const left = await listConnectedApps(s.pool, h.PERSON);
      expect(left.map((a) => a.channelId)).toEqual([HYPHA_CHANNEL_ID]);
      // The channel's own permission for the app is untouched.
      expect(await grantOf('amsterdam')).toMatchObject({ status: 'active' });
      // Disconnecting the last channel is the full disconnect: nothing of the pair is left.
      expect(await disconnectConnectedApp(s.pool, h.PERSON, left[0]!.id)).toBe(
        true,
      );
      expect((await refresh(r.body.refresh_token, [t.MCP_HYPHA])).status).toBe(
        400,
      );
      for (const table of [
        'as_oauth_consent',
        'as_oauth_refresh_token',
        'as_oauth_access_token',
        'as_client_grant',
      ])
        expect(
          await q(
            `select 1 from ${table} where "userId" = $1 and "clientId" = $2`,
            [h.PERSON, APP],
          ),
        ).toEqual([]);
      expect(await grantOf('hypha')).toMatchObject({ status: 'active' });
    });

    it('#2981: a token issued while its channel is disconnected is refused, the other channel is not', async () => {
      await createGrant(ctx, { channelSlug: 'amsterdam', clientId: APP });
      const {
        confirmStillConnected,
        disconnectConnectedApp,
        listConnectedApps,
      } = await import('../connected-apps');
      const amsterdamId = (
        await q<{ id: string }>(
          `select id from channels where slug = 'amsterdam'`,
        )
      )[0]!.id;
      expect((await connect(AMS)).token?.status).toBe(200);
      expect((await connect(t.MCP_HYPHA)).token?.status).toBe(200);
      const ams = (await listConnectedApps(s.pool, h.PERSON)).find(
        (a) => a.channelId === amsterdamId,
      )!;
      // The disconnect holds the pair's consent rows; a token check on Amsterdam waits for it,
      // then finds no consent there and is refused; one on Hypha is not.
      const holder = await s.pool.connect();
      try {
        await holder.query('begin');
        await holder.query(
          `select 1 from as_oauth_consent where "userId" = $1 and "clientId" = $2 for update`,
          [h.PERSON, APP],
        );
        const check = confirmStillConnected(s.pool, h.PERSON, APP, amsterdamId);
        await lockWaiter('transactionid');
        await holder.query(`delete from as_oauth_consent where id = $1`, [
          ams.id,
        ]);
        await holder.query('commit');
        expect(await check).toBe(false);
      } finally {
        holder.release();
      }
      expect(
        await q(
          `select 1 from as_oauth_refresh_token where "clientId" = $1 and "referenceId" = $2`,
          [APP, amsterdamId],
        ),
      ).toEqual([]);
      expect(
        await confirmStillConnected(s.pool, h.PERSON, APP, HYPHA_CHANNEL_ID),
      ).toBe(true);
      // A check that runs first lets the token out; the disconnect then removes it.
      expect((await connect(AMS)).token?.status).toBe(200);
      expect(
        await confirmStillConnected(s.pool, h.PERSON, APP, amsterdamId),
      ).toBe(true);
      const ams2 = (await listConnectedApps(s.pool, h.PERSON)).find(
        (a) => a.channelId === amsterdamId,
      )!;
      expect(await disconnectConnectedApp(s.pool, h.PERSON, ams2.id)).toBe(
        true,
      );
      expect(
        await q(
          `select 1 from as_oauth_refresh_token where "clientId" = $1 and "referenceId" = $2`,
          [APP, amsterdamId],
        ),
      ).toEqual([]);
    });

    it("an explicit Space list on another channel is stored when that channel's source has the Spaces (PR 4)", async () => {
      await createGrant(ctx, { channelSlug: 'amsterdam', clientId: APP });
      const amsterdamId = (
        await q<{ id: string }>(
          `select id from channels where slug = 'amsterdam'`,
        )
      )[0]!.id;
      const seen: { channelId: string; ids: readonly number[] }[] = [];
      const plain = s;
      try {
        s = await h.makeServer(
          {
            AUTH_SERVER_SECRET: SECRET,
            AUTH_SERVER_RESOURCES: `${t.API},${t.MCP}`,
          },
          {
            pool: plain.pool,
            // The app's check against the channel's own source: it has 7, not 8.
            spacesExistInChannel: async (channelId, ids) => {
              seen.push({ channelId, ids });
              return ids.every((id) => id === 7);
            },
          },
        );
        await s.channelResourceSync;
        expect((await connect(AMS, READ, [7, 8])).consent?.res.status).toBe(
          400,
        );
        const r = await connect(AMS, READ, [7]);
        expect(r.token?.status).toBe(200);
        expect(decodeJwt(r.token!.body.access_token).space_grants).toEqual([7]);
        expect(await readGrant(s.pool, h.PERSON, APP, amsterdamId)).toEqual([
          7,
        ]);
        expect(seen.at(-1)).toEqual({ channelId: amsterdamId, ids: [7] });
        // Hypha's Spaces are still checked in this database, never through the channel check.
        seen.length = 0;
        expect(
          (await connect(t.MCP_HYPHA, READ, [2_000_000_000])).consent?.res
            .status,
        ).toBe(400);
        expect(seen).toEqual([]);
      } finally {
        s = plain;
      }
    });
  });

  describe('reconcile', () => {
    it('reports a grant without its link, a link without a grant, an enabled row of a suspended channel and a wide ceiling; writes nothing', async () => {
      await activateChannel(ctx, { slug: 'amsterdam' });
      await createGrant(ctx, { channelSlug: 'amsterdam', clientId: APP });
      await s.pool.query(
        `delete from as_oauth_client_resource where "clientId" = $1 and "resourceId" = $2`,
        [APP, AMS],
      );
      await s.pool.query(
        `update as_oauth_client set scopes = $2::jsonb where "clientId" = $1`,
        [APP, JSON.stringify(['spaces:read', 'offline_access'])],
      );
      await s.pool.query(
        `update channel_client_grants set status = 'suspended' where client_id = $1
            and channel_id = $2`,
        [APP, HYPHA_CHANNEL_ID],
      );
      const before = await t.snapshot(s.pool);
      const codes = (await reconcile(ctx)).findings.map((f) => f.code).sort();
      expect(await t.snapshot(s.pool)).toEqual(before);
      expect(codes).toEqual(
        [
          'active_grant_without_link',
          'grant_ceiling_wider_than_client',
          'grant_ceiling_wider_than_client',
        ].sort(),
      );
      await s.pool.query(
        `update channel_client_grants set status = 'revoked' where client_id = $1 and channel_id = $2`,
        [APP, HYPHA_CHANNEL_ID],
      );
      await s.pool.query(
        `update channels set status = 'suspended' where slug = 'amsterdam'`,
      );
      const beforeMore = await t.snapshot(s.pool);
      const more = (await reconcile(ctx)).findings.map((f) => f.code);
      expect(await t.snapshot(s.pool)).toEqual(beforeMore);
      expect(more).toContain('mcp_link_without_grant');
      expect(more).toContain('inactive_channel_resource_enabled');
    });
  });

  describe("migration 0115's data statements", () => {
    it('carry a client from before over (resource, link, consent, grant), twice without change', async () => {
      const r = await connect(t.MCP);
      expect(r.token?.status).toBe(200);
      // The state before 0115: no /mcp/hypha row or link, consent for /mcp only, no grant.
      await s.pool.query(`delete from channel_client_grants`);
      await s.pool.query(
        `delete from as_oauth_client_resource where "resourceId" = $1`,
        [t.MCP_HYPHA],
      );
      await s.pool.query(
        `delete from as_oauth_resource where identifier = $1`,
        [t.MCP_HYPHA],
      );
      await s.pool.query(
        `update as_oauth_consent set resources = $2::jsonb where "clientId" = $1`,
        [APP, JSON.stringify([t.MCP])],
      );
      // The ceiling is the client's scopes.
      await s.pool.query(
        `update as_oauth_client set scopes = $2::jsonb where "clientId" = $1`,
        [APP, JSON.stringify(['spaces:read', 'offline_access'])],
      );
      expect(DATA_STATEMENTS).toHaveLength(4);
      for (let i = 0; i < 2; i++)
        for (const statement of DATA_STATEMENTS) await s.pool.query(statement);
      expect((await resourceRow(t.MCP_HYPHA))!.disabled).toBeFalsy();
      expect(await linksOf()).toEqual([t.MCP, t.MCP_HYPHA].sort());
      const consents = await q<{ resources: string[] }>(
        `select resources from as_oauth_consent where "clientId" = $1`,
        [APP],
      );
      expect(consents.map((c) => c.resources)).toEqual([[t.MCP, t.MCP_HYPHA]]);
      expect(await grantOf('hypha')).toEqual({
        status: 'active',
        scope_ceiling: ['spaces:read', 'offline_access'],
      });
      expect((await q(`select 1 from channel_client_grants`)).length).toBe(1);
      // The live connection keeps working, and a reconnect on /mcp/hypha needs no new approval.
      expect((await refresh(r.token!.body.refresh_token)).status).toBe(200);
      const reconnect = await start([t.MCP_HYPHA]);
      expect('code' in reconnect && reconnect.code).toBeTruthy();
    });
  });
});
