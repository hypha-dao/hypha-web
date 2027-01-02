import { NextRequest, NextResponse } from 'next/server';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  OAUTH_RETURN_MAX_MS,
  OAUTH_RETURN_NOT_READY_MAX_MS,
  OAUTH_RETURN_SIGNED_OUT_GRACE_MS,
  OAUTH_RETURN_SKIP_COOKIE,
  handBackPath,
  isOAuthReturnRouteEnabled,
  oauthReturnForwardTarget,
  resolveOAuthReturnStep,
  safeReturnPath,
  type OAuthReturnSnapshot,
} from '../oauth-return-route';
import { isAuthPagePath } from '../auth-pages-middleware';
import { middleware } from '../../middleware';

const { localeMiddleware } = vi.hoisted(() => {
  // The main app's middleware reads the image hosts when it loads.
  vi.stubEnv('NEXT_PUBLIC_IMAGE_HOSTS', 'images.example.org');
  return { localeMiddleware: vi.fn() };
});
afterAll(() => {
  vi.unstubAllEnvs();
});

// next-intl cannot load under vitest.
vi.mock('@hypha-platform/i18n', () => ({
  middleware: localeMiddleware,
  routing: { locales: ['en', 'pt'], defaultLocale: 'en' },
}));

const OAUTH =
  'privy_oauth_state=state-sentinel&privy_oauth_provider=google&privy_oauth_code=code-sentinel';

const forward = (
  overrides: Partial<Parameters<typeof oauthReturnForwardTarget>[0]> = {},
) =>
  oauthReturnForwardTarget({
    method: 'GET',
    pathname: '/en/dho/garden/agreements',
    search: `?${OAUTH}`,
    cookieNames: [],
    enabled: true,
    ...overrides,
  });

describe('which requests are forwarded to the sign-in return page', () => {
  it('forwards a returning sign-in, keeping where it started', () => {
    const target = forward({ search: `?invite=abc&${OAUTH}&layout=focus` });
    expect(target).not.toBeNull();
    const url = new URL(target as string, 'https://app.example.org');
    expect(url.pathname).toBe('/auth/oauth-return');
    expect(url.searchParams.get('privy_oauth_code')).toBe('code-sentinel');
    expect(url.searchParams.get('privy_oauth_state')).toBe('state-sentinel');
    expect(url.searchParams.get('privy_oauth_provider')).toBe('google');
    // The starting address, without Privy's parameters.
    expect(url.searchParams.get('to')).toBe(
      '/en/dho/garden/agreements?invite=abc&layout=focus',
    );
  });

  it('forwards from the root address', () => {
    const url = new URL(
      forward({ pathname: '/' }) as string,
      'https://app.example.org',
    );
    expect(url.searchParams.get('to')).toBe('/');
  });

  it.each([
    ['no Privy parameters', { search: '?invite=abc' }],
    ['the code alone', { search: '?privy_oauth_code=code-sentinel' }],
    [
      'an empty code',
      {
        search:
          '?privy_oauth_code=&privy_oauth_state=s&privy_oauth_provider=google',
      },
    ],
    ['a POST', { method: 'POST' }],
    ['the return page itself', { pathname: '/auth/oauth-return' }],
    // Signed in already: an account being linked, completed by the app.
    ['a Privy session cookie', { cookieNames: ['theme', 'privy-token'] }],
    ['a Privy cookie in capitals', { cookieNames: ['Privy-Session'] }],
    ['the hand-back cookie', { cookieNames: [OAUTH_RETURN_SKIP_COOKIE] }],
    ['the feature turned off', { enabled: false }],
  ])('leaves %s to the app', (_name, overrides) => {
    expect(forward(overrides)).toBeNull();
  });

  it('is on unless turned off', () => {
    expect(isOAuthReturnRouteEnabled(undefined)).toBe(true);
    expect(isOAuthReturnRouteEnabled('')).toBe(true);
    expect(isOAuthReturnRouteEnabled('on')).toBe(true);
    expect(isOAuthReturnRouteEnabled('off')).toBe(false);
    expect(isOAuthReturnRouteEnabled(' OFF ')).toBe(false);
    expect(isOAuthReturnRouteEnabled('false')).toBe(false);
    expect(isOAuthReturnRouteEnabled('0')).toBe(false);
  });
});

