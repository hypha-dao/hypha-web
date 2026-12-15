import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  authorizeRequest,
  CHANNEL_REFUSAL_MESSAGES,
  createRateSlot,
  effectiveScopes,
  type AuthorizeDeps,
  type Surface,
} from '../authorize-request';
import { TEST_ISSUER, TEST_PERSON, createTestIssuer } from './test-issuer';

const AUDIENCE = 'https://mcp.example.com/mcp';
const HYPHA_ID = '8bab779e-6b85-41e9-b62b-b39bfcebebc5';
const surface: Surface = {
  audience: AUDIENCE,
  scope: 'spaces:read',
  resourceMetadataUrl:
    'https://mcp.example.com/.well-known/oauth-protected-resource/mcp',
};

let issuer: Awaited<ReturnType<typeof createTestIssuer>>;
beforeAll(async () => {
  issuer = await createTestIssuer();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

const request = (token?: string) =>
  new Request(AUDIENCE, {
    method: 'POST',
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });

function deps(over: Partial<AuthorizeDeps> = {}) {
  const order: string[] = [];
  const base: AuthorizeDeps = {
    config: { issuer: TEST_ISSUER, allowedPersonIds: new Set([TEST_PERSON]) },
    keys: issuer.keys as never,
    resolve: async () => {
      order.push('resolver');
      return {
        ok: true,
        caller: { kind: 'user', person: { id: 1 }, address: '0x1', via: {} },
      } as never;
    },
    resolveChannel: async () => {
      order.push('channel');
      return {
        ok: true,
        channelId: HYPHA_ID,
        slug: 'hypha',
        ceiling: ['spaces:read', 'offline_access'],
        publishVotesOnChain: true,
      };
    },
    // On Hypha the platform's person is the channel's. This step may add the person's row in
    // the channel (K155), so it must run only after every other check passed.
    bindPerson: async (caller) => {
      order.push('person');
      return { ok: true, caller: caller as never };
    },
    slot: {
      take: () => {
        order.push('slot');
        return { ok: true };
      },
    },
    ...over,
  };
  return { deps: base, order };
}

describe('authorizeRequest: guard, then resolver, then rate slot', () => {
  it('runs the three steps in that order for a valid token', async () => {
    const { deps: d, order } = deps();
    const r = await authorizeRequest(
      request(await issuer.sign(AUDIENCE)),
      surface,
      d,
    );
    expect(r.ok && r.access.kind).toBe('caller');
    expect(order).toEqual(['channel', 'resolver', 'person', 'slot']);
  });

  it.each([['no token', undefined, 401, 'invalid_request']])(
    '%s: 401 with the challenge and the metadata URL, before the resolver',
    async (_n, token, status, error) => {
      const { deps: d, order } = deps();
      const r = await authorizeRequest(request(token), surface, d);
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.response.status).toBe(status);
      const challenge = r.response.headers.get('www-authenticate') ?? '';
      expect(challenge).toContain(`error="${error}"`);
      expect(challenge).toContain(
        `resource_metadata="${surface.resourceMetadataUrl}"`,
      );
      expect(order).toEqual([]);
    },
  );

  it('a garbage bearer: 401 invalid_token, resolver and slot never run', async () => {
    const { deps: d, order } = deps();
    const r = await authorizeRequest(request('not-a-jwt'), surface, d);
    expect(r.ok === false && r.response.status).toBe(401);
    expect(order).toEqual([]);
  });

  it('a token for another audience is refused', async () => {
    const { deps: d, order } = deps();
    const r = await authorizeRequest(
      request(await issuer.sign('https://other.example.com/mcp')),
      surface,
      d,
    );
    expect(r.ok === false && r.response.status).toBe(401);
    expect(order).toEqual([]);
  });

  it('a missing scope: 403 insufficient_scope', async () => {
    const { deps: d } = deps();
    const r = await authorizeRequest(
      request(await issuer.sign(AUDIENCE, { scope: 'offline_access' })),
      surface,
      d,
    );
    expect(r.ok === false && r.response.status).toBe(403);
    expect(
      r.ok === false && r.response.headers.get('www-authenticate'),
    ).toContain('insufficient_scope');
  });

  it('a person off the allowlist is refused at once (checked on every request)', async () => {
    const { deps: d, order } = deps({
      config: {
        issuer: TEST_ISSUER,
        allowedPersonIds: new Set(['someone-else']),
      },
    });
    const r = await authorizeRequest(
      request(await issuer.sign(AUDIENCE)),
      surface,
      d,
    );
    expect(r.ok === false && r.response.status).toBe(403);
    expect(order).toEqual([]);
  });

  it("a person with no row on the channel is refused, in that channel's words, with no slot", async () => {
    const bindPerson = vi.fn(async (_caller: unknown, _channelId: string) => ({
      ok: false as const,
      code: 'no_profile' as const,
      message: 'You have not taken part in this substrate yet.',
    }));
    const { deps: d, order } = deps({ bindPerson });
    const r = await authorizeRequest(
      request(await issuer.sign(AUDIENCE)),
      surface,
      d,
    );
    expect(bindPerson).toHaveBeenCalledWith(expect.anything(), HYPHA_ID);
    expect(r).toMatchObject({
      ok: true,
      access: { kind: 'refused', refusal: { code: 'no_profile' } },
    });
    expect(order).not.toContain('slot');
  });

  it("a channel database that fails is a refusal, not an error, and its detail isn't logged", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { deps: d, order } = deps({
      bindPerson: async () => {
        throw new Error('relation "sentinel-table-9f3c" does not exist');
      },
    });
    const r = await authorizeRequest(
      request(await issuer.sign(AUDIENCE)),
      surface,
      d,
    );
    expect(r).toMatchObject({
      ok: true,
      access: { kind: 'refused', refusal: { code: 'source_unavailable' } },
    });
    expect(order).not.toContain('slot');
    // Only the allowed fields are logged: never the raw error, never its message.
    expect(warn).toHaveBeenCalledTimes(1);
    const args = warn.mock.calls[0]!;
    for (const arg of args) expect(arg).not.toBeInstanceOf(Error);
    expect(args[1]).toEqual({
      channelId: expect.any(String),
      name: 'Error',
      code: undefined,
    });
    expect(String(args[0])).not.toContain('sentinel-table-9f3c');
    warn.mockRestore();
  });

  it('no profile is a clear refusal, not a guest, and takes no slot', async () => {
    const { deps: d, order } = deps({
      resolve: async () => ({
        ok: false,
        code: 'no_profile',
        message: 'No profile.',
      }),
    });
    const r = await authorizeRequest(
      request(await issuer.sign(AUDIENCE)),
      surface,
      d,
    );
    expect(r).toMatchObject({
      ok: true,
      access: {
        kind: 'refused',
        refusal: { code: 'no_profile', message: 'No profile.' },
      },
    });
    expect(order).toEqual(['channel']);
  });

  it('a tripped limit is a refusal with retry info', async () => {
    let t = 0;
    const slot = createRateSlot({ limit: 1, windowMs: 60_000, now: () => t });
    const { deps: d } = deps({ slot });
    const token = await issuer.sign(AUDIENCE);
    expect((await authorizeRequest(request(token), surface, d)).ok).toBe(true);
    t = 10_000;
    const r = await authorizeRequest(request(token), surface, d);
    expect(r).toMatchObject({
      ok: true,
      access: {
        kind: 'refused',
        refusal: { code: 'rate_limited', retryAfterSeconds: 50 },
      },
    });
    t = 61_000;
    const again = await authorizeRequest(request(token), surface, d);
    expect(again.ok && again.access.kind).toBe('caller');
  });

  it('the client check can refuse before the resolver runs', async () => {
    const { deps: d, order } = deps();
    const r = await authorizeRequest(
      request(await issuer.sign(AUDIENCE)),
      {
        ...surface,
        checkClient: async () => new Response('{}', { status: 403 }),
      },
      d,
    );
    expect(r.ok === false && r.response.status).toBe(403);
    expect(order).toEqual([]);
  });
});

