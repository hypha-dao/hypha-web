import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  headers: new Headers(),
  layout: null as unknown,
  humanChat: true,
  requireTab: vi.fn(async () => undefined),
}));

vi.mock('next/headers', () => ({ headers: async () => state.headers }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
  redirect: () => {
    throw new Error('NEXT_REDIRECT');
  },
}));
vi.mock('@hypha-platform/feature-flags', () => ({
  getEnableHumanChat: async () => state.humanChat,
}));
vi.mock('../../../app/(wl)/_lib/space', () => ({
  getWhiteLabelSpace: async () => ({ screenLayout: state.layout }),
}));

import {
  WL_AUTH_HEADER,
  WL_LOGIN_ONLY_TABS,
  WL_MODE_HEADER,
  WL_SECTIONS,
  WL_TABS,
  apiAllowlistFor,
  isApiGetOnlyAllowed,
  isApiPostReadAllowed,
  isApiReadAllowed,
  isApiUploadAllowed,
  isApiWriteAllowed,
  isTabVisible,
  resolve,
  type ResolveOptions,
  type WhiteLabelConfig,
} from '..';
import { getSpaceTabs } from '../../../app/(wl)/_lib/tabs';
import { isWhiteLabelChatOn } from '../../../app/(wl)/_lib/chat';

const AUTH = JSON.stringify({
  privyClientId: 'client-1',
  cookieDomain: 'login.example',
});
const LOGIN = { [WL_MODE_HEADER]: 'host', [WL_AUTH_HEADER]: AUTH };
const MESSAGES_LAYOUT = { order: ['overview', 'messages', 'members'] };
let call = 0;
/** A fresh Space slug per case: `getSpaceTabs` is cached per slug. */
const slug = () => `s-messages-${++call}`;
const set = (
  entries: Record<string, string>,
  layout: unknown = MESSAGES_LAYOUT,
) => {
  state.headers = new Headers(entries);
  state.layout = layout;
};

describe('the messages tab', () => {
  it('is a tab and a section, login only', () => {
    expect(WL_TABS).toContain('messages');
    expect(WL_SECTIONS).toContain('messages');
    expect(WL_LOGIN_ONLY_TABS).toContain('messages');
  });

  it('a login host whose Space shows Messages lists it', async () => {
    set(LOGIN);
    expect(await getSpaceTabs(slug())).toContain('messages');
  });

  it('a read-only host and the frame never list it, even when the Space shows it', async () => {
    for (const entries of [
      { [WL_MODE_HEADER]: 'host' } as Record<string, string>,
      { [WL_MODE_HEADER]: 'embed' },
      { [WL_MODE_HEADER]: 'embed', [WL_AUTH_HEADER]: AUTH },
    ]) {
      set(entries);
      const tabs = await getSpaceTabs(slug());
      expect(tabs).not.toContain('messages');
      expect(isTabVisible(tabs, 'messages')).toBe(false);
    }
  });

  it('a Space that does not show Messages does not list it, on a login host', async () => {
    set(LOGIN, null);
    expect(await getSpaceTabs(slug())).not.toContain('messages');
    set(LOGIN, { ...MESSAGES_LAYOUT, hidden: ['messages'] });
    expect(await getSpaceTabs(slug())).not.toContain('messages');
  });

  it('is not listed with human chat off, so its path is the 404', async () => {
    set(LOGIN);
    const withChat = await getSpaceTabs(slug());
    state.humanChat = false;
    const tabs = await getSpaceTabs(slug());
    state.humanChat = true;
    expect(tabs).not.toContain('messages');
    // Only Messages goes: the other tabs and their order stay.
    expect(tabs).toEqual(withChat.filter((tab) => tab !== 'messages'));
    expect(isTabVisible(tabs, 'messages')).toBe(false);
  });
});

