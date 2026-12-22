import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => {
  process.env.NEXT_PUBLIC_PRIVY_APP_ID = 'app-id';
  process.env.PRIVY_APP_SECRET = 'app-secret';
  process.env.NEXT_PUBLIC_MATRIX_HOMESERVER_URL = 'https://matrix.test';
  return {
    verifyAuthToken: vi.fn(),
    getLink: vi.fn(),
    createLink: vi.fn(),
    updateLink: vi.fn(),
    adminName: vi.fn(),
    db: { name: 'platform-db' },
    matrix: {
      validateToken: vi.fn(),
      registerUser: vi.fn(),
      resetPassword: vi.fn(),
      loginUser: vi.fn(),
      getUser: vi.fn(),
    },
  };
});

vi.mock('node:crypto', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:crypto')>()),
  randomUUID: () => '00000000-0000-4000-8000-000000000001',
}));
vi.mock('@hypha-platform/feature-flags', () => ({
  getEnableHumanChat: async () => true,
}));
vi.mock('@privy-io/node', () => ({
  PrivyClient: class {
    utils() {
      return { auth: () => ({ verifyAuthToken: mocks.verifyAuthToken }) };
    }
  },
}));
vi.mock('@hypha-platform/core/server', () => ({
  MATRIX_ACCESS_TOKEN_TTL_SEC: 3600,
  MatrixSharedSecret: class {
    constructor() {
      return mocks.matrix;
    }
  },
  connectionFor: () => mocks.db,
  decryptMatrixToken: (token: string) => token.replace(/^enc:/, ''),
  getDecoratedPrivyId: (id: string) => `decorated_${id}`,
  requestMatrixEnvironment: () => 'production',
  getLinkByPrivyUserId: mocks.getLink,
  createMatrixUserLink: mocks.createLink,
  updateMatrixUserLink: mocks.updateLink,
  findAdminUserName: mocks.adminName,
}));

import { GET } from '../route';

const ADMIN = 'hypha_admin_1';
const adminLink = {
  privyUserId: ADMIN,
  matrixUserId: '@admin:test',
  encryptedAccessToken: 'enc:admin-token',
  deviceId: 'admin-device',
};
const callerLink = {
  privyUserId: 'did:privy:ada',
  matrixUserId: '@ada:test',
  encryptedAccessToken: 'enc:ada-token',
  deviceId: 'ada-device',
};

const get = (headers: Record<string, string> = { Authorization: 'Bearer t' }) =>
  GET(new NextRequest('https://app.test/api/matrix/token', { headers }));

/** The stored links by account id, and the tokens the homeserver accepts. */
function given(
  links: Array<{ privyUserId: string }>,
  acceptedTokens: string[],
) {
  mocks.getLink.mockImplementation(
    async ({ privyUserId }) =>
      links.find((link) => link.privyUserId === privyUserId) ?? null,
  );
  mocks.matrix.validateToken.mockImplementation(async (token: string) =>
    acceptedTokens.includes(token),
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  mocks.verifyAuthToken.mockResolvedValue({ user_id: 'did:privy:ada' });
  mocks.adminName.mockResolvedValue(ADMIN);
  mocks.createLink.mockImplementation(async (data) => ({ id: 1, ...data }));
  mocks.matrix.resetPassword.mockResolvedValue({ ok: true, password: 'pw' });
  mocks.matrix.loginUser.mockResolvedValue({
    accessToken: 'enc:fresh-token',
    deviceId: 'fresh-device',
    userId: '@ada:test',
  });
});