describe('where the return page may go', () => {
  it.each([
    ['/en/home', '/en/home'],
    [
      '/en/dho/garden/agreements?invite=abc',
      '/en/dho/garden/agreements?invite=abc',
    ],
    ['/en/home#section', '/en/home#section'],
    ['/', '/'],
  ])('keeps a path on this site: %s', (raw, expected) => {
    expect(safeReturnPath(raw)).toBe(expected);
  });

  it.each([
    [null],
    [undefined],
    [''],
    ['https://evil.example.org/en/home'],
    ['//evil.example.org/en/home'],
    ['/\\evil.example.org'],
    ['/en/\\evil'],
    ['javascript:alert(1)'],
    ['en/home'],
    ['/en/home\nSet-Cookie: x=1'],
    ['/auth/oauth-return'],
    ['/auth/oauth-return?to=/auth/oauth-return'],
    ['/auth/oauth-return/x'],
  ])('falls back to the root for %s', (raw) => {
    expect(safeReturnPath(raw)).toBe('/');
  });

  it('hands back the starting address with the parameters Privy needs', () => {
    const target = forward({ search: `?invite=abc&${OAUTH}` }) as string;
    const handedBack = new URL(
      handBackPath(target.slice(target.indexOf('?'))),
      'https://app.example.org',
    );
    expect(handedBack.pathname).toBe('/en/dho/garden/agreements');
    expect(handedBack.searchParams.get('invite')).toBe('abc');
    expect(handedBack.searchParams.get('privy_oauth_code')).toBe(
      'code-sentinel',
    );
    expect(handedBack.searchParams.get('privy_oauth_state')).toBe(
      'state-sentinel',
    );
    expect(handedBack.searchParams.get('privy_oauth_provider')).toBe('google');
    expect(handedBack.searchParams.has('to')).toBe(false);
  });

  it('never hands back to another site', () => {
    const handedBack = handBackPath(`?to=//evil.example.org&${OAUTH}`);
    expect(handedBack.startsWith('/?')).toBe(true);
    const url = new URL(handedBack, 'https://app.example.org');
    expect(url.origin).toBe('https://app.example.org');
    expect(url.pathname).toBe('/');
    expect(url.searchParams.get('privy_oauth_code')).toBe('code-sentinel');
  });
});

