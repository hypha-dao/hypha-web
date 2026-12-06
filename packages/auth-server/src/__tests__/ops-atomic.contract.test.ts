import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as h from '../testing/harness';
import * as t from '../testing/ops';
import {
  activateChannel,
  addSource,
  classifyClient,
  createChannel,
  createClient,
  reactivateChannel,
  reactivateClient,
  reconcile,
  renameChannel,
  revokeChannel,
  revokeClient,
  rotateClient,
  suspendChannel,
  suspendClient,
  type OpsContext,
} from '../ops';

/**
 * #2781 PR 3: each command is one transaction. With a failure forced after the command's last
 * statement (the `beforeCommit` seam), nothing it wrote is left: the control-plane tables, the
 * audit trail and the authorization-server rows are exactly as before.
 */
const run = h.TEST_DB_URL ? describe : describe.skip;
const SECRET = 'ops-atomic-test-secret-'.padEnd(48, 'x');
const CONN = 'postgresql://u:pw@h.example.test/db';

run('every command is atomic', () => {
  let s: h.Harness;
  let ctx: OpsContext;
  let failing: OpsContext;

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
  });
  afterAll(async () => {
    await t.resetOps(s).catch(() => undefined);
    await s.pool.end();
  });

  /** A scenario with a pending channel, an active one with clients and tokens, and a suspended client. */
  async function scenario() {
    await createChannel(ctx, { slug: 'pending-one', displayName: 'Pending' });
    await createChannel(ctx, { slug: 'live-one', displayName: 'Live' });
    await addSource(ctx, {
      channelSlug: 'live-one',
      secret: CONN,
      level: 'L1',
    });
    await addSource(ctx, {
      channelSlug: 'pending-one',
      secret: CONN,
      level: 'L1',
    });
    await activateChannel(ctx, { slug: 'live-one' });
    const secretClient = await createClient(ctx, {
      channelSlug: 'live-one',
      kind: 'integrator',
      auth: 'secret',
      displayName: 'S',
      redirectUris: [t.REDIRECT],
      resources: [t.API],
    });
    const sleeper = await createClient(ctx, {
      channelSlug: 'live-one',
      kind: 'integrator',
      auth: 'public',
      displayName: 'P',
      redirectUris: [t.REDIRECT],
      resources: [t.API],
    });
    await suspendClient(ctx, { clientId: sleeper.clientId });
    await s.pool.query(
      `insert into as_user (id, name, email, "emailVerified") values ($1, 'x', 'x@example.org', true) on conflict do nothing`,
      [h.PERSON],
    );
    await s.pool.query(
      `insert into as_oauth_refresh_token (id, token, "clientId", "userId", "expiresAt", "createdAt", scopes)
       values ('rt', 'rt', $1, $2, now() + interval '1 day', now(), '[]'::jsonb)`,
      [secretClient.clientId, h.PERSON],
    );
    return { secretClient: secretClient.clientId, sleeper: sleeper.clientId };
  }

  it('a forced failure leaves nothing behind, for every command', async () => {
    const { secretClient, sleeper } = await scenario();
    const commands: Record<string, () => Promise<unknown>> = {
      'channel create': () =>
        createChannel(failing, { slug: 'fresh', displayName: 'Fresh' }),
      'channel rename': () =>
        renameChannel(failing, { slug: 'pending-one', newSlug: 'renamed' }),
      'channel activate': () =>
        activateChannel(failing, { slug: 'pending-one' }),
      'channel suspend': () => suspendChannel(failing, { slug: 'live-one' }),
      'channel revoke': () => revokeChannel(failing, { slug: 'live-one' }),
      'client create': () =>
        createClient(failing, {
          channelSlug: 'live-one',
          kind: 'integrator',
          auth: 'secret',
          displayName: 'New',
          redirectUris: [t.REDIRECT],
          resources: [t.API],
        }),
      'client rotate': () => rotateClient(failing, { clientId: secretClient }),
      'client suspend': () =>
        suspendClient(failing, { clientId: secretClient }),
      'client reactivate': () =>
        reactivateClient(failing, { clientId: sleeper }),
      'client revoke': () => revokeClient(failing, { clientId: secretClient }),
      'client classify': () =>
        classifyClient(failing, {
          clientId: secretClient,
          kind: 'white_label',
          displayName: 'Other',
        }),
      'add-source': () =>
        addSource(failing, {
          channelSlug: 'pending-one',
          secret: CONN,
          level: 'L1',
          environment: 'staging',
        }),
    };
    for (const [name, command] of Object.entries(commands)) {
      const before = await t.snapshot(s.pool);
      await expect(command(), name).rejects.toThrow('forced failure');
      expect(await t.snapshot(s.pool), name).toBe(before);
    }
    // reactivate of a channel needs a suspended one.
    await suspendChannel(ctx, { slug: 'live-one' });
    const before = await t.snapshot(s.pool);
    await expect(
      reactivateChannel(failing, { slug: 'live-one' }),
    ).rejects.toThrow('forced failure');
    expect(await t.snapshot(s.pool)).toBe(before);
  });

  it('reconcile --fix is one transaction too', async () => {
    const { secretClient } = await scenario();
    // A repairable finding: the profile says suspended, the AS client is still enabled.
    await s.pool.query(
      `update client_profiles set status = 'suspended' where client_id = $1`,
      [secretClient],
    );
    const before = await t.snapshot(s.pool);
    await expect(reconcile(failing, { fix: true })).rejects.toThrow(
      'forced failure',
    );
    expect(await t.snapshot(s.pool)).toBe(before);
  });

  it('a failure in the middle (the audit insert refused) also rolls the whole command back', async () => {
    await scenario();
    const before = await t.snapshot(s.pool);
    // An actor outside the audit CHECK makes the last statement fail after the others ran.
    const badActor = { ...ctx, actor: '   ' };
    await expect(
      createChannel(badActor, { slug: 'half', displayName: 'Half' }),
    ).rejects.toBeTruthy();
    await expect(
      createClient(badActor, {
        channelSlug: 'live-one',
        kind: 'integrator',
        auth: 'secret',
        displayName: 'Half',
        redirectUris: [t.REDIRECT],
        resources: [t.API],
      }),
    ).rejects.toBeTruthy();
    await expect(
      revokeChannel(badActor, { slug: 'live-one' }),
    ).rejects.toBeTruthy();
    expect(await t.snapshot(s.pool)).toBe(before);
  });
});
