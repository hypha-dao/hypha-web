import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AUTH_PAGES_HEADERS,
  CLIENT_ICON_CSP,
  authPagesCsp,
} from '../auth-pages-csp';
import { clientIconResponse } from '@hypha-platform/auth-server/server';

const directive = (csp: string, name: string) =>
  csp
    .split(';')
    .map((d) => d.trim())
    .find((d) => d === name || d.startsWith(`${name} `)) ?? '';

const NONCE = 'bm9uY2Utb2YtdGhpcy10ZXN0';
const ENV = {
  NODE_ENV: 'production',
  NEXT_PUBLIC_IMAGE_HOSTS: 'images.example.org, cdn.example.net',
  NEXT_PUBLIC_MATRIX_HOMESERVER_URL: 'https://matrix.example.org',
  NEXT_PUBLIC_RPC_URL: 'https://rpc.example.org/key',
  NEXT_PUBLIC_CONNECT_SOURCES: 'https://connect.example.org',
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('authPagesCsp: the policy of the authorization server pages', () => {
  const csp = authPagesCsp({ nonce: NONCE, env: ENV });

  it('scripts: our own host, the nonce and the captcha; nothing inline, no eval', () => {
    expect(directive(csp, 'script-src')).toBe(
      `script-src 'self' 'nonce-${NONCE}' https://challenges.cloudflare.com`,
    );
  });

  it('the dev server alone may evaluate code', () => {
    const dev = authPagesCsp({
      nonce: NONCE,
      env: { ...ENV, NODE_ENV: 'development' },
    });
    expect(directive(dev, 'script-src')).toBe(
      `script-src 'self' 'nonce-${NONCE}' https://challenges.cloudflare.com 'unsafe-eval'`,
    );
    expect(dev.replace(" 'unsafe-eval'", '')).toBe(csp);
  });

  it('the same policy on previews as in production (no preview-only hosts)', () => {
    expect(
      authPagesCsp({ nonce: NONCE, env: { ...ENV, VERCEL_ENV: 'preview' } }),
    ).toBe(
      authPagesCsp({ nonce: NONCE, env: { ...ENV, VERCEL_ENV: 'production' } }),
    );
    expect(csp).not.toContain('vercel.live');
  });

  it('styles: inline allowed (inserted at run time), no outside stylesheets or fonts', () => {
    expect(directive(csp, 'style-src')).toBe(
      "style-src 'self' 'unsafe-inline'",
    );
    expect(directive(csp, 'font-src')).toBe("font-src 'self'");
  });

  it('images: space logos and the sign-in window only, not the main app list', () => {
    expect(directive(csp, 'img-src')).toBe(
      "img-src 'self' data: blob: https://*.ufs.sh https://utfs.io https://*.utfs.io https://images.example.org https://cdn.example.net https://hypha.earth https://explorer-api.walletconnect.com",
    );
    expect(csp).not.toContain('matrix.example.org');
    expect(csp).not.toContain('googleusercontent');
    expect(directive(authPagesCsp({ nonce: NONCE, env: {} }), 'img-src')).toBe(
      "img-src 'self' data: blob: https://*.ufs.sh https://utfs.io https://*.utfs.io https://hypha.earth https://explorer-api.walletconnect.com",
    );
  });

  it.each([
    'images.example.org,cdn.example.net',
    ' images.example.org , cdn.example.net, ',
  ])(
    'a loosely written image host list gives one valid policy: "%s"',
    (raw) => {
      expect(
        authPagesCsp({
          nonce: NONCE,
          env: { ...ENV, NEXT_PUBLIC_IMAGE_HOSTS: raw },
        }),
      ).toBe(csp);
      expect(csp).not.toContain(',');
    },
  );

  it('without an env, reads the image hosts of the process', () => {
    vi.stubEnv('NEXT_PUBLIC_IMAGE_HOSTS', 'from-process.example.org');
    expect(directive(authPagesCsp({ nonce: NONCE }), 'img-src')).toContain(
      ' https://from-process.example.org ',
    );
  });

  it('connections: the sign-in provider and its wallets, none of the main app servers', () => {
    expect(directive(csp, 'connect-src')).toBe(
      "connect-src 'self' https://auth.privy.io https://privy.hypha.earth https://*.rpc.privy.systems https://mainnet.base.org https://explorer-api.walletconnect.com https://api.web3modal.org https://pulse.walletconnect.org wss://relay.walletconnect.com wss://relay.walletconnect.org wss://www.walletlink.org",
    );
    expect(csp).not.toContain('rpc.example.org');
    expect(csp).not.toContain('connect.example.org');
  });

  it('frames: the sign-in window, the wallet check and the captcha', () => {
    expect(directive(csp, 'frame-src')).toBe(
      'frame-src https://auth.privy.io https://privy.hypha.earth https://verify.walletconnect.com https://verify.walletconnect.org https://challenges.cloudflare.com',
    );
    expect(directive(csp, 'child-src')).toBe('');
  });

  it('no form target, never framed, nothing else loads', () => {
    // The pages post with fetch and navigate with location.assign, which form-action does not limit.
    expect(directive(csp, 'form-action')).toBe("form-action 'none'");
    expect(directive(csp, 'frame-ancestors')).toBe("frame-ancestors 'none'");
    expect(directive(csp, 'default-src')).toBe("default-src 'self'");
    expect(directive(csp, 'worker-src')).toBe("worker-src 'self'");
    expect(directive(csp, 'manifest-src')).toBe("manifest-src 'self'");
    for (const name of ['media-src', 'object-src', 'base-uri'])
      expect(directive(csp, name)).toBe(`${name} 'none'`);
  });

  it('no open-ended source anywhere', () => {
    expect(csp).not.toMatch(/\s(https?:|wss?:|\*)(\s|;|$)/);
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).not.toContain("'strict-dynamic'");
    expect(directive(csp, 'script-src')).not.toContain("'unsafe-inline'");
  });

  it('the other headers sent with it', () => {
    expect(Object.fromEntries(AUTH_PAGES_HEADERS)).toEqual({
      'X-Frame-Options': 'DENY',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    });
  });
});

