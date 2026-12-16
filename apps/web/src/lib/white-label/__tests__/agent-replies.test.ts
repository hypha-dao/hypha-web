import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { reply, verify } = vi.hoisted(() => ({
  reply: vi.fn(),
  verify: vi.fn(),
}));

vi.mock('@hypha-platform/chat-server', () => ({
  replyToMatrixAgentMention: reply,
  verifyPrivyAuthToken: verify,
}));
// next-intl cannot load under vitest; the white-label paths never call it.
vi.mock('@hypha-platform/i18n', () => ({
  middleware: () => new Response(null),
  routing: { locales: ['en', 'pt'], defaultLocale: 'en' },
}));

import {
  WHITE_LABEL_HOST_CONFIG_ENV,
  WL_AGENT_REPLIES_HEADER,
  WL_SPACE_HEADER,
  apiRequestHeaders,
  isApiAgentReplyAllowed,
  parseAgentReplies,
  parseWhiteLabelHostConfig,
  resolve,
  type ResolveOptions,
  type WhiteLabelConfig,
  type WhiteLabelHostClientRecord,
} from '..';
import {
  AGENT_REPLIES_KILL_ENV,
  isAgentRepliesKilled,
  isHostAgentRepliesOn,
} from '../agent-replies';
import { middleware } from '../../../middleware';
import { POST } from '../../../app/api/matrix/agent-reply/route';

const AUTH = { privyClientId: 'client-abc123', cookieDomain: 'a.example.test' };
const PATH = '/api/matrix/agent-reply';
const SEGMENTS = ['api', 'matrix', 'agent-reply'];

const OPTIONS: ResolveOptions = {
  locales: ['en', 'pt'],
  defaultLocale: 'en',
  method: 'POST',
};

function configWith(
  client: Partial<WhiteLabelHostClientRecord>,
  login = true,
): WhiteLabelConfig {
  return {
    clients: [],
    hostClients: [
      {
        id: 'client-a',
        ...client,
        hosts: [
          {
            host: 'a.example.test',
            spaceSlug: 'space-a',
            ...(login ? { authConfig: AUTH } : {}),
          },
        ],
      },
    ],
    mainHosts: ['app.example.test'],
  };
}

describe('agentReplies in a host client record', () => {
  it('only the boolean true turns it on; absent is not set', () => {
    expect(parseAgentReplies(undefined)).toEqual({});
    expect(parseAgentReplies(true)).toEqual({ agentReplies: true });
    for (const value of [false, 'true', 'on', 1, null, {}, []]) {
      expect(parseAgentReplies(value), String(value)).toEqual({
        agentReplies: false,
      });
    }
  });

  it('is read from the host configuration', () => {
    const [on, off, unset] = parseWhiteLabelHostConfig(
      JSON.stringify([
        {
          id: 'on',
          agentReplies: true,
          hosts: [{ host: 'on.example.test', space: 's' }],
        },
        {
          id: 'off',
          agentReplies: 'yes',
          hosts: [{ host: 'off.example.test', space: 's' }],
        },
        { id: 'unset', hosts: [{ host: 'unset.example.test', space: 's' }] },
      ]),
    );
    expect(on?.agentReplies).toBe(true);
    expect(off?.agentReplies).toBe(false);
    expect(unset?.agentReplies).toBeUndefined();
  });
});