describe('what the return page does next', () => {
  const step = (overrides: Partial<OAuthReturnSnapshot>) =>
    resolveOAuthReturnStep({
      ready: true,
      authenticated: false,
      isModalOpen: false,
      oauthInProgress: true,
      isPopup: false,
      elapsedMs: 1_000,
      sinceOAuthEndedMs: null,
      ...overrides,
    });

  it('waits while Privy loads', () => {
    expect(step({ ready: false })).toBe('wait');
  });

  it('waits while Privy exchanges the code', () => {
    expect(step({})).toBe('wait');
  });

  it('goes on once signed in and Privy’s window is closed', () => {
    expect(step({ authenticated: true })).toBe('continue');
    expect(
      step({
        authenticated: true,
        oauthInProgress: false,
        sinceOAuthEndedMs: 0,
      }),
    ).toBe('continue');
  });

  it('waits for Privy’s window to close: success screen, terms, a first wallet', () => {
    expect(step({ authenticated: true, isModalOpen: true })).toBe('wait');
    expect(
      step({
        authenticated: true,
        isModalOpen: true,
        elapsedMs: OAUTH_RETURN_MAX_MS * 10,
      }),
    ).toBe('wait');
  });

  it('keeps a failed sign-in on screen while Privy shows it, then goes back signed out', () => {
    const failed = { oauthInProgress: false, sinceOAuthEndedMs: 60_000 };
    expect(step({ ...failed, isModalOpen: true })).toBe('wait');
    expect(step(failed)).toBe('continue');
  });

  it('does not take a cleared address for a failed sign-in at once', () => {
    expect(
      step({
        oauthInProgress: false,
        sinceOAuthEndedMs: OAUTH_RETURN_SIGNED_OUT_GRACE_MS - 1,
      }),
    ).toBe('wait');
    expect(
      step({
        oauthInProgress: false,
        sinceOAuthEndedMs: OAUTH_RETURN_SIGNED_OUT_GRACE_MS,
      }),
    ).toBe('continue');
  });

  it('hands the return back to the app when Privy never starts', () => {
    expect(
      step({ ready: false, elapsedMs: OAUTH_RETURN_NOT_READY_MAX_MS - 1 }),
    ).toBe('wait');
    expect(
      step({ ready: false, elapsedMs: OAUTH_RETURN_NOT_READY_MAX_MS }),
    ).toBe('hand-back');
  });

  it('goes back without parameters when there were none to hand back', () => {
    expect(
      step({
        ready: false,
        oauthInProgress: false,
        elapsedMs: OAUTH_RETURN_NOT_READY_MAX_MS,
      }),
    ).toBe('continue');
  });

  it('gives up on an exchange that never ends', () => {
    expect(step({ elapsedMs: OAUTH_RETURN_MAX_MS - 1 })).toBe('wait');
    expect(step({ elapsedMs: OAUTH_RETURN_MAX_MS })).toBe('continue');
  });

  it('leaves a popup to Privy, which closes it', () => {
    expect(step({ isPopup: true, authenticated: true })).toBe('wait');
    expect(
      step({
        isPopup: true,
        ready: false,
        elapsedMs: OAUTH_RETURN_MAX_MS * 10,
      }),
    ).toBe('wait');
  });
});

describe('the middleware', () => {
  const request = (
    path: string,
    init: { cookie?: string; method?: string } = {},
  ) =>
    new NextRequest(new URL(path, 'https://app.example.org'), {
      method: init.method ?? 'GET',
      headers: init.cookie ? { cookie: init.cookie } : {},
    });

  beforeEach(() => {
    localeMiddleware.mockReset();
    localeMiddleware.mockImplementation(() => NextResponse.next());
  });

  it('sends a returning sign-in to the return page, on the same host', () => {
    const response = middleware(
      request(`/en/dho/garden/agreements?invite=abc&${OAUTH}`),
    );
    expect(response.status).toBe(307);
    const location = new URL(response.headers.get('location') as string);
    expect(location.origin).toBe('https://app.example.org');
    expect(location.pathname).toBe('/auth/oauth-return');
    expect(location.searchParams.get('privy_oauth_code')).toBe('code-sentinel');
    expect(location.searchParams.get('to')).toBe(
      '/en/dho/garden/agreements?invite=abc',
    );
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
    expect(localeMiddleware).not.toHaveBeenCalled();
  });

  it('answers the return page itself as an auth page, never forwarding it again', () => {
    expect(isAuthPagePath('/auth/oauth-return')).toBe(true);
    const response = middleware(
      request(`/auth/oauth-return?${OAUTH}&to=%2Fen%2Fhome`),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('content-security-policy')).toContain(
      'https://auth.privy.io',
    );
  });

  it.each([
    ['a page without Privy parameters', '/en/home', {}],
    [
      'a signed-in person linking an account',
      `/en/profile/ada?${OAUTH}`,
      { cookie: 'privy-token=abc' },
    ],
    [
      'a return handed back by the page',
      `/en/home?${OAUTH}`,
      { cookie: `${OAUTH_RETURN_SKIP_COOKIE}=1` },
    ],
  ])('answers %s as before', (_name, path, init) => {
    const response = middleware(request(path, init));
    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
    expect(localeMiddleware).toHaveBeenCalledTimes(1);
  });

  it('leaves an API call that carries the parameters alone', () => {
    const response = middleware(request(`/api/v1/spaces?${OAUTH}`));
    expect(response.headers.get('location')).toBeNull();
  });
});
