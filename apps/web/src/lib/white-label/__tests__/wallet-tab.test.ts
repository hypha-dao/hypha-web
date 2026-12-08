import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  headers: new Headers(),
  layout: null as unknown,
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
vi.mock('../../../app/(wl)/_lib/space', () => ({
  getWhiteLabelSpace: async () => ({ screenLayout: state.layout }),
}));

import {
  WL_AUTH_HEADER,
  WL_MODE_HEADER,
  WL_SECTIONS,
  WL_TABS,
  WL_LANDING_HEADER,
  WL_TABS_HEADER,
  apiAllowlistFor,
  classifyLink,
  isApiReadAllowed,
  isApiWriteAllowed,
  isTabVisible,
  landingTab,
  resolve,
  withoutLoginOnlyTabs,
  type ResolveOptions,
  type Tab,
  type WhiteLabelConfig,
  type WhiteLabelLinkContext,
} from '..';
import { isLoginHostRequest, requireLoginHost } from '../require-login';
import { getSpaceTabs, requireTab } from '../../../app/(wl)/_lib/tabs';

const AUTH = JSON.stringify({
  privyClientId: 'client-1',
  cookieDomain: 'login.example',
});
const WALLET_LAYOUT = { order: ['overview', 'wallet', 'members'] };
const set = (entries: Record<string, string>, layout: unknown = null) => {
  state.headers = new Headers(entries);
  state.layout = layout;
};
const LOGIN = { [WL_MODE_HEADER]: 'host', [WL_AUTH_HEADER]: AUTH };

describe('the wallet tab', () => {
  it('is a tab and a section, with the screen key as its URL segment', () => {
    expect(WL_TABS).toContain('wallet');
    expect(WL_SECTIONS).toContain('wallet');
  });

  it('withoutLoginOnlyTabs: kept with login, dropped without, nothing else touched', () => {
    const tabs: Tab[] = ['overview', 'wallet', 'members'];
    expect(withoutLoginOnlyTabs(tabs, true)).toEqual(tabs);
    expect(withoutLoginOnlyTabs(tabs, false)).toEqual(['overview', 'members']);
    expect(withoutLoginOnlyTabs([], false)).toEqual([]);
  });
});

describe('the landing never picks the wallet', () => {
  it('landingTab skips a login-only tab; a list of only that tab still lands on it', () => {
    expect(landingTab(['wallet', 'overview', 'members'])).toBe('overview');
    expect(landingTab(['overview', 'wallet'])).toBe('overview');
    expect(landingTab(['wallet'])).toBe('wallet');
    expect(landingTab(undefined)).toBe('overview');
  });

  it('a read-only host whose client lists wallet first: the bare path redirects, never a 404', async () => {
    set(
      {
        [WL_MODE_HEADER]: 'host',
        [WL_TABS_HEADER]: 'wallet,overview',
        [WL_LANDING_HEADER]: '1',
      },
      WALLET_LAYOUT,
    );
    await expect(
      requireTab(Promise.resolve({ id: 's-landing-ro', lang: 'en' }), 'wallet'),
    ).rejects.toThrow('NEXT_REDIRECT');
  });

  it('a login host whose Space puts Wallet first: the bare path goes to the next tab', async () => {
    set(
      { ...LOGIN, [WL_LANDING_HEADER]: '1' },
      { order: ['wallet', 'overview', 'members'] },
    );
    await expect(
      requireTab(
        Promise.resolve({ id: 's-landing-login', lang: 'en' }),
        'wallet',
      ),
    ).rejects.toThrow('NEXT_REDIRECT');
    await expect(
      requireTab(
        Promise.resolve({ id: 's-landing-login', lang: 'en' }),
        'overview',
      ),
    ).resolves.toBeUndefined();
  });
});