describe('authorizeRequest: the space grants of the token reach the resolver', () => {
  const claimsSeen = async (extra: Record<string, unknown>) => {
    let seen: unknown;
    const { deps: d } = deps({
      resolve: async (claims) => {
        seen = claims;
        return { ok: true, caller: { kind: 'user' } } as never;
      },
    });
    const r = await authorizeRequest(
      request(await issuer.sign(AUDIENCE, { extra })),
      surface,
      d,
    );
    return {
      r,
      seen: seen as
        | { spaceGrants?: number[] | null; clientName?: string | null }
        | undefined,
    };
  };

  it('the client name of the token reaches the resolver; none gives null (#2756)', async () => {
    expect(
      (await claimsSeen({ client_name: 'Example AI' })).seen?.clientName,
    ).toBe('Example AI');
    expect((await claimsSeen({})).seen?.clientName).toBeNull();
  });

  it('"all" becomes null (no restriction beyond the person\'s own rights)', async () => {
    const { seen } = await claimsSeen({ space_grants: 'all' });
    expect(seen?.spaceGrants).toBeNull();
  });

  it('a list is passed as it is, and an empty list stays empty (grants nothing)', async () => {
    expect(
      (await claimsSeen({ space_grants: [4, 9] })).seen?.spaceGrants,
    ).toEqual([4, 9]);
    expect((await claimsSeen({ space_grants: [] })).seen?.spaceGrants).toEqual(
      [],
    );
  });

  it.each([
    ['missing (a token from before G2a)', { space_grants: undefined }],
    ['null', { space_grants: null }],
    ['strings', { space_grants: ['4'] }],
    [
      'oversized',
      { space_grants: Array.from({ length: 201 }, (_, i) => i + 1) },
    ],
  ])(
    'a claim that is %s is a 401 and the resolver never runs',
    async (_n, extra) => {
      const { r, seen } = await claimsSeen(extra);
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.response.status).toBe(401);
      expect(r.response.headers.get('www-authenticate')).toContain(
        'invalid_token',
      );
      expect(seen).toBeUndefined();
    },
  );
});

