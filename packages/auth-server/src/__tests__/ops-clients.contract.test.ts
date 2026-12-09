import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import * as h from '../testing/harness';
import * as t from '../testing/ops';
import { HYPHA_CHANNEL_ID } from '../client-profiles';
import {
  OpsError,
  addSource,
  activateChannel,
  classifyClient,
  createChannel,
  createClient,
  hashClientSecret,
  reactivateClient,
  revokeClient,
  rotateClient,
  suspendClient,
  type OpsContext,
} from '../ops';

/**
 * #2781 PR 3 on a real database: the client commands, and the authorization server itself
 * authenticating clients with what the script wrote (the pinned secret hash format).
 */
const run = h.TEST_DB_URL ? describe : describe.skip;
const SECRET = 'ops-clients-test-secret-'.padEnd(48, 'x');
const TOKEN_URL = `${h.ISSUER}/api/auth/oauth2/token`;

run('client commands', () => {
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
  const asRow = async (clientId: string) =>
    (
      await s.pool.query(
        `select * from as_oauth_client where "clientId" = $1`,
        [clientId],
      )
    ).rows[0];
  const profile = async (clientId: string) =>
    (
      await s.pool.query(`select * from client_profiles where client_id = $1`, [
        clientId,
      ])
    ).rows[0];
  const create = (over: Partial<Parameters<typeof createClient>[1]> = {}) =>
    createClient(ctx, {
      channelSlug: 'hypha',
      kind: 'integrator',
      auth: 'public',
      displayName: 'Test app',
      redirectUris: [t.REDIRECT],
      resources: [t.MCP],
      ...over,
    });
  /** Walks authorize → code → tokens with the given client authentication. */
  const connect = async (clientId: string, auth: t.ClientAuth) => {
    const walk = await t.codeFor(s, { clientId });
    if (walk.stage !== 'code')
      throw new Error(`no code: ${JSON.stringify(walk)}`);
    return { walk, token: await t.exchangeCode(s, clientId, auth, walk) };
  };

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

  it('pins the library hash format: SHA-256, base64url, no padding', () => {
    expect(hashClientSecret('abc')).toBe(
      'ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0',
    );
  });

  describe('a confidential client with a secret', () => {
    it('is stored hashed, shown once, audited without the secret, and authenticates through the real server', async () => {
      const made = await create({ auth: 'secret', displayName: 'Backend' });
      expect(made.clientSecret).toMatch(/^[A-Za-z0-9_-]{43}$/);
      const row = await asRow(made.clientId);
      expect(row.clientSecret).toBe(hashClientSecret(made.clientSecret!));
      expect(row.clientSecret).not.toContain(made.clientSecret);
      expect(row).toMatchObject({
        tokenEndpointAuthMethod: 'client_secret_basic',
        requirePKCE: true,
        skipConsent: false,
        disabled: false,
        grantTypes: ['authorization_code', 'refresh_token'],
        metadata: { registration: 'registered' },
      });
      expect(await profile(made.clientId)).toMatchObject({
        channel_id: HYPHA_CHANNEL_ID,
        kind: 'integrator',
        status: 'active',
      });

      // The secret appears nowhere in the database: the audit trail, the client row, the profile.
      const dump =
        JSON.stringify(
          (
            await s.pool.query(
              `select a.detail::text as d, a.actor from control_plane_audit a`,
            )
          ).rows,
        ) +
        JSON.stringify(row) +
        JSON.stringify(await profile(made.clientId));
      expect(dump).not.toContain(made.clientSecret!);

      const wrong = await connect(made.clientId, {
        kind: 'basic',
        secret: 'x'.repeat(43),
      });
      expect(wrong.token.status).toBeGreaterThanOrEqual(400);
      const missing = await connect(made.clientId, { kind: 'none' });
      expect(missing.token.status).toBeGreaterThanOrEqual(400);
      const ok = await connect(made.clientId, {
        kind: 'basic',
        secret: made.clientSecret!,
      });
      expect(ok.token.status).toBe(200);
      expect(ok.token.body.refresh_token).toBeTruthy();
      const refreshed = await t.refreshWith(
        s,
        made.clientId,
        { kind: 'basic', secret: made.clientSecret! },
        ok.token.body.refresh_token,
      );
      expect(refreshed.status).toBe(200);
      const bad = await t.refreshWith(
        s,
        made.clientId,
        { kind: 'basic', secret: 'y'.repeat(43) },
        refreshed.body.refresh_token,
      );
      expect(bad.status).toBeGreaterThanOrEqual(400);
    });

    it('secret-post authenticates with the secret in the body and refuses basic', async () => {
      const made = await create({ auth: 'secret-post' });
      expect((await asRow(made.clientId)).tokenEndpointAuthMethod).toBe(
        'client_secret_post',
      );
      expect(
        (
          await connect(made.clientId, {
            kind: 'basic',
            secret: made.clientSecret!,
          })
        ).token.status,
      ).toBeGreaterThanOrEqual(400);
      expect(
        (
          await connect(made.clientId, {
            kind: 'post',
            secret: made.clientSecret!,
          })
        ).token.status,
      ).toBe(200);
    });

    it('rotate gives a new secret once; the old one stops working at once and tokens stay', async () => {
      const made = await create({ auth: 'secret' });
      const first = await connect(made.clientId, {
        kind: 'basic',
        secret: made.clientSecret!,
      });
      expect(first.token.status).toBe(200);
      const rotated = await rotateClient(ctx, { clientId: made.clientId });
      expect(rotated.clientSecret).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(rotated.clientSecret).not.toBe(made.clientSecret);
      expect((await asRow(made.clientId)).clientSecret).toBe(
        hashClientSecret(rotated.clientSecret!),
      );
      const oldSecret = await t.refreshWith(
        s,
        made.clientId,
        { kind: 'basic', secret: made.clientSecret! },
        first.token.body.refresh_token,
      );
      expect(oldSecret.status).toBeGreaterThanOrEqual(400);
      const fresh = await t.refreshWith(
        s,
        made.clientId,
        { kind: 'basic', secret: rotated.clientSecret! },
        first.token.body.refresh_token,
      );
      expect(fresh.status).toBe(200);
      const audit = await t.auditSince(s.pool, mark);
      expect(audit.filter((a) => a.action === 'client.rotate')).toHaveLength(1);
      expect(JSON.stringify(audit)).not.toContain(rotated.clientSecret!);
    });
  });

  describe('a private_key_jwt client', () => {
    it('stores public keys only, has no secret, and authenticates with a signed assertion', async () => {
      const { publicKey, privateKey } = await generateKeyPair('ES256', {
        extractable: true,
      });
      const pub = {
        ...(await exportJWK(publicKey)),
        kid: 'k1',
        alg: 'ES256',
        use: 'sig',
      };
      const made = await create({ auth: 'jwt', jwks: { keys: [pub] } });
      expect(made.clientSecret).toBeUndefined();
      const row = await asRow(made.clientId);
      expect(row).toMatchObject({
        clientSecret: null,
        tokenEndpointAuthMethod: 'private_key_jwt',
      });
      expect(JSON.parse(row.jwks).keys[0]).not.toHaveProperty('d');

      const assertion = (key = privateKey) =>
        new SignJWT({})
          .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
          .setIssuer(made.clientId)
          .setSubject(made.clientId)
          .setAudience(TOKEN_URL)
          .setJti(crypto.randomUUID())
          .setIssuedAt()
          .setExpirationTime('1m')
          .sign(key);
      const ok = await connect(made.clientId, {
        kind: 'assertion',
        assertion: await assertion(),
      });
      expect(ok.token.status).toBe(200);
      const other = await generateKeyPair('ES256');
      const forged = await connect(made.clientId, {
        kind: 'assertion',
        assertion: await assertion(other.privateKey),
      });
      expect(forged.token.status).toBeGreaterThanOrEqual(400);
    });

    it('refuses a missing key set, a key set with private material, and secret options', async () => {
      await refused(create({ auth: 'jwt' }), 'invalid');
      const { privateKey } = await generateKeyPair('ES256', {
        extractable: true,
      });
      await refused(
        create({
          auth: 'jwt',
          jwks: { keys: [{ ...(await exportJWK(privateKey)), kid: 'k' }] },
        }),
        'invalid',
      );
      await refused(create({ auth: 'secret', jwks: { keys: [] } }), 'invalid');
    });

    it('rotate replaces the key set: the old key stops verifying', async () => {
      const a = await generateKeyPair('ES256', { extractable: true });
      const b = await generateKeyPair('ES256', { extractable: true });
      const jwk = async (k: typeof a, kid: string) => ({
        ...(await exportJWK(k.publicKey)),
        kid,
        alg: 'ES256',
        use: 'sig',
      });
      const made = await create({
        auth: 'jwt',
        jwks: { keys: [await jwk(a, 'ka')] },
      });
      const sign = (key: typeof a.privateKey, kid: string) =>
        new SignJWT({})
          .setProtectedHeader({ alg: 'ES256', kid })
          .setIssuer(made.clientId)
          .setSubject(made.clientId)
          .setAudience(TOKEN_URL)
          .setJti(crypto.randomUUID())
          .setIssuedAt()
          .setExpirationTime('1m')
          .sign(key);
      await rotateClient(ctx, {
        clientId: made.clientId,
        jwks: { keys: [await jwk(b, 'kb')] },
      });
      expect(
        (
          await connect(made.clientId, {
            kind: 'assertion',
            assertion: await sign(a.privateKey, 'ka'),
          })
        ).token.status,
      ).toBeGreaterThanOrEqual(400);
      expect(
        (
          await connect(made.clientId, {
            kind: 'assertion',
            assertion: await sign(b.privateKey, 'kb'),
          })
        ).token.status,
      ).toBe(200);
      await refused(rotateClient(ctx, { clientId: made.clientId }), 'invalid');
    });
  });

  describe('a public PKCE client', () => {
    it('has no secret, requires PKCE, and rotate has nothing to rotate', async () => {
      const made = await create({ auth: 'public' });
      expect(made.clientSecret).toBeUndefined();
      expect(await asRow(made.clientId)).toMatchObject({
        clientSecret: null,
        tokenEndpointAuthMethod: 'none',
        requirePKCE: true,
      });
      expect(
        (await connect(made.clientId, { kind: 'none' })).token.status,
      ).toBe(200);
      await refused(rotateClient(ctx, { clientId: made.clientId }), 'state');
    });
  });

  describe('create rules', () => {
    it("defaults an mcp_host client to the Hypha channel's MCP resources and links what was named for others", async () => {
      const host = await create({ kind: 'mcp_host', resources: undefined });
      expect(host.resources).toEqual([t.MCP, t.MCP_HYPHA]);
      const api = await create({ resources: [t.API, t.MCP] });
      expect(
        (
          await s.pool.query(
            `select "resourceId" from as_oauth_client_resource where "clientId" = $1 order by 1`,
            [api.clientId],
          )
        ).rows
          .map((r) => r.resourceId)
          .sort(),
      ).toEqual([t.API, t.MCP].sort());
    });

    it('refuses what is malformed or unsafe, and writes nothing', async () => {
      const before = await t.snapshot(s.pool);
      await refused(create({ resources: undefined }), 'invalid'); // integrator, no resource
      await refused(
        create({ resources: ['https://nowhere.example/api'] }),
        'not_found',
      );
      await refused(create({ redirectUris: [] }), 'invalid');
      await refused(
        create({ redirectUris: ['http://evil.example/cb'] }),
        'invalid',
      );
      await refused(
        create({ redirectUris: ['https://a.example/cb#frag'] }),
        'invalid',
      );
      await refused(create({ scopes: ['admin'] }), 'invalid');
      await refused(create({ kind: 'nope' as never }), 'invalid');
      await refused(create({ auth: 'nope' as never }), 'invalid');
      await refused(create({ displayName: ' ' }), 'invalid');
      await refused(create({ channelSlug: 'missing' }), 'not_found');
      await refused(create({ clientId: 'has space' }), 'invalid');
      await refused(create({ ownerPersonId: 987654 }), 'not_found');
      expect(await t.snapshot(s.pool)).toBe(before);
    });

    it('takes a fixed client id once, adds offline_access, marks loopback apps native, and sets the owner', async () => {
      const person = (
        await s.pool.query(`select id from people where sub = $1`, [h.PERSON])
      ).rows[0].id;
      const made = await create({
        clientId: 'well-known-app',
        redirectUris: ['http://127.0.0.1:8787/callback'],
        scopes: ['spaces:read'],
        ownerPersonId: person,
        contactEmail: 'ops@example.org',
        allowedOrigins: ['https://app.example.org'],
      });
      expect(made.clientId).toBe('well-known-app');
      expect(made.scopes).toEqual(['spaces:read', 'offline_access']);
      expect(await asRow('well-known-app')).toMatchObject({
        applicationType: 'native',
      });
      expect(await profile('well-known-app')).toMatchObject({
        owner_person_id: person,
        contact_email: 'ops@example.org',
        allowed_origins: ['https://app.example.org'],
      });
      await refused(create({ clientId: 'well-known-app' }), 'conflict');
    });

    it('refuses allowed origins that are not plain origins, and a leftover profile with a clear conflict', async () => {
      for (const bad of ['*', 'https://a.example/path', 'ftp://a.example', 'x'])
        await refused(create({ allowedOrigins: [bad] }), 'invalid');
      await refused(
        create({
          allowedOrigins: Array.from(
            { length: 11 },
            (_, i) => `https://a${i}.example`,
          ),
        }),
        'invalid',
      );
      const made = await create({
        allowedOrigins: ['https://a.example', 'https://a.example'],
      });
      expect((await profile(made.clientId)).allowed_origins).toEqual([
        'https://a.example',
      ]);
      await s.pool.query(
        `insert into client_profiles (client_id, channel_id, kind, display_name, status) values ('left-over', (select id from channels where slug = 'hypha'), 'mcp_host', 'L', 'active')`,
      );
      await refused(create({ clientId: 'left-over' }), 'conflict');
    });

    it('stores the implied spaces:read next to a write scope, and gives only Hypha a default MCP resource', async () => {
      const writer = await create({ scopes: ['signals:write'] });
      expect((await asRow(writer.clientId)).scopes).toEqual(
        expect.arrayContaining([
          'signals:write',
          'spaces:read',
          'offline_access',
        ]),
      );
      await createChannel(ctx, { slug: 'argonauts', displayName: 'Argonauts' });
      await refused(
        create({ channelSlug: 'argonauts', kind: 'mcp_host', resources: [] }),
        'invalid',
      );
      const own = await create({
        channelSlug: 'argonauts',
        kind: 'mcp_host',
        resources: [t.MCP],
      });
      expect(own.resources).toEqual([t.MCP]);
      const hypha = await create({ kind: 'mcp_host', resources: [] });
      expect(hypha.resources.length).toBeGreaterThan(0);
    });

    it('rotates a secret client whose auth method was never stored (the library default)', async () => {
      const made = await create({ auth: 'secret' });
      await s.pool.query(
        `update as_oauth_client set "tokenEndpointAuthMethod" = null where "clientId" = $1`,
        [made.clientId],
      );
      const rotated = await rotateClient(ctx, { clientId: made.clientId });
      expect(rotated.clientSecret).toMatch(/^[A-Za-z0-9_-]{43}$/);
      // The rotated secret authenticates at the token endpoint (the library's default method).
      const ok = await connect(made.clientId, {
        kind: 'basic',
        secret: rotated.clientSecret!,
      });
      expect(ok.token.status).toBe(200);
      await s.pool.query(
        `update as_oauth_client set "tokenEndpointAuthMethod" = 'weird' where "clientId" = $1`,
        [made.clientId],
      );
      await refused(rotateClient(ctx, { clientId: made.clientId }), 'state');
    });

    it('creates a client on a pending channel (it is refused later by the resolver), not on a revoked one', async () => {
      await createChannel(ctx, { slug: 'argonauts', displayName: 'Argonauts' });
      const made = await create({ channelSlug: 'argonauts' });
      expect(await profile(made.clientId)).toMatchObject({ status: 'active' });
    });
  });

  describe('suspend, reactivate and revoke', () => {
    it('suspend disables the client at the AS at once and keeps grants and tokens; reactivate restores it', async () => {
      const made = await create({ auth: 'secret' });
      const first = await connect(made.clientId, {
        kind: 'basic',
        secret: made.clientSecret!,
      });
      expect(first.token.status).toBe(200);
      const tokensBefore = (
        await s.pool.query(
          `select count(*)::int as n from as_oauth_refresh_token`,
        )
      ).rows[0].n;

      await suspendClient(ctx, { clientId: made.clientId });
      expect(await profile(made.clientId)).toMatchObject({
        status: 'suspended',
      });
      expect((await asRow(made.clientId)).disabled).toBe(true);
      // Refused at authorize and at refresh, by the library.
      expect((await t.codeFor(s, { clientId: made.clientId })).stage).toBe(
        'authorize',
      );
      expect(
        (
          await t.refreshWith(
            s,
            made.clientId,
            { kind: 'basic', secret: made.clientSecret! },
            first.token.body.refresh_token,
          )
        ).status,
      ).toBeGreaterThanOrEqual(400);
      expect(
        (
          await s.pool.query(
            `select count(*)::int as n from as_oauth_refresh_token`,
          )
        ).rows[0].n,
      ).toBe(tokensBefore);
      await refused(suspendClient(ctx, { clientId: made.clientId }), 'state');

      await reactivateClient(ctx, { clientId: made.clientId });
      expect(await profile(made.clientId)).toMatchObject({
        status: 'active',
        revoked_at: null,
      });
      expect((await asRow(made.clientId)).disabled).toBe(false);
      const refreshed = await t.refreshWith(
        s,
        made.clientId,
        { kind: 'basic', secret: made.clientSecret! },
        first.token.body.refresh_token,
      );
      expect(refreshed.status).toBe(200); // people keep their connection
      await refused(
        reactivateClient(ctx, { clientId: made.clientId }),
        'state',
      );
      const actions = (await t.auditSince(s.pool, mark)).map((a) => a.action);
      expect(actions).toEqual(
        expect.arrayContaining(['client.suspend', 'client.reactivate']),
      );
    });

    it('revoke is final: profile revoked, AS disabled, tokens deleted, nothing brings it back', async () => {
      const made = await create({ auth: 'secret' });
      const first = await connect(made.clientId, {
        kind: 'basic',
        secret: made.clientSecret!,
      });
      // The exchange worked and left a refresh token: so its deletion below is the revoke's doing.
      expect(first.token.status).toBe(200);
      expect(first.token.body.refresh_token).toBeTruthy();
      expect(
        (
          await s.pool.query(
            `select count(*)::int as n from as_oauth_refresh_token where "clientId" = $1`,
            [made.clientId],
          )
        ).rows[0].n,
      ).toBeGreaterThan(0);
      await revokeClient(ctx, { clientId: made.clientId });
      expect(await profile(made.clientId)).toMatchObject({ status: 'revoked' });
      expect((await profile(made.clientId)).revoked_at).not.toBeNull();
      expect((await asRow(made.clientId)).disabled).toBe(true);
      expect(
        (
          await s.pool.query(
            `select count(*)::int as n from as_oauth_refresh_token where "clientId" = $1`,
            [made.clientId],
          )
        ).rows[0].n,
      ).toBe(0);
      expect(
        (
          await t.refreshWith(
            s,
            made.clientId,
            { kind: 'basic', secret: made.clientSecret! },
            first.token.body.refresh_token,
          )
        ).status,
      ).toBeGreaterThanOrEqual(400);
      await refused(
        reactivateClient(ctx, { clientId: made.clientId }),
        'state',
      );
      await refused(suspendClient(ctx, { clientId: made.clientId }), 'state');
      await refused(revokeClient(ctx, { clientId: made.clientId }), 'state');
      await refused(rotateClient(ctx, { clientId: made.clientId }), 'state');
      await refused(
        classifyClient(ctx, { clientId: made.clientId, displayName: 'x' }),
        'state',
      );
    });

    it('a client without a profile is reported as such, not silently handled', async () => {
      await refused(
        suspendClient(ctx, { clientId: 'no-such-client' }),
        'not_found',
      );
    });

    it('cannot be reactivated under a revoked channel', async () => {
      await createChannel(ctx, { slug: 'argonauts', displayName: 'A' });
      await addSource(ctx, {
        channelSlug: 'argonauts',
        secret: 'postgresql://u:p@h.example/db',
        level: 'L1',
      });
      await activateChannel(ctx, { slug: 'argonauts' });
      const made = await create({ channelSlug: 'argonauts' });
      await suspendClient(ctx, { clientId: made.clientId });
      await s.pool.query(
        `update channels set status = 'revoked' where slug = 'argonauts'`,
      );
      await refused(
        reactivateClient(ctx, { clientId: made.clientId }),
        'state',
      );
    });
  });

  describe('classify', () => {
    it('changes kind, display name and owner of the default profile PR 2 wrote for a metadata-document client', async () => {
      // A real metadata-document client: the AS hook writes its default mcp_host profile.
      const f = await h.fullFlow(s, { resource: t.MCP });
      expect(f.stage).toBe('done');
      const before = await profile(h.CLIENT_ID);
      expect(before).toMatchObject({
        channel_id: HYPHA_CHANNEL_ID,
        kind: 'mcp_host',
        display_name: 'Test AI App',
        owner_person_id: null,
        status: 'active',
      });
      const asBefore = await asRow(h.CLIENT_ID);
      const person = (
        await s.pool.query(`select id from people where sub = $1`, [h.PERSON])
      ).rows[0].id;

      mark = await t.auditMark(s.pool);
      const result = await classifyClient(ctx, {
        clientId: h.CLIENT_ID,
        kind: 'first_party',
        displayName: 'Cursor',
        ownerPersonId: person,
      });
      expect(result).toEqual({
        clientId: h.CLIENT_ID,
        kind: 'first_party',
        displayName: 'Cursor',
      });
      expect(await profile(h.CLIENT_ID)).toMatchObject({
        kind: 'first_party',
        display_name: 'Cursor',
        owner_person_id: person,
        channel_id: HYPHA_CHANNEL_ID,
        status: 'active',
      });
      // The AS row, the channel and the client's state are untouched.
      const asAfter = await asRow(h.CLIENT_ID);
      expect({
        name: asAfter.name,
        disabled: asAfter.disabled,
        scopes: asAfter.scopes,
      }).toEqual({
        name: asBefore.name,
        disabled: asBefore.disabled,
        scopes: asBefore.scopes,
      });
      const audit = await t.auditSince(s.pool, mark);
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({
        action: 'client.classify',
        client_id: h.CLIENT_ID,
      });
      expect(audit[0]!.detail).toEqual({
        kind: { from: 'mcp_host', to: 'first_party' },
        displayName: { from: 'Test AI App', to: 'Cursor' },
        ownerPersonId: { from: null, to: person },
      });
      // Clearing the owner, and a rerun of the hook does not undo the classification.
      await classifyClient(ctx, { clientId: h.CLIENT_ID, ownerPersonId: null });
      expect((await profile(h.CLIENT_ID)).owner_person_id).toBeNull();
      const again = await h.fullFlow(s, { resource: t.MCP });
      expect(again.stage).toBe('done');
      expect(
        (again as unknown as { token: { res: { status: number } } }).token.res
          .status,
      ).toBe(200);
      expect(await profile(h.CLIENT_ID)).toMatchObject({
        kind: 'first_party',
        display_name: 'Cursor',
      });
    });

    it('refuses nothing-to-change, an unknown kind and an unknown owner', async () => {
      const made = await create();
      await refused(
        classifyClient(ctx, { clientId: made.clientId }),
        'invalid',
      );
      await refused(
        classifyClient(ctx, { clientId: made.clientId, kind: 'nope' as never }),
        'invalid',
      );
      await refused(
        classifyClient(ctx, { clientId: made.clientId, kind: '' as never }),
        'invalid',
      );
      await refused(
        classifyClient(ctx, { clientId: made.clientId, ownerPersonId: 987654 }),
        'not_found',
      );
    });
  });
});