describe('who gets the wallet: the server rule', () => {
  beforeEach(() => set({}));

  it('isLoginHostRequest: a host with login settings only, fail closed', () => {
    expect(isLoginHostRequest(new Headers(LOGIN))).toBe(true);
    for (const entries of [
      {} as Record<string, string>,
      { [WL_MODE_HEADER]: 'host' },
      { [WL_MODE_HEADER]: 'embed', [WL_AUTH_HEADER]: AUTH },
      { [WL_MODE_HEADER]: 'host', [WL_AUTH_HEADER]: 'nope' },
    ]) {
      expect(isLoginHostRequest(new Headers(entries))).toBe(false);
    }
  });

  it('requireLoginHost: a login host passes; a read-only host and the frame are the 404', async () => {
    set(LOGIN);
    await expect(requireLoginHost()).resolves.toBeUndefined();
    set({ [WL_MODE_HEADER]: 'host' });
    await expect(requireLoginHost()).rejects.toThrow('NOT_FOUND');
    set({ [WL_MODE_HEADER]: 'embed', [WL_AUTH_HEADER]: AUTH });
    await expect(requireLoginHost()).rejects.toThrow('NOT_FOUND');
    set({});
    await expect(requireLoginHost()).rejects.toThrow('NOT_FOUND');
  });

  it('getSpaceTabs: a login host whose Space shows Wallet lists it', async () => {
    set(LOGIN, WALLET_LAYOUT);
    expect(await getSpaceTabs('s-login-shows')).toContain('wallet');
  });

  it('getSpaceTabs: a read-only host and the frame never list it, even when the Space shows it', async () => {
    set({ [WL_MODE_HEADER]: 'host' }, WALLET_LAYOUT);
    expect(await getSpaceTabs('s-ro')).not.toContain('wallet');
    set({ [WL_MODE_HEADER]: 'embed' }, WALLET_LAYOUT);
    expect(await getSpaceTabs('s-frame')).not.toContain('wallet');
    // ...nor when the client's own list names it.
    set(
      { [WL_MODE_HEADER]: 'host', [WL_TABS_HEADER]: 'overview,wallet' },
      WALLET_LAYOUT,
    );
    expect(await getSpaceTabs('s-ro-listed')).toEqual(['overview']);
  });

  it('getSpaceTabs: a Space that hides Wallet (or does not list it) does not list it, on a login host', async () => {
    set(LOGIN, { order: WALLET_LAYOUT.order, hidden: ['wallet'] });
    expect(await getSpaceTabs('s-hides')).not.toContain('wallet');
    set(LOGIN, null);
    expect(await getSpaceTabs('s-default')).not.toContain('wallet');
  });

  it('the 404 list agrees: wallet is not visible where getSpaceTabs drops it', async () => {
    set({ [WL_MODE_HEADER]: 'host' }, WALLET_LAYOUT);
    expect(isTabVisible(await getSpaceTabs('s-ro-404'), 'wallet')).toBe(false);
    set(LOGIN, WALLET_LAYOUT);
    expect(isTabVisible(await getSpaceTabs('s-login-404'), 'wallet')).toBe(
      true,
    );
  });
});

describe('the wallet layout', () => {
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
      '../../../app/(wl)/wl/[id]/[lang]/wallet/layout'
    );
    const params = Promise.resolve({ id: 's1', lang: 'en' });

    // A landing request the tab check redirects never reaches the login check.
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
    expect(state.requireTab).toHaveBeenLastCalledWith(params, 'wallet');
    vi.doUnmock('../../../app/(wl)/_lib/tabs');
  });
});

