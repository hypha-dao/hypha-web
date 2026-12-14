import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  browserEnvironment,
  deploymentEnvironment,
  determineEnvironment,
  determineEnvironmentWithFallback,
} from '../lib/determine-environment';
import { Environment } from '../types';

describe('determineEnvironment', () => {
  it.each([
    ['http://localhost:3000/en/network', Environment.DEVELOPMENT],
    ['http://127.0.0.1:3000/', Environment.DEVELOPMENT],
    ['https://branch-name.vercel.app/en', Environment.PREVIEW],
    ['https://hypha.earth/', Environment.PRODUCTION],
    ['https://app.hypha.earth/en/dho/space', Environment.PRODUCTION],
  ])('names the app host %s', (url, expected) => {
    expect(determineEnvironment(url)).toBe(expected);
  });

  it.each([['https://partner.example/en/messages'], [''], ['not a url']])(
    'leaves %s undefined',
    (url) => {
      expect(determineEnvironment(url)).toBeUndefined();
    },
  );
});

describe('deploymentEnvironment', () => {
  it('takes the app URL first', () => {
    expect(
      deploymentEnvironment({
        appUrl: 'https://app.hypha.earth',
        vercelEnv: 'preview',
      }),
    ).toBe(Environment.PRODUCTION);
  });

  it('takes the Vercel environment when the app URL names no known host', () => {
    expect(
      deploymentEnvironment({
        appUrl: 'https://partner.example',
        vercelEnv: 'production',
      }),
    ).toBe(Environment.PRODUCTION);
    expect(deploymentEnvironment({ vercelEnv: 'preview' })).toBe(
      Environment.PREVIEW,
    );
  });

  it('falls back to development', () => {
    expect(deploymentEnvironment({})).toBe(Environment.DEVELOPMENT);
    expect(deploymentEnvironment({ appUrl: '', vercelEnv: 'other' })).toBe(
      Environment.DEVELOPMENT,
    );
  });
});

describe('determineEnvironmentWithFallback', () => {
  it('keeps the environment of an app host', () => {
    expect(
      determineEnvironmentWithFallback(
        'https://branch-name.vercel.app/en',
        Environment.PRODUCTION,
      ),
    ).toBe(Environment.PREVIEW);
    expect(
      determineEnvironmentWithFallback(
        'http://localhost:3000/en',
        Environment.PRODUCTION,
      ),
    ).toBe(Environment.DEVELOPMENT);
  });

  it('gives the fallback for a host it does not name', () => {
    expect(
      determineEnvironmentWithFallback(
        'https://partner.example/en/messages',
        Environment.PRODUCTION,
      ),
    ).toBe(Environment.PRODUCTION);
  });
});

describe('browserEnvironment', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('is undefined on the server', () => {
    vi.stubGlobal('window', undefined);
    expect(browserEnvironment()).toBeUndefined();
  });

  it('reads the page host first', () => {
    vi.stubGlobal('window', {
      location: { href: 'https://app.hypha.earth/en/network' },
    });
    vi.stubEnv('NEXT_PUBLIC_APP_URL', '');
    vi.stubEnv('NEXT_PUBLIC_VERCEL_ENV', 'preview');
    expect(browserEnvironment()).toBe(Environment.PRODUCTION);
  });

  it('gives a mapped host the deployment environment', () => {
    vi.stubGlobal('window', {
      location: { href: 'https://partner.example/en/messages' },
    });
    vi.stubEnv('NEXT_PUBLIC_APP_URL', '');
    vi.stubEnv('NEXT_PUBLIC_VERCEL_ENV', 'preview');
    expect(browserEnvironment()).toBe(Environment.PREVIEW);

    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.hypha.earth');
    expect(browserEnvironment()).toBe(Environment.PRODUCTION);
  });
});
