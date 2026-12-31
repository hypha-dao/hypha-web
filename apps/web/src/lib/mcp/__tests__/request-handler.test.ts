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
import { CHANNEL_REFUSAL_MESSAGES } from '../../authorize-request';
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
const HYPHA_ID = '8bab779e-6b85-41e9-b62b-b39bfcebebc5';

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
          ? [
              'spaces:read',
              'signals:write',
              'quests:write',
              'compass:write',
              'pipeline:write',
              'core-contributors:write',
              'proposals:write',
              'offline_access',
            ]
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
    bindPerson: async (caller) => ({ ok: true, caller: caller as never }),
    // Hypha is served (active, a main source, its resource rows enabled); any other slug is not
    // unless a test says so.
    findServedChannel: async ({ slug }) =>
      slug === 'hypha' ? { id: HYPHA_ID, slug } : null,
    // The client's grant on the channel is active, with a ceiling of every scope.
    resolveChannel: async ({ channelSlug }) => ({
      ok: true,
      channelId: HYPHA_ID,
      slug: channelSlug ?? 'hypha',
      ceiling: [
        'spaces:read',
        'offline_access',
        'signals:write',
        'quests:write',
        'compass:write',
        'pipeline:write',
        'core-contributors:write',
        'proposals:write',
      ],
      publishVotesOnChain: true,
    }),
    featuresFor: () => features as never,
    spaceUrl: (slug) => `https://app.example/en/dho/${slug}/overview`,
    proposalUrl: (space, slug) =>
      `https://app.example/en/dho/${space}/agreements/proposal/${slug}`,
    signalUrl: (space, slug) =>
      `https://app.example/en/dho/${space}/coherence?signal=${slug}`,
    questUrl: (space, slug) =>
      `https://app.example/en/dho/${space}/quests/quest/${slug}`,
    questTaskUrl: (space, quest, task) =>
      `https://app.example/en/dho/${space}/quests/quest/${quest}/tasks/${task}`,
    questDraftUrl: (space, id) =>
      `https://app.example/en/dho/${space}/quests/new?draft=${id}`,
    personUrl: (slug) => `https://app.example/en/profile/${slug}`,
    chatUrl: (roomId, messageId) =>
      `https://app.example/en/messages?chat=${encodeURIComponent(roomId)}${
        messageId ? `&msg=${encodeURIComponent(messageId)}` : ''
      }`,
    compassUrl: (space, key) =>
      `https://app.example/en/dho/${space}/compass${
        key ? `?section=${key}` : ''
      }`,
    compassProposeUrl: (space, keys) =>
      `https://app.example/en/dho/${space}/compass/create${
        keys && keys.length > 0 ? `?sections=${keys.join(',')}` : ''
      }`,
    pipelineUrl: (space) => `https://app.example/en/dho/${space}/pipeline`,
    dealUrl: (space, id) =>
      `https://app.example/en/dho/${space}/pipeline/deal/${id}`,
    coreContributorUrl: (space, slug) =>
      `https://app.example/en/dho/${space}/core-contributors/person/${slug}`,
    proposalDraftUrl: (space, type, id) =>
      `https://app.example/en/dho/${space}/agreements/create/${type}?draft=${id}`,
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
      'hypha_list_chats',
      'hypha_list_chat_messages',
      'hypha_get_my_vote',
      'hypha_list_signals',
      'hypha_get_signal',
      'hypha_get_signal_discussion',
      'hypha_list_quests',
      'hypha_get_quest',
      'hypha_list_quest_tasks',
      'hypha_get_quest_task',
      'hypha_list_quest_drafts',
      'hypha_get_quest_draft',
      'hypha_list_compass_sections',
      'hypha_get_compass_section',
      'hypha_get_compass_section_discussion',
      'hypha_get_pipeline_config',
      'hypha_list_deals',
      'hypha_get_deal',
      'hypha_list_core_contributors',
      'hypha_list_core_contributor_updates',
      'hypha_list_proposal_types',
      'hypha_list_proposal_drafts',
      'hypha_get_proposal_draft',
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

