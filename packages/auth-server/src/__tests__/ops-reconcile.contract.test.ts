import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as h from '../testing/harness';
import * as t from '../testing/ops';
import { HYPHA_CHANNEL_ID } from '../client-profiles';
import {
  activateChannel,
  addSource,
  createChannel,
  createClient,
  reconcile,
  type FindingCode,
  type OpsContext,
} from '../ops';

/** #2781 PR 3 on a real database: reconcile reports every kind of drift, and fixes only what is safe. */
const run = h.TEST_DB_URL ? describe : describe.skip;
const SECRET = 'ops-reconcile-test-secret-'.padEnd(48, 'x');
const CONN = 'postgresql://u:pw@h.example.test/db';

run('reconcile', () => {
  let s: h.Harness;
  let ctx: OpsContext;
  let cimd: string;
  let integrator: string;

  const codes = async (fix = false) => {
    const r = await reconcile(ctx, { fix });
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
      { clientDefaultResources: [t.MCP] },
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

  it('reports zero drift on a fresh run, after every ops command, and changes nothing', async () => {
    const before = await t.snapshot(s.pool);
    const r = await reconcile(ctx);
    expect(r).toMatchObject({ findings: [], fixed: [], drift: 0 });
    expect(await t.snapshot(s.pool)).toBe(before);
    const fixed = await reconcile(ctx, { fix: true });
    expect(fixed.fixed).toEqual([]);
    expect(await t.snapshot(s.pool)).toBe(before); // no audit row for a fix that did nothing
  });

  it('a client the ops script made, without a profile: reported, no fix offered, never put on Hypha by --fix', async () => {
    await s.pool.query('delete from client_profiles where client_id = $1', [
      integrator,
    ]);
    const f = await only('client_without_profile');
    expect(f).toMatchObject({ subject: integrator, fix: null });
    const fixed = await reconcile(ctx, { fix: true });
    expect(fixed.fixed).toEqual([]);
    expect(
      (
        await s.pool.query(
          'select 1 from client_profiles where client_id = $1',
          [integrator],
        )
      ).rowCount,
    ).toBe(0);
  });

  it('a Hypha mcp_host the ops script made, with no link left: reported, no fix offered, links unchanged by --fix', async () => {
    const made = (
      await createClient(ctx, {
        channelSlug: 'hypha',
        kind: 'mcp_host',
        auth: 'public',
        displayName: 'API only',
        redirectUris: [t.REDIRECT],
        resources: [t.API],
      })
    ).clientId;
    // As if its only resource were deleted from the registry (the link cascades away).
    await s.pool.query(
      `delete from as_oauth_client_resource where "clientId" = $1`,
      [made],
    );
    const finding = (await reconcile(ctx)).findings.find(
      (x) => x.subject === made,
    )!;
    expect(finding).toMatchObject({
      code: 'mcp_host_without_mcp_link',
      fix: null,
    });
    const fixed = await reconcile(ctx, { fix: true });
    expect(fixed.fixed.map((x) => x.subject)).not.toContain(made);
    expect(await linksOf(made)).toEqual([]);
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

  it('a client without a profile: reported; --fix writes the default profile', async () => {
    await s.pool.query('delete from client_profiles where client_id = $1', [
      cimd,
    ]);
    const f = await only('client_without_profile');
    expect(f).toMatchObject({ severity: 'drift', subject: cimd });
    const fixed = await reconcile(ctx, { fix: true });
    expect(fixed.fixed).toEqual([
      { code: 'client_without_profile', subject: cimd },
    ]);
    expect(fixed.drift).toBe(0);
    expect(
      (
        await s.pool.query(
          'select channel_id, kind, status from client_profiles where client_id = $1',
          [cimd],
        )
      ).rows[0],
    ).toEqual({
      channel_id: HYPHA_CHANNEL_ID,
      kind: 'mcp_host',
      status: 'active',
    });
    const audit = await t.auditSince(s.pool, 0);
    expect(
      audit.filter((a) => a.action === 'reconcile.fix').at(-1),
    ).toMatchObject({
      client_id: cimd,
      detail: { code: 'client_without_profile', subject: cimd },
    });
  });

  it('a client disabled by hand with no profile gets a suspended profile, so --fix leaves no new drift; one run id per --fix', async () => {
    await s.pool.query('delete from client_profiles where client_id = $1', [
      cimd,
    ]);
    await s.pool.query(
      `update as_oauth_client set disabled = true where "clientId" = $1`,
      [cimd],
    );
    const fixed = await reconcile(ctx, { fix: true });
    expect(fixed.drift).toBe(0);
    expect(
      (
        await s.pool.query(
          'select status from client_profiles where client_id = $1',
          [cimd],
        )
      ).rows[0].status,
    ).toBe('suspended');
  });

  it('every audit row of one --fix shares a run id, and a channel repair records the channel', async () => {
    await s.pool.query(
      `update channels set status = 'revoked', revoked_at = now() where slug = 'argonauts'`,
    );
    const mark = await t.auditMark(s.pool);
    const fixed = await reconcile(ctx, { fix: true });
    expect(fixed.fixed.length).toBeGreaterThanOrEqual(2);
    const rows = (await t.auditSince(s.pool, mark)).filter(
      (a) => a.action === 'reconcile.fix',
    );
    expect(rows).toHaveLength(fixed.fixed.length);
    const runs = new Set(rows.map((a) => a.detail.run));
    expect(runs.size).toBe(1);
    expect(typeof [...runs][0]).toBe('string');
    expect(String([...runs][0]).length).toBeGreaterThan(0);
    const channelRow = rows.find(
      (a) => a.detail.code === 'revoked_channel_source_not_suspended',
    );
    expect(channelRow?.channel_id).toBeTruthy();
  });

  it('a profile without a client: reported, never fixed', async () => {
    await s.pool.query(
      `insert into client_profiles (client_id, channel_id, kind, display_name, status) values ('ghost', $1, 'mcp_host', 'Ghost', 'active')`,
      [HYPHA_CHANNEL_ID],
    );
    expect(await only('profile_without_client')).toMatchObject({
      subject: 'ghost',
      fix: null,
    });
    const fixed = await reconcile(ctx, { fix: true });
    expect(fixed.fixed).toEqual([]);
    expect(fixed.drift).toBe(1);
  });

  it('a suspended or revoked profile whose client is enabled: reported; --fix disables it (and clears tokens when revoked)', async () => {
    await s.pool.query(
      `update client_profiles set status = 'revoked' where client_id = $1`,
      [integrator],
    );
    await s.pool.query(
      `update client_profiles set status = 'suspended' where client_id = $1`,
      [cimd],
    );
    const { codes: found } = await codes();
    expect(found).toEqual([
      'inactive_profile_client_enabled',
      'inactive_profile_client_enabled',
    ]);
    await s.pool.query(
      `insert into as_user (id, name, email, "emailVerified") values ($1, 'x', 'x@example.org', true) on conflict do nothing`,
      [h.PERSON],
    );
    await s.pool.query(
      `insert into as_oauth_refresh_token (id, token, "clientId", "userId", "expiresAt", "createdAt", scopes) values ('rt-x', 'rt-x', $1, $2, now() + interval '1 day', now(), '[]'::jsonb)`,
      [integrator, h.PERSON],
    );
    const fixed = await reconcile(ctx, { fix: true });
    expect(fixed.fixed).toHaveLength(2);
    expect(fixed.drift).toBe(0);
    expect(
      (
        await s.pool.query(
          `select "clientId", disabled from as_oauth_client order by 1`,
        )
      ).rows.every((r) => r.disabled === true),
    ).toBe(true);
    expect(
      (
        await s.pool.query(
          `select count(*)::int as n from as_oauth_refresh_token where "clientId" = $1`,
          [integrator],
        )
      ).rows[0].n,
    ).toBe(0);
  });

  it('an active profile whose client was disabled by hand: reported, left to a person', async () => {
    await s.pool.query(
      `update as_oauth_client set disabled = true where "clientId" = $1`,
      [integrator],
    );
    expect(await only('active_profile_client_disabled')).toMatchObject({
      subject: integrator,
      fix: null,
    });
    expect((await reconcile(ctx, { fix: true })).fixed).toEqual([]);
  });

  it('a client with no resource link: an integrator is reported only; an mcp_host is relinked by --fix', async () => {
    await s.pool.query(
      `delete from as_oauth_client_resource where "clientId" = $1`,
      [integrator],
    );
    expect(await only('client_without_links')).toMatchObject({
      subject: integrator,
      fix: null,
    });
    await s.pool.query(
      `delete from as_oauth_client_resource where "clientId" = $1`,
      [integrator],
    );
    await s.pool.query(
      `delete from as_oauth_client_resource where "clientId" = $1`,
      [cimd],
    );
    const { codes: found } = await codes();
    expect(found).toEqual([
      'client_without_links',
      'mcp_host_without_mcp_link',
    ]);
    const fixed = await reconcile(ctx, { fix: true });
    expect(fixed.fixed).toEqual([
      { code: 'mcp_host_without_mcp_link', subject: cimd },
    ]);
    expect(
      (
        await s.pool.query(
          `select "resourceId" from as_oauth_client_resource where "clientId" = $1`,
          [cimd],
        )
      ).rows,
    ).toEqual([{ resourceId: t.MCP }]);
    expect(fixed.drift).toBe(1); // the integrator stays for a person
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
    const finding = await only('mcp_host_without_mcp_link');
    expect(finding).toMatchObject({ subject: cimd });
    // It has another link, so --fix offers nothing and leaves the links as they are.
    expect(finding.fix).toBeNull();
    const fixed = await reconcile(ctx, { fix: true });
    expect(fixed.fixed).toEqual([]);
    expect(await linksOf(cimd)).toEqual([t.API]);
  });

  it('an mcp_host on another channel with no link at all: reported, no fix offered, links unchanged by --fix', async () => {
    const other = (
      await createClient(ctx, {
        channelSlug: 'argonauts',
        kind: 'mcp_host',
        auth: 'public',
        displayName: 'Their MCP app',
        redirectUris: [t.REDIRECT],
        resources: [t.API],
      })
    ).clientId;
    await s.pool.query(
      `delete from as_oauth_client_resource where "clientId" = $1`,
      [other],
    );
    const { result } = await codes();
    const finding = result.findings.find((f) => f.subject === other)!;
    expect(finding).toMatchObject({ code: 'mcp_host_without_mcp_link' });
    expect(finding.fix).toBeNull();
    const fixed = await reconcile(ctx, { fix: true });
    expect(fixed.fixed.map((x) => x.subject)).not.toContain(other);
    expect(await linksOf(other)).toEqual([]);
  });

  it('a revoked channel with a client that is not revoked: reported; --fix revokes the client', async () => {
    await s.pool.query(
      `update channels set status = 'revoked', revoked_at = now() where slug = 'argonauts'`,
    );
    await s.pool.query(
      `update channel_sources set status = 'suspended' where channel_id = (select id from channels where slug = 'argonauts')`,
    );
    const f = await only('revoked_channel_client_not_revoked');
    expect(f.subject).toBe(integrator);
    const fixed = await reconcile(ctx, { fix: true });
    expect(fixed.fixed).toEqual([
      { code: 'revoked_channel_client_not_revoked', subject: integrator },
    ]);
    expect(
      (
        await s.pool.query(
          'select status from client_profiles where client_id = $1',
          [integrator],
        )
      ).rows[0].status,
    ).toBe('revoked');
    // Also when the profile says revoked but the AS client is still enabled.
    await s.pool.query(
      `update as_oauth_client set disabled = false where "clientId" = $1`,
      [integrator],
    );
    expect((await codes()).codes).toEqual(
      expect.arrayContaining(['revoked_channel_client_not_revoked']),
    );
  });

  it('a revoked channel whose source is still active: reported; --fix suspends the source', async () => {
    await s.pool.query(
      `update channel_sources set status = 'active' where channel_id = (select id from channels where slug = 'argonauts')`,
    );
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
    expect(await only('revoked_channel_source_not_suspended')).toMatchObject({
      subject: 'argonauts',
    });
    const fixed = await reconcile(ctx, { fix: true });
    expect(fixed.fixed).toEqual([
      { code: 'revoked_channel_source_not_suspended', subject: 'argonauts' },
    ]);
    expect(fixed.drift).toBe(0);
    expect(
      (await t.auditSince(s.pool, 0))
        .filter((a) => a.action === 'reconcile.fix')
        .at(-1)!.client_id,
    ).toBeNull();
  });

  it('an active channel without an active source: reported, never fixed', async () => {
    await s.pool.query(
      `update channel_sources set status = 'suspended' where channel_id = (select id from channels where slug = 'argonauts')`,
    );
    expect(await only('active_channel_without_active_source')).toMatchObject({
      subject: 'argonauts',
      fix: null,
    });
    expect((await reconcile(ctx, { fix: true })).fixed).toEqual([]);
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
      fix: null,
    });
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
    r = await reconcile(ctx);
    expect(r.drift).toBe(0);
    expect(r.findings.map((f) => f.subject).sort()).toEqual(
      [integrator, waiting.clientId].sort(),
    );
  });
});
