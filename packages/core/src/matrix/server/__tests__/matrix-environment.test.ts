import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { Environment } from '../../../coherence/types';
import {
  preferredMatrixEnvironment,
  requestMatrixEnvironment,
} from '../matrix-environment';

describe('requestMatrixEnvironment', () => {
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
    expect(requestMatrixEnvironment('https://partner.example/api/x')).toBe(
      preferredMatrixEnvironment(),
    );
  });
});