describe('the two reads on the signed-in list', () => {
  const ASSETS = ['api', 'v1', 'people', 'alice', 'assets'];
  const HOME = ['api', 'v1', 'people', 'alice', 'energy', 'home'];
  const signedIn = apiAllowlistFor(true);
  const signedOut = apiAllowlistFor(false);
  const ok = (segments: string[], list = signedIn, method = 'GET') =>
    isApiReadAllowed(method, segments, 's1', list);

  it('a login host may read both', () => {
    expect(ok(ASSETS)).toBe(true);
    expect(ok(HOME)).toBe(true);
    expect(ok(ASSETS, signedIn, 'HEAD')).toBe(true);
  });

  it('a read-only host and the frame (base list) may not', () => {
    expect(ok(ASSETS, signedOut)).toBe(false);
    expect(ok(HOME, signedOut)).toBe(false);
  });

  it('GET and HEAD only, even on a login host', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(ok(ASSETS, signedIn, method), method).toBe(false);
      expect(
        isApiWriteAllowed(method, ASSETS, 's1', true, ['quest', 'compass']),
        method,
      ).toBe(false);
    }
  });

  it('nothing else under people/ opens: no other person route, no sibling name as a person', () => {
    for (const rest of [
      ['people', 'alice'],
      ['people', 'alice', 'transactions'],
      ['people', 'alice', 'spaces'],
      ['people', 'alice', 'banking', 'accounts'],
      ['people', 'alice', 'energy'],
      ['people', 'alice', 'assets', 'extra'],
      ['people', 'alice', 'energy', 'home', 'extra'],
      ['people', 'me', 'assets'],
      ['people', 'me', 'energy', 'home'],
      ['people', 'by-web3-addresses', 'assets'],
      ['people', 'create-profile', 'assets'],
      ['people', 'edit-profile', 'assets'],
      ['people', 'search', 'assets'],
      ['people', 'search', 'energy', 'home'],
      ['people', 'a/b', 'assets'],
      ['people', 'a\\b', 'assets'],
      ['people', '.', 'assets'],
      ['people', '..', 'assets'],
      ['people', 'x'.repeat(201), 'assets'],
    ]) {
      expect(ok(['api', 'v1', ...rest]), rest.join('/')).toBe(false);
    }
    // The routes beside them that were already on the list are unchanged.
    expect(ok(['api', 'v1', 'people', 'me'])).toBe(true);
    expect(ok(['api', 'v1', 'people', 'by-web3-address', '0xabc'])).toBe(true);
  });

  it('the Space-scoped routes the view needs are on the lists (verified, not assumed)', () => {
    for (const rest of [
      ['spaces', 's1'],
      ['spaces', 's1', 'energy'],
      ['spaces', 's1', 'assets-without-balances'],
      ['currency-rates'],
    ]) {
      expect(ok(['api', 'v1', ...rest], signedOut), rest.join('/')).toBe(true);
    }
    expect(ok(['api', 'v1', 'people', 'me'])).toBe(true);
    expect(ok(['api', 'v1', 'people', 'me'], signedOut)).toBe(false);
    // Another Space's reads stay refused.
    expect(ok(['api', 'v1', 'spaces', 'other', 'energy'])).toBe(false);
  });

  it('the routes the actions would need stay off the list', () => {
    for (const rest of [
      ['transfer-recipients'],
      ['people', 'me', 'intelligence'],
      ['spaces', 's1', 'wallet-transferable-tokens'],
      ['spaces', 's1', 'funding', 'accounts'],
      ['people', 'alice', 'banking', 'bank-customers'],
    ]) {
      expect(ok(['api', 'v1', ...rest]), rest.join('/')).toBe(false);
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
  const call = (host: string, path: string) =>
    resolve(host, path, config, { ...options, method: 'GET' });

  it('a login host reaches both, a read-only host does not', () => {
    for (const path of [
      '/api/v1/people/alice/assets',
      '/api/v1/people/alice/energy/home',
    ]) {
      expect(call('login.example', path), path).toEqual({
        kind: 'api-allow',
        spaceSlug: 's1',
      });
      expect(call('ro.example', path), path).toEqual({
        kind: 'not-found',
        reason: 'api-not-allowed',
      });
    }
  });

  it('a stored slug with non-ASCII letters (a free-text nickname) reaches both', () => {
    for (const slug of ['j%C3%B3se', 'ana-mar%C3%ADa']) {
      for (const tail of ['assets', 'energy/home']) {
        expect(
          call('login.example', `/api/v1/people/${slug}/${tail}`).kind,
          `${slug}/${tail}`,
        ).toBe('api-allow');
      }
    }
  });

  it('a dot segment or an encoded slash never reaches either route', () => {
    for (const path of [
      '/api/v1/people/../assets',
      '/api/v1/people/%2e%2e/assets',
      '/api/v1/people/a%2Fb/assets',
      '/api/v1/people/me/assets',
    ]) {
      expect(call('login.example', path).kind, path).not.toBe('api-allow');
    }
  });

  it('the wallet page is a section: /en/wallet resolves on a host', () => {
    expect(call('login.example', '/en/wallet')).toMatchObject({
      kind: 'rewrite',
    });
  });
});

describe('links from the wallet', () => {
  const app = 'https://app.example';
  const here = 'https://space.partner.example';
  const locales = ['en', 'pt'];
  const host = (tabs?: readonly Tab[]): WhiteLabelLinkContext => ({
    mode: 'host',
    spaceSlug: 'space-one',
    lang: 'en',
    fullAppOrigin: app,
    ...(tabs ? { tabs } : {}),
  });

  it('the Wallet link of this Space stays on the host', () => {
    for (const [href, expected] of [
      ['/en/dho/space-one/wallet', '/en/wallet'],
      ['/pt/wallet', '/pt/wallet'],
    ] as const) {
      expect(classifyLink(href, host(), here, locales), href).toEqual({
        kind: 'internal',
        href: expected,
      });
    }
  });

  it('the full wallet and its member-area links leave to the full app', () => {
    for (const href of [
      '/en/my-wallet',
      '/en/my-wallet/actions/fund-a-space',
      '/en/my-wallet/assets/some-token',
      '/en/profile/alice',
      '/en/%6dy-wallet',
    ]) {
      const decision = classifyLink(href, host(), here, locales);
      expect(decision?.kind, href).toBe('external');
      if (decision?.kind === 'external') {
        expect(new URL(decision.href).origin, href).toBe(app);
      }
    }
  });

  it('with the tab left out of the list, a link to it does not stay on the host', () => {
    const decision = classifyLink(
      '/en/dho/space-one/wallet',
      host(['overview', 'members']),
      here,
      locales,
    );
    expect(decision).not.toEqual({ kind: 'internal', href: '/en/wallet' });
  });
});
