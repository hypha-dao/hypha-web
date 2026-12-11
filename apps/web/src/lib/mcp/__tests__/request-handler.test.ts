import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  Client,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client';
import {
  createMcpRequestHandlers,
  type McpRequestDeps,
} from '../request-handler';
import { loadMcpConfig } from '../config';
import {
  TEST_ISSUER,
  TEST_PERSON,
  createTestIssuer,
} from '../../__tests__/test-issuer';

const HOST = 'mcp.example.com';
const AUDIENCE = `https://${HOST}/mcp`;
const METADATA = `https://${HOST}/.well-known/oauth-protected-resource/mcp`;
const HYPHA = `https://${HOST}/mcp/hypha`;
const HYPHA_METADATA = `https://${HOST}/.well-known/oauth-protected-resource/mcp/hypha`;

let issuer: Awaited<ReturnType<typeof createTestIssuer>>;
beforeAll(async () => {
  issuer = await createTestIssuer();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});

const emptyList = {
  ok: true as const,
  data: {
    items: [],
    total: 0,
    asOf: '2026-11-19T00:00:00.000Z',
    asOfBlock: 1,
    slugById: new Map(),
    memberCountByWeb3Id: new Map(),
  },
};

function setup(
  env: Record<string, string | undefined> = {},
  over: Partial<McpRequestDeps> = {},
) {
  const logs: unknown[] = [];
  const config = loadMcpConfig(
    { MCP_SERVER_ENABLED: 'true', ...env },
    {
      enabled: true,
      issuer: TEST_ISSUER,
      resources: [AUDIENCE],
      allowedPersonIds: new Set([TEST_PERSON]),
      scopesForResource: () =>
        env.MCP_WRITES_ENABLED === 'true'
          ? ['spaces:read', 'signals:write', 'quests:write', 'offline_access']
          : ['spaces:read', 'offline_access'],
      // The switch is the authorization server's; tests pass it through this env name.
      writesEnabled: env.MCP_WRITES_ENABLED === 'true',
    },
  );
  const features = {
    listSpaces: vi.fn(async () => emptyList),
    listProposals: vi.fn(async () => ({
      ok: true as const,
      data: { items: [], total: 0, asOf: 'x', asOfBlock: null },
    })),
    getMyMembership: vi.fn(async () => ({
      ok: true as const,
      data: { isMember: false, isDelegate: false, asOf: 'x', asOfBlock: null },
    })),
  };
  const deps: McpRequestDeps = {
    getConfig: () => config,
    resolve: async () =>
      ({
        ok: true,
        caller: {
          kind: 'user',
          person: { id: 1 },
          address: '0x1',
          via: { clientId: 'c', scopes: [], spaceGrants: null },
        },
      } as never),
    // Hypha's row is active; any other slug has none unless a test says so.
    findChannel: async (slug) =>
      slug === 'hypha' ? { status: 'active' } : null,
    features: features as never,
    spaceUrl: (slug) => `https://app.example/en/dho/${slug}/overview`,
    proposalUrl: (space, slug) =>
      `https://app.example/en/dho/${space}/agreements/proposal/${slug}`,
    signalUrl: (space, slug) =>
      `https://app.example/en/dho/${space}/coherence?signal=${slug}`,
    questUrl: (space, slug) =>
      `https://app.example/en/dho/${space}/quests/${slug}`,
    questTaskUrl: (space, quest, task) =>
      `https://app.example/en/dho/${space}/quests/${quest}/tasks/${task}`,
    questDraftUrl: (space, id) =>
      `https://app.example/en/dho/${space}/quests/new?draft=${id}`,
    personUrl: (slug) => `https://app.example/en/profile/${slug}`,
    keys: issuer.keys as never,
    log: (e) => logs.push(e),
    ...over,
  };
  return { handlers: createMcpRequestHandlers(deps), features, logs };
}

const post = (url: string, init: RequestInit & { host?: string } = {}) =>
  new Request(url, {
    method: 'POST',
    headers: {
      host: init.host ?? HOST,
      'content-type': 'application/json',
      ...(init.headers as object),
    },
    body: init.body ?? '{}',
  });

