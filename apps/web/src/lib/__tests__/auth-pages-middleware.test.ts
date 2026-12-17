import { NextRequest, NextResponse } from 'next/server';
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';
import {
  GOOGLE_IMAGE_SOURCES,
  UPLOADTHING_MEDIA_SOURCES,
} from '@hypha-platform/core/csp';
import { authPagesCsp } from '../auth-pages-csp';
import { authPagesResponse, isAuthPagePath } from '../auth-pages-middleware';
import { WL_MODE_HEADER, WL_SPACE_HEADER } from '../white-label';
import { config, middleware } from '../../middleware';

const { localeMiddleware } = vi.hoisted(() => {
  // The main app's middleware reads the image hosts when it loads.
  vi.stubEnv('NEXT_PUBLIC_IMAGE_HOSTS', 'images.example.org, cdn.example.net');
  return { localeMiddleware: vi.fn() };
});
afterAll(() => {
  vi.unstubAllEnvs();
});

// next-intl cannot load under vitest; the auth pages never reach it.
vi.mock('@hypha-platform/i18n', () => ({
  middleware: localeMiddleware,
  routing: { locales: ['en', 'pt'], defaultLocale: 'en' },
}));

const request = (path: string, headers: Record<string, string> = {}) =>
  new NextRequest(new URL(path, 'https://auth.example.org'), { headers });

/** Request headers a `NextResponse.next({ request })` passes on to the page. */
const forwarded = (response: Response, name: string) =>
  response.headers.get(`x-middleware-request-${name}`);

/** Counting bytes instead of random ones: call n fills the array with n. */
let randomCalls = 0;
beforeEach(() => {
  randomCalls = 0;
  localeMiddleware.mockReset();
  vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
    randomCalls += 1;
    (array as unknown as Uint8Array).fill(randomCalls);
    return array;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

const nonceOfCall = (call: number) =>
  Buffer.from(new Uint8Array(16).fill(call)).toString('base64');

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
    // 16 random bytes, base64.
    expect(nonce).toBe(nonceOfCall(1));
    expect(csp).toBe(authPagesCsp({ nonce: nonce! }));
    // Next.js reads the policy from the request to add the nonce to its scripts.
    expect(forwarded(response, 'content-security-policy')).toBe(csp);
    expect(forwarded(response, 'x-nonce')).toBe(nonce);
  });

  it('draws a new nonce for every response', () => {
    const nonces = Array.from({ length: 3 }, () =>
      nonceOf(
        authPagesResponse(request('/auth/login')).headers.get(
          'Content-Security-Policy',
        ),
      ),
    );
    expect(nonces).toEqual([1, 2, 3].map(nonceOfCall));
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

  it('gives the approval page of an operation the signing policy, and only it (#3010)', () => {
    const before = process.env.NEXT_PUBLIC_CONNECT_SOURCES;
    process.env.NEXT_PUBLIC_CONNECT_SOURCES = 'https://bundler.example.org';
    onTestFinished(() => {
      if (before === undefined) delete process.env.NEXT_PUBLIC_CONNECT_SOURCES;
      else process.env.NEXT_PUBLIC_CONNECT_SOURCES = before;
    });
    const approve = authPagesResponse(
      request('/auth/approve/argonauts/op_01jfz5k2m3n4p5q6r7s8t9v0wx'),
    );
    const nonce = nonceOf(approve.headers.get('Content-Security-Policy'));
    expect(approve.headers.get('Content-Security-Policy')).toBe(
      authPagesCsp({ nonce: nonce!, signing: true }),
    );
    expect(approve.headers.get('Content-Security-Policy')).toContain(
      'https://bundler.example.org',
    );
    const login = authPagesResponse(request('/auth/login'));
    const loginNonce = nonceOf(login.headers.get('Content-Security-Policy'));
    expect(login.headers.get('Content-Security-Policy')).toBe(
      authPagesCsp({ nonce: loginNonce!, signing: false }),
    );
    expect(login.headers.get('Content-Security-Policy')).not.toContain(
      'https://bundler.example.org',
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
    expect(localeMiddleware).not.toHaveBeenCalled();
  });

  it('a main app page keeps its own policy and image hosts', () => {
    localeMiddleware.mockReturnValue(NextResponse.next());
    const csp = middleware(request('/en/network')).headers.get(
      'Content-Security-Policy',
    );
    expect(localeMiddleware).toHaveBeenCalledOnce();
    const images = csp
      ?.split(';')
      .find((d) => d.startsWith('img-src '))
      ?.split(' ');
    expect(images).toEqual(
      expect.arrayContaining([
        ...UPLOADTHING_MEDIA_SOURCES,
        ...GOOGLE_IMAGE_SOURCES,
        'https://images.example.org',
        'https://cdn.example.net',
        'https://i.ytimg.com',
      ]),
    );
    expect(nonceOf(csp ?? null)).toBeUndefined();
  });
});