describe('GET /api/matrix/token', () => {
  it('answers 401 without a verified session and touches no link', async () => {
    expect((await get({})).status).toBe(401);
    mocks.verifyAuthToken.mockRejectedValue(new Error('invalid'));
    expect((await get()).status).toBe(401);
    for (const mock of [
      mocks.getLink,
      mocks.createLink,
      mocks.updateLink,
      mocks.adminName,
    ]) {
      expect(mock).not.toHaveBeenCalled();
    }
  });

  it('returns the stored session while its token still works', async () => {
    given([callerLink], ['ada-token']);
    const response = await get();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      accessToken: 'ada-token',
      userId: '@ada:test',
      deviceId: 'ada-device',
    });
    expect(mocks.createLink).not.toHaveBeenCalled();
    expect(mocks.updateLink).not.toHaveBeenCalled();
  });

  it('renews the stored session when its token no longer works', async () => {
    given([callerLink, adminLink], ['admin-token']);
    const response = await get();
    expect(await response.json()).toMatchObject({
      accessToken: 'fresh-token',
      deviceId: 'fresh-device',
      expiresInSec: 3600,
    });
    expect(mocks.adminName.mock.calls[0]![0]).toEqual({
      baseName: 'hypha_admin',
      environment: 'production',
    });
    expect(mocks.updateLink.mock.calls.map(([data]) => data)).toEqual([
      {
        privyUserId: 'did:privy:ada',
        environment: 'production',
        encryptedAccessToken: 'enc:fresh-token',
        deviceId: 'fresh-device',
      },
    ]);
    expect(mocks.adminName.mock.calls[0]![1]).toEqual({ db: mocks.db });
    expect(mocks.updateLink.mock.calls[0]![1]).toEqual({ db: mocks.db });
    expect(mocks.createLink).not.toHaveBeenCalled();
  });

  it('registers a first-time caller and stores their link', async () => {
    given([], []);
    mocks.matrix.registerUser.mockResolvedValue({
      accessToken: 'enc:new-token',
      deviceId: 'new-device',
      userId: '@new:test',
    });
    const response = await get();
    expect(await response.json()).toMatchObject({
      accessToken: 'new-token',
      userId: '@new:test',
    });
    expect(mocks.matrix.registerUser).toHaveBeenCalledWith(
      'decorated_did:privy:ada',
    );
    expect(mocks.createLink.mock.calls.map(([data]) => data)).toEqual([
      {
        privyUserId: 'did:privy:ada',
        environment: 'production',
        encryptedAccessToken: 'enc:new-token',
        deviceId: 'new-device',
        matrixUserId: '@new:test',
      },
    ]);
  });

  it('links an account that exists on the homeserver but has no stored link', async () => {
    given([adminLink], ['admin-token']);
    mocks.matrix.registerUser.mockResolvedValue({ accessToken: '' });
    mocks.matrix.getUser.mockResolvedValue({ userId: '@ada:test' });
    const response = await get();
    expect(await response.json()).toMatchObject({ accessToken: 'fresh-token' });
    expect(mocks.createLink.mock.calls.map(([data]) => data)).toEqual([
      {
        privyUserId: 'did:privy:ada',
        environment: 'production',
        encryptedAccessToken: 'enc:fresh-token',
        deviceId: 'fresh-device',
        matrixUserId: '@ada:test',
      },
    ]);
  });

  it('sets up the service account when none is stored', async () => {
    given([callerLink], []);
    mocks.adminName.mockResolvedValue(null);
    mocks.matrix.registerUser.mockResolvedValue({
      accessToken: 'enc:admin-token',
      deviceId: 'admin-device',
      userId: '@admin:test',
    });
    expect((await get()).status).toBe(200);
    expect(mocks.createLink).toHaveBeenCalledTimes(1);
    expect(mocks.createLink.mock.calls[0]![0]).toMatchObject({
      privyUserId: 'hypha_admin_00000000-0000-4000-8000-000000000001',
      matrixUserId: '@admin:test',
      encryptedAccessToken: 'enc:admin-token',
    });
    expect(mocks.matrix.resetPassword).toHaveBeenCalledWith(
      '@ada:test',
      'admin-token',
    );
  });

  it('renews the service account before renewing the caller', async () => {
    given([callerLink, adminLink], []);
    mocks.matrix.registerUser.mockResolvedValue({
      accessToken: 'enc:admin-token-2',
      deviceId: 'admin-device-2',
      userId: '@admin2:test',
    });
    expect((await get()).status).toBe(200);
    expect(mocks.updateLink.mock.calls.map(([data]) => data)).toEqual([
      {
        privyUserId: ADMIN,
        environment: 'production',
        encryptedAccessToken: 'enc:admin-token-2',
        deviceId: 'admin-device-2',
      },
      {
        privyUserId: 'did:privy:ada',
        environment: 'production',
        encryptedAccessToken: 'enc:fresh-token',
        deviceId: 'fresh-device',
      },
    ]);
    expect(mocks.matrix.resetPassword).toHaveBeenCalledWith(
      '@ada:test',
      'admin-token-2',
    );
  });
});
