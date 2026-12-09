import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as h from '../testing/harness';
import * as t from '../testing/ops';
import { runCli, type CliIo } from '../ops/cli';

/** #2781 PR 3: the command line, end to end against the throwaway database. */
const run = h.TEST_DB_URL ? describe : describe.skip;
const SECRET = 'ops-cli-test-secret-'.padEnd(48, 'x');
const CONN = 'postgresql://cli_role:cli-pw-4242@cli.example.test/cli_db';

run('ops command line', () => {
  let s: h.Harness;
  let env: Record<string, string | undefined>;

  function io(stdin = '') {
    const out: string[] = [];
    const err: string[] = [];
    const channel: CliIo = {
      out: (line) => void out.push(line),
      err: (line) => void err.push(line),
      readStdin: async () => stdin,
    };
    return { channel, out, err };
  }
  const exec = async (
    args: string[],
    stdin = '',
    extraEnv: Record<string, string | undefined> = {},
  ) => {
    const captured = io(stdin);
    // --yes: the throwaway database may not be on this computer; the confirmation guard has its own test.
    const code = await runCli(
      [...args, '--yes'],
      { ...env, ...extraEnv },
      captured.channel,
      { pool: s.pool },
    );
    return { code, out: captured.out.join('\n'), err: captured.err.join('\n') };
  };

  beforeAll(async () => {
    s = await h.makeServer({
      AUTH_SERVER_SECRET: SECRET,
      AUTH_SERVER_RESOURCES: `${t.API},${t.MCP}`,
    });
  });
  beforeEach(async () => {
    await t.resetOps(s);
    const keys = t.testKeyrings();
    env = {
      OPS_DATABASE_URL: h.TEST_DB_URL,
      AUTH_SERVER_RESOURCES: `${t.API},${t.MCP}`,
      CONTROL_PLANE_APP_KEYS: `app1:${keys
        .app!.keys.get('app1')!
        .toString('base64')}`,
      CONTROL_PLANE_OPS_KEYS: `ops1:${keys
        .ops!.keys.get('ops1')!
        .toString('base64')}`,
      OPS_ACTOR: 'cli-test',
    };
  });
  afterAll(async () => {
    await t.resetOps(s).catch(() => undefined);
    await s.pool.end();
  });

  it('runs a whole lifecycle; the client secret is printed once, to stdout, and nowhere else', async () => {
    // The audit table is append-only and survives resets: look only at the rows this test writes.
    const mark = await t.auditMark(s.pool);
    expect(
      (
        await exec([
          'channel',
          'create',
          '--slug',
          'argonauts',
          '--name',
          'Argonauts',
        ])
      ).code,
    ).toBe(0);
    const added = await exec(
      [
        'add-source',
        '--channel',
        'argonauts',
        '--level',
        'L1',
        '--secret-stdin',
      ],
      `${CONN}\n`,
    );
    expect(added.code).toBe(0);
    expect(added.out).toMatch(/source added \(active\)/);
    expect(added.out + added.err).not.toContain('cli-pw-4242');
    expect(
      (await exec(['channel', 'activate', '--slug', 'argonauts'])).code,
    ).toBe(0);

    const created = await exec([
      'client',
      'create',
      '--channel',
      'argonauts',
      '--kind',
      'integrator',
      '--auth',
      'secret',
      '--name',
      'Backend',
      '--redirect-uri',
      t.REDIRECT,
      '--resource',
      t.API,
    ]);
    expect(created.code).toBe(0);
    const secret = created.out.match(/client_secret: (\S+)/)![1]!;
    const clientId = created.out.match(/client_id:\s+(\S+)/)![1]!;
    expect(created.out.split(secret)).toHaveLength(2); // once in the output
    expect(created.err).not.toContain(secret);
    // Not in the audit trail, nor in any later command's output.
    const later = await exec(['client', 'suspend', '--client-id', clientId]);
    expect(later.out + later.err).not.toContain(secret);
    const rows = await t.auditSince(s.pool, mark);
    expect(rows.map((r) => r.action)).toEqual(
      expect.arrayContaining([
        'channel.create',
        'client.create',
        'client.suspend',
      ]),
    );
    for (const row of rows) expect(row.actor).toBe('cli-test'); // OPS_ACTOR
    const audit = JSON.stringify(rows);
    expect(audit).not.toContain(secret);
    expect(audit).not.toContain('cli-pw-4242');

    // A suspended client can be rotated (suspend, rotate, reactivate is the response to a leak).
    const rotated = await exec(['client', 'rotate', '--client-id', clientId]);
    expect(rotated.code).toBe(0);
    expect(rotated.out).toMatch(/client_secret: \S{43}/);
    expect(
      (await exec(['client', 'reactivate', '--client-id', clientId])).code,
    ).toBe(0);
    const json = await exec([
      'client',
      'rotate',
      '--client-id',
      clientId,
      '--json',
    ]);
    expect(JSON.parse(json.out.split('\n')[0]!)).toMatchObject({
      clientId,
      auth: 'secret',
    });

    expect(
      (
        await exec([
          'client',
          'classify',
          '--client-id',
          clientId,
          '--name',
          'Backend v2',
          '--kind',
          'white_label',
        ])
      ).out,
    ).toContain('white_label');
    const revoked = await exec(['channel', 'revoke', '--slug', 'argonauts']);
    expect(revoked.out).toContain('1 client(s) revoked, 1 source(s) suspended');
    const report = await exec(['reconcile']);
    expect(report.code).toBe(0);
    expect(report.out).toContain('0 drift');
  });

  it('prints the banner without credentials, and the usage when asked', async () => {
    const r = await exec(['reconcile']);
    const target = new URL(h.TEST_DB_URL!);
    expect(r.err).toContain(
      `target: ${target.hostname}${target.pathname}   actor: cli-test`,
    );
    expect(r.err).not.toContain('postgres:');
    expect((await exec(['--help'])).out).toContain('add-source');
  });

  it('refuses without a named database, for a remote one without --yes, and for unknown flags', async () => {
    const captured = io();
    expect(await runCli(['reconcile'], {}, captured.channel)).toBe(64);
    expect(captured.err.join('\n')).toContain('OPS_DATABASE_URL');
    const remote = io();
    expect(
      await runCli(
        ['channel', 'create', '--slug', 'x1', '--name', 'X'],
        { OPS_DATABASE_URL: 'postgresql://u:pw@db.remote.example/app' },
        remote.channel,
      ),
    ).toBe(64);
    expect(remote.err.join('\n')).toContain('add --yes');
    expect(remote.err.join('\n')).not.toContain('pw');
    expect((await exec(['channel', 'create', '--nope'])).code).toBe(64);
    expect((await exec(['bogus', 'thing'])).code).toBe(64);
    // A source is always added active: there is no way to add one as provisioning.
    expect(
      (
        await exec([
          'add-source',
          '--channel',
          'hypha',
          '--level',
          'L1',
          '--secret-stdin',
          '--status',
          'provisioning',
        ])
      ).code,
    ).toBe(64);
  });

  it('exits non-zero for refusals: 1 refused, 77 forbidden, 2 drift, 3 failed source check', async () => {
    const missing = await exec(['channel', 'create', '--slug', 'x1']);
    expect(missing).toMatchObject({ code: 1 });
    expect(missing.err).toContain('--name is required');
    expect((await exec(['channel', 'suspend', '--slug', 'hypha'])).code).toBe(
      77,
    );
    await s.pool.query(
      `insert into client_profiles (client_id, channel_id, kind, display_name, status) values ('ghost', (select id from channels where slug = 'hypha'), 'mcp_host', 'G', 'active')`,
    );
    const drift = await exec(['reconcile']);
    expect(drift.code).toBe(2);
    expect(drift.out).toContain('profile_without_client ghost');
    await s.pool.query(`delete from client_profiles where client_id = 'ghost'`);
    await exec(['channel', 'create', '--slug', 'x1', '--name', 'X']);
    await exec(
      [
        'add-source',
        '--channel',
        'x1',
        '--level',
        'L1',
        '--secret-env',
        'SOURCE_URL',
      ],
      '',
      { SOURCE_URL: 'postgresql://u:pw@127.0.0.1:1/none' },
    );
    expect((await exec(['source', 'check', '--channel', 'x1'])).code).toBe(3);
  });

  it('the connection string comes from exactly one of stdin or an environment variable, never an argument', async () => {
    await exec(['channel', 'create', '--slug', 'x1', '--name', 'X']);
    const both = await exec([
      'add-source',
      '--channel',
      'x1',
      '--level',
      'L1',
      '--secret-stdin',
      '--secret-env',
      'SOURCE_URL',
    ]);
    expect(both.code).toBe(1);
    const none = await exec(['add-source', '--channel', 'x1', '--level', 'L1']);
    expect(none.code).toBe(1);
    expect(
      (
        await exec([
          'add-source',
          '--channel',
          'x1',
          '--level',
          'L1',
          '--secret',
          CONN,
        ])
      ).code,
    ).toBe(64);
    const empty = await exec([
      'add-source',
      '--channel',
      'x1',
      '--level',
      'L1',
      '--secret-env',
      'NOT_SET',
    ]);
    expect(empty.code).toBe(1);
  });

  it('--json keeps stdout to one document, even when the follow-up reconcile has findings', async () => {
    await exec(['channel', 'create', '--slug', 'x1', '--name', 'X']);
    const r = await exec([
      'client',
      'create',
      '--channel',
      'x1',
      '--kind',
      'integrator',
      '--auth',
      'public',
      '--name',
      'P',
      '--redirect-uri',
      t.REDIRECT,
      '--resource',
      t.API,
      '--json',
    ]);
    expect(r.code).toBe(0);
    expect(r.out.split(String.fromCharCode(10))).toHaveLength(1);
    expect(JSON.parse(r.out)).toMatchObject({ channel: 'x1' });
    // The follow-up report is on stderr, not dropped.
    expect(r.err).toContain('profile_on_inactive_channel');
  });

  it('refuses both owner flags, a host override in the URL, and a remote source check without --yes', async () => {
    const both = await exec([
      'client',
      'classify',
      '--client-id',
      'nobody',
      '--owner-person-id',
      '4',
      '--clear-owner',
    ]);
    expect(both.code).toBe(1);
    expect(both.err).toContain('not both');
    const sneaky = io();
    expect(
      await runCli(
        ['reconcile'],
        {
          OPS_DATABASE_URL: 'postgresql://u:pw@localhost/db?host=prod.example',
        },
        sneaky.channel,
      ),
    ).toBe(64);
    const remote = io();
    expect(
      await runCli(
        ['source', 'check', '--channel', 'hypha'],
        { OPS_DATABASE_URL: 'postgresql://u:pw@db.remote.example/app' },
        remote.channel,
      ),
    ).toBe(64);
    expect(remote.err.join('\n')).toContain('add --yes');
  });

  it('refuses an extra word before running anything', async () => {
    await exec(['channel', 'create', '--slug', 'x1', '--name', 'X']);
    const r = await exec(['channel', 'revoke', '--slug', 'x1', 'dry-run']);
    expect(r.code).toBe(64);
    expect(r.err).toContain('unexpected arguments');
    expect(r.err).not.toContain('dry-run'); // the extra word itself is never echoed
    expect(
      (await s.pool.query(`select status from channels where slug = 'x1'`))
        .rows[0].status,
    ).toBe('pending');
    expect((await exec(['reconcile', 'now'])).code).toBe(64);
  });

  it('a pasted connection string as an extra word is refused and not echoed; an empty --jwks-file is refused', async () => {
    const pasted = await exec(['reconcile', CONN]);
    expect(pasted.code).toBe(64);
    expect(pasted.err).toContain('1 extra word(s)');
    expect(pasted.err).not.toContain('cli-pw-4242');
    const rotate = await exec([
      'client',
      'rotate',
      '--client-id',
      'whoever',
      '--jwks-file=',
    ]);
    expect(rotate.code).toBe(1);
    expect(rotate.err).toContain('--jwks-file must name a file');
  });

  it('a malformed key variable is a controlled refusal, and source check also ends with the report', async () => {
    const bad = await exec(['reconcile'], '', {
      CONTROL_PLANE_APP_KEYS: 'not-a-keyring',
    });
    expect(bad.code).toBe(64);
    expect(bad.err).toContain('malformed');
    await s.pool.query(
      `insert into client_profiles (client_id, channel_id, kind, display_name, status) values ('ghost', (select id from channels where slug = 'hypha'), 'mcp_host', 'G', 'active')`,
    );
    const check = await exec(['source', 'check', '--channel', 'hypha'], '', {
      DEFAULT_DB_URL: h.TEST_DB_URL,
    });
    expect(check.code).toBe(0);
    expect(check.out).toContain('reconcile: 1 drift');
    await s.pool.query(`delete from client_profiles where client_id = 'ghost'`);
  });

  it('a command ends with a reconcile report when something is off, and its own exit code is unchanged', async () => {
    await s.pool.query(
      `insert into client_profiles (client_id, channel_id, kind, display_name, status) values ('ghost', (select id from channels where slug = 'hypha'), 'mcp_host', 'G', 'active')`,
    );
    const r = await exec(['channel', 'create', '--slug', 'x1', '--name', 'X']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('reconcile: 1 drift');
    await s.pool.query(`delete from client_profiles where client_id = 'ghost'`);
  });
});