describe('next.config and the auth pages', () => {
  type HeaderRule = {
    source: string;
    headers: { key: string; value: string }[];
  };
  const headerRules = async (): Promise<HeaderRule[]> => {
    const config = (await import('../../../next.config')).default as {
      headers: () => Promise<HeaderRule[]>;
    };
    return config.headers();
  };
  const cspOf = (rule: HeaderRule | undefined) =>
    rule?.headers.find((h) => h.key === 'Content-Security-Policy')?.value;

  it('sends no policy for the pages (the middleware does) and keeps the API error pages as they were', async () => {
    const rules = await headerRules();
    expect(rules.find((r) => r.source === '/auth/:path*')).toBeUndefined();
    expect(cspOf(rules.find((r) => r.source === '/api/auth/:path*'))).toBe(
      "frame-ancestors 'none'",
    );
  });

  it('the icon route keeps its own strict policy, the same value the route sends', async () => {
    const rules = await headerRules();
    const icon = rules.find((r) => r.source === '/auth/client-icon/:path+');
    expect(cspOf(icon)).toBe(CLIENT_ICON_CSP);
    expect(
      clientIconResponse(null).headers.get('Content-Security-Policy'),
    ).toBe(CLIENT_ICON_CSP);
  });

  it('the icon route keeps the static X-Frame-Options rule', async () => {
    const rules = await headerRules();
    const deny = rules.find((r) =>
      r.headers.some((h) => h.key === 'X-Frame-Options'),
    );
    expect(deny?.source).toContain('auth/client-icon/');
    expect(deny?.source).not.toMatch(/\(\?:(?:[^)]*\|)?auth\/\|/);
  });
});

describe('authPagesCsp: the approval page signs with the wallet (#3010)', () => {
  const connect = (env: Record<string, string>, signing: boolean) =>
    directive(authPagesCsp({ nonce: NONCE, env, signing }), 'connect-src');

  it("adds the chain's RPC and the configured connect sources, as origins", () => {
    const src = connect(ENV, true);
    expect(src).toContain(' https://rpc.example.org');
    // The path of the RPC URL (often a key) never goes into the header.
    expect(src).not.toContain('rpc.example.org/key');
    expect(src).toContain(' https://connect.example.org');
  });

  it('the other pages do not get them', () => {
    const src = connect(ENV, false);
    expect(src).not.toContain('rpc.example.org');
    expect(src).not.toContain('connect.example.org');
  });

  it('keeps only whole https or wss origins and plain wildcard hosts', () => {
    const src = connect(
      {
        ...ENV,
        NEXT_PUBLIC_CONNECT_SOURCES: [
          'https://bundler.example.org/v2/8453',
          'wss://ws.example.org',
          'https://*.paymaster.example.org',
          'http://plain.example.org',
          "https://evil.example.org; script-src 'unsafe-inline'",
          "'unsafe-eval'",
          'https://*',
        ].join(', '),
      },
      true,
    );
    expect(src).toContain(' https://bundler.example.org');
    expect(src).toContain(' wss://ws.example.org');
    expect(src).toContain(' https://*.paymaster.example.org');
    expect(src).not.toContain('plain.example.org');
    expect(src).not.toContain('evil.example.org');
    expect(src).not.toContain('unsafe');
    expect(src).not.toMatch(/https:\/\/\*( |$)/);
  });
});