describe('authorizeRequest: the caller claim is required (#2781 PR 4)', () => {
  it('a token without the claim is not accepted: 401 invalid_token, nothing else runs', async () => {
    const { deps: d, order } = deps();
    const r = await authorizeRequest(
      request(await issuer.sign(AUDIENCE, { extra: { caller: undefined } })),
      surface,
      d,
    );
    expect(r.ok === false && r.response.status).toBe(401);
    expect(
      r.ok === false && r.response.headers.get('www-authenticate'),
    ).toContain(`error="invalid_token"`);
    expect(
      r.ok === false && r.response.headers.get('www-authenticate'),
    ).toContain(`resource_metadata="${surface.resourceMetadataUrl}"`);
    expect(order).toEqual([]);
  });

  it.each([['robot'], [''], [42], [['person']]])(
    'a value outside the closed list (%j) is the same 401',
    async (value) => {
      const { deps: d, order } = deps();
      const r = await authorizeRequest(
        request(await issuer.sign(AUDIENCE, { extra: { caller: value } })),
        surface,
        d,
      );
      expect(r.ok === false && r.response.status).toBe(401);
      expect(order).toEqual([]);
    },
  );

  it("a client's own machine token (service) has no route: a plain refusal, no data read", async () => {
    const { deps: d, order } = deps();
    const r = await authorizeRequest(
      request(await issuer.sign(AUDIENCE, { extra: { caller: 'service' } })),
      surface,
      d,
    );
    expect(r).toMatchObject({
      ok: true,
      access: { kind: 'refused', refusal: { code: 'person_required' } },
    });
    expect(order).toEqual([]);
  });
});

