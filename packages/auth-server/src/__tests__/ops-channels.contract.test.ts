import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as h from '../testing/harness';
import * as t from '../testing/ops';
import { HYPHA_CHANNEL_ID } from '../client-profiles';
import {
  OpsError,
  activateChannel,
  addSource,
  createChannel,
  createClient,
  reactivateChannel,
  renameChannel,
  setChannelOnchainVotes,
  revokeChannel,
  suspendChannel,
  type OpsContext,
} from '../ops';

/**
 * #2781 PR 3 on a real database: the channel commands, their workflow rules (K120: in the
 * command, not in a trigger), the Hypha guard and the cascade revoke.
 */
const run = h.TEST_DB_URL ? describe : describe.skip;
const SECRET = 'ops-channels-test-secret-'.padEnd(48, 'x');
const SOURCE_URL =
  'postgresql://owner:pw-for-test@db.example.test/app?sslmode=require';

run('channel commands', () => {
  let s: h.Harness;
  let ctx: OpsContext;
  let mark: number;

  const status = async (slug: string) =>
    (await s.pool.query('select status from channels where slug = $1', [slug]))
      .rows[0]?.status;
  const refused = async (p: Promise<unknown>, code: string) => {
    const error = await p.then(
      () => null,
      (e) => e,
    );
    expect(error).toBeInstanceOf(OpsError);
    expect((error as OpsError).code).toBe(code);
    return error as OpsError;
  };
  const withSource = async (slug: string, over: Record<string, unknown> = {}) =>
    addSource(ctx, {
      channelSlug: slug,
      secret: SOURCE_URL,
      level: 'L1',
      ...over,
    });
  const clientOn = (channelSlug: string, name = 'App') =>
    createClient(ctx, {
      channelSlug,
      kind: 'integrator',
      auth: 'public',
      displayName: name,
      redirectUris: [t.REDIRECT],
      resources: [t.API],
    });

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
    mark = await t.auditMark(s.pool);
  });
  afterAll(async () => {
    await t.resetOps(s).catch(() => undefined);
    await s.pool.end();
  });

  it('creates a channel as pending and audits it; a repeated slug is a conflict', async () => {
    const created = await createChannel(ctx, {
      slug: 'argonauts',
      displayName: ' Argonauts ',
    });
    expect(created.status).toBe('pending');
    const row = (
      await s.pool.query(
        'select display_name, status, owner_person_id from channels where slug = $1',
        ['argonauts'],
      )
    ).rows[0];
    expect(row).toEqual({
      display_name: 'Argonauts',
      status: 'pending',
      owner_person_id: null,
    });
    const audit = await t.auditSince(s.pool, mark);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: 'channel.create',
      actor: 'test-ops',
      channel_id: created.id,
    });
    await refused(
      createChannel(ctx, { slug: 'argonauts', displayName: 'Again' }),
      'conflict',
    );
    await refused(
      createChannel(ctx, { slug: 'Bad Slug', displayName: 'x' }),
      'invalid',
    );
    await refused(
      createChannel(ctx, { slug: 'ok-slug', displayName: '   ' }),
      'invalid',
    );
    await refused(
      createChannel(ctx, {
        slug: 'ok-slug',
        displayName: 'x',
        ownerPersonId: 999999,
      }),
      'not_found',
    );
    expect(await status('ok-slug')).toBeUndefined();
  });

  it('activates only with an active source (any environment)', async () => {
    await createChannel(ctx, { slug: 'argonauts', displayName: 'Argonauts' });
    await refused(activateChannel(ctx, { slug: 'argonauts' }), 'state');
    await withSource('argonauts', { status: 'provisioning' });
    await refused(activateChannel(ctx, { slug: 'argonauts' }), 'state');
    await s.pool.query(`update channel_sources set status = 'active'`);
    expect(await status('argonauts')).toBe('pending');
    await activateChannel(ctx, { slug: 'argonauts' });
    expect(await status('argonauts')).toBe('active');
    const audit = await t.auditSince(s.pool, mark);
    const activation = audit.find((a) => a.action === 'channel.activate')!;
    expect(activation.source_id).not.toBeNull();
    await refused(activateChannel(ctx, { slug: 'argonauts' }), 'state');
    await refused(activateChannel(ctx, { slug: 'nope' }), 'not_found');
    // A sandbox-only channel can be active: which environment a request reads is the resolver's choice.
    await createChannel(ctx, { slug: 'stage-only', displayName: 'Stage' });
    await withSource('stage-only', { environment: 'staging' });
    await activateChannel(ctx, { slug: 'stage-only' });
    expect(await status('stage-only')).toBe('active');
    // An env: reference counts only with a name the secret store would resolve.
    await createChannel(ctx, { slug: 'by-env', displayName: 'By env' });
    await withSource('by-env');
    await s.pool.query(
      `update channel_sources set secret_ref = 'env:NOT_A_DATABASE_SECRET'
        where channel_id = (select id from channels where slug = 'by-env')`,
    );
    await refused(activateChannel(ctx, { slug: 'by-env' }), 'state');
    await s.pool.query(
      `update channel_sources set secret_ref = 'env:BY_ENV_DATABASE_URL'
        where channel_id = (select id from channels where slug = 'by-env')`,
    );
    await activateChannel(ctx, { slug: 'by-env' });
    expect(await status('by-env')).toBe('active');
  });

  it('suspend and reactivate change the channel status only', async () => {
    await createChannel(ctx, { slug: 'argonauts', displayName: 'Argonauts' });
    await withSource('argonauts');
    await refused(suspendChannel(ctx, { slug: 'argonauts' }), 'state'); // pending
    await activateChannel(ctx, { slug: 'argonauts' });
    const client = await clientOn('argonauts');
    const before = (
      await s.pool.query(
        `select p.status, c.disabled from client_profiles p join as_oauth_client c on c."clientId" = p.client_id`,
      )
    ).rows;
    await suspendChannel(ctx, { slug: 'argonauts' });
    expect(await status('argonauts')).toBe('suspended');
    expect(
      (
        await s.pool.query(
          `select p.status, c.disabled from client_profiles p join as_oauth_client c on c."clientId" = p.client_id`,
        )
      ).rows,
    ).toEqual(before);
    expect(
      (
        await s.pool.query(
          `select status from channel_sources where channel_id = (select id from channels where slug = 'argonauts')`,
        )
      ).rows[0].status,
    ).toBe('active');
    await refused(suspendChannel(ctx, { slug: 'argonauts' }), 'state');
    await refused(clientOn('argonauts', 'Second'), 'state'); // no new clients while suspended
    await refused(activateChannel(ctx, { slug: 'argonauts' }), 'state'); // reactivate is the way back
    await reactivateChannel(ctx, { slug: 'argonauts' });
    expect(await status('argonauts')).toBe('active');
    await refused(reactivateChannel(ctx, { slug: 'argonauts' }), 'state');
    const actions = (await t.auditSince(s.pool, mark)).map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining(['channel.suspend', 'channel.reactivate']),
    );
    expect(client.clientId).toBeTruthy();
  });

  it('a suspended channel cannot be reactivated without an active source', async () => {
    await createChannel(ctx, { slug: 'argonauts', displayName: 'Argonauts' });
    await withSource('argonauts');
    await activateChannel(ctx, { slug: 'argonauts' });
    await suspendChannel(ctx, { slug: 'argonauts' });
    await s.pool.query(`update channel_sources set status = 'suspended'`);
    await refused(reactivateChannel(ctx, { slug: 'argonauts' }), 'state');
  });

  it('a channel records its signal votes on chain unless it opts out, and the change is audited', async () => {
    await createChannel(ctx, { slug: 'argonauts', displayName: 'Argonauts' });
    const read = async () =>
      (
        await s.pool.query(
          `select publish_votes_onchain as on from channels where slug = 'argonauts'`,
        )
      ).rows[0].on;
    expect(await read()).toBe(true);
    await setChannelOnchainVotes(ctx, { slug: 'argonauts', enabled: false });
    expect(await read()).toBe(false);
    await setChannelOnchainVotes(ctx, { slug: 'argonauts', enabled: true });
    expect(await read()).toBe(true);
    const audit = await t.auditSince(s.pool, mark);
    expect(
      audit.filter((a) => a.action === 'channel.option').map((a) => a.detail),
    ).toEqual([
      { slug: 'argonauts', option: 'publish_votes_onchain', value: false },
      { slug: 'argonauts', option: 'publish_votes_onchain', value: true },
    ]);
    await refused(
      setChannelOnchainVotes(ctx, { slug: 'nobody', enabled: false }),
      'not_found',
    );
  });

  it('the slug changes only while pending, and no command moves a channel back to pending', async () => {
    await createChannel(ctx, { slug: 'argonauts', displayName: 'Argonauts' });
    await createChannel(ctx, { slug: 'taken', displayName: 'Taken' });
    await refused(
      renameChannel(ctx, { slug: 'argonauts', newSlug: 'taken' }),
      'conflict',
    );
    await refused(
      renameChannel(ctx, { slug: 'argonauts', newSlug: 'BAD' }),
      'invalid',
    );
    await renameChannel(ctx, { slug: 'argonauts', newSlug: 'argonauts-lab' });
    expect(await status('argonauts-lab')).toBe('pending');
    const audit = await t.auditSince(s.pool, mark);
    expect(audit.find((a) => a.action === 'channel.rename')!.detail).toEqual({
      from: 'argonauts',
      to: 'argonauts-lab',
    });

    await withSource('argonauts-lab');
    await activateChannel(ctx, { slug: 'argonauts-lab' });
    await refused(
      renameChannel(ctx, { slug: 'argonauts-lab', newSlug: 'other' }),
      'state',
    );
    await suspendChannel(ctx, { slug: 'argonauts-lab' });
    await refused(
      renameChannel(ctx, { slug: 'argonauts-lab', newSlug: 'other' }),
      'state',
    );
    await reactivateChannel(ctx, { slug: 'argonauts-lab' });
    await revokeChannel(ctx, { slug: 'argonauts-lab' });
    await refused(
      renameChannel(ctx, { slug: 'argonauts-lab', newSlug: 'other' }),
      'state',
    );
  });

  // Every channel command from every state, each pair its own test on a fresh channel put in that
  // state: the allowed ones reach their exact destination, the others are refused with `state`
  // and leave the channel where it was. None of them returns a channel to `pending`.
  const allowed = {
    active: ['suspend', 'revoke'],
    suspended: ['reactivate', 'revoke'],
    revoked: [],
  } as const;
  const destination: Record<string, string> = {
    suspend: 'suspended',
    reactivate: 'active',
    revoke: 'revoked',
  };
  const pairs = (['active', 'suspended', 'revoked'] as const).flatMap((state) =>
    (['activate', 'suspend', 'reactivate', 'rename', 'revoke'] as const).map(
      (name) => [state, name] as const,
    ),
  );
  it.each(pairs)('lifecycle: %s channel, %s', async (state, name) => {
    const slug = `walk-${state}-${name}`;
    await createChannel(ctx, { slug, displayName: slug });
    await withSource(slug);
    await activateChannel(ctx, { slug });
    if (state !== 'active') await suspendChannel(ctx, { slug });
    if (state === 'revoked') await revokeChannel(ctx, { slug });
    const commands = {
      activate: () => activateChannel(ctx, { slug }),
      suspend: () => suspendChannel(ctx, { slug }),
      reactivate: () => reactivateChannel(ctx, { slug }),
      rename: () => renameChannel(ctx, { slug, newSlug: `${slug}-x` }),
      revoke: () => revokeChannel(ctx, { slug }),
    };
    if ((allowed[state] as readonly string[]).includes(name)) {
      await commands[name]();
      expect(await status(slug)).toBe(destination[name]);
    } else {
      await refused(commands[name](), 'state');
      expect(await status(slug)).toBe(state); // refused: nothing moved
      expect(await status(`${slug}-x`)).toBeUndefined();
    }
  });

  it('refuses suspend, revoke and rename on the Hypha channel, and writes nothing', async () => {
    const before = await t.snapshot(s.pool);
    await refused(suspendChannel(ctx, { slug: 'hypha' }), 'forbidden');
    await refused(revokeChannel(ctx, { slug: 'hypha' }), 'forbidden');
    await refused(
      renameChannel(ctx, { slug: 'hypha', newSlug: 'hypha-2' }),
      'forbidden',
    );
    expect(await t.snapshot(s.pool)).toBe(before);
    expect(await status('hypha')).toBe('active');
    expect(
      (await s.pool.query('select id from channels where slug = $1', ['hypha']))
        .rows[0].id,
    ).toBe(HYPHA_CHANNEL_ID);
  });

  it('revoking a channel revokes its clients like client revoke, suspends its sources and keeps the data', async () => {
    await createChannel(ctx, { slug: 'argonauts', displayName: 'Argonauts' });
    await withSource('argonauts');
    await withSource('argonauts', {
      environment: 'staging',
      status: 'provisioning',
    });
    await activateChannel(ctx, { slug: 'argonauts' });
    const a = await clientOn('argonauts', 'A');
    const b = await clientOn('argonauts', 'B');
    const other = await createClient(ctx, {
      channelSlug: 'hypha',
      kind: 'integrator',
      auth: 'public',
      displayName: 'Hypha app',
      redirectUris: [t.REDIRECT],
      resources: [t.API],
    });
    // Tokens and a consent for A; a refresh token for the unrelated client.
    await s.pool.query(
      `insert into as_user (id, name, email, "emailVerified") values ($1, 'x', 'x@example.org', true) on conflict do nothing`,
      [h.PERSON],
    );
    for (const [client, n] of [
      [a.clientId, 'a'],
      [other.clientId, 'o'],
    ] as const) {
      await s.pool.query(
        `insert into as_oauth_refresh_token (id, token, "clientId", "userId", "expiresAt", "createdAt", scopes)
         values ($1, $1, $2, $3, now() + interval '1 day', now(), '[]'::jsonb)`,
        [`rt-${n}`, client, h.PERSON],
      );
      await s.pool.query(
        `insert into as_oauth_access_token (id, token, "clientId", "userId", "refreshId", "expiresAt", "createdAt", scopes)
         values ($1, $1, $2, $3, $4, now() + interval '1 day', now(), '[]'::jsonb)`,
        [`at-${n}`, client, h.PERSON, `rt-${n}`],
      );
    }
    await s.pool.query(
      `insert into as_oauth_consent (id, "clientId", "userId", scopes, "createdAt", "updatedAt") values ('c1', $1, $2, '[]'::jsonb, now(), now())`,
      [a.clientId, h.PERSON],
    );
    mark = await t.auditMark(s.pool);

    const result = await revokeChannel(ctx, { slug: 'argonauts' });
    expect(result.clients.sort()).toEqual([a.clientId, b.clientId].sort());
    expect(await status('argonauts')).toBe('revoked');
    const profiles = (
      await s.pool.query(
        `select client_id, status, revoked_at is not null as revoked from client_profiles order by client_id`,
      )
    ).rows;
    for (const id of [a.clientId, b.clientId])
      expect(profiles.find((p) => p.client_id === id)).toMatchObject({
        status: 'revoked',
        revoked: true,
      });
    expect(profiles.find((p) => p.client_id === other.clientId)).toMatchObject({
      status: 'active',
    });
    const disabled = (
      await s.pool.query(`select "clientId", disabled from as_oauth_client`)
    ).rows;
    expect(disabled.find((r) => r.clientId === a.clientId).disabled).toBe(true);
    // B has no tokens: it is disabled because it is a client of the channel, not because of them.
    expect(disabled.find((r) => r.clientId === b.clientId).disabled).toBe(true);
    expect(disabled.find((r) => r.clientId === other.clientId).disabled).toBe(
      false,
    );
    expect(
      (await s.pool.query(`select "clientId" from as_oauth_refresh_token`))
        .rows,
    ).toEqual([{ clientId: other.clientId }]);
    expect(
      (await s.pool.query(`select "clientId" from as_oauth_access_token`)).rows,
    ).toEqual([{ clientId: other.clientId }]);
    // Data is kept: the consent row, the clients and the source rows still exist (suspended).
    expect(
      (await s.pool.query(`select count(*)::int as n from as_oauth_consent`))
        .rows[0].n,
    ).toBe(1);
    expect(
      (
        await s.pool.query(
          `select status from channel_sources where channel_id = $1 order by environment`,
          [
            result &&
              (
                await s.pool.query('select id from channels where slug = $1', [
                  'argonauts',
                ])
              ).rows[0].id,
          ],
        )
      ).rows,
    ).toEqual([{ status: 'suspended' }, { status: 'suspended' }]);
    const audit = await t.auditSince(s.pool, mark);
    expect(
      audit
        .filter((x) => x.action === 'client.revoke')
        .map((x) => x.client_id)
        .sort(),
    ).toEqual([a.clientId, b.clientId].sort());
    expect(
      audit.find((x) => x.action === 'channel.revoke')!.detail,
    ).toMatchObject({ slug: 'argonauts', clients: 2, sourcesSuspended: 2 });
    // Final.
    await refused(revokeChannel(ctx, { slug: 'argonauts' }), 'state');
    await refused(reactivateChannel(ctx, { slug: 'argonauts' }), 'state');
    await refused(activateChannel(ctx, { slug: 'argonauts' }), 'state');
    await refused(clientOn('argonauts', 'C'), 'state');
    await refused(withSource('argonauts', { environment: 'preview' }), 'state');
  });

  it('revoking a pending channel with no clients works and is audited', async () => {
    await createChannel(ctx, { slug: 'never-used', displayName: 'Never used' });
    await revokeChannel(ctx, { slug: 'never-used' });
    expect(await status('never-used')).toBe('revoked');
    const audit = await t.auditSince(s.pool, mark);
    const row = audit.find((a) => a.action === 'channel.revoke')!;
    expect(row.channel_id).toBe(
      (await s.pool.query(`select id from channels where slug = 'never-used'`))
        .rows[0].id,
    );
  });

  it('revoke also finishes the authorization-server side of a client whose profile already says revoked', async () => {
    await createChannel(ctx, { slug: 'argonauts', displayName: 'Argonauts' });
    await withSource('argonauts');
    await activateChannel(ctx, { slug: 'argonauts' });
    const client = (await clientOn('argonauts')).clientId;
    // A half-done earlier revoke: profile revoked (with its time), the client still enabled.
    await s.pool.query(
      `update client_profiles set status = 'revoked', revoked_at = '2026-01-02T03:04:05Z' where client_id = $1`,
      [client],
    );
    await s.pool.query(
      `update as_oauth_client set disabled = false where "clientId" = $1`,
      [client],
    );
    await s.pool.query(
      `insert into as_user (id, name, email, "emailVerified") values ($1, 'x', 'x@example.org', true) on conflict do nothing`,
      [h.PERSON],
    );
    await s.pool.query(
      `insert into as_oauth_refresh_token (id, token, "clientId", "userId", "expiresAt", "createdAt", scopes)
       values ('rt-half', 'rt-half', $1, $2, now() + interval '1 day', now(), '[]'::jsonb)`,
      [client, h.PERSON],
    );
    await s.pool.query(
      `insert into as_oauth_access_token (id, token, "clientId", "userId", "refreshId", "expiresAt", "createdAt", scopes)
       values ('at-half', 'at-half', $1, $2, 'rt-half', now() + interval '1 day', now(), '[]'::jsonb)`,
      [client, h.PERSON],
    );
    await revokeChannel(ctx, { slug: 'argonauts' });
    for (const table of ['as_oauth_access_token', 'as_oauth_refresh_token'])
      expect(
        (
          await s.pool.query(`select 1 from ${table} where "clientId" = $1`, [
            client,
          ])
        ).rowCount,
      ).toBe(0);
    expect(
      (
        await s.pool.query(
          `select disabled from as_oauth_client where "clientId" = $1`,
          [client],
        )
      ).rows[0].disabled,
    ).toBe(true);
    // The original revocation time is kept.
    expect(
      (
        await s.pool.query(
          `select revoked_at from client_profiles where client_id = $1`,
          [client],
        )
      ).rows[0].revoked_at.toISOString(),
    ).toBe('2026-01-02T03:04:05.000Z');
  });
});
