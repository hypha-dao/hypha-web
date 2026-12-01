import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CLIENT_ICON_CSP, authPagesCsp } from '../auth-pages-csp';
import { clientIconResponse } from '@hypha-platform/auth-server/server';

const WEB = resolve(__dirname, '../../..');
const read = (path: string) => readFileSync(resolve(WEB, path), 'utf8');

const directive = (csp: string, name: string) =>
  csp
    .split(';')
    .map((d) => d.trim())
    .find((d) => d.startsWith(`${name} `)) ?? '';

describe('authPagesCsp: the policy of the authorization server pages', () => {
  const csp = authPagesCsp({
    NEXT_PUBLIC_IMAGE_HOSTS: 'images.example.org, cdn.example.net',
    NEXT_PUBLIC_MATRIX_HOMESERVER_URL: 'https://matrix.example.org',
  });

  it('images: our own host and the main app image hosts, nothing open-ended', () => {
    expect(directive(csp, 'img-src')).toBe(
      "img-src 'self' data: blob: https://*.ufs.sh https://utfs.io https://*.utfs.io https://matrix.example.org https://*.googleusercontent.com https://*.ggpht.com https://images.example.org https://cdn.example.net https://hypha.earth https://explorer-api.walletconnect.com",
    );
    expect(directive(csp, 'img-src')).not.toMatch(/\shttps:(\s|$)|\s\*(\s|$)/);
  });

  it('no plugins, no foreign base, never framed', () => {
    expect(directive(csp, 'object-src')).toBe("object-src 'none'");
    expect(directive(csp, 'base-uri')).toBe("base-uri 'self'");
    expect(directive(csp, 'frame-ancestors')).toBe("frame-ancestors 'none'");
  });

  it('leaves scripts, connections, frames and form targets to a later change', () => {
    for (const name of [
      'default-src',
      'script-src',
      'connect-src',
      'frame-src',
      'form-action',
    ])
      expect(directive(csp, name)).toBe('');
  });

  it('works with no image hosts configured', () => {
    expect(directive(authPagesCsp({}), 'img-src')).toBe(
      "img-src 'self' data: blob: https://*.ufs.sh https://utfs.io https://*.utfs.io https://*.googleusercontent.com https://*.ggpht.com https://hypha.earth https://explorer-api.walletconnect.com",
    );
  });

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

  it('next.config sends it on /auth/* and keeps the API error pages as they were', async () => {
    const rules = await headerRules();
    expect(cspOf(rules.find((r) => r.source === '/auth/:path*'))).toBe(
      authPagesCsp(),
    );
    expect(cspOf(rules.find((r) => r.source === '/api/auth/:path*'))).toBe(
      "frame-ancestors 'none'",
    );
  });

  it('the icon route keeps its own strict policy: a later rule, the same value the route sends', async () => {
    const rules = await headerRules();
    const pages = rules.findIndex((r) => r.source === '/auth/:path*');
    const icon = rules.findIndex(
      (r) => r.source === '/auth/client-icon/:path*',
    );
    expect(pages).toBeGreaterThanOrEqual(0);
    // For the same header the last matching rule wins.
    expect(icon).toBeGreaterThan(pages);
    expect(cspOf(rules[icon])).toBe(CLIENT_ICON_CSP);
    expect(
      clientIconResponse(null).headers.get('Content-Security-Policy'),
    ).toBe(CLIENT_ICON_CSP);
  });

  // Read as text: the middleware cannot be loaded under vitest (next-intl's middleware does not
  // resolve `next/server` there), so its header is not reachable from a test.
  it('the main app takes its image hosts from the same list', () => {
    const middleware = read('src/middleware.ts');
    expect(middleware).toContain('cspImageSrcSources({');
    expect(middleware).toContain(
      '`img-src ${imageSrc} ${SIGNAL_VIDEO_POSTER_HOSTS}`',
    );
  });
});