const HEADERS = { 'cache-control': 'private, no-store', vary: 'Authorization' };
const expectHeaders = (r: Response) => {
  expect(r.headers.get('cache-control')).toBe(HEADERS['cache-control']);
  expect(r.headers.get('vary')).toBe(HEADERS.vary);
};

describe('entry conditions', () => {
  it('404 on any other host, with no hint that the server exists', async () => {
    const { handlers } = setup();
    for (const host of ['app.hypha.earth', 'auth.hypha.earth']) {
      const r = await handlers.mcp(post('https://x/mcp', { host }));
      expect(r.status).toBe(404);
      expectHeaders(r);
    }
    const m = await handlers.metadata(
      new Request('https://x/', { headers: { host: 'app.hypha.earth' } }),
    );
    expect(m.status).toBe(404);
  });

  it('off unless the flag is on: the clear unavailable answer on its own host', async () => {
    for (const env of [
      { MCP_SERVER_ENABLED: undefined },
      { MCP_SERVER_ENABLED: 'yes' },
      { MCP_SERVER_KILL_SWITCH: 'true' },
      { VERCEL_ENV: 'preview' },
    ]) {
      const { handlers } = setup(env);
      const r = await handlers.mcp(post(AUDIENCE));
      expect(r.status).toBe(503);
      expect(await r.json()).toMatchObject({
        error: 'temporarily_unavailable',
      });
      expectHeaders(r);
    }
  });

  it('no token: 401 with the challenge pointing at the metadata', async () => {
    const { handlers } = setup();
    const r = await handlers.mcp(post(AUDIENCE));
    expect(r.status).toBe(401);
    expect(r.headers.get('www-authenticate')).toContain(
      `resource_metadata="${METADATA}"`,
    );
    expectHeaders(r);
  });

  it('a garbage bearer: 401 invalid_token', async () => {
    const { handlers } = setup();
    const r = await handlers.mcp(
      post(AUDIENCE, { headers: { authorization: 'Bearer nope' } }),
    );
    expect(r.status).toBe(401);
    expect(r.headers.get('www-authenticate')).toContain('invalid_token');
  });

  it('a request with an Origin header is rejected, even with a valid token', async () => {
    const { handlers } = setup();
    const token = await issuer.sign(AUDIENCE);
    const r = await handlers.mcp(
      post(AUDIENCE, {
        headers: {
          authorization: `Bearer ${token}`,
          origin: 'https://example.invalid',
        },
      }),
    );
    expect(r.status).toBe(403);
    expect(r.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('a token for another resource is refused', async () => {
    const { handlers } = setup();
    const token = await issuer.sign('https://other.example.com/mcp');
    const r = await handlers.mcp(
      post(AUDIENCE, { headers: { authorization: `Bearer ${token}` } }),
    );
    expect(r.status).toBe(401);
  });

  it('an unexpected exception is a 500 without detail, with the headers', async () => {
    const { handlers } = setup(
      {},
      {
        resolve: async () => {
          throw new Error('secret db detail');
        },
      },
    );
    const token = await issuer.sign(AUDIENCE);
    const r = await handlers.mcp(
      post(AUDIENCE, { headers: { authorization: `Bearer ${token}` } }),
    );
    expect(r.status).toBe(500);
    expect(await r.text()).not.toContain('secret');
    expectHeaders(r);
  });
});

describe('protected-resource metadata', () => {
  it('names the resource, the issuer and the scopes', async () => {
    const { handlers } = setup();
    const r = await handlers.metadata(
      new Request(METADATA, { headers: { host: HOST } }),
    );
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({
      resource: AUDIENCE,
      authorization_servers: [TEST_ISSUER],
      scopes_supported: ['spaces:read', 'offline_access'],
      bearer_methods_supported: ['header'],
      resource_name: 'Hypha',
    });
    expectHeaders(r);
  });

  it('answers unavailable while off, not 404 (post-deploy check with the flag off)', async () => {
    const { handlers } = setup({ MCP_SERVER_ENABLED: undefined });
    const r = await handlers.metadata(
      new Request(METADATA, { headers: { host: HOST } }),
    );
    expect(r.status).toBe(503);
  });
});

/** The real SDK client over the handler (in process): list tools and call both. */
async function connectClient(
  handlers: ReturnType<typeof setup>['handlers'],
  token: string,
  negotiate: 'auto' | 'legacy' = 'auto',
) {
  const transport = new StreamableHTTPClientTransport(new URL(AUDIENCE), {
    fetch: (input, init) => {
      const request = new Request(input as string, init);
      request.headers.set('host', HOST);
      return handlers.mcp(request);
    },
    requestInit: { headers: { authorization: `Bearer ${token}` } },
  });
  // The SDK client defaults to the 2025 handshake; the modern era is opt-in.
  const client = new Client(
    { name: 'test', version: '0.0.0' },
    { versionNegotiation: { mode: negotiate } },
  );
  await client.connect(transport);
  return client;
}

describe('the real SDK client against the handler', () => {
  it('lists the tools and calls them for the resolved caller', async () => {
    const { handlers, features, logs } = setup();
    const client = await connectClient(handlers, await issuer.sign(AUDIENCE));
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual([
      'hypha_list_spaces',
      'hypha_get_space',
      'hypha_list_proposals',
      'hypha_get_my_membership',
      'hypha_list_members',
      'hypha_get_my_vote',
      'hypha_list_signals',
      'hypha_get_signal',
      'hypha_get_signal_discussion',
      'hypha_list_quests',
      'hypha_get_quest',
      'hypha_list_quest_tasks',
      'hypha_get_quest_task',
    ]);

    const list = await client.callTool({
      name: 'hypha_list_spaces',
      arguments: {},
    });
    expect((list as { isError?: boolean }).isError).toBeFalsy();
    expect(features.listSpaces).toHaveBeenCalledTimes(1);
    const callerPassed = (
      features.listSpaces.mock.calls as unknown as [unknown, { kind: string }][]
    )[0]![1];
    expect(callerPassed.kind).toBe('user');

    const m = await client.callTool({
      name: 'hypha_get_my_membership',
      arguments: { spaceSlug: 'alpha' },
    });
    expect(
      (m as { structuredContent?: unknown }).structuredContent,
    ).toMatchObject({
      isMember: false,
      isDelegate: false,
    });
    expect(logs).toHaveLength(2);
    await client.close();
  });

  it('legacy: reject (D34): a client that only speaks the 2025 handshake cannot connect', async () => {
    const { handlers } = setup();
    await expect(
      connectClient(handlers, await issuer.sign(AUDIENCE), 'legacy'),
    ).rejects.toThrow(/protocol version/i);
  });

  it('a person without a profile gets a clear tool error and no data', async () => {
    const { handlers, features } = setup(
      {},
      {
        resolve: async () =>
          ({
            ok: false,
            code: 'no_profile',
            message: 'No Hypha profile exists.',
          } as never),
      },
    );
    const client = await connectClient(handlers, await issuer.sign(AUDIENCE));
    const r = (await client.callTool({
      name: 'hypha_list_spaces',
      arguments: {},
    })) as {
      isError?: boolean;
      content: { text: string }[];
    };
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toContain('No Hypha profile');
    expect(features.listSpaces).not.toHaveBeenCalled();
    await client.close();
  });

  it('a tripped limit is a tool error with retry info', async () => {
    const { handlers, features } = setup(
      {},
      {
        slot: { take: () => ({ ok: false, retryAfterSeconds: 9 }) },
      },
    );
    const client = await connectClient(handlers, await issuer.sign(AUDIENCE));
    const r = (await client.callTool({
      name: 'hypha_list_spaces',
      arguments: {},
    })) as {
      isError?: boolean;
      content: { text: string }[];
    };
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toMatch(/Try again in \d+ seconds/);
    expect(features.listSpaces).not.toHaveBeenCalled();
    await client.close();
  });
});

describe('the write tool and the step-up (#2744)', () => {
  const WRITES = { MCP_WRITES_ENABLED: 'true' };
  const createSignal = vi.fn(async () => ({
    ok: true as const,
    data: {
      id: 1,
      spaceId: 2,
      slug: 'coh-1',
      spaceSlug: 'alpha',
      type: 'Need',
      title: 'Water',
      description: 'Dry well',
      tags: [],
      createdAt: '2026-11-27T10:00:00.000Z',
      duplicate: false,
      origin: { kind: 'mcp_client' as const, clientLabel: 'Example AI' },
      discussion: 'ready' as const,
      participant: true,
      discussionStarted: true,
    },
  }));
  /** A resolver that keeps what the token said, as the real one does. */
  const resolve: McpRequestDeps['resolve'] = async (claims) =>
    ({
      ok: true,
      caller: {
        kind: 'user',
        person: { id: 1 },
        address: '0x1',
        via: {
          clientId: claims.clientId,
          scopes: claims.scopes,
          spaceGrants: null,
          clientName: claims.clientName ?? null,
        },
      },
    } as never);
  const withWrite = (env: Record<string, string> = WRITES) => {
    const made = setup(env, { resolve });
    (made.features as Record<string, unknown>).createSignal = createSignal;
    return made;
  };
  const rpc = (token: string, body: unknown) =>
    post(AUDIENCE, {
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify(body),
    });
  const callWrite = {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'hypha_create_signal', arguments: {} },
  };

  it('a write call without the scope gets a 403 step-up challenge naming the scopes', async () => {
    const { handlers } = withWrite();
    const token = await issuer.sign(AUDIENCE, { scope: 'spaces:read' });
    for (const body of [callWrite, [callWrite]]) {
      const r = await handlers.mcp(rpc(token, body));
      expect(r.status).toBe(403);
      const challenge = r.headers.get('www-authenticate') ?? '';
      expect(challenge).toContain('error="insufficient_scope"');
      expect(challenge).toContain('scope="spaces:read signals:write"');
      expect(challenge).toContain(`resource_metadata="${METADATA}"`);
      expect(await r.json()).toMatchObject({ error: 'insufficient_scope' });
      expectHeaders(r);
    }
    expect(createSignal).not.toHaveBeenCalled();
  });

  it.each(['hypha_update_signal', 'hypha_vote_signal', 'hypha_comment_signal'])(
    '%s without the scope gets the same step-up challenge (#2775)',
    async (name) => {
      const { handlers } = withWrite();
      const token = await issuer.sign(AUDIENCE, { scope: 'spaces:read' });
      const r = await handlers.mcp(
        rpc(token, { ...callWrite, params: { name, arguments: {} } }),
      );
      expect(r.status).toBe(403);
      expect(r.headers.get('www-authenticate') ?? '').toContain(
        'scope="spaces:read signals:write"',
      );
    },
  );

  it.each([
    'hypha_create_quest_draft',
    'hypha_post_quest_update',
    'hypha_create_quest_task',
    'hypha_update_quest_task',
    'hypha_update_quest',
    'hypha_delete_quest',
  ])(
    '%s without quests:write gets a step-up for quests:write, with the quest text (#2610 batch 4b)',
    async (name) => {
      const { handlers } = withWrite();
      const token = await issuer.sign(AUDIENCE, { scope: 'spaces:read' });
      const r = await handlers.mcp(
        rpc(token, { ...callWrite, params: { name, arguments: {} } }),
      );
      expect(r.status).toBe(403);
      expect(r.headers.get('www-authenticate') ?? '').toContain(
        'scope="spaces:read quests:write"',
      );
      const body = (await r.json()) as { message: string };
      expect(body.message).toContain('quest drafts');
      expect(body.message).not.toContain('signals');
    },
  );

  it('the step-up keeps the scopes the token already has, so the app does not lose them', async () => {
    const { handlers } = withWrite();
    const signalsToken = await issuer.sign(AUDIENCE, {
      scope: 'spaces:read signals:write offline_access',
    });
    const quest = await handlers.mcp(
      rpc(signalsToken, {
        ...callWrite,
        params: { name: 'hypha_create_quest_draft', arguments: {} },
      }),
    );
    expect(quest.status).toBe(403);
    expect(quest.headers.get('www-authenticate') ?? '').toContain(
      'scope="spaces:read signals:write quests:write offline_access"',
    );

    const questsToken = await issuer.sign(AUDIENCE, {
      scope: 'spaces:read quests:write',
    });
    const signal = await handlers.mcp(rpc(questsToken, callWrite));
    expect(signal.status).toBe(403);
    expect(signal.headers.get('www-authenticate') ?? '').toContain(
      'scope="spaces:read signals:write quests:write"',
    );
  });

  it('the refused write gets its audit line, ids only', async () => {
    const { handlers, logs } = withWrite();
    const token = await issuer.sign(AUDIENCE, { scope: 'spaces:read' });
    await handlers.mcp(
      rpc(token, {
        ...callWrite,
        params: {
          name: 'hypha_create_signal',
          arguments: { title: 'Secret title' },
        },
      }),
    );
    expect(logs).toEqual([
      {
        tool: 'hypha_create_signal',
        outcome: 'insufficient_scope',
        durationMs: 0,
        clientId: expect.any(String),
        write: { personId: 1 },
      },
    ]);
    expect(JSON.stringify(logs)).not.toContain('Secret title');
  });

  it('no step-up for read calls, or while writes are off (the tool does not exist then)', async () => {
    const token = await issuer.sign(AUDIENCE, { scope: 'spaces:read' });
    const read = {
      ...callWrite,
      params: { name: 'hypha_list_spaces', arguments: {} },
    };
    const on = withWrite();
    expect((await on.handlers.mcp(rpc(token, read))).status).not.toBe(403);
    const off = withWrite({});
    expect((await off.handlers.mcp(rpc(token, callWrite))).status).not.toBe(
      403,
    );
  });

  it('with the scope: the tool is listed, and called with the client name from the token', async () => {
    const { handlers, logs } = withWrite();
    const token = await issuer.sign(AUDIENCE, {
      scope: 'spaces:read signals:write',
      extra: { client_name: 'Example AI' },
    });
    const client = await connectClient(handlers, token);
    const names = (await client.listTools()).tools.map((t) => t.name);
    const writes = names.filter(
      (_, i) => i >= names.indexOf('hypha_create_signal'),
    );
    expect(writes).toEqual([
      'hypha_create_signal',
      'hypha_update_signal',
      'hypha_vote_signal',
      'hypha_comment_signal',
      'hypha_create_quest_draft',
      'hypha_post_quest_update',
      'hypha_create_quest_task',
      'hypha_update_quest_task',
      'hypha_update_quest',
      'hypha_delete_quest',
    ]);
    const r = (await client.callTool({
      name: 'hypha_create_signal',
      arguments: {
        spaceSlug: 'alpha',
        type: 'Need',
        title: 'Water',
        description: 'Dry well',
      },
    })) as { isError?: boolean };
    expect(r.isError).toBeFalsy();
    const passed = (
      createSignal.mock.calls as unknown as [
        unknown,
        { via: { clientName: string | null; scopes: string[] } },
      ][]
    )[0]![1];
    expect(passed.via.clientName).toBe('Example AI');
    expect(passed.via.scopes).toContain('signals:write');
    expect(logs.at(-1)).toMatchObject({ write: { personId: 1, signalId: 1 } });
    await client.close();
  });

  it('while writes are off the tool is not listed, even for a token with the scope', async () => {
    const { handlers } = withWrite({});
    const token = await issuer.sign(AUDIENCE, {
      scope: 'spaces:read signals:write',
    });
    const client = await connectClient(handlers, token);
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).not.toContain('hypha_create_signal');
    expect(names).not.toContain('hypha_update_signal');
    expect(names).not.toContain('hypha_vote_signal');
    expect(names).not.toContain('hypha_comment_signal');
    expect(names).not.toContain('hypha_create_quest_draft');
    expect(names).not.toContain('hypha_post_quest_update');
    expect(names).not.toContain('hypha_create_quest_task');
    expect(names).not.toContain('hypha_update_quest_task');
    expect(names).not.toContain('hypha_update_quest');
    expect(names).not.toContain('hypha_delete_quest');
    await client.close();
  });
});

describe('per channel URLs: /mcp/<slug> (#2781, K145)', () => {
  const ctx = (channel: string) => ({ params: Promise.resolve({ channel }) });
  const at = (url: string, token: string, init: RequestInit = {}) =>
    post(url, {
      ...init,
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/json, text/event-stream',
        ...(init.headers as object),
      },
    });
  const list = {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/list',
    params: {},
  };

  /** The real SDK client against `/mcp/hypha` (in process), as a host connects. */
  async function connectChannel(
    handlers: ReturnType<typeof setup>['handlers'],
    token: string,
  ) {
    const transport = new StreamableHTTPClientTransport(new URL(HYPHA), {
      fetch: (input, init) => {
        const request = new Request(input as string, init);
        request.headers.set('host', HOST);
        return handlers.channelMcp(request, ctx('hypha'));
      },
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    });
    const client = new Client(
      { name: 'test', version: '0.0.0' },
      { versionNegotiation: { mode: 'auto' } },
    );
    await client.connect(transport);
    return client;
  }

  it('/mcp/hypha accepts a token for exactly that URL and runs the tools', async () => {
    const { handlers, features } = setup();
    const client = await connectChannel(handlers, await issuer.sign(HYPHA));
    const { tools } = await client.listTools();
    expect(tools.length).toBeGreaterThan(0);
    await client.callTool({ name: 'hypha_list_spaces', arguments: {} });
    expect(features.listSpaces).toHaveBeenCalledTimes(1);
    await client.close();
  });

  it('the audience is strict both ways: /mcp token on /mcp/hypha, and the reverse', async () => {
    const { handlers } = setup();
    const legacy = await issuer.sign(AUDIENCE);
    const channel = await issuer.sign(HYPHA);
    const a = await handlers.channelMcp(at(HYPHA, legacy), ctx('hypha'));
    expect(a.status).toBe(401);
    expectHeaders(a);
    const b = await handlers.mcp(at(AUDIENCE, channel));
    expect(b.status).toBe(401);
    // A token for a channel that is not served is refused on /mcp/hypha too.
    const other = await issuer.sign(`https://${HOST}/mcp/amsterdam`);
    expect(
      (await handlers.channelMcp(at(HYPHA, other), ctx('hypha'))).status,
    ).toBe(401);
  });

  it('the 401 challenge points at the metadata of that URL', async () => {
    const { handlers } = setup();
    const r = await handlers.channelMcp(post(HYPHA), ctx('hypha'));
    expect(r.status).toBe(401);
    expect(r.headers.get('www-authenticate')).toContain(
      `resource_metadata="${HYPHA_METADATA}"`,
    );
  });

  it('metadata: `resource` equals the URL, for the channel and for the legacy path', async () => {
    const { handlers } = setup();
    const c = await handlers.channelMetadata(
      new Request(HYPHA_METADATA, { headers: { host: HOST } }),
      ctx('hypha'),
    );
    expect(c.status).toBe(200);
    expect(await c.json()).toEqual({
      resource: HYPHA,
      authorization_servers: [TEST_ISSUER],
      scopes_supported: ['spaces:read', 'offline_access'],
      bearer_methods_supported: ['header'],
      resource_name: 'Hypha',
    });
    expectHeaders(c);
    const legacy = await handlers.metadata(
      new Request(METADATA, { headers: { host: HOST } }),
    );
    expect(((await legacy.json()) as { resource: string }).resource).toBe(
      AUDIENCE,
    );
  });

  it('scopes_supported follow the authorization server for that URL', async () => {
    const asked: string[] = [];
    const config = loadMcpConfig(
      { MCP_SERVER_ENABLED: 'true' },
      {
        enabled: true,
        issuer: TEST_ISSUER,
        resources: [AUDIENCE],
        allowedPersonIds: new Set([TEST_PERSON]),
        scopesForResource: (resource) => {
          asked.push(resource);
          return resource === HYPHA ? ['spaces:read'] : ['spaces:read', 'x'];
        },
        writesEnabled: false,
      },
    );
    const { handlers } = setup({}, { getConfig: () => config });
    const r = await handlers.channelMetadata(
      new Request(HYPHA_METADATA, { headers: { host: HOST } }),
      ctx('hypha'),
    );
    expect(
      ((await r.json()) as { scopes_supported: string[] }).scopes_supported,
    ).toEqual(['spaces:read']);
    expect(asked).toContain(HYPHA);
  });

  it('unknown, inactive and not-yet-served slugs answer the same 404, before auth', async () => {
    const rows: Record<string, { status: string } | null> = {
      hypha: { status: 'suspended' },
      amsterdam: { status: 'active' }, // active, but not served yet
      pending: { status: 'pending' },
      gone: null,
    };
    const { handlers } = setup(
      {},
      { findChannel: async (slug) => rows[slug] ?? null },
    );
    const token = await issuer.sign(HYPHA);
    const bodies = new Set<string>();
    for (const slug of [
      'hypha', // its row is not active
      'amsterdam',
      'pending',
      'gone',
      'Hypha', // not the exact slug
      '..',
    ]) {
      for (const request of [
        post(`https://${HOST}/mcp/${slug}`), // no token
        at(`https://${HOST}/mcp/${slug}`, token), // a valid-looking one
      ]) {
        const r = await handlers.channelMcp(request, ctx(slug));
        expect(r.status).toBe(404);
        expect(r.headers.get('www-authenticate')).toBeNull();
        expectHeaders(r);
        bodies.add(await r.text());
      }
      const m = await handlers.channelMetadata(
        new Request(`https://${HOST}/x`, { headers: { host: HOST } }),
        ctx(slug),
      );
      expect(m.status).toBe(404);
      bodies.add(await m.text());
    }
    expect([...bodies]).toEqual(['Not found']);
  });

  it('a slug that is not served never reads the database', async () => {
    const findChannel = vi.fn(async () => ({ status: 'active' }));
    const { handlers } = setup({}, { findChannel });
    await handlers.channelMcp(
      post(`https://${HOST}/mcp/amsterdam`),
      ctx('amsterdam'),
    );
    expect(findChannel).not.toHaveBeenCalled();
    await handlers.channelMcp(post(HYPHA), ctx('hypha'));
    expect(findChannel).toHaveBeenCalledTimes(1);
    expect(findChannel).toHaveBeenCalledWith('hypha');
  });

  it('the lookup is read again on every request', async () => {
    let status = 'active';
    const { handlers } = setup({}, { findChannel: async () => ({ status }) });
    expect((await handlers.channelMcp(post(HYPHA), ctx('hypha'))).status).toBe(
      401,
    );
    status = 'suspended';
    expect((await handlers.channelMcp(post(HYPHA), ctx('hypha'))).status).toBe(
      404,
    );
  });

  it('a failed lookup fails closed: 500 with no detail, no tool runs', async () => {
    const { handlers, features } = setup(
      {},
      {
        findChannel: async () => {
          throw new Error('db secret');
        },
      },
    );
    const token = await issuer.sign(HYPHA);
    const r = await handlers.channelMcp(
      at(HYPHA, token, { body: JSON.stringify(list) }),
      ctx('hypha'),
    );
    expect(r.status).toBe(500);
    expect(await r.json()).toEqual({ error: 'server_error' });
    expectHeaders(r);
    expect(features.listSpaces).not.toHaveBeenCalled();
  });

  it('other host: 404; kill switch and flag off: 503 on the channel URL and its metadata', async () => {
    const { handlers } = setup();
    expect(
      (
        await handlers.channelMcp(
          post(HYPHA, { host: 'app.hypha.earth' }),
          ctx('hypha'),
        )
      ).status,
    ).toBe(404);
    for (const env of [
      { MCP_SERVER_ENABLED: undefined },
      { MCP_SERVER_KILL_SWITCH: 'true' },
    ]) {
      const off = setup(env).handlers;
      expect((await off.channelMcp(post(HYPHA), ctx('hypha'))).status).toBe(
        503,
      );
      expect(
        (
          await off.channelMetadata(
            new Request(HYPHA_METADATA, { headers: { host: HOST } }),
            ctx('hypha'),
          )
        ).status,
      ).toBe(503);
    }
  });

  it('a browser Origin is refused on the channel URL, with a valid token', async () => {
    const { handlers } = setup();
    const r = await handlers.channelMcp(
      at(HYPHA, await issuer.sign(HYPHA), {
        headers: { origin: 'https://example.invalid' },
      }),
      ctx('hypha'),
    );
    expect(r.status).toBe(403);
  });

  it('a suspended Hypha row stops the legacy /mcp too (same 404, before auth)', async () => {
    const { handlers } = setup(
      {},
      { findChannel: async () => ({ status: 'suspended' }) },
    );
    const token = await issuer.sign(AUDIENCE);
    for (const r of [
      await handlers.mcp(at(AUDIENCE, token)),
      await handlers.metadata(
        new Request(METADATA, { headers: { host: HOST } }),
      ),
    ]) {
      expect(r.status).toBe(404);
      expect(await r.text()).toBe('Not found');
      expect(r.headers.get('www-authenticate')).toBeNull();
    }
  });

  describe('the legacy /mcp switch (MCP_LEGACY_PATH_ENABLED)', () => {
    it('on by default; only the exact "false" retires /mcp (404, plain), /mcp/hypha stays', async () => {
      for (const value of [undefined, '', 'true', '0', 'FALSE']) {
        const { handlers } = setup({ MCP_LEGACY_PATH_ENABLED: value });
        expect((await handlers.mcp(post(AUDIENCE))).status).toBe(401);
      }
      const { handlers } = setup({ MCP_LEGACY_PATH_ENABLED: 'false' });
      for (const r of [
        await handlers.mcp(post(AUDIENCE)),
        await handlers.metadata(
          new Request(METADATA, { headers: { host: HOST } }),
        ),
      ]) {
        expect(r.status).toBe(404);
        expect(await r.text()).toBe('Not found');
        expectHeaders(r);
      }
      expect(
        (await handlers.channelMcp(post(HYPHA), ctx('hypha'))).status,
      ).toBe(401);
    });
  });

  describe('writes on /mcp/hypha', () => {
    const WRITE = {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'hypha_create_signal', arguments: {} },
    };
    const resolve: McpRequestDeps['resolve'] = async (claims) =>
      ({
        ok: true,
        caller: {
          kind: 'user',
          person: { id: 1 },
          address: '0x1',
          via: {
            clientId: claims.clientId,
            scopes: claims.scopes,
            spaceGrants: null,
            clientName: null,
          },
        },
      } as never);

    it("switch on: a write without its scope gets the step-up naming this URL's metadata", async () => {
      const { handlers } = setup({ MCP_WRITES_ENABLED: 'true' }, { resolve });
      const token = await issuer.sign(HYPHA, { scope: 'spaces:read' });
      const r = await handlers.channelMcp(
        at(HYPHA, token, { body: JSON.stringify(WRITE) }),
        ctx('hypha'),
      );
      expect(r.status).toBe(403);
      const challenge = r.headers.get('www-authenticate') ?? '';
      expect(challenge).toContain('insufficient_scope');
      expect(challenge).toContain('signals:write');
      expect(challenge).toContain(`resource_metadata="${HYPHA_METADATA}"`);
    });

    it('switch on: the metadata lists the write scopes; off: it does not, and the tool is absent', async () => {
      const on = setup({ MCP_WRITES_ENABLED: 'true' }, { resolve });
      const m = await on.handlers.channelMetadata(
        new Request(HYPHA_METADATA, { headers: { host: HOST } }),
        ctx('hypha'),
      );
      expect(
        ((await m.json()) as { scopes_supported: string[] }).scopes_supported,
      ).toContain('signals:write');

      const off = setup({}, { resolve });
      const token = await issuer.sign(HYPHA, { scope: 'spaces:read' });
      const r = await off.handlers.channelMcp(
        at(HYPHA, token, { body: JSON.stringify(WRITE) }),
        ctx('hypha'),
      );
      // No step-up while writes are off: the tool does not exist.
      expect(r.status).not.toBe(403);
      const m2 = await off.handlers.channelMetadata(
        new Request(HYPHA_METADATA, { headers: { host: HOST } }),
        ctx('hypha'),
      );
      expect(
        ((await m2.json()) as { scopes_supported: string[] }).scopes_supported,
      ).not.toContain('signals:write');
    });
  });
});