describe('the messages layout', () => {
  beforeEach(() => {
    set({});
    state.requireTab.mockClear();
  });

  it('checks the Space screen first (so a landing can redirect), then the login', async () => {
    // The layout's JSX uses the classic runtime in this test setup.
    (globalThis as { React?: typeof React }).React = React;
    vi.resetModules();
    vi.doMock('../../../app/(wl)/_lib/tabs', () => ({
      requireTab: state.requireTab,
    }));
    const { default: Layout } = await import(
      '../../../app/(wl)/wl/[id]/[lang]/messages/layout'
    );
    const params = Promise.resolve({ id: 's1', lang: 'en' });

    state.requireTab.mockImplementationOnce(async () => {
      throw new Error('NEXT_REDIRECT');
    });
    set({ [WL_MODE_HEADER]: 'host' });
    await expect(Layout({ children: null, params })).rejects.toThrow(
      'NEXT_REDIRECT',
    );

    // Past the tab check, a read-only host and the frame are still the 404.
    set({ [WL_MODE_HEADER]: 'host' });
    await expect(Layout({ children: null, params })).rejects.toThrow(
      'NOT_FOUND',
    );
    set({ [WL_MODE_HEADER]: 'embed' });
    await expect(Layout({ children: null, params })).rejects.toThrow(
      'NOT_FOUND',
    );

    set(LOGIN);
    await Layout({ children: null, params });
    expect(state.requireTab).toHaveBeenLastCalledWith(params, 'messages');
    vi.doUnmock('../../../app/(wl)/_lib/tabs');
  });
});

describe('who gets chat (engine and panel)', () => {
  beforeEach(() => {
    state.humanChat = true;
  });

  it('a login host whose Space shows Messages', async () => {
    set(LOGIN);
    expect(await isWhiteLabelChatOn(slug())).toBe(true);
  });

  it('not a read-only host, not the frame', async () => {
    set({ [WL_MODE_HEADER]: 'host' });
    expect(await isWhiteLabelChatOn(slug())).toBe(false);
    set({ [WL_MODE_HEADER]: 'embed' });
    expect(await isWhiteLabelChatOn(slug())).toBe(false);
  });

  it('not when the Space does not show Messages, nor with human chat off', async () => {
    set(LOGIN, null);
    expect(await isWhiteLabelChatOn(slug())).toBe(false);
    set(LOGIN);
    state.humanChat = false;
    expect(await isWhiteLabelChatOn(slug())).toBe(false);
  });
});

