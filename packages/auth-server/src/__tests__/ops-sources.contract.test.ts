import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { parseKeyring } from '@hypha-platform/core/secrets/server';
import * as h from '../testing/harness';
import * as t from '../testing/ops';
import {
  OpsError,
  activateChannel,
  addSource,
  checkSource,
  createChannel,
  createOpsSecretStore,
  type OpsContext,
} from '../ops';

/** #2781 PR 3 on a real database: add-source, encrypted secrets, audited secret reads. */
const run = h.TEST_DB_URL ? describe : describe.skip;
const SECRET = 'ops-sources-test-secret-'.padEnd(48, 'x');
const CONN =
  'postgresql://owner_role:Sup3r-pw-9@ep-quiet-lake.example.test/channel_db?sslmode=require';

run('sources and secrets', () => {
  let s: h.Harness;
  let ctx: OpsContext;
  let mark: number;
  const refused = async (p: Promise<unknown>, code: string) => {
    const error = await p.then(
      () => null,
      (e) => e,
    );
    expect(error).toBeInstanceOf(OpsError);
    expect((error as OpsError).code).toBe(code);
  };
  const source = async (slug: string, environment = 'production') =>
    (
      await s.pool.query(
        `select s.* from channel_sources s join channels c on c.id = s.channel_id where c.slug = $1 and s.environment = $2`,
        [slug, environment],
      )
    ).rows[0];

  beforeAll(async () => {
    s = await h.makeServer({
      AUTH_SERVER_SECRET: SECRET,
      AUTH_SERVER_RESOURCES: `${t.API},${t.MCP}`,
    });
  });
  beforeEach(async () => {
    await t.resetOps(s);
    ctx = t.opsContext(s);
    await createChannel(ctx, { slug: 'argonauts', displayName: 'Argonauts' });
    mark = await t.auditMark(s.pool);
  });
  afterAll(async () => {
    await t.resetOps(s).catch(() => undefined);
    await s.pool.end();
  });

  it('stores the connection string encrypted, the registry row only names it', async () => {
    const added = await addSource(ctx, {
      channelSlug: 'argonauts',
      secret: CONN,
      level: 'L1',
      region: 'aws-eu-central-1',
      schemaVersion: '0113',
    });
    const row = await source('argonauts');
    expect(row).toMatchObject({
      status: 'active',
      level: 'L1',
      provider: 'neon',
      environment: 'production',
      region: 'aws-eu-central-1',
      schema_version: '0113',
    });
    expect(row.secret_ref).toBe(added.secretRef);
    expect(row.secret_ref).toMatch(/^enc:[0-9a-f-]{36}$/);
    const secrets = (await s.pool.query('select * from control_plane_secrets'))
      .rows;
    expect(secrets).toHaveLength(1);
    expect(secrets[0]).toMatchObject({ tier: 'app', key_id: 'app1' });
    // Nothing readable anywhere: not the host, the role, the password, in any table of the control plane.
    const everything = JSON.stringify([
      secrets,
      (await s.pool.query('select * from channel_sources')).rows,
      (await s.pool.query('select * from control_plane_audit')).rows,
    ]);
    for (const piece of [
      'Sup3r-pw-9',
      'owner_role',
      'ep-quiet-lake',
      'channel_db',
    ])
      expect(everything).not.toContain(piece);
    const audit = await t.auditSince(s.pool, mark);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: 'source.add',
      source_id: added.sourceId,
    });
    expect(audit[0]!.detail).toMatchObject({
      environment: 'production',
      level: 'L1',
      tier: 'app',
      keyId: 'app1',
      status: 'active',
    });
  });

  it('reads it back with the right key, audited; the wrong key is refused and leaves no read on record', async () => {
    await addSource(ctx, {
      channelSlug: 'argonauts',
      secret: CONN,
      level: 'L1',
    });
    const row = await source('argonauts');
    mark = await t.auditMark(s.pool);
    const store = createOpsSecretStore(ctx, {
      channelId: row.channel_id,
      sourceId: row.id,
    });
    expect(await store.resolve(row.secret_ref, 'test-read')).toBe(CONN);
    const audit = await t.auditSince(s.pool, mark);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: 'secret.read',
      actor: 'test-ops',
      channel_id: row.channel_id,
      source_id: row.id,
    });
    expect(audit[0]!.detail).toMatchObject({
      reason: 'test-read',
      scheme: 'enc',
      tier: 'app',
    });
    expect(JSON.stringify(audit)).not.toContain('Sup3r-pw-9');

    const strangerKeys = { ...ctx, keyrings: t.testKeyrings() };
    await expect(
      createOpsSecretStore(strangerKeys).resolve(row.secret_ref, 'x'),
    ).rejects.toMatchObject({ code: 'decrypt_failed' });
    expect(await t.auditSince(s.pool, mark)).toHaveLength(1);
    // The request path holds the app key only: it reads app-tier, never ops-tier.
    const requestPath = { ...ctx, keyrings: { app: ctx.keyrings.app } };
    expect(
      await createOpsSecretStore(requestPath).resolve(row.secret_ref, 'r'),
    ).toBe(CONN);
    await createChannel(ctx, { slug: 'ops-held', displayName: 'Ops' });
    await addSource(ctx, {
      channelSlug: 'ops-held',
      secret: CONN,
      level: 'L2',
      tier: 'ops',
    });
    const opsRow = await source('ops-held');
    await expect(
      createOpsSecretStore(requestPath).resolve(opsRow.secret_ref, 'r'),
    ).rejects.toMatchObject({ code: 'keyring_missing' });
    expect(
      await createOpsSecretStore(ctx).resolve(opsRow.secret_ref, 'ops'),
    ).toBe(CONN);
  });

  it('a copied ciphertext does not decrypt under another id', async () => {
    await addSource(ctx, {
      channelSlug: 'argonauts',
      secret: CONN,
      level: 'L1',
    });
    const row = await source('argonauts');
    const id = row.secret_ref.slice(4);
    const copy = '00000000-0000-4000-8000-000000000001';
    await s.pool.query(
      `insert into control_plane_secrets (id, tier, key_id, payload) select $2, tier, key_id, payload from control_plane_secrets where id = $1`,
      [id, copy],
    );
    await expect(
      createOpsSecretStore(ctx).resolve(`enc:${copy}`, 'x'),
    ).rejects.toMatchObject({ code: 'decrypt_failed' });
  });

  it('refuses a bad secret, level, environment, tier without a key, L0 outside Hypha, and a second source for the same environment', async () => {
    const before = await t.snapshot(s.pool);
    const add = (over: Record<string, unknown>) =>
      addSource(ctx, {
        channelSlug: 'argonauts',
        secret: CONN,
        level: 'L1',
        ...over,
      } as never);
    await refused(add({ secret: 'not a url' }), 'invalid');
    await refused(add({ secret: 'https://example.org/db' }), 'invalid');
    await refused(add({ level: 'L9' }), 'invalid');
    await refused(add({ environment: 'Prod!' }), 'invalid');
    await refused(add({ provider: 'rds' }), 'invalid');
    await refused(add({ status: 'retired' }), 'invalid');
    await refused(add({ tier: 'root' }), 'invalid');
    await refused(add({ level: 'L0' }), 'invalid');
    await refused(
      addSource(
        {
          ...ctx,
          keyrings: {
            app: null,
            ops: parseKeyring(`o:${Buffer.alloc(32, 7).toString('base64')}`),
          },
        },
        { channelSlug: 'argonauts', secret: CONN, level: 'L1' },
      ),
      'invalid',
    );
    await refused(
      addSource(ctx, { channelSlug: 'missing', secret: CONN, level: 'L1' }),
      'not_found',
    );
    expect(await t.snapshot(s.pool)).toBe(before);
    await add({});
    await refused(add({}), 'conflict');
    expect(
      (
        await s.pool.query(
          'select count(*)::int as n from control_plane_secrets',
        )
      ).rows[0].n,
    ).toBe(1); // the failed second one left no secret
    await add({ environment: 'staging', status: 'provisioning' });
    expect((await source('argonauts', 'staging')).status).toBe('provisioning');
  });

  it("a source has a purpose: 'main' by default; another purpose is a second source of the same environment (PR 4)", async () => {
    const add = (over: Record<string, unknown>) =>
      addSource(ctx, {
        channelSlug: 'argonauts',
        secret: CONN,
        level: 'L1',
        ...over,
      } as never);
    await refused(add({ purpose: 'Main!' }), 'invalid');
    await refused(add({ purpose: '' }), 'invalid');
    await add({});
    expect((await source('argonauts', 'production')).purpose).toBe('main');
    const mark = await t.auditMark(s.pool);
    await add({ purpose: 'matrix' });
    await refused(add({ purpose: 'matrix' }), 'conflict');
    const { rows } = await s.pool.query(
      `select s.purpose from channel_sources s join channels c on c.id = s.channel_id
        where c.slug = 'argonauts' and s.environment = 'production' order by 1`,
    );
    expect(rows.map((r) => r.purpose)).toEqual(['main', 'matrix']);
    const added = (await t.auditSince(s.pool, mark)).filter(
      (event) => event.action === 'source.add',
    );
    expect(added).toMatchObject([{ detail: { purpose: 'matrix' } }]);
  });

  it('checks a source: reads the secret (audited), connects, reports ok, never the string', async () => {
    await addSource(ctx, {
      channelSlug: 'argonauts',
      secret: h.TEST_DB_URL!,
      level: 'L1',
    });
    mark = await t.auditMark(s.pool);
    const result = await checkSource(ctx, { channelSlug: 'argonauts' });
    expect(result).toMatchObject({ ok: true, stage: 'ok' });
    const audit = await t.auditSince(s.pool, mark);
    expect(audit.map((a) => a.action)).toEqual(['secret.read', 'source.check']);
    expect(audit[0]!.detail).toMatchObject({
      reason: 'source.check',
      scheme: 'enc',
    });
    expect(audit[1]!.detail).toMatchObject({ ok: true, stage: 'ok' });
    // Only the allowed fields, whatever the test database is called.
    expect(Object.keys(result).sort()).toEqual(
      ['environment', 'ok', 'sourceId', 'stage'].sort(),
    );
    expect(Object.keys(audit[1]!.detail as object).sort()).toEqual(
      ['code', 'environment', 'ok', 'stage'].sort(),
    );
  });

  it('a connection string with a malformed escape fails the check cleanly and is audited', async () => {
    await addSource(ctx, {
      channelSlug: 'argonauts',
      secret: 'postgresql://u:bad%FFpw@127.0.0.1:1/none',
      level: 'L1',
    });
    const result = await checkSource(ctx, { channelSlug: 'argonauts' });
    expect(result).toMatchObject({ ok: false, stage: 'connect' });
    const audit = await t.auditSince(s.pool, mark);
    expect(audit.map((a) => a.action)).toContain('source.check');
    expect(JSON.stringify([result, audit])).not.toContain('bad%FFpw');
  });

  it('an ops-tier source does not let a channel go active (the request path cannot read it)', async () => {
    await addSource(ctx, {
      channelSlug: 'argonauts',
      secret: CONN,
      level: 'L1',
      tier: 'ops',
    });
    await refused(activateChannel(ctx, { slug: 'argonauts' }), 'state');
    await addSource(ctx, {
      channelSlug: 'argonauts',
      secret: CONN,
      level: 'L1',
      environment: 'staging',
    });
    await activateChannel(ctx, { slug: 'argonauts' });
  });

  it('reports a failed connection by stage and code only', async () => {
    await addSource(ctx, {
      channelSlug: 'argonauts',
      secret: 'postgresql://u:topsecretpw@127.0.0.1:1/none',
      level: 'L1',
    });
    mark = await t.auditMark(s.pool);
    const result = await checkSource(ctx, { channelSlug: 'argonauts' });
    // Only the driver's short code, never its message (which names the address and port).
    expect(result).toMatchObject({
      ok: false,
      stage: 'connect',
      code: 'ECONNREFUSED',
    });
    const after = await t.auditSince(s.pool, mark);
    expect(after.at(-1)!.detail).toMatchObject({
      stage: 'connect',
      code: 'ECONNREFUSED',
    });
    const dump = JSON.stringify([result, after]);
    expect(dump).not.toContain('topsecretpw');
    expect(dump).not.toContain('127.0.0.1');
    await refused(
      checkSource(ctx, { channelSlug: 'argonauts', environment: 'staging' }),
      'not_found',
    );
    const wrongKey = await checkSource(
      { ...ctx, keyrings: t.testKeyrings() },
      { channelSlug: 'argonauts' },
    );
    expect(wrongKey).toMatchObject({
      ok: false,
      stage: 'secret',
      code: 'decrypt_failed',
    });
  });

  it("checks Hypha's own env: source, and refuses an env name outside the database variables", async () => {
    const ok = await checkSource(
      { ...ctx, env: { DEFAULT_DB_URL: h.TEST_DB_URL } },
      { channelSlug: 'hypha' },
    );
    expect(ok).toMatchObject({ ok: true });
    const missing = await checkSource(ctx, { channelSlug: 'hypha' });
    expect(missing).toMatchObject({
      ok: false,
      stage: 'secret',
      code: 'env_missing',
    });
    // A variable outside the database names is refused even when it has a value, without connecting.
    // Only the production row is changed, and put back whatever the assertions do.
    const ref = `update channel_sources set secret_ref = $1
        where environment = 'production' and channel_id = (select id from channels where slug = 'hypha')`;
    await s.pool.query(ref, ['env:SOME_API_KEY']);
    try {
      const outside = await checkSource(
        { ...ctx, env: { SOME_API_KEY: h.TEST_DB_URL } },
        { channelSlug: 'hypha' },
      );
      expect(outside).toMatchObject({
        ok: false,
        stage: 'secret',
        code: 'env_not_allowed',
      });
    } finally {
      await s.pool.query(ref, ['env:DEFAULT_DB_URL']);
    }
  });
});
