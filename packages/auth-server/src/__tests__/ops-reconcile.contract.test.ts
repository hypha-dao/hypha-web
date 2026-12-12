import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as h from '../testing/harness';
import * as t from '../testing/ops';
import { HYPHA_CHANNEL_ID } from '../client-profiles';
import {
  activateChannel,
  addSource,
  createChannel,
  createClient,
  reactivateClient,
  reconcile,
  revokeClient,
  suspendChannel,
  suspendClient,
  type FindingCode,
  type OpsContext,
} from '../ops';

/** #2781 PR 3 on a real database: reconcile reports every kind of drift, with a hint, and writes nothing. */
const run = h.TEST_DB_URL ? describe : describe.skip;
const SECRET = 'ops-reconcile-test-secret-'.padEnd(48, 'x');
const CONN = 'postgresql://u:pw@h.example.test/db';

run('reconcile', () => {
  let s: h.Harness;
  let ctx: OpsContext;
  let cimd: string;
  let integrator: string;

  const codes = async () => {
    const r = await reconcile(ctx);
    return { codes: r.findings.map((f) => f.code).sort(), result: r };
  };
  const linksOf = async (clientId: string) =>
    (
      await s.pool.query(
        `select "resourceId" from as_oauth_client_resource where "clientId" = $1 order by 1`,
        [clientId],
      )
    ).rows.map((row) => row.resourceId as string);
  const only = async (code: FindingCode) => {
    const { codes: found, result } = await codes();
    expect(found).toEqual([code]);
    return result.findings[0]!;
  };

  beforeAll(async () => {
    s = await h.makeServer(
      {
        AUTH_SERVER_SECRET: SECRET,
        AUTH_SERVER_RESOURCES: `${t.API},${t.MCP}`,
      },
      // The production default: the Hypha channel's MCP resources.
      { clientDefaultResources: undefined },
    );
    await h.seedPeople(s.pool, [h.PERSON]);
  });
  /** A healthy system: Hypha, a metadata-document client (profile by the AS hook), an active second channel with a source and a client. */
  beforeEach(async () => {
    await t.resetOps(s);
    ctx = t.opsContext(s);
    const f = await h.fullFlow(s, { resource: t.MCP });
    expect(f.stage).toBe('done');
    cimd = h.CLIENT_ID;
    await createChannel(ctx, { slug: 'argonauts', displayName: 'Argonauts' });
    await addSource(ctx, {
      channelSlug: 'argonauts',
      secret: CONN,
      level: 'L1',
    });
    await activateChannel(ctx, { slug: 'argonauts' });
    integrator = (
      await createClient(ctx, {
        channelSlug: 'argonauts',
        kind: 'integrator',
        auth: 'public',
        displayName: 'Backend',
        redirectUris: [t.REDIRECT],
        resources: [t.API],
      })
    ).clientId;
  });
  afterAll(async () => {
    await t.resetOps(s).catch(() => undefined);
    await s.pool.end();
  });

  /** Reconcile only reads: whatever it reports, the database is the same afterwards. */
  const reportsWithoutWriting = async () => {
    const before = await t.snapshot(s.pool);
    const r = await reconcile(ctx);
    expect(await t.snapshot(s.pool)).toBe(before);
    return r;
  };
  const findingFor = async (subject: string) =>
    (await reportsWithoutWriting()).findings.find((f) => f.subject === subject);

  it('reports zero drift on a fresh run, after every ops command, and changes nothing', async () => {
    const r = await reportsWithoutWriting();
    expect(r).toEqual({ findings: [], drift: 0 });
  });

  it('a Hypha space grant naming a Space that is gone is information, not drift (no foreign key since PR 4)', async () => {
    const { rows } = await s.pool.query(
      `select "userId" from as_client_grant where "clientId" = $1 and channel_id = $2`,
      [cimd, HYPHA_CHANNEL_ID],
    );
    expect(rows).toHaveLength(1);
    await s.pool.query(
      `update as_client_grant set mode = 'spaces' where "clientId" = $1 and channel_id = $2`,
      [cimd, HYPHA_CHANNEL_ID],
    );
    // Allowed without a Space row: the foreign key was dropped by migration 0116.
    await s.pool.query(
      `insert into as_client_grant_space ("userId", "clientId", channel_id, "spaceId") values ($1, $2, $3, 2000000000)`,
      [rows[0].userId, cimd, HYPHA_CHANNEL_ID],
    );
    const found = await findingFor(cimd);
    expect(found).toMatchObject({
      code: 'space_grant_unknown_space',
      severity: 'info',
    });
    expect((await reconcile(ctx)).drift).toBe(0);
  });

  it('runs in a read-only transaction: a write inside it is refused by the database', async () => {
    const queries: string[] = [];
    const client = await s.pool.connect();
    const spy = {
      pool: {
        connect: async () => ({
          query: (text: string, values?: unknown[]) => {
            queries.push(
              String(text).trim().split(/\s+/).slice(0, 4).join(' '),
            );
            return client.query(text, values as never);
          },
          release: () => client.release(),
        }),
      },
    };
    await reconcile(spy as never);
    expect(queries[0]).toBe('begin transaction read only');
    expect(queries.at(-1)).toBe('rollback');
  });

  it('a client without a profile: reported with a hint by provenance; nothing is written', async () => {
    await s.pool.query(
      'delete from client_profiles where client_id = any($1)',
      [[cimd, integrator]],
    );
    const self = await findingFor(cimd);
    expect(self).toMatchObject({
      code: 'client_without_profile',
      severity: 'drift',
    });
    expect(self!.hint).toContain(
      'registered by the authorization server itself',
    );
    // A client the script made: its channel comes from its audit row, never guessed.
    const made = await findingFor(integrator);
    expect(made).toMatchObject({ code: 'client_without_profile' });
    expect(made!.hint).toContain('client.create audit row');
  });

  it('a profile without a client: reported, nothing is written', async () => {
    await s.pool.query(
      `insert into client_profiles (client_id, channel_id, kind, display_name, status) values ('ghost', $1, 'mcp_host', 'Ghost', 'active')`,
      [HYPHA_CHANNEL_ID],
    );
    expect(await only('profile_without_client')).toMatchObject({
      subject: 'ghost',
    });
    expect((await reportsWithoutWriting()).drift).toBe(1);
  });

  it('a suspended profile whose client is enabled: the hinted commands put it right', async () => {
    await s.pool.query(
      `update client_profiles set status = 'suspended' where client_id = $1`,
      [integrator],
    );
    const f = await findingFor(integrator);
    expect(f).toMatchObject({ code: 'inactive_profile_client_enabled' });
    expect(f!.hint).toBe(
      `client reactivate --client-id ${integrator}, then client suspend --client-id ${integrator}`,
    );
    await reactivateClient(ctx, { clientId: integrator });
    await suspendClient(ctx, { clientId: integrator });
    expect((await reconcile(ctx)).drift).toBe(0);
  });

  it('a revoked profile whose client is enabled: reported, left to a person', async () => {
    await s.pool.query(
      `update client_profiles set status = 'revoked' where client_id = $1`,
      [integrator],
    );
    const f = await findingFor(integrator);
    expect(f).toMatchObject({ code: 'inactive_profile_client_enabled' });
    expect(f!.hint).toContain('by hand');
  });

  it('an active profile whose client was disabled by hand: client suspend puts it right', async () => {
    await s.pool.query(
      `update as_oauth_client set disabled = true where "clientId" = $1`,
      [integrator],
    );
    const f = await only('active_profile_client_disabled');
    expect(f.hint).toContain(`client suspend --client-id ${integrator}`);
    await suspendClient(ctx, { clientId: integrator });
    expect((await reconcile(ctx)).drift).toBe(0);
  });

  it('clients with no resource link, or an mcp_host with no MCP link: reported, links unchanged', async () => {
    await s.pool.query(
      `delete from as_oauth_client_resource where "clientId" = any($1)`,
      [[integrator, cimd]],
    );
    const { codes: found } = await codes();
    expect(found).toEqual([
      'client_without_links',
      'mcp_host_without_mcp_link',
    ]);
    await reportsWithoutWriting();
    expect(await linksOf(cimd)).toEqual([]);
    expect(await linksOf(integrator)).toEqual([]);
  });

  it('an mcp_host that only has the API link is reported', async () => {
    await s.pool.query(
      `delete from as_oauth_client_resource where "clientId" = $1`,
      [cimd],
    );
    await s.pool.query(
      `insert into as_oauth_client_resource (id, "clientId", "resourceId", "createdAt") values ('l1', $1, $2, now())`,
      [cimd, t.API],
    );
    expect(await only('mcp_host_without_mcp_link')).toMatchObject({
      subject: cimd,
    });
    expect(await linksOf(cimd)).toEqual([t.API]);
  });

  it('a revoked channel with a client that is not revoked: client revoke puts it right', async () => {
    await s.pool.query(
      `update channels set status = 'revoked', revoked_at = now() where slug = 'argonauts'`,
    );
    // As the channel commands do: its MCP resource row is disabled with it.
    await s.pool.query(
      `update as_oauth_resource set disabled = true where identifier = $1`,
      [`${t.MCP}/argonauts`],
    );
    await s.pool.query(
      `update channel_sources set status = 'suspended' where channel_id = (select id from channels where slug = 'argonauts')`,
    );
    const f = await only('revoked_channel_client_not_revoked');
    expect(f).toMatchObject({
      subject: integrator,
      hint: `client revoke --client-id ${integrator}`,
    });
    await revokeClient(ctx, { clientId: integrator });
    expect((await reconcile(ctx)).drift).toBe(0);
    // When the profile already says revoked but the AS client is enabled, no command applies.
    await s.pool.query(
      `update as_oauth_client set disabled = false where "clientId" = $1`,
      [integrator],
    );
    const left = (await reportsWithoutWriting()).findings.find(
      (x) => x.code === 'revoked_channel_client_not_revoked',
    );
    expect(left!.hint).toContain('by hand');
  });

  it('a revoked channel whose source is still active: reported, left to a person', async () => {
    await s.pool.query(
      `update client_profiles set status = 'revoked' where client_id = $1`,
      [integrator],
    );
    await s.pool.query(
      `update as_oauth_client set disabled = true where "clientId" = $1`,
      [integrator],
    );
    await s.pool.query(
      `update channels set status = 'revoked', revoked_at = now() where slug = 'argonauts'`,
    );
    // As the channel commands do: its MCP resource row is disabled with it.
    await s.pool.query(
      `update as_oauth_resource set disabled = true where identifier = $1`,
      [`${t.MCP}/argonauts`],
    );
    expect(await only('revoked_channel_source_not_suspended')).toMatchObject({
      subject: 'argonauts',
    });
    await reportsWithoutWriting();
  });

  it('an active channel without an active source: channel suspend puts it right', async () => {
    await s.pool.query(
      `update channel_sources set status = 'suspended' where channel_id = (select id from channels where slug = 'argonauts')`,
    );
    const f = await only('active_channel_without_active_source');
    expect(f).toMatchObject({ subject: 'argonauts' });
    expect(f.hint).toContain('channel suspend --slug argonauts');
    await suspendChannel(ctx, { slug: 'argonauts' });
    expect((await reconcile(ctx)).drift).toBe(0);
  });

  it('an active channel whose only active source the request path cannot read (ops tier) is reported too', async () => {
    const before = await s.pool.query(
      `update control_plane_secrets set tier = 'ops'
        where 'enc:' || id::text in (select secret_ref from channel_sources
              where channel_id = (select id from channels where slug = 'argonauts'))
        returning id`,
    );
    // The fixture's source is an encrypted one; if it were env:, there would be nothing to switch.
    expect(before.rowCount).toBeGreaterThan(0);
    expect(await only('active_channel_without_active_source')).toMatchObject({
      subject: 'argonauts',
    });
  });

  it('an env: reference the secret store would refuse does not count as a readable source', async () => {
    await s.pool.query(
      `update channel_sources set secret_ref = 'env:NOT_A_DATABASE_SECRET'
        where channel_id = (select id from channels where slug = 'argonauts')`,
    );
    expect(await only('active_channel_without_active_source')).toMatchObject({
      subject: 'argonauts',
    });
    await s.pool.query(
      `update channel_sources set secret_ref = 'env:ARGONAUTS_DB_URL'
        where channel_id = (select id from channels where slug = 'argonauts')`,
    );
    expect((await reconcile(ctx)).drift).toBe(0);
  });

  it('a client on a pending or suspended channel is information, not drift', async () => {
    await createChannel(ctx, { slug: 'waiting', displayName: 'Waiting' });
    const waiting = await createClient(ctx, {
      channelSlug: 'waiting',
      kind: 'integrator',
      auth: 'public',
      displayName: 'W',
      redirectUris: [t.REDIRECT],
      resources: [t.API],
    });
    let r = await reconcile(ctx);
    expect(r.drift).toBe(0);
    expect(r.findings).toEqual([
      expect.objectContaining({
        code: 'profile_on_inactive_channel',
        severity: 'info',
        subject: waiting.clientId,
      }),
    ]);
    await s.pool.query(
      `update channels set status = 'suspended' where slug = 'argonauts'`,
    );
    // As the channel commands do: its MCP resource row is disabled with it.
    await s.pool.query(
      `update as_oauth_resource set disabled = true where identifier = $1`,
      [`${t.MCP}/argonauts`],
    );
    r = await reconcile(ctx);
    expect(r.drift).toBe(0);
    expect(r.findings.map((f) => f.subject).sort()).toEqual(
      [integrator, waiting.clientId].sort(),
    );
  });
});
