import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  adminName: vi.fn(),
  getLink: vi.fn(),
  validateToken: vi.fn(),
  db: { name: 'platform-db' },
}));

vi.mock('@privy-io/node', () => ({ PrivyClient: class {} }));
vi.mock('@hypha-platform/core/server', () => ({
  MatrixSharedSecret: class {
    validateToken = mocks.validateToken;
  },
  connectionFor: () => mocks.db,
  decryptMatrixToken: (token: string) => token.replace(/^enc:/, ''),
  getLinkByPrivyUserId: mocks.getLink,
  findAdminUserName: mocks.adminName,
}));

import { resolveAdminMatrixAccessToken } from '../_lib';

const environment = 'production' as Parameters<
  typeof resolveAdminMatrixAccessToken
>[0];

beforeEach(() => {
  vi.resetAllMocks();
});

it('opens the session of the stored service account', async () => {
  mocks.adminName.mockResolvedValue('hypha_admin_1');
  mocks.getLink.mockResolvedValue({
    matrixUserId: '@admin:test',
    encryptedAccessToken: 'enc:admin-token',
  });
  mocks.validateToken.mockResolvedValue(true);
  expect(await resolveAdminMatrixAccessToken(environment)).toEqual({
    accessToken: 'admin-token',
    userId: '@admin:test',
  });
  expect(mocks.adminName.mock.calls[0]![0]).toEqual({
    baseName: 'hypha_admin',
    environment: 'production',
  });
  expect(mocks.getLink).toHaveBeenCalledWith({
    privyUserId: 'hypha_admin_1',
    environment: 'production',
  });
});

it('answers null when no service account is stored', async () => {
  mocks.adminName.mockResolvedValue(null);
  expect(await resolveAdminMatrixAccessToken(environment)).toBeNull();
  expect(mocks.getLink).not.toHaveBeenCalled();
});