describe('listen streams and response types (#2998)', () => {
  type Exchange = { method: string; response: Response };

  /** A connected modern client, with every exchange it made over the handler. */
  async function connectRecording(url: string) {
    const { handlers, features } = setup();
    const exchanges: Exchange[] = [];
    const token = await issuer.sign(url);
    const transport = new StreamableHTTPClientTransport(new URL(url), {
      fetch: async (input, init) => {
        const request = new Request(input as string, init);
        request.headers.set('host', HOST);
        const { method } = (await request.clone().json()) as { method: string };
        const response =
          url === AUDIENCE
            ? await handlers.mcp(request)
            : await handlers.channelMcp(request, {
                params: Promise.resolve({ channel: 'hypha' }),
              });
        exchanges.push({ method, response: response.clone() });
        return response;
      },
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    });
    // With `listChanged` set, the client opens a listen stream on connect
    // when the server advertises the capability.
    const client = new Client(
      { name: 'test', version: '0.0.0' },
      {
        versionNegotiation: { mode: 'auto' },
        listChanged: { tools: { onChanged: () => undefined } },
      },
    );
    await client.connect(transport);
    return { client, exchanges, features };
  }

  /** The body of a response that must end by itself; fails if it stays open. */
  const bodyOf = (response: Response) =>
    Promise.race([
      response.text(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('the stream stayed open')), 1000),
      ),
    ]);

  it.each([AUDIENCE, HYPHA])(
    '%s: subscriptions/listen is acknowledged, then completes',
    async (url) => {
      const { client, exchanges } = await connectRecording(url);
      const subscription = await client.listen({ toolsListChanged: true });
      const listen = exchanges.find(
        (e) => e.method === 'subscriptions/listen',
      )!;
      const body = await bodyOf(listen.response);
      expect(body).toContain('notifications/subscriptions/acknowledged');
      expect(body).toContain('"resultType":"complete"');
      expect(subscription.honoredFilter).toEqual({});
      await client.close();
    },
  );

  it('connecting opens no listen stream', async () => {
    const { client, exchanges } = await connectRecording(AUDIENCE);
    await client.listTools();
    expect(exchanges.map((e) => e.method)).not.toContain(
      'subscriptions/listen',
    );
    await client.close();
  });

  it('a tool call answers plain JSON, with no response mode warning', async () => {
    const warn = vi.mocked(console.warn);
    warn.mockClear();
    const { client, exchanges, features } = await connectRecording(AUDIENCE);
    await client.callTool({ name: 'hypha_list_spaces', arguments: {} });
    const call = exchanges.find((e) => e.method === 'tools/call')!;
    expect(call.response.headers.get('content-type')).toContain(
      'application/json',
    );
    expect(features.listSpaces).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('responseMode');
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

  describe('asking for more permission only when it can be granted', () => {
    const writeArguments = {
      name: 'hypha_create_signal',
      arguments: {
        spaceSlug: 'a-space',
        type: 'Need',
        title: 'A title',
        description: 'A description',
      },
    };
    const noWriteCeiling = {
      resolveChannel: async () => ({
        ok: true as const,
        channelId: HYPHA_ID,
        slug: 'hypha',
        ceiling: ['spaces:read', 'offline_access'],
        publishVotesOnChain: true,
      }),
    };

    it('a scope the channel ceiling does not hold is refused, not asked for again', async () => {
      const made = setup(WRITES, { resolve, ...noWriteCeiling });
      (made.features as Record<string, unknown>).createSignal = createSignal;
      const token = await issuer.sign(AUDIENCE, {
        scope: 'spaces:read signals:write',
      });
      // Not a 403 step-up (the app could ask again and never get the scope): a tool error.
      const client = await connectClient(made.handlers, token);
      const r = await client.callTool(writeArguments);
      expect(r.isError).toBe(true);
      expect(JSON.stringify(r.content)).toContain(
        'does not allow this app to write',
      );
      expect(createSignal).not.toHaveBeenCalled();
      await client.close();
      // One audit line for the refused write, with who was refused (ids only).
      const writes = made.logs.filter(
        (l) => (l as { tool?: string }).tool === 'hypha_create_signal',
      );
      expect(writes).toEqual([
        expect.objectContaining({
          outcome: 'scope_not_allowed',
          write: { channelId: HYPHA_ID, personId: 1 },
        }),
      ]);
    });

    it('a scope the authorization server cannot grant this app is refused too', async () => {
      const grantableScopes = vi.fn(async () => ['spaces:read']);
      const made = setup(WRITES, { resolve, grantableScopes });
      (made.features as Record<string, unknown>).createSignal = createSignal;
      const token = await issuer.sign(AUDIENCE, { scope: 'spaces:read' });
      const client = await connectClient(made.handlers, token);
      const r = await client.callTool(writeArguments);
      expect(r.isError).toBe(true);
      expect(JSON.stringify(r.content)).toContain(
        'does not allow this app to write',
      );
      await client.close();
      expect(grantableScopes).toHaveBeenCalledWith(
        expect.objectContaining({ clientId: expect.any(String) }),
      );
    });

    it('a scope it can grant still gets the step-up; a failing check falls back to the channel limits', async () => {
      const ok = setup(WRITES, {
        resolve,
        grantableScopes: async () => ['spaces:read', 'signals:write'],
      });
      const token = await issuer.sign(AUDIENCE, { scope: 'spaces:read' });
      expect((await ok.handlers.mcp(rpc(token, callWrite))).status).toBe(403);
      const failing = setup(WRITES, {
        resolve,
        grantableScopes: async () => {
          throw new Error('db down');
        },
      });
      expect((await failing.handlers.mcp(rpc(token, callWrite))).status).toBe(
        403,
      );
    });

    it('a normal request never asks the authorization server', async () => {
      const grantableScopes = vi.fn(async () => []);
      const made = setup(WRITES, { resolve, grantableScopes });
      (made.features as Record<string, unknown>).createSignal = createSignal;
      const token = await issuer.sign(AUDIENCE, {
        scope: 'spaces:read signals:write',
      });
      await made.handlers.mcp(rpc(token, callWrite));
      expect(grantableScopes).not.toHaveBeenCalled();
    });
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
    'hypha_create_compass_section',
    'hypha_update_compass_section',
    'hypha_delete_compass_section',
    'hypha_comment_compass_section',
  ])(
    '%s without compass:write gets a step-up for compass:write',
    async (name) => {
      const { handlers } = withWrite();
      const token = await issuer.sign(AUDIENCE, { scope: 'spaces:read' });
      const r = await handlers.mcp(
        rpc(token, { ...callWrite, params: { name, arguments: {} } }),
      );
      expect(r.status).toBe(403);
      expect(r.headers.get('www-authenticate') ?? '').toContain(
        'scope="spaces:read compass:write"',
      );
      const body = (await r.json()) as { message: string };
      expect(body.message).toContain('Compass');
      expect(body.message).not.toContain('signals');
    },
  );

  it.each(['hypha_post_core_contributor_update'])(
    '%s without core-contributors:write gets a step-up for core-contributors:write',
    async (name) => {
      const { handlers } = withWrite();
      const token = await issuer.sign(AUDIENCE, { scope: 'spaces:read' });
      const r = await handlers.mcp(
        rpc(token, { ...callWrite, params: { name, arguments: {} } }),
      );
      expect(r.status).toBe(403);
      expect(r.headers.get('www-authenticate') ?? '').toContain(
        'scope="spaces:read core-contributors:write"',
      );
      const body = (await r.json()) as { message: string };
      expect(body.message).toContain('core contributor');
      expect(body.message).not.toContain('signals');
    },
  );

  it.each([
    'hypha_create_proposal_draft',
    'hypha_update_proposal_draft',
    'hypha_delete_proposal_draft',
  ])(
    '%s without proposals:write gets a step-up for proposals:write',
    async (name) => {
      const { handlers } = withWrite();
      // Another write scope does not stand in for this one.
      const token = await issuer.sign(AUDIENCE, {
        scope: 'spaces:read quests:write',
      });
      const r = await handlers.mcp(
        rpc(token, { ...callWrite, params: { name, arguments: {} } }),
      );
      expect(r.status).toBe(403);
      // The step-up asks for what the token has, plus the scope this tool needs.
      expect(r.headers.get('www-authenticate') ?? '').toContain(
        'scope="spaces:read quests:write proposals:write"',
      );
      const body = (await r.json()) as { message: string };
      expect(body.message).toContain('proposal drafts');
      expect(body.message).not.toContain('signals');
    },
  );

  it.each(['hypha_create_deal', 'hypha_update_deal', 'hypha_delete_deal'])(
    '%s without pipeline:write gets a step-up for pipeline:write',
    async (name) => {
      const { handlers } = withWrite();
      const token = await issuer.sign(AUDIENCE, { scope: 'spaces:read' });
      const r = await handlers.mcp(
        rpc(token, { ...callWrite, params: { name, arguments: {} } }),
      );
      expect(r.status).toBe(403);
      expect(r.headers.get('www-authenticate') ?? '').toContain(
        'scope="spaces:read pipeline:write"',
      );
      const body = (await r.json()) as { message: string };
      expect(body.message).toContain('Pipeline');
      expect(body.message).not.toContain('signals');
    },
  );

  it.each([
    'hypha_create_quest_draft',
    'hypha_update_quest_draft',
    'hypha_delete_quest_draft',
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
        write: { channelId: HYPHA_ID, personId: 1 },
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
      'hypha_update_quest_draft',
      'hypha_delete_quest_draft',
      'hypha_post_quest_update',
      'hypha_create_quest_task',
      'hypha_update_quest_task',
      'hypha_update_quest',
      'hypha_delete_quest',
      'hypha_create_compass_section',
      'hypha_update_compass_section',
      'hypha_delete_compass_section',
      'hypha_comment_compass_section',
      'hypha_create_deal',
      'hypha_update_deal',
      'hypha_delete_deal',
      'hypha_post_core_contributor_update',
      'hypha_create_proposal_draft',
      'hypha_update_proposal_draft',
      'hypha_delete_proposal_draft',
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
    expect(names).not.toContain('hypha_update_quest_draft');
    expect(names).not.toContain('hypha_delete_quest_draft');
    expect(names).not.toContain('hypha_post_quest_update');
    expect(names).not.toContain('hypha_create_quest_task');
    expect(names).not.toContain('hypha_update_quest_task');
    expect(names).not.toContain('hypha_update_quest');
    expect(names).not.toContain('hypha_delete_quest');
    expect(names).not.toContain('hypha_create_compass_section');
    expect(names).not.toContain('hypha_update_compass_section');
    expect(names).not.toContain('hypha_delete_compass_section');
    expect(names).not.toContain('hypha_comment_compass_section');
    expect(names).not.toContain('hypha_create_deal');
    expect(names).not.toContain('hypha_update_deal');
    expect(names).not.toContain('hypha_delete_deal');
    expect(names).toContain('hypha_get_compass_section_discussion');
    expect(names).toContain('hypha_list_deals');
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

  /** The real SDK client against `/mcp/<slug>` (in process), as a host connects. */
  async function connectChannel(
    handlers: ReturnType<typeof setup>['handlers'],
    token: string,
    slug = 'hypha',
  ) {
    const url = `https://${HOST}/mcp/${slug}`;
    const transport = new StreamableHTTPClientTransport(new URL(url), {
      fetch: (input, init) => {
        const request = new Request(input as string, init);
        request.headers.set('host', HOST);
        return handlers.channelMcp(request, ctx(slug));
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

  it('unknown, inactive, sourceless and MCP-off channels answer the same 404, before auth', async () => {
    // The resolver gives null for each of these alike (not active, no active main source,
    // resource row disabled or missing); a slug outside the shape is never looked up.
    const { handlers } = setup({}, { findServedChannel: async () => null });
    const token = await issuer.sign(HYPHA);
    const bodies = new Set<string>();
    for (const slug of [
      'hypha', // suspended, say
      'amsterdam', // MCP switched off (its resource row disabled), say
      'pending',
      'gone',
      'Hypha', // not the exact slug shape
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

  it("asks for the channel by slug and by the URL's own resource row; a slug outside the shape never reads the database", async () => {
    const findServedChannel = vi.fn(async () => null);
    const { handlers } = setup({}, { findServedChannel });
    for (const slug of ['Hypha', '..', 'a', '-x', 'x'.repeat(64)])
      await handlers.channelMcp(post(`https://${HOST}/mcp/${slug}`), ctx(slug));
    expect(findServedChannel).not.toHaveBeenCalled();
    await handlers.channelMcp(
      post(`https://${HOST}/mcp/amsterdam`),
      ctx('amsterdam'),
    );
    expect(findServedChannel).toHaveBeenCalledWith({
      slug: 'amsterdam',
      resource: `https://${HOST}/mcp/amsterdam`,
    });
  });

  it('the lookup is read again on every request', async () => {
    let served = true;
    const { handlers } = setup(
      {},
      {
        findServedChannel: async ({ slug }) =>
          served ? { id: HYPHA_ID, slug } : null,
      },
    );
    expect((await handlers.channelMcp(post(HYPHA), ctx('hypha'))).status).toBe(
      401,
    );
    served = false;
    expect((await handlers.channelMcp(post(HYPHA), ctx('hypha'))).status).toBe(
      404,
    );
  });

  it('a failed lookup fails closed: 500 with no detail, no tool runs', async () => {
    const { handlers, features } = setup(
      {},
      {
        findServedChannel: async () => {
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

  it('another channel is served: its tools run with the features of that channel (#2781 PR 4)', async () => {
    const AMSTERDAM = `https://${HOST}/mcp/amsterdam`;
    const resolveChannel = vi.fn(async () => ({
      ok: true as const,
      channelId: 'amsterdam-id',
      slug: 'amsterdam',
      ceiling: ['spaces:read', 'offline_access'],
      publishVotesOnChain: true,
    }));
    const amsterdamFeatures = {
      listSpaces: vi.fn(async () => emptyList),
    };
    const featuresFor = vi.fn(() => amsterdamFeatures as never);
    const { handlers, features } = setup(
      {},
      {
        findServedChannel: async ({ slug }) =>
          slug === 'amsterdam' ? { id: 'amsterdam-id', slug } : null,
        resolveChannel,
        featuresFor,
      },
    );
    const client = await connectChannel(
      handlers,
      await issuer.sign(AMSTERDAM),
      'amsterdam',
    );
    await client.callTool({ name: 'hypha_list_spaces', arguments: {} });
    expect(resolveChannel).toHaveBeenCalledWith(
      expect.objectContaining({
        channelSlug: 'amsterdam',
        audienceChannels: ['amsterdam'],
      }),
    );
    expect(featuresFor).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'amsterdam-id', slug: 'amsterdam' }),
    );
    expect(amsterdamFeatures.listSpaces).toHaveBeenCalledTimes(1);
    // Hypha's features (its database) are never reached from Amsterdam's URL.
    expect(features.listSpaces).not.toHaveBeenCalled();
    await client.close();
  });

  it('a grant suspended between two requests is refused at the next one (no cache), as a tool error with plain words', async () => {
    let status: 'active' | 'suspended' = 'active';
    const featuresFor = vi.fn();
    const { handlers, features } = setup(
      {},
      {
        resolveChannel: async () =>
          status === 'active'
            ? {
                ok: true,
                channelId: HYPHA_ID,
                slug: 'hypha',
                ceiling: ['spaces:read', 'offline_access'],
                publishVotesOnChain: true,
              }
            : { ok: false, code: 'grant_inactive' },
      },
    );
    featuresFor.mockImplementation(() => features);
    const client = await connectChannel(handlers, await issuer.sign(HYPHA));
    const first = await client.callTool({
      name: 'hypha_list_spaces',
      arguments: {},
    });
    expect(first.isError).toBeFalsy();
    expect(features.listSpaces).toHaveBeenCalledTimes(1);
    status = 'suspended';
    const second = await client.callTool({
      name: 'hypha_list_spaces',
      arguments: {},
    });
    expect(second.isError).toBe(true);
    expect(JSON.stringify(second.content)).toContain(
      CHANNEL_REFUSAL_MESSAGES.grant_inactive,
    );
    expect(features.listSpaces).toHaveBeenCalledTimes(1);
    await client.close();
  });

  it('a refused request runs no feature: none is bound for it', async () => {
    const featuresFor = vi.fn();
    const { handlers } = setup(
      {},
      {
        resolveChannel: async () => ({ ok: false, code: 'grant_missing' }),
        featuresFor,
      },
    );
    const client = await connectChannel(handlers, await issuer.sign(HYPHA));
    const r = await client.callTool({
      name: 'hypha_list_spaces',
      arguments: {},
    });
    expect(r.isError).toBe(true);
    expect(JSON.stringify(r.content)).toContain(
      CHANNEL_REFUSAL_MESSAGES.grant_missing,
    );
    expect(featuresFor).not.toHaveBeenCalled();
    await client.close();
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

  it('a Hypha that is not served stops the legacy /mcp too (same 404, before auth); /mcp checks its own resource row', async () => {
    const findServedChannel = vi.fn(async () => null);
    const { handlers } = setup({}, { findServedChannel });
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
    expect(findServedChannel).toHaveBeenCalledWith({
      slug: 'hypha',
      resource: AUDIENCE,
    });
  });

  it('the legacy /mcp goes through the same channel check as /mcp/hypha (Hypha, its grant)', async () => {
    const resolveChannel = vi.fn(async () => ({
      ok: true as const,
      channelId: HYPHA_ID,
      slug: 'hypha',
      ceiling: ['spaces:read', 'offline_access'],
      publishVotesOnChain: true,
    }));
    const { handlers } = setup({}, { resolveChannel });
    await handlers.mcp(
      at(AUDIENCE, await issuer.sign(AUDIENCE), {
        body: JSON.stringify(list),
      }),
    );
    expect(resolveChannel).toHaveBeenCalledWith(
      expect.objectContaining({
        channelSlug: 'hypha',
        audienceChannels: ['hypha'],
      }),
    );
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