describe('the agent-reply allowlist entry', () => {
  it('a host with login whose client turned it on may POST', () => {
    expect(
      resolve('a.example.test', PATH, configWith({ agentReplies: true }), {
        ...OPTIONS,
      }),
    ).toEqual({ kind: 'api-allow', spaceSlug: 'space-a', agentReplies: true });
  });

  it('refused (404) where the switch is off or unset', () => {
    for (const client of [{}, { agentReplies: false }]) {
      expect(
        resolve('a.example.test', PATH, configWith(client), OPTIONS),
      ).toEqual({ kind: 'not-found', reason: 'api-not-allowed' });
    }
  });

  it('refused on a host without login, even with the switch on', () => {
    expect(
      resolve(
        'a.example.test',
        PATH,
        configWith({ agentReplies: true }, false),
        OPTIONS,
      ),
    ).toEqual({ kind: 'not-found', reason: 'api-not-allowed' });
  });

  it('POST only, and only this path', () => {
    for (const method of ['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE']) {
      expect(isApiAgentReplyAllowed(method, SEGMENTS, true, true), method).toBe(
        false,
      );
    }
    for (const segments of [
      ['api', 'matrix', 'agent-reply', 'extra'],
      ['api', 'matrix', 'agent'],
      ['api', 'matrix', 'livekit', 'rejoin'],
      ['api', 'matrix', 'room-call-permissions'],
    ]) {
      expect(
        isApiAgentReplyAllowed('POST', segments, true, true),
        segments.join('/'),
      ).toBe(false);
    }
  });

  it('turning it on opens nothing else', () => {
    const on = configWith({ agentReplies: true });
    for (const path of [
      '/api/matrix/livekit/rejoin',
      '/api/matrix/call-artifacts/upload',
      '/api/v1/people/search',
    ]) {
      expect(resolve('a.example.test', path, on, OPTIONS).kind, path).toBe(
        'not-found',
      );
    }
  });

  it('pages of the host carry the value (login only)', () => {
    const page = { ...OPTIONS, method: 'GET' };
    const on = resolve(
      'a.example.test',
      '/overview',
      configWith({ agentReplies: true }),
      page,
    );
    const off = resolve('a.example.test', '/overview', configWith({}), page);
    const readOnly = resolve(
      'a.example.test',
      '/overview',
      configWith({ agentReplies: true }, false),
      page,
    );
    expect(on.kind === 'rewrite' && on.mode === 'host' && on.agentReplies).toBe(
      true,
    );
    expect(
      off.kind === 'rewrite' && off.mode === 'host' && off.agentReplies,
    ).toBe(false);
    expect(
      readOnly.kind === 'rewrite' &&
        readOnly.mode === 'host' &&
        readOnly.agentReplies,
    ).toBe(false);
  });
});

describe('the switch on a request', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('API headers carry it only for a mapped host with the switch on', () => {
    const inbound = new Headers({
      [WL_AGENT_REPLIES_HEADER]: 'on',
      [WL_SPACE_HEADER]: 'forged',
    });
    // Main app: inbound copies are dropped, none is set.
    const main = apiRequestHeaders(inbound);
    expect(main.get(WL_AGENT_REPLIES_HEADER)).toBeNull();
    expect(main.get(WL_SPACE_HEADER)).toBeNull();
    // A host with the switch off: the visitor's copy does not survive.
    expect(
      apiRequestHeaders(inbound, 'space-a').get(WL_AGENT_REPLIES_HEADER),
    ).toBeNull();
    expect(
      apiRequestHeaders(inbound, 'space-a', { agentReplies: true }).get(
        WL_AGENT_REPLIES_HEADER,
      ),
    ).toBe('on');
  });

  it('the kill switch turns every host off; only `off` does', () => {
    const on = new Headers({ [WL_AGENT_REPLIES_HEADER]: 'on' });
    expect(isHostAgentRepliesOn(on, {})).toBe(true);
    expect(isHostAgentRepliesOn(on, { [AGENT_REPLIES_KILL_ENV]: 'off' })).toBe(
      false,
    );
    expect(
      isHostAgentRepliesOn(on, { [AGENT_REPLIES_KILL_ENV]: ' OFF ' }),
    ).toBe(false);
    for (const value of ['', 'on', 'false', '0']) {
      expect(isAgentRepliesKilled({ [AGENT_REPLIES_KILL_ENV]: value })).toBe(
        false,
      );
    }
    expect(isHostAgentRepliesOn(new Headers(), {})).toBe(false);
    expect(
      isHostAgentRepliesOn(new Headers({ [WL_AGENT_REPLIES_HEADER]: '1' }), {}),
    ).toBe(false);
  });
});