describe('the routes Messages needs', () => {
  const TOKEN = ['api', 'matrix', 'token'];
  const INTELLIGENCE = ['api', 'v1', 'people', 'me', 'intelligence'];
  const INBOX = ['api', 'v1', 'people', 'me', 'message-inbox-context'];
  const read = (segments: string[], login = true, method = 'GET') =>
    isApiReadAllowed(method, segments, 's1', apiAllowlistFor(login));

  it('a login host may get the token and read the member summary', () => {
    expect(isApiGetOnlyAllowed('GET', TOKEN, true)).toBe(true);
    expect(read(INTELLIGENCE)).toBe(true);
  });

  it('a read-only host and the frame may not', () => {
    expect(isApiGetOnlyAllowed('GET', TOKEN, false)).toBe(false);
    expect(read(TOKEN, false)).toBe(false);
    expect(read(INTELLIGENCE, false)).toBe(false);
    expect(isApiPostReadAllowed('POST', INBOX, false)).toBe(false);
  });

  it('the inbox names: POST only, and only with login', () => {
    expect(isApiPostReadAllowed('POST', INBOX, true)).toBe(true);
    expect(isApiPostReadAllowed('post', INBOX, true)).toBe(true);
    for (const method of ['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE']) {
      expect(isApiPostReadAllowed(method, INBOX, true), method).toBe(false);
    }
    // The GET of the same path (the app's nav badge) is not on a read list.
    expect(read(INBOX)).toBe(false);
  });

  it('the token: GET only, on no read list (so no HEAD)', () => {
    expect(isApiGetOnlyAllowed('get', TOKEN, true)).toBe(true);
    for (const method of ['HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(isApiGetOnlyAllowed(method, TOKEN, true), method).toBe(false);
    }
    expect(read(TOKEN)).toBe(false);
    expect(read(TOKEN, true, 'HEAD')).toBe(false);
  });

  it('the token and the summary: no other method through any list', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(read(TOKEN, true, method), method).toBe(false);
      expect(read(INTELLIGENCE, true, method), method).toBe(false);
      expect(isApiPostReadAllowed(method, TOKEN, true), method).toBe(false);
      expect(isApiPostReadAllowed(method, INTELLIGENCE, true), method).toBe(
        false,
      );
      expect(
        isApiWriteAllowed(method, TOKEN, 's1', true, ['quest', 'compass']),
        method,
      ).toBe(false);
      expect(isApiUploadAllowed(method, TOKEN, true), method).toBe(false);
    }
  });

  it('no sibling route opens: the other chat routes stay refused', () => {
    for (const segments of [
      ['api', 'matrix', 'agent-reply'],
      ['api', 'matrix', 'livekit', 'rejoin'],
      ['api', 'matrix', 'room-call-permissions'],
      ['api', 'matrix', 'turn-health'],
      ['api', 'matrix', 'call-artifacts', 'upload'],
      ['api', 'matrix', 'token', 'extra'],
      ['api', 'matrix'],
      ['api', 'v1', 'people', 'me', 'intelligence', 'extra'],
      ['api', 'v1', 'people', 'me', 'message-inbox-context', 'extra'],
      ['api', 'v1', 'people', 'alice', 'intelligence'],
      ['api', 'v1', 'people', 'alice', 'message-inbox-context'],
      ['api', 'v1', 'people', 'me', 'connect-agent'],
      ['api', 'v1', 'people', 'me', 'horizon'],
      ['api', 'v1', 'people', 'me', 'orientation'],
    ]) {
      const path = segments.join('/');
      expect(read(segments), path).toBe(false);
      expect(isApiPostReadAllowed('POST', segments, true), path).toBe(false);
      expect(isApiGetOnlyAllowed('GET', segments, true), path).toBe(false);
    }
  });
});

describe('through the resolver: a mapped host', () => {
  const options: ResolveOptions = { locales: ['en'], defaultLocale: 'en' };
  const config: WhiteLabelConfig = {
    clients: [],
    hostClients: [
      { id: 'ro', hosts: [{ host: 'ro.example', spaceSlug: 's1' }] },
      {
        id: 'login',
        hosts: [
          {
            host: 'login.example',
            spaceSlug: 's1',
            authConfig: {
              privyClientId: 'client-1',
              cookieDomain: 'login.example',
            },
          },
        ],
      },
    ],
    mainHosts: ['app.example'],
  };
  const at = (host: string, path: string, method = 'GET') =>
    resolve(host, path, config, { ...options, method });
  const allowed = { kind: 'api-allow', spaceSlug: 's1' };
  const refused = { kind: 'not-found', reason: 'api-not-allowed' };

  it('a login host reaches the three routes, a read-only host none', () => {
    for (const [path, method] of [
      ['/api/matrix/token', 'GET'],
      ['/api/v1/people/me/intelligence', 'GET'],
      ['/api/v1/people/me/message-inbox-context', 'POST'],
    ] as const) {
      expect(at('login.example', path, method), path).toEqual(allowed);
      expect(at('ro.example', path, method), path).toEqual(refused);
    }
  });

  it('a login host: the inbox names by POST only, the token by GET only', () => {
    expect(
      at('login.example', '/api/v1/people/me/message-inbox-context', 'GET'),
    ).toEqual(refused);
    for (const method of ['HEAD', 'POST']) {
      expect(at('login.example', '/api/matrix/token', method), method).toEqual(
        refused,
      );
    }
  });

  it('the Messages page path is rewritten into the white-label tree (its layout decides)', () => {
    expect(at('login.example', '/en/messages').kind).toBe('rewrite');
  });
});
