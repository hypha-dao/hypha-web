import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { Environment } from '../../../coherence/types';
import { browserEnvironment } from '../../../coherence/lib/determine-environment';
import { requestMatrixEnvironment } from '../matrix-environment';

describe('requestMatrixEnvironment', () => {
  beforeEach(() => {
    // Read first by the fallback: never take it from the shell.
    vi.stubEnv('NEXT_PUBLIC_VERCEL_ENV', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('keeps the environment of an app host', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.hypha.earth');
    expect(requestMatrixEnvironment('http://localhost:3000/api/x')).toBe(
      Environment.DEVELOPMENT,
    );
    expect(
      requestMatrixEnvironment('https://branch-name.vercel.app/api/x'),
    ).toBe(Environment.PREVIEW);
  });

  it('gives a mapped host the deployment environment', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.hypha.earth');
    expect(requestMatrixEnvironment('https://partner.example/api/x')).toBe(
      Environment.PRODUCTION,
    );

    vi.stubEnv('NEXT_PUBLIC_APP_URL', '');
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('VERCEL_URL', 'branch-name.vercel.app');
    expect(requestMatrixEnvironment('https://partner.example/api/x')).toBe(
      Environment.PREVIEW,
    );
  });

  it('with no deployment settings, a mapped host is development', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', '');
    vi.stubEnv('VERCEL_ENV', '');
    vi.stubEnv('VERCEL_URL', '');
    expect(requestMatrixEnvironment('http://192.168.1.10:3000/api/x')).toBe(
      Environment.DEVELOPMENT,
    );
    expect(requestMatrixEnvironment('https://tunnel.example/api/x')).toBe(
      Environment.DEVELOPMENT,
    );
  });

  it('agrees with the browser on the same host and settings', () => {
    const host = 'https://partner.example/';
    vi.stubGlobal('window', { location: { href: host } });
    try {
      const values = ['', 'production', 'preview', 'development'];
      for (const appUrl of ['', 'https://app.hypha.earth', host]) {
        for (const vercelEnv of values) {
          for (const publicVercelEnv of values) {
            vi.stubEnv('NEXT_PUBLIC_APP_URL', appUrl);
            vi.stubEnv('VERCEL_ENV', vercelEnv);
            vi.stubEnv('NEXT_PUBLIC_VERCEL_ENV', publicVercelEnv);
            // What `next.config.ts` gives the browser.
            const browserVercelEnv = publicVercelEnv || vercelEnv;
            vi.stubEnv('NEXT_PUBLIC_VERCEL_ENV', browserVercelEnv);
            const inBrowser = browserEnvironment();
            vi.stubEnv('NEXT_PUBLIC_VERCEL_ENV', publicVercelEnv);
            expect(
              requestMatrixEnvironment(`${host}api/x`),
              `${appUrl} | ${vercelEnv} | ${publicVercelEnv}`,
            ).toBe(inBrowser);
          }
        }
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
