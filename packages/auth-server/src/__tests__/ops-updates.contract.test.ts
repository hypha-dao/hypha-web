import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import * as h from '../testing/harness';
import * as t from '../testing/ops';
import { HYPHA_CHANNEL_ID } from '../client-profiles';
import { createAuthServerHandler } from '../handler';
import { ensureOwnChannelGrant } from '../channel-grants';
import { resetRegistrationLimiter } from '../registration';
import { runCli, type CliIo } from '../ops/cli';
import {
  OpsError,
  createChannel,
  createClient,
  createGrant,
  reconcile,
  revokeClient,
  setResourceDisabled,
  updateClientOrigins,
  updateClientScopes,
  updateGrantCeiling,
  type OpsContext,
} from '../ops';

/** #3041: changing a client's scopes and origins, and switching a resource off and on. */
const run = h.TEST_DB_URL ? describe : describe.skip;
const SECRET = 'ops-updates-test-secret-'.padEnd(48, 'x');
const NONE = { kind: 'none' } as const;

run('client updates and the resource switch', () => {
  let s: h.Harness;
  let ctx: OpsContext;
  let mark: number;

  const refused = async (
    p: Promise<unknown>,
    code: string,
    message?: RegExp,
  ) => {
    const error = await p.then(
      () => null,
      (e) => e,
    );
    expect(error).toBeInstanceOf(OpsError);
    expect((error as OpsError).code).toBe(code);
    if (message) expect((error as OpsError).message).toMatch(message);
  };
  const create = (over: Partial<Parameters<typeof createClient>[1]> = {}) =>
    createClient(ctx, {
      channelSlug: 'hypha',
      kind: 'integrator',
      auth: 'public',
      displayName: 'Test app',
      redirectUris: [t.REDIRECT],
      resources: [t.API, t.MCP],
      ...over,
    });
  const column = async (sql: string, value: string) =>
    (await s.pool.query(sql, [value])).rows[0]?.v;
  const scopesOf = (clientId: string) =>
    column(
      `select scopes as v from as_oauth_client where "clientId" = $1`,
      clientId,
    );
  const ceilingOf = (clientId: string) =>
    column(
      `select scope_ceiling as v from channel_client_grants where client_id = $1`,
      clientId,
    );
  const disabledOf = (identifier: string) =>
    column(
      `select disabled as v from as_oauth_resource where identifier = $1`,
      identifier,
    );
  const actions = async () =>
    (await t.auditSince(s.pool, mark)).map((row) => row.action);
  const drift = async () =>
    (await reconcile(ctx)).findings.filter((f) => f.severity === 'drift');
  const connect = async (clientId: string, scope: string, resource = t.API) => {
    const walk = await t.codeFor(s, { clientId, scope, resource });
    if (walk.stage !== 'code') return { walk, token: undefined };
    return { walk, token: await t.exchangeCode(s, clientId, NONE, walk) };
  };

  beforeAll(async () => {
    s = await h.makeServer({
      AUTH_SERVER_SECRET: SECRET,
      AUTH_SERVER_RESOURCES: `${t.API},${t.MCP}`,
      AUTH_SERVER_DCR_ENABLED: 'true',
    });
    await h.seedPeople(s.pool, [h.PERSON]);
  });
  beforeEach(async () => {
    await t.resetOps(s);
    ctx = t.opsContext(s);
    mark = await t.auditMark(s.pool);
  });
  afterAll(async () => {
    await t.resetOps(s).catch(() => undefined);
    await s.pool.end();
  });

  describe('client update-scopes', () => {
    it('adds a scope, leaves the ceiling, and names the command that allows it', async () => {
      const { clientId } = await create();
      mark = await t.auditMark(s.pool);
      const result = await updateClientScopes(ctx, {
        clientId,
        add: ['spaces:create'],
        allowSpacesCreate: true,
      });
      expect(result).toMatchObject({
        changed: true,
        added: ['spaces:create'],
        removed: [],
        unusable: [],
        ceilings: [
          {
            channel: 'hypha',
            scopes: ['spaces:read', 'spaces:create', 'offline_access'],
          },
        ],
      });
      expect(await scopesOf(clientId)).toContain('spaces:create');
      expect(await ceilingOf(clientId)).not.toContain('spaces:create');
      expect(await t.auditSince(s.pool, mark)).toMatchObject([
        {
          action: 'client.scopes',
          client_id: clientId,
          channel_id: HYPHA_CHANNEL_ID,
          detail: {
            from: ['spaces:read', 'offline_access'],
            to: ['spaces:read', 'spaces:create', 'offline_access'],
          },
        },
      ]);
      expect(await drift()).toEqual([]);

      const scope = 'spaces:read spaces:create offline_access';
      expect((await connect(clientId, scope)).token?.status).not.toBe(200);
      await updateGrantCeiling(ctx, {
        channelSlug: 'hypha',
        clientId,
        scopes: result.ceilings[0]!.scopes,
      });
      const after = await connect(clientId, scope);
      expect(after.token?.status).toBe(200);
      expect(after.token?.body.scope.split(' ')).toContain('spaces:create');
    });

    it('twice changes nothing, writes no audit row, and still names a ceiling to widen', async () => {
      const { clientId } = await create();
      const input = { clientId, add: ['signals:write'] };
      await updateClientScopes(ctx, input);
      mark = await t.auditMark(s.pool);
      const again = await updateClientScopes(ctx, input);
      expect(again).toMatchObject({ changed: false, added: [] });
      expect(again.ceilings).toHaveLength(1);
      expect(await actions()).toEqual([]);
    });

    it('names a ceiling on another channel only for what an MCP URL accepts', async () => {
      const { clientId } = await create();
      await createChannel(ctx, { slug: 'elsewhere', displayName: 'Elsewhere' });
      await createGrant(ctx, {
        channelSlug: 'elsewhere',
        clientId,
        scopes: ['spaces:read'],
      });
      const result = await updateClientScopes(ctx, {
        clientId,
        add: ['spaces:create', 'signals:write'],
        allowSpacesCreate: true,
      });
      expect(result.ceilings).toEqual([
        {
          channel: 'elsewhere',
          scopes: ['spaces:read', 'signals:write', 'offline_access'],
        },
        {
          channel: 'hypha',
          scopes: [
            'spaces:read',
            'signals:write',
            'spaces:create',
            'offline_access',
          ],
        },
      ]);
    });

    it('keeps a hand-set scope outside the vocabulary', async () => {
      const { clientId } = await create();
      await s.pool.query(
        `update as_oauth_client set scopes = scopes || '["openid"]'::jsonb where "clientId" = $1`,
        [clientId],
      );
      await updateClientScopes(ctx, { clientId, add: ['signals:write'] });
      expect(await scopesOf(clientId)).toContain('openid');
    });

    it('grant commands do not add a retired scope, and keep one already there', async () => {
      const { clientId } = await create();
      const set = (scopes: string[]) =>
        updateGrantCeiling(ctx, { channelSlug: 'hypha', clientId, scopes });
      await refused(
        set(['spaces:read', 'agreements:vote']),
        'invalid',
        /no longer offered/,
      );
      await refused(
        createGrant(ctx, {
          channelSlug: 'hypha',
          clientId: 'not-seen-yet',
          scopes: ['spaces:read', 'agreements:vote'],
        }),
        'invalid',
        /no longer offered/,
      );
      await s.pool.query(
        `update as_oauth_client set scopes = scopes || '["agreements:vote"]'::jsonb where "clientId" = $1`,
        [clientId],
      );
      await s.pool.query(
        `update channel_client_grants set scope_ceiling = scope_ceiling || '{agreements:vote}' where client_id = $1`,
        [clientId],
      );
      expect((await set(['spaces:read', 'agreements:vote'])).ceiling).toContain(
        'agreements:vote',
      );

      // The default ceiling is the client's own scopes without the retired one.
      await createChannel(ctx, { slug: 'elsewhere', displayName: 'Elsewhere' });
      const made = await createGrant(ctx, {
        channelSlug: 'elsewhere',
        clientId,
      });
      expect(made.ceiling).toEqual(['spaces:read', 'offline_access']);
    });

    it('warns when no linked resource accepts an added scope', async () => {
      const { clientId } = await create({ resources: [t.API] });
      const result = await updateClientScopes(ctx, {
        clientId,
        add: ['signals:write'],
      });
      expect(result.unusable).toEqual(['signals:write']);
      await setResourceDisabled(ctx, { identifier: t.API, disabled: true });
      const off = await updateClientScopes(ctx, {
        clientId,
        add: ['spaces:create'],
        allowSpacesCreate: true,
      });
      expect(off.unusable).toEqual(['spaces:create']);
    });

    it('removes a scope only once no ceiling holds it; a connection with it stops at its refresh', async () => {
      const { clientId } = await create({
        scopes: ['spaces:read', 'spaces:create'],
      });
      const scope = 'spaces:read spaces:create offline_access';
      const first = await connect(clientId, scope);
      expect(first.token?.status).toBe(200);
      const remove = { clientId, remove: ['spaces:create'] };
      mark = await t.auditMark(s.pool);
      await refused(
        updateClientScopes(ctx, remove),
        'state',
        /grant update-ceiling --channel hypha --client-id \S+ --scope spaces:read --scope offline_access/,
      );
      expect(await scopesOf(clientId)).toContain('spaces:create');
      expect(await actions()).toEqual([]);

      await updateGrantCeiling(ctx, {
        channelSlug: 'hypha',
        clientId,
        scopes: ['spaces:read'],
      });
      expect(await updateClientScopes(ctx, remove)).toMatchObject({
        changed: true,
        removed: ['spaces:create'],
        scopes: ['spaces:read', 'offline_access'],
      });
      expect(await drift()).toEqual([]);
      const refreshed = await t.refreshWith(
        s,
        clientId,
        NONE,
        first.token!.body.refresh_token,
        t.API,
      );
      expect(refreshed.status).toBeGreaterThanOrEqual(400);
      expect(
        (await connect(clientId, 'spaces:read offline_access')).token?.status,
      ).toBe(200);
      mark = await t.auditMark(s.pool);
      expect(await updateClientScopes(ctx, remove)).toMatchObject({
        changed: false,
      });
      expect(await actions()).toEqual([]);
    });

    it.each([
      ['an unknown scope', { add: ['nope'] }, /unknown scope/],
      ['an unknown scope to remove', { remove: ['nope'] }, /unknown scope/],
      ['a retired scope', { add: ['agreements:vote'] }, /no longer offered/],
      ['spaces:create', { add: ['spaces:create'] }, /allow-spaces-create/],
      [
        'removing spaces:read',
        { remove: ['spaces:read'] },
        /cannot be removed/,
      ],
      [
        'removing offline_access',
        { remove: ['offline_access'] },
        /cannot be removed/,
      ],
      [
        'the same scope both ways',
        { add: ['signals:write'], remove: ['signals:write'] },
        /both added and removed/,
      ],
      ['nothing', {}, /nothing to change/],
    ])('refuses %s', async (_name, change, message) => {
      const { clientId } = await create();
      mark = await t.auditMark(s.pool);
      await refused(
        updateClientScopes(ctx, { clientId, ...change }),
        'invalid',
        message,
      );
      expect(await scopesOf(clientId)).toEqual([
        'spaces:read',
        'offline_access',
      ]);
      expect(await actions()).toEqual([]);
    });

    it('client create refuses a retired scope too', async () => {
      await refused(
        create({ scopes: ['spaces:read', 'agreements:vote'] }),
        'invalid',
        /no longer offered/,
      );
    });

    it('refuses a revoked client, a self-registered one and an unknown one', async () => {
      const revoked = await create();
      await revokeClient(ctx, { clientId: revoked.clientId });
      await refused(
        updateClientScopes(ctx, {
          clientId: revoked.clientId,
          add: ['signals:write'],
        }),
        'state',
        /revoked/,
      );
      const own = await create();
      await s.pool.query(
        `update as_oauth_client set metadata = '{"registration":"dcr"}'::jsonb where "clientId" = $1`,
        [own.clientId],
      );
      await refused(
        updateClientScopes(ctx, {
          clientId: own.clientId,
          add: ['signals:write'],
        }),
        'state',
        /registered itself/,
      );
      await refused(
        updateClientScopes(ctx, { clientId: 'nobody', add: ['signals:write'] }),
        'not_found',
      );
    });
  });

  describe('a default grant written during a scope change', () => {
    it('waits for the change and takes the new scopes', async () => {
      const { clientId } = await create({
        scopes: ['spaces:read', 'signals:write', 'offline_access'],
      });
      await s.pool.query(
        `delete from channel_client_grants where client_id = $1`,
        [clientId],
      );
      const change = await s.pool.connect();
      let healed: Promise<boolean>;
      try {
        await change.query('begin');
        await change.query(
          `select 1 from as_oauth_client where "clientId" = $1 for no key update`,
          [clientId],
        );
        await change.query(
          `update as_oauth_client set scopes = '["spaces:read","offline_access"]' where "clientId" = $1`,
          [clientId],
        );
        const { rows } = await change.query('select pg_backend_pid() as pid');
        healed = ensureOwnChannelGrant(s.pool, clientId);
        // Commit only once Postgres shows the insert waiting on this transaction.
        await vi.waitFor(
          async () => {
            const waiting = await s.pool.query(
              `select 1 from pg_stat_activity where $1 = any(pg_blocking_pids(pid))`,
              [rows[0].pid],
            );
            expect(waiting.rowCount).toBe(1);
          },
          { timeout: 4000 },
        );
        await change.query('commit');
      } finally {
        // Does nothing after the commit; ends the transaction if the test failed before it.
        await change.query('rollback').finally(() => change.release());
      }
      expect(await healed).toBe(true);
      expect(await ceilingOf(clientId)).toEqual([
        'spaces:read',
        'offline_access',
      ]);
    });
  });

  describe('client update-origins', () => {
    const originsOf = (clientId: string) =>
      column(
        `select allowed_origins as v from client_profiles where client_id = $1`,
        clientId,
      );

    it('adds and removes, audits each change once', async () => {
      const { clientId } = await create({
        allowedOrigins: ['https://a.example.com'],
      });
      mark = await t.auditMark(s.pool);
      const change = {
        clientId,
        add: ['https://b.example.com'],
        remove: ['https://a.example.com'],
      };
      expect(await updateClientOrigins(ctx, change)).toMatchObject({
        changed: true,
        origins: ['https://b.example.com'],
        notFound: [],
      });
      expect(await originsOf(clientId)).toEqual(['https://b.example.com']);
      expect(await updateClientOrigins(ctx, change)).toMatchObject({
        changed: false,
        notFound: ['https://a.example.com'],
      });
      expect(await t.auditSince(s.pool, mark)).toMatchObject([
        {
          action: 'client.origins',
          client_id: clientId,
          detail: {
            from: ['https://a.example.com'],
            to: ['https://b.example.com'],
          },
        },
      ]);
      expect(await drift()).toEqual([]);
    });

    it('validates like client create', async () => {
      const { clientId } = await create();
      mark = await t.auditMark(s.pool);
      for (const origin of [
        'https://a.example.com/path',
        'https://*.example.com',
        'ftp://a.example.com',
        'a.example.com',
      ])
        await refused(
          updateClientOrigins(ctx, { clientId, add: [origin] }),
          'invalid',
          /not an origin/,
        );
      const many = Array.from({ length: 10 }, (_, i) => `https://o${i}.test`);
      await updateClientOrigins(ctx, { clientId, add: many });
      await refused(
        updateClientOrigins(ctx, { clientId, add: ['https://extra.test'] }),
        'invalid',
        /at most 10/,
      );
      await refused(updateClientOrigins(ctx, { clientId }), 'invalid');
      expect(await originsOf(clientId)).toHaveLength(10);
      expect(await actions()).toEqual(['client.origins']);
    });
  });

  describe('resource disable and enable', () => {
    it('stops new tokens and refreshes, keeps them, and restores them', async () => {
      const { clientId } = await create();
      const first = await connect(clientId, t.SCOPE);
      expect(first.token?.status).toBe(200);
      const refresh = () =>
        t.refreshWith(
          s,
          clientId,
          NONE,
          first.token!.body.refresh_token,
          t.API,
        );
      mark = await t.auditMark(s.pool);
      const off = { identifier: t.API, disabled: true };
      expect(await setResourceDisabled(ctx, off)).toMatchObject({
        changed: true,
      });
      expect(await setResourceDisabled(ctx, off)).toMatchObject({
        changed: false,
      });
      expect(await disabledOf(t.API)).toBe(true);
      expect((await refresh()).status).toBeGreaterThanOrEqual(400);
      expect((await connect(clientId, t.SCOPE)).token?.status).not.toBe(200);

      const on = { identifier: t.API, disabled: false };
      expect(await setResourceDisabled(ctx, on)).toMatchObject({
        changed: true,
      });
      expect(await setResourceDisabled(ctx, on)).toMatchObject({
        changed: false,
      });
      // The refused refresh did not use the token up.
      expect((await refresh()).status).toBe(200);
      expect(await t.auditSince(s.pool, mark)).toMatchObject([
        { action: 'resource.disable', detail: { identifier: t.API } },
        { action: 'resource.enable', detail: { identifier: t.API } },
      ]);
      expect(await drift()).toEqual([]);
    });

    it('stays off when a server starts again', async () => {
      await setResourceDisabled(ctx, { identifier: t.API, disabled: true });
      const next = await h.makeServer({
        AUTH_SERVER_SECRET: SECRET,
        AUTH_SERVER_RESOURCES: `${t.API},${t.MCP}`,
      });
      await next.handler(h.req('/api/auth/jwks.json'));
      await next.pool.end();
      expect(await disabledOf(t.API)).toBe(true);
    });

    it('needs a flag for Hypha’s own MCP resources; each URL is switched by itself', async () => {
      for (const identifier of [t.MCP, t.MCP_HYPHA])
        await refused(
          setResourceDisabled(ctx, { identifier, disabled: true }),
          'state',
          /allow-hypha-mcp/,
        );
      expect(await actions()).toEqual([]);
      await setResourceDisabled(ctx, {
        identifier: t.MCP,
        disabled: true,
        allowHyphaMcp: true,
      });
      expect(await disabledOf(t.MCP)).toBe(true);
      expect(await disabledOf(t.MCP_HYPHA)).not.toBe(true);
      expect(await t.auditSince(s.pool, mark)).toMatchObject([
        { action: 'resource.disable', channel_id: HYPHA_CHANNEL_ID },
      ]);
      await setResourceDisabled(ctx, { identifier: t.MCP, disabled: false });
      expect(await drift()).toEqual([]);
    });

    it('reports drift while an active channel has its MCP resource off', async () => {
      await setResourceDisabled(ctx, {
        identifier: t.MCP_HYPHA,
        disabled: true,
        allowHyphaMcp: true,
      });
      expect((await drift()).map((f) => f.code)).toContain(
        'active_channel_without_resource',
      );
    });

    it('a default resource that is off stops new apps from registering', async () => {
      // The production default: the Hypha MCP resources, `/mcp` and `/mcp/hypha`.
      const production = await h.makeServer(
        {
          AUTH_SERVER_SECRET: SECRET,
          AUTH_SERVER_RESOURCES: `${t.API},${t.MCP}`,
          AUTH_SERVER_DCR_ENABLED: 'true',
        },
        { clientDefaultResources: undefined },
      );
      const handle = createAuthServerHandler(
        () => production.config,
        () => production,
      );
      const register = async () => {
        await resetRegistrationLimiter(s.pool);
        const res = await handle(
          h.req('/api/auth/oauth2/register', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              client_name: 'MCP Host',
              redirect_uris: ['http://127.0.0.1:33418/callback'],
            }),
          }),
        );
        return res.status;
      };
      expect(await register()).toBe(201);
      await setResourceDisabled(ctx, {
        identifier: t.MCP_HYPHA,
        disabled: true,
        allowHyphaMcp: true,
      });
      expect(await register()).toBeGreaterThanOrEqual(400);
      await setResourceDisabled(ctx, {
        identifier: t.MCP_HYPHA,
        disabled: false,
      });
      expect(await register()).toBe(201);
      await production.pool.end();
    });

    it('does not enable the resource of a channel that is not active', async () => {
      // The script cannot suspend Hypha's channel, so the state is set here directly.
      await setResourceDisabled(ctx, {
        identifier: t.MCP_HYPHA,
        disabled: true,
        allowHyphaMcp: true,
      });
      await s.pool.query(
        `update channels set status = 'suspended' where id = $1`,
        [HYPHA_CHANNEL_ID],
      );
      await refused(
        setResourceDisabled(ctx, {
          identifier: t.MCP_HYPHA,
          disabled: false,
        }),
        'state',
        /channel "hypha" is suspended/,
      );
    });

    it('refuses an identifier it does not have, without repeating it', async () => {
      const pasted = 'postgres://someone:pw-1234@db.example.test/x';
      const error = await setResourceDisabled(ctx, {
        identifier: pasted,
        disabled: true,
      }).catch((e) => e);
      expect(error).toBeInstanceOf(OpsError);
      expect(error.code).toBe('not_found');
      expect(error.message).not.toContain('pw-1234');
    });
  });

  describe('retired scopes', () => {
    it('no resource accepts agreements:vote and the metadata does not name it', async () => {
      const { rows } = await s.pool.query(
        `select 1 from as_oauth_resource where "allowedScopes" ? 'agreements:vote'`,
      );
      expect(rows).toHaveLength(0);
      const res = await s.handler(
        h.req('/.well-known/oauth-authorization-server'),
      );
      const metadata = await h.json(res);
      expect(metadata.scopes_supported).toContain('spaces:create');
      expect(metadata.scopes_supported).not.toContain('agreements:vote');
    });
  });

  describe('the command line', () => {
    const exec = async (args: string[]) => {
      const out: string[] = [];
      const err: string[] = [];
      const io: CliIo = {
        out: (line) => void out.push(line),
        err: (line) => void err.push(line),
        readStdin: async () => '',
      };
      const code = await runCli(
        [...args, '--yes'],
        {
          OPS_DATABASE_URL: h.TEST_DB_URL,
          AUTH_SERVER_RESOURCES: `${t.API},${t.MCP}`,
          OPS_ACTOR: 'cli-test',
        },
        io,
        { pool: s.pool },
      );
      return { code, out: out.join('\n'), err: err.join('\n') };
    };

    it('runs the four commands and says what they did', async () => {
      const { clientId } = await create();
      const scopes = await exec([
        'client',
        'update-scopes',
        '--client-id',
        clientId,
        '--add-scope',
        'signals:write',
      ]);
      expect(scopes.code).toBe(0);
      expect(scopes.out).toContain(
        `grant update-ceiling --channel hypha --client-id ${clientId} --scope spaces:read --scope signals:write --scope offline_access`,
      );
      const origins = await exec([
        'client',
        'update-origins',
        '--client-id',
        clientId,
        '--add-origin',
        'https://a.example.com',
      ]);
      expect(origins.code).toBe(0);
      expect(origins.out).toContain('https://a.example.com');
      const off = await exec(['resource', 'disable', t.API]);
      expect(off.code).toBe(0);
      expect(off.out).toContain(`resource ${t.API} is disabled`);
      const on = await exec(['resource', 'enable', t.API]);
      expect(on.code).toBe(0);
      expect(on.out).toContain(`resource ${t.API} is enabled`);
      expect((await exec(['resource', 'disable', t.MCP])).code).toBe(1);
    });

    it.each([
      [['resource', 'disable']],
      [['resource', 'disable', t.API, 'extra']],
      [['client', 'update-scopes', 'extra']],
    ])('refuses %j before anything runs', async (args) => {
      expect((await exec(args)).code).toBe(64);
      expect(await disabledOf(t.API)).not.toBe(true);
    });
  });
});
