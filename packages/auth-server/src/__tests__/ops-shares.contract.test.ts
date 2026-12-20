import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as h from '../testing/harness';
import * as t from '../testing/ops';
import { HYPHA_CHANNEL_ID } from '../client-profiles';
import {
  activateChannel,
  addInclusion,
  addSource,
  createChannel,
  createShare,
  endShare,
  listShares,
  reconcile,
  removeInclusion,
  renameChannel,
  revokeChannel,
  suspendChannel,
  type OpsContext,
} from '../ops';
import { runCli } from '../ops/cli';

/** #2785: sharing between channels on a real database, one table and one set of commands per side. */
const run = h.TEST_DB_URL ? describe : describe.skip;
const SECRET = 'ops-shares-test-secret-'.padEnd(48, 'x');
const CONN = 'postgresql://u:pw@h.example.test/db';
const SHARE = { channelSlug: 'hypha', withSlug: 'argonauts' };
const INCLUSION = { channelSlug: 'argonauts', fromSlug: 'hypha' };

run('shares and inclusions', () => {
  let s: h.Harness;
  let ctx: OpsContext;
  let argonauts: string;

  const shares = async () =>
    (await s.pool.query('select * from channel_shares order by created_at'))
      .rows;
  const inclusions = async () =>
    (await s.pool.query('select * from channel_inclusions order by created_at'))
      .rows;
  /** The violated constraint of a direct write, or null when it is accepted. */
  const violated = async (text: string, values: unknown[]) => {
    try {
      await s.pool.query(text, values);
      return null;
    } catch (error) {
      return (error as { constraint?: string }).constraint ?? 'unknown';
    }
  };

  beforeAll(async () => {
    s = await h.makeServer({
      AUTH_SERVER_SECRET: SECRET,
      AUTH_SERVER_RESOURCES: `${t.API},${t.MCP}`,
    });
  });
  beforeEach(async () => {
    await t.resetOps(s);
    ctx = t.opsContext(s);
    argonauts = (
      await createChannel(ctx, { slug: 'argonauts', displayName: 'Argonauts' })
    ).id;
    await addSource(ctx, {
      channelSlug: 'argonauts',
      secret: CONN,
      level: 'L1',
    });
    await activateChannel(ctx, { slug: 'argonauts' });
  });
  afterAll(async () => {
    await t.resetOps(s).catch(() => undefined);
    await s.pool.end();
  });

  it('share create and end write the sharing side only, with an audit row each', async () => {
    await addInclusion(ctx, INCLUSION);
    const otherSide = await inclusions();
    const mark = await t.auditMark(s.pool);

    expect(await createShare(ctx, SHARE)).toEqual({
      channel: 'hypha',
      other: 'argonauts',
      status: 'active',
      changed: true,
    });
    expect(await shares()).toMatchObject([
      {
        channel_id: HYPHA_CHANNEL_ID,
        shared_with_channel_id: argonauts,
        scope_ceiling: ['spaces:read'],
        status: 'active',
        ended_at: null,
      },
    ]);
    expect(await inclusions()).toEqual(otherSide);

    expect(await endShare(ctx, SHARE)).toMatchObject({
      status: 'ended',
      changed: true,
    });
    const [ended] = await shares();
    expect(ended.status).toBe('ended');
    expect(ended.ended_at).toBeInstanceOf(Date);
    expect(await inclusions()).toEqual(otherSide);

    expect(await t.auditSince(s.pool, mark)).toMatchObject([
      {
        action: 'share.create',
        actor: 'test-ops',
        channel_id: HYPHA_CHANNEL_ID,
        detail: {
          channel: 'hypha',
          with: 'argonauts',
          ceiling: ['spaces:read'],
          startedAgain: false,
        },
      },
      {
        action: 'share.end',
        channel_id: HYPHA_CHANNEL_ID,
        detail: { channel: 'hypha', with: 'argonauts' },
      },
    ]);
  });

  it('include add and remove write the receiving side only, with an audit row each', async () => {
    await createShare(ctx, SHARE);
    const otherSide = await shares();
    const mark = await t.auditMark(s.pool);

    expect(await addInclusion(ctx, INCLUSION)).toEqual({
      channel: 'argonauts',
      other: 'hypha',
      status: 'active',
      changed: true,
    });
    expect(await inclusions()).toMatchObject([
      {
        channel_id: argonauts,
        included_channel_id: HYPHA_CHANNEL_ID,
        status: 'active',
        ended_at: null,
      },
    ]);
    expect(await shares()).toEqual(otherSide);

    expect(await removeInclusion(ctx, INCLUSION)).toMatchObject({
      status: 'ended',
      changed: true,
    });
    const [ended] = await inclusions();
    expect(ended.status).toBe('ended');
    expect(ended.ended_at).toBeInstanceOf(Date);
    expect(await shares()).toEqual(otherSide);

    expect(await t.auditSince(s.pool, mark)).toMatchObject([
      {
        action: 'include.add',
        channel_id: argonauts,
        detail: { channel: 'argonauts', from: 'hypha', startedAgain: false },
      },
      {
        action: 'include.remove',
        channel_id: argonauts,
        detail: { channel: 'argonauts', from: 'hypha' },
      },
    ]);
  });

  it('repeating a command changes nothing; a side that ended starts again on the same row', async () => {
    for (const [start, end, rows, action] of [
      [
        () => createShare(ctx, SHARE),
        () => endShare(ctx, SHARE),
        shares,
        'share.create',
      ],
      [
        () => addInclusion(ctx, INCLUSION),
        () => removeInclusion(ctx, INCLUSION),
        inclusions,
        'include.add',
      ],
    ] as const) {
      await start();
      const [first] = await rows();
      for (const repeat of [start, end]) {
        if (repeat === end) await end();
        const before = await t.snapshot(s.pool);
        expect((await repeat()).changed).toBe(false);
        expect(await t.snapshot(s.pool)).toBe(before);
      }
      const mark = await t.auditMark(s.pool);
      expect(await start()).toMatchObject({ status: 'active', changed: true });
      const again = await rows();
      expect(again).toHaveLength(1);
      expect(again[0]).toMatchObject({
        id: first.id,
        created_at: first.created_at,
        status: 'active',
        ended_at: null,
      });
      expect(await t.auditSince(s.pool, mark)).toMatchObject([
        { action, detail: { startedAgain: true } },
      ]);
    }
  });

  it('refuses a channel with itself, an unknown channel, a revoked one, and ending what never started', async () => {
    await createChannel(ctx, { slug: 'gone', displayName: 'Gone' });
    await revokeChannel(ctx, { slug: 'gone' });
    const before = await t.snapshot(s.pool);
    const refused: [() => Promise<unknown>, string][] = [
      [
        () => createShare(ctx, { channelSlug: 'hypha', withSlug: 'hypha' }),
        'invalid',
      ],
      [
        () => addInclusion(ctx, { channelSlug: 'hypha', fromSlug: 'hypha' }),
        'invalid',
      ],
      [
        () => createShare(ctx, { channelSlug: 'hypha', withSlug: 'nobody' }),
        'not_found',
      ],
      [
        () => createShare(ctx, { channelSlug: 'nobody', withSlug: 'hypha' }),
        'not_found',
      ],
      [
        () =>
          addInclusion(ctx, { channelSlug: 'argonauts', fromSlug: 'nobody' }),
        'not_found',
      ],
      [
        () => createShare(ctx, { channelSlug: 'hypha', withSlug: 'gone' }),
        'state',
      ],
      [
        () => addInclusion(ctx, { channelSlug: 'gone', fromSlug: 'hypha' }),
        'state',
      ],
      [() => endShare(ctx, SHARE), 'not_found'],
      [() => removeInclusion(ctx, INCLUSION), 'not_found'],
    ];
    for (const [command, code] of refused)
      await expect(command()).rejects.toMatchObject({ name: 'OpsError', code });
    expect(await t.snapshot(s.pool)).toBe(before);
  });

  it('a forced failure leaves nothing behind, for every command', async () => {
    const failing = {
      ...ctx,
      beforeCommit: () => {
        throw new Error('forced failure');
      },
    };
    const unchangedBy = async (command: () => Promise<unknown>) => {
      const before = await t.snapshot(s.pool);
      await expect(command()).rejects.toThrow('forced failure');
      expect(await t.snapshot(s.pool)).toBe(before);
    };
    await unchangedBy(() => createShare(failing, SHARE));
    await unchangedBy(() => addInclusion(failing, INCLUSION));
    await createShare(ctx, SHARE);
    await addInclusion(ctx, INCLUSION);
    await unchangedBy(() => endShare(failing, SHARE));
    await unchangedBy(() => removeInclusion(failing, INCLUSION));
    await unchangedBy(() => revokeChannel(failing, { slug: 'argonauts' }));
  });

  it('channel revoke ends both sides of every pair with that channel, and no other pair', async () => {
    await createChannel(ctx, { slug: 'third', displayName: 'Third' });
    await createShare(ctx, SHARE);
    await addInclusion(ctx, INCLUSION);
    await createShare(ctx, { channelSlug: 'argonauts', withSlug: 'third' });
    await addInclusion(ctx, { channelSlug: 'third', fromSlug: 'argonauts' });
    await createShare(ctx, { channelSlug: 'hypha', withSlug: 'third' });
    await addInclusion(ctx, { channelSlug: 'third', fromSlug: 'hypha' });
    // Already ended: not ended, or audited, a second time.
    const back = { channelSlug: 'argonauts', withSlug: 'hypha' };
    await createShare(ctx, back);
    await endShare(ctx, back);
    const mark = await t.auditMark(s.pool);

    expect(await revokeChannel(ctx, { slug: 'argonauts' })).toMatchObject({
      pairsEnded: 4,
    });
    expect((await listShares(ctx)).pairs).toMatchObject([
      { from: 'argonauts', to: 'hypha', share: 'ended', inclusion: 'none' },
      { from: 'argonauts', to: 'third', share: 'ended', inclusion: 'ended' },
      { from: 'hypha', to: 'argonauts', share: 'ended', inclusion: 'ended' },
      { from: 'hypha', to: 'third', share: 'active', inclusion: 'active' },
    ]);
    for (const row of [...(await shares()), ...(await inclusions())])
      expect(row.ended_at !== null).toBe(row.status === 'ended');

    // Each audit row is on the channel whose side ended, and says why.
    const audit = (await t.auditSince(s.pool, mark)).filter((row) =>
      /^(share|include)/.test(row.action),
    );
    expect(audit).toHaveLength(4);
    const via = 'channel.revoke';
    expect(audit).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: 'share.end',
          channel_id: HYPHA_CHANNEL_ID,
          detail: { channel: 'hypha', with: 'argonauts', via },
        }),
        expect.objectContaining({
          action: 'include.remove',
          channel_id: argonauts,
          detail: { channel: 'argonauts', from: 'hypha', via },
        }),
        expect.objectContaining({
          action: 'share.end',
          channel_id: argonauts,
          detail: { channel: 'argonauts', with: 'third', via },
        }),
        expect.objectContaining({
          action: 'include.remove',
          detail: { channel: 'third', from: 'argonauts', via },
        }),
      ]),
    );
  });

  it('two channels that share with each other can be revoked at once', async () => {
    await createChannel(ctx, { slug: 'third', displayName: 'Third' });
    for (const [a, b] of [
      ['argonauts', 'third'],
      ['third', 'argonauts'],
    ] as const) {
      await createShare(ctx, { channelSlug: a, withSlug: b });
      await addInclusion(ctx, { channelSlug: a, fromSlug: b });
    }
    const results = await Promise.all([
      revokeChannel(ctx, { slug: 'argonauts' }),
      revokeChannel(ctx, { slug: 'third' }),
    ]);
    expect(results[0].pairsEnded + results[1].pairsEnded).toBe(4);
    expect((await reconcile(ctx)).findings).toEqual([]);
  });

  it('both directions at once do not deadlock and write one row each', async () => {
    const back = { channelSlug: 'argonauts', withSlug: 'hypha' };
    const results = await Promise.all(
      [SHARE, back, SHARE, back].map((input) => createShare(ctx, input)),
    );
    expect(results.filter((r) => r.changed)).toHaveLength(2);
    expect(await shares()).toHaveLength(2);
  });

  it('the database refuses another ceiling, a self-pair, a second row, an unknown status and the slug "all"', async () => {
    const share = `insert into channel_shares (channel_id, shared_with_channel_id, scope_ceiling, status) values ($1, $2, $3::text[], $4)`;
    const read = ['spaces:read'];
    for (const ceiling of [
      [],
      ['signals:write'],
      ['spaces:read', 'signals:write'],
      ['spaces:read', 'spaces:read'],
      [null],
    ])
      expect(
        await violated(share, [HYPHA_CHANNEL_ID, argonauts, ceiling, 'active']),
        JSON.stringify(ceiling),
      ).toBe('channel_shares_scope_ceiling_check');
    expect(await violated(share, [argonauts, argonauts, read, 'active'])).toBe(
      'channel_shares_not_self_check',
    );
    expect(
      await violated(share, [HYPHA_CHANNEL_ID, argonauts, read, 'paused']),
    ).toBe('channel_shares_status_check');
    expect(
      await violated(share, [HYPHA_CHANNEL_ID, argonauts, read, 'active']),
    ).toBeNull();
    expect(
      await violated(share, [HYPHA_CHANNEL_ID, argonauts, read, 'ended']),
    ).toBe('channel_shares_pair_unique');

    const inclusion = `insert into channel_inclusions (channel_id, included_channel_id, status) values ($1, $2, $3)`;
    expect(await violated(inclusion, [argonauts, argonauts, 'active'])).toBe(
      'channel_inclusions_not_self_check',
    );
    expect(
      await violated(inclusion, [argonauts, HYPHA_CHANNEL_ID, 'paused']),
    ).toBe('channel_inclusions_status_check');
    expect(
      await violated(inclusion, [argonauts, HYPHA_CHANNEL_ID, 'active']),
    ).toBeNull();
    expect(
      await violated(inclusion, [argonauts, HYPHA_CHANNEL_ID, 'active']),
    ).toBe('channel_inclusions_pair_unique');

    expect(
      await violated(
        `insert into channels (slug, display_name) values ($1, 'All')`,
        ['all'],
      ),
    ).toBe('channels_slug_reserved_check');
  });

  it('both tables have row level security on and no policies', async () => {
    const { rows } = await s.pool.query(
      `select c.relname, c.relrowsecurity,
              (select count(*)::int from pg_policies p where p.tablename = c.relname) as policies
         from pg_class c where c.relname in ('channel_shares', 'channel_inclusions') order by 1`,
    );
    expect(rows).toEqual([
      { relname: 'channel_inclusions', relrowsecurity: true, policies: 0 },
      { relname: 'channel_shares', relrowsecurity: true, policies: 0 },
    ]);
  });

  it('no channel can be created as or renamed to "all"', async () => {
    await createChannel(ctx, { slug: 'fresh', displayName: 'Fresh' });
    for (const command of [
      () => createChannel(ctx, { slug: 'all', displayName: 'All' }),
      () => renameChannel(ctx, { slug: 'fresh', newSlug: 'all' }),
    ])
      await expect(command()).rejects.toMatchObject({
        code: 'invalid',
        message: 'slug "all" is reserved',
      });
  });

  it('a pair is effective only with both sides and both channels active, in one direction', async () => {
    const pair = async () => (await listShares(ctx)).pairs;
    expect(await pair()).toEqual([]);

    await addInclusion(ctx, INCLUSION);
    expect(await pair()).toEqual([
      {
        from: 'hypha',
        to: 'argonauts',
        share: 'none',
        ceiling: null,
        inclusion: 'active',
        effective: false,
        blockedBy: ['share none'],
      },
    ]);
    await createShare(ctx, SHARE);
    expect(await pair()).toEqual([
      {
        from: 'hypha',
        to: 'argonauts',
        share: 'active',
        ceiling: ['spaces:read'],
        inclusion: 'active',
        effective: true,
        blockedBy: [],
      },
    ]);
    // The other direction is a pair of its own: this inclusion does not complete it.
    await createShare(ctx, { channelSlug: 'argonauts', withSlug: 'hypha' });
    expect(await pair()).toMatchObject([
      { from: 'argonauts', to: 'hypha', effective: false },
      { from: 'hypha', to: 'argonauts', effective: true },
    ]);

    await suspendChannel(ctx, { slug: 'argonauts' });
    expect((await pair())[1]).toMatchObject({
      effective: false,
      blockedBy: ['channel "argonauts" suspended'],
    });
    await endShare(ctx, SHARE);
    await removeInclusion(ctx, INCLUSION);
    expect((await pair())[1]).toMatchObject({
      share: 'ended',
      inclusion: 'ended',
      blockedBy: [
        'share ended',
        'inclusion ended',
        'channel "argonauts" suspended',
      ],
    });
  });

  it('reconcile reports a side whose channel is not active: information while it can come back, drift once revoked', async () => {
    await createShare(ctx, SHARE);
    await addInclusion(ctx, INCLUSION);
    expect(await reconcile(ctx)).toEqual({ findings: [], drift: 0 });

    await suspendChannel(ctx, { slug: 'argonauts' });
    const suspended = await reconcile(ctx);
    expect(suspended.drift).toBe(0);
    expect(suspended.findings).toMatchObject([
      { code: 'share_channel_not_active', severity: 'info', subject: 'hypha' },
      {
        code: 'inclusion_channel_not_active',
        severity: 'info',
        subject: 'argonauts',
      },
    ]);

    // Revoke ends the rows itself, so only a hand edit leaves an active one.
    await revokeChannel(ctx, { slug: 'argonauts' });
    expect(await reconcile(ctx)).toEqual({ findings: [], drift: 0 });
    for (const table of ['channel_shares', 'channel_inclusions'])
      await s.pool.query(`update ${table} set status = 'active'`);
    const before = await t.snapshot(s.pool);
    const revoked = await reconcile(ctx);
    expect(await t.snapshot(s.pool)).toBe(before);
    expect(revoked.drift).toBe(2);
    expect(revoked.findings.map((f) => f.hint)).toEqual([
      'share end --channel hypha --with argonauts',
      'include remove --channel argonauts --from hypha',
    ]);

    // The hints work on a revoked channel, and ended rows are not reported.
    await endShare(ctx, SHARE);
    await removeInclusion(ctx, INCLUSION);
    expect(await reconcile(ctx)).toEqual({ findings: [], drift: 0 });
  });

  it('the command line runs every command; only the list works on a remote database without --yes', async () => {
    const exec = async (line: string, url = h.TEST_DB_URL!) => {
      const out: string[] = [];
      const err: string[] = [];
      const code = await runCli(
        line.split(' '),
        { OPS_DATABASE_URL: url, OPS_ACTOR: 'cli-test' },
        {
          out: (text) => void out.push(text),
          err: (text) => void err.push(text),
          readStdin: async () => '',
        },
        { pool: s.pool },
      );
      return { code, out: out.join('\n'), err: err.join('\n') };
    };
    const create = 'share create --channel hypha --with argonauts --yes';
    expect(await exec(create)).toMatchObject({
      code: 0,
      out: 'share of "hypha" with "argonauts": active',
    });
    expect((await exec(create)).out).toContain('(no change)');
    expect(
      (await exec('include add --channel argonauts --from hypha --yes')).out,
    ).toBe('inclusion of "hypha" in "argonauts": active');

    // The pool is injected, so the remote name is only what the --yes guard reads.
    const remote = 'postgresql://db.remote.example/app';
    expect(await exec('share list', remote)).toMatchObject({
      code: 0,
      out: 'hypha -> argonauts: share active (spaces:read), inclusion active, effective',
    });
    const guarded = await exec(
      'share end --channel hypha --with argonauts',
      remote,
    );
    expect(guarded.code).toBe(64);
    expect(guarded.err).toContain('add --yes');

    expect(
      (await exec('share end --channel hypha --with argonauts --yes')).code,
    ).toBe(0);
    expect(
      (await exec('include remove --channel argonauts --from hypha --yes'))
        .code,
    ).toBe(0);
    const listed = await exec('share list --json');
    expect(JSON.parse(listed.out).pairs).toMatchObject([
      { share: 'ended', inclusion: 'ended', effective: false },
    ]);

    const missing = await exec('share create --channel hypha --yes');
    expect(missing.code).toBe(1);
    expect(missing.err).toContain('--with is required');
    expect((await exec('share list extra')).code).toBe(64);
  });
});