describe("authorizeRequest: the channel and the client's grant, on every request (#2781 PR 4)", () => {
  const CHANNEL_AUDIENCE = 'https://mcp.example.com/mcp/amsterdam';
  const channelSurface: Surface = {
    audience: CHANNEL_AUDIENCE,
    scope: 'spaces:read',
    channel: 'amsterdam',
    allowedScopes: ['spaces:read', 'offline_access', 'signals:write'],
    resourceMetadataUrl:
      'https://mcp.example.com/.well-known/oauth-protected-resource/mcp/amsterdam',
  };
  const channelRequest = (token: string) =>
    new Request(CHANNEL_AUDIENCE, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
    });

  it("asks for the URL's channel with the client and the channels the token names, and hands the channel on", async () => {
    const seen: unknown[] = [];
    const { deps: d } = deps({
      resolveChannel: async (input) => {
        seen.push(input);
        return {
          ok: true,
          channelId: 'amsterdam-id',
          slug: 'amsterdam',
          ceiling: ['spaces:read'],
          publishVotesOnChain: true,
        };
      },
    });
    const r = await authorizeRequest(
      channelRequest(await issuer.sign(CHANNEL_AUDIENCE)),
      channelSurface,
      d,
    );
    expect(seen).toEqual([
      {
        clientId: 'https://client.example.com/cimd.json',
        channelSlug: 'amsterdam',
        audienceChannels: ['amsterdam'],
      },
    ]);
    expect(r).toMatchObject({
      ok: true,
      access: {
        kind: 'caller',
        channel: { id: 'amsterdam-id', slug: 'amsterdam' },
      },
    });
  });

  it('a surface with no channel (the API) asks for the client\'s own channel; a non-MCP resource names "own"', async () => {
    const seen: unknown[] = [];
    const { deps: d } = deps({
      resolveChannel: async (input) => {
        seen.push(input);
        return {
          ok: true,
          channelId: HYPHA_ID,
          slug: 'hypha',
          ceiling: ['spaces:read'],
          publishVotesOnChain: true,
        };
      },
    });
    const api = 'https://app.example.com/api/v2';
    await authorizeRequest(
      new Request(api, {
        headers: { authorization: `Bearer ${await issuer.sign(api)}` },
      }),
      { audience: api, scope: 'spaces:read' },
      d,
    );
    expect(seen).toEqual([
      expect.objectContaining({ channelSlug: null, audienceChannels: [null] }),
    ]);
  });

  it.each([
    ['channel_inactive'],
    ['grant_missing'],
    ['grant_inactive'],
    ['source_unavailable'],
  ] as const)(
    '%s: a plain refusal the model shows (what the person can do), no slot taken',
    async (code) => {
      const { deps: d, order } = deps({
        resolveChannel: async () => {
          order.push('channel');
          return { ok: false, code };
        },
      });
      const r = await authorizeRequest(
        channelRequest(await issuer.sign(CHANNEL_AUDIENCE)),
        channelSurface,
        d,
      );
      expect(r).toMatchObject({
        ok: true,
        access: {
          kind: 'refused',
          refusal: { code, message: CHANNEL_REFUSAL_MESSAGES[code] },
        },
      });
      expect(order).not.toContain('slot');
      // Refused before the person step: no row is added in the channel.
      expect(order).not.toContain('person');
    },
  );

  it('every refusal text says "app" and "substrate" for people, never the code names', () => {
    for (const [code, text] of Object.entries(CHANNEL_REFUSAL_MESSAGES)) {
      expect(text).not.toMatch(/channel|client|grant/i);
      if (code !== 'person_required') expect(text).toMatch(/substrate/);
    }
  });

  it('a channel refusal wins over a missing profile (the channel is checked first)', async () => {
    const { deps: d } = deps({
      resolveChannel: async () => ({ ok: false, code: 'grant_inactive' }),
      resolve: async () => ({ ok: false, code: 'no_profile', message: 'x' }),
    });
    const r = await authorizeRequest(
      channelRequest(await issuer.sign(CHANNEL_AUDIENCE)),
      channelSurface,
      d,
    );
    expect(r).toMatchObject({
      access: { refusal: { code: 'grant_inactive' } },
    });
  });

  it('resources of two channels in one token are not accepted: 401 invalid_token', async () => {
    const { deps: d } = deps({
      resolveChannel: async () => ({ ok: false, code: 'mixed_channels' }),
    });
    const r = await authorizeRequest(
      channelRequest(await issuer.sign(CHANNEL_AUDIENCE)),
      channelSurface,
      d,
    );
    expect(r.ok === false && r.response.status).toBe(401);
    expect(
      r.ok === false && r.response.headers.get('www-authenticate'),
    ).toContain('invalid_token');
  });

  it('a surface whose channel is not the one its audience names is refused (wiring error), before any read', async () => {
    const { deps: d, order } = deps();
    const r = await authorizeRequest(
      channelRequest(await issuer.sign(CHANNEL_AUDIENCE)),
      { ...channelSurface, channel: 'hypha' },
      d,
    );
    expect(r.ok === false && r.response.status).toBe(401);
    expect(order).toEqual([]);
  });

  it("the request uses only the token's scopes within the grant's ceiling and the resource's allowed scopes", async () => {
    const { deps: d } = deps({
      resolve: async (claims) =>
        ({
          ok: true,
          caller: {
            kind: 'user',
            person: { id: 1 },
            address: null,
            via: { clientId: claims.clientId, scopes: claims.scopes },
          },
        } as never),
      resolveChannel: async () => ({
        ok: true,
        channelId: 'amsterdam-id',
        slug: 'amsterdam',
        // The ceiling was lowered after the token was issued: signals:write is no longer used.
        ceiling: ['spaces:read', 'offline_access', 'quests:write'],
        publishVotesOnChain: true,
      }),
    });
    const r = await authorizeRequest(
      channelRequest(
        await issuer.sign(CHANNEL_AUDIENCE, {
          scope: 'spaces:read offline_access signals:write quests:write',
        }),
      ),
      channelSurface,
      d,
    );
    expect(r.ok && r.access.kind === 'caller' && r.access.caller.via).toEqual(
      expect.objectContaining({ scopes: ['spaces:read', 'offline_access'] }),
    );
  });

  it("a ceiling lowered below the surface's own scope refuses the request, though the token holds it", async () => {
    const { deps: d, order } = deps({
      resolveChannel: async () => ({
        ok: true,
        channelId: 'amsterdam-id',
        slug: 'amsterdam',
        ceiling: ['offline_access'],
        publishVotesOnChain: true,
      }),
    });
    const r = await authorizeRequest(
      channelRequest(
        await issuer.sign(CHANNEL_AUDIENCE, { scope: 'spaces:read' }),
      ),
      channelSurface,
      d,
    );
    expect(r.ok && r.access).toEqual(
      expect.objectContaining({
        kind: 'refused',
        refusal: expect.objectContaining({ code: 'scope_not_allowed' }),
      }),
    );
    expect(order).not.toContain('person');
  });

  it('effectiveScopes: token ∩ ceiling ∩ allowed, in the token order; no allowed list = no resource limit', () => {
    expect(
      effectiveScopes(['a', 'b', 'c'], ['c', 'b'], ['b', 'c', 'd']),
    ).toEqual(['b', 'c']);
    expect(effectiveScopes(['a', 'b'], ['a', 'b'], undefined)).toEqual([
      'a',
      'b',
    ]);
    expect(effectiveScopes(['a'], [], undefined)).toEqual([]);
  });
});
