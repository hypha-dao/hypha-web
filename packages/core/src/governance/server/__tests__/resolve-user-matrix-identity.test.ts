import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { getLink, verifyAuthToken, validateToken } = vi.hoisted(() => ({
  getLink: vi.fn(),
  verifyAuthToken: vi.fn(),
  validateToken: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@privy-io/node', () => ({
  PrivyClient: class {
    utils() {
      return { auth: () => ({ verifyAuthToken }) };
    }
  },
}));
vi.mock('../../../matrix/server/web3/get-link-by-privy-user-id', () => ({
  getLinkByPrivyUserId: getLink,
}));
vi.mock('../../../common/server/decrypt-matrix-token', () => ({
  decryptMatrixToken: (value: string) => `plain-${value}`,
}));
vi.mock('../../../coherence/lib/matrix-shared-secret', () => ({
  MatrixSharedSecret: class {
    validateToken = validateToken;
  },
}));

import { Environment } from '../../../coherence/types';
import { resolveUserMatrixIdentityForOrgMemory } from '../resolve-user-matrix-access-token-for-org-memory';

describe('resolveUserMatrixIdentityForOrgMemory: environment of the request', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_PRIVY_APP_ID', 'app');
    vi.stubEnv('PRIVY_APP_SECRET', 'secret');
    vi.stubEnv('NEXT_PUBLIC_VERCEL_ENV', '');
    verifyAuthToken.mockReset().mockResolvedValue({ user_id: 'did:privy:1' });
    validateToken.mockReset().mockResolvedValue(true);
    getLink.mockReset().mockResolvedValue({
      encryptedAccessToken: 'enc',
      matrixUserId: '@person:test',
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('a host the app does not name takes the deployment environment', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.hypha.earth');

    const identity = await resolveUserMatrixIdentityForOrgMemory(
      'jwt',
      'https://partner.example/api/matrix/agent-reply',
    );

    expect(identity).toEqual({
      accessToken: 'plain-enc',
      matrixUserId: '@person:test',
    });
    expect(getLink).toHaveBeenCalledWith({
      privyUserId: 'did:privy:1',
      environment: Environment.PRODUCTION,
    });
  });

  it('an app host keeps its own environment', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.hypha.earth');

    await resolveUserMatrixIdentityForOrgMemory(
      'jwt',
      'http://localhost:3000/api/matrix/agent-reply',
    );

    expect(getLink).toHaveBeenCalledWith({
      privyUserId: 'did:privy:1',
      environment: Environment.DEVELOPMENT,
    });
  });
});
