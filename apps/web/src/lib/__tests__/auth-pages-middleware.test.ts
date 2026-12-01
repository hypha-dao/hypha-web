import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';
import { authPagesCsp } from '../auth-pages-csp';
import { authPagesResponse, isAuthPagePath } from '../auth-pages-middleware';
import { WL_MODE_HEADER, WL_SPACE_HEADER } from '../white-label';
import { config, middleware } from '../../middleware';

// next-intl cannot load under vitest; the auth pages never reach it.
vi.mock('@hypha-platform/i18n', () => ({
  middleware: () => {
    throw new Error('the auth pages must not run the locale middleware');
  },
  routing: { locales: ['en', 'pt'], defaultLocale: 'en' },
}));

const request = (path: string, headers: Record<string, string> = {}) =>
  new NextRequest(new URL(path, 'https://auth.example.org'), { headers });

/** Request headers a `NextResponse.next({ request })` passes on to the page. */
const forwarded = (response: Response, name: string) =>
  response.headers.get(`x-middleware-request-${name}`);

const nonceOf = (csp: string | null) =>
  /'nonce-([A-Za-z0-9+/=]+)'/.exec(csp ?? '')?.[1];

describe('isAuthPagePath', () => {
  it.each(['/auth/login', '/auth/consent', '/auth/apps', '/auth/nope'])(
    '%s is an auth page',
    (path) => expect(isAuthPagePath(path)).toBe(true),
  );
  it.each([
    '/auth/client-icon/abc',
    '/auth',
    '/api/auth/oauth2/authorize',
    '/en/auth/login',
  ])('%s is not', (path) => expect(isAuthPagePath(path)).toBe(false));
});

describe('authPagesResponse', () => {
  it('gives the page and the browser the same policy, with a fresh nonce', () => {
    const response = authPagesResponse(request('/auth/login'));
    const csp = response.headers.get('Content-Security-Policy');
    const nonce = nonceOf(csp);
    expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(csp).toBe(authPagesCsp({ nonce: nonce! }));
    // Next.js reads the policy from the request to add the nonce to its scripts.
    expect(forwarded(response, 'content-security-policy')).toBe(csp);
    expect(forwarded(response, 'x-nonce')).toBe(nonce);
  });

  it('a new nonce for every response', () => {
    const nonces = new Set(
      Array.from({ length: 20 }, () =>
        nonceOf(
          authPagesResponse(request('/auth/login')).headers.get(
            'Content-Security-Policy',
          ),
        ),
      ),
    );
    expect(nonces.size).toBe(20);
  });

  it('replaces a nonce or policy sent by the caller', () => {
    const response = authPagesResponse(
      request('/auth/login', {
        'x-nonce': 'chosen-by-caller',
        'content-security-policy': "script-src 'unsafe-inline'",
      }),
    );
    expect(forwarded(response, 'x-nonce')).not.toBe('chosen-by-caller');
    expect(forwarded(response, 'content-security-policy')).toBe(
      response.headers.get('Content-Security-Policy'),
    );
  });

  it('sends the other headers', () => {
    const response = authPagesResponse(request('/auth/consent'));
    expect(response.headers.get('X-Frame-Options')).toBe('DENY');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(response.headers.get('Referrer-Policy')).toBe(
      'strict-origin-when-cross-origin',
    );
  });

  it('drops inbound white-label headers', () => {
    const response = authPagesResponse(
      request('/auth/login', {
        [WL_SPACE_HEADER]: 'some-space',
        [WL_MODE_HEADER]: 'host',
      }),
    );
    expect(forwarded(response, WL_SPACE_HEADER)).toBeNull();
    expect(forwarded(response, WL_MODE_HEADER)).toBeNull();
  });
});

describe('middleware and matcher for /auth/*', () => {
  const runsMiddleware = (pathname: string) =>
    new RegExp(`^${config.matcher[0]}$`).test(pathname);

  it.each(['/auth/login', '/auth/consent', '/auth/apps'])(
    '%s runs the middleware',
    (path) => expect(runsMiddleware(path)).toBe(true),
  );

  it.each(['/auth/client-icon/abc', '/api/auth/oauth2/token'])(
    '%s still skips it',
    (path) => expect(runsMiddleware(path)).toBe(false),
  );

  it('an auth page gets its own policy, no locale handling', () => {
    const response = middleware(request('/auth/login'));
    const csp = response.headers.get('Content-Security-Policy');
    expect(csp).toBe(authPagesCsp({ nonce: nonceOf(csp)! }));
    expect(response.headers.get('location')).toBeNull();
  });
});