describe('middleware passes the switch on', () => {
  const forwarded = (response: Response, name: string): string | null =>
    response.headers.get(`x-middleware-request-${name}`);
  const hostConfig = (agentReplies?: boolean) =>
    JSON.stringify([
      {
        id: 'client-a',
        ...(agentReplies === undefined ? {} : { agentReplies }),
        hosts: [{ host: 'a.example.test', space: 'space-a', authConfig: AUTH }],
      },
    ]);
  const call = (
    path: string,
    method: string,
    headers?: Record<string, string>,
  ) =>
    middleware(
      new NextRequest(new URL(path, 'https://a.example.test'), {
        method,
        headers: { host: 'a.example.test', ...headers },
      }),
    );

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('switch on: the POST runs with the header; pages carry it too', () => {
    vi.stubEnv(WHITE_LABEL_HOST_CONFIG_ENV, hostConfig(true));
    const api = call(PATH, 'POST');
    expect(api.status).toBe(200);
    expect(forwarded(api, WL_AGENT_REPLIES_HEADER)).toBe('on');
    expect(forwarded(api, WL_SPACE_HEADER)).toBe('space-a');
    const page = call('/overview', 'GET');
    expect(forwarded(page, WL_AGENT_REPLIES_HEADER)).toBe('on');
  });

  it('switch off: the POST is a 404, and a forged header does not reach a page', () => {
    vi.stubEnv(WHITE_LABEL_HOST_CONFIG_ENV, hostConfig());
    expect(call(PATH, 'POST').status).toBe(404);
    const page = call('/overview', 'GET', { [WL_AGENT_REPLIES_HEADER]: 'on' });
    expect(forwarded(page, WL_AGENT_REPLIES_HEADER)).toBeNull();
  });
});

describe('POST /api/matrix/agent-reply on a host', () => {
  const call = (headers: Record<string, string>) =>
    POST(
      new NextRequest(`https://x.example${PATH}`, {
        method: 'POST',
        headers: { authorization: 'Bearer t', ...headers },
        body: JSON.stringify({ roomId: '!room:x', spaceSlug: 'space-a' }),
      }),
    );

  beforeEach(() => {
    vi.stubEnv(AGENT_REPLIES_KILL_ENV, '');
    verify.mockReset().mockResolvedValue({ valid: true });
    reply.mockReset().mockResolvedValue({ replied: true });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('switch off: refused before auth and before the model call', async () => {
    const res = await call({ [WL_SPACE_HEADER]: 'space-a' });
    expect(res.status).toBe(404);
    expect(verify).not.toHaveBeenCalled();
    expect(reply).not.toHaveBeenCalled();
  });

  it('switch on: answered', async () => {
    const res = await call({
      [WL_SPACE_HEADER]: 'space-a',
      [WL_AGENT_REPLIES_HEADER]: 'on',
    });
    expect(res.status).toBe(200);
    expect(reply).toHaveBeenCalledTimes(1);
  });

  it('kill switch: refused even where the client turned it on', async () => {
    vi.stubEnv(AGENT_REPLIES_KILL_ENV, 'off');
    const res = await call({
      [WL_SPACE_HEADER]: 'space-a',
      [WL_AGENT_REPLIES_HEADER]: 'on',
    });
    expect(res.status).toBe(404);
    expect(reply).not.toHaveBeenCalled();
  });

  it('the main app never reads the switch', async () => {
    for (const value of ['', 'off']) {
      vi.stubEnv(AGENT_REPLIES_KILL_ENV, value);
      const res = await call({});
      expect(res.status, value).toBe(200);
    }
    expect(reply).toHaveBeenCalledTimes(2);
  });
});
