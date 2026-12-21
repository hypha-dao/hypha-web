import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  verifyPrivyAuthToken: vi.fn(),
  findPersonBySub: vi.fn(),
  linkByMatrixId: vi.fn(),
  idsBySubs: vi.fn(),
  idsByPersonIds: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@hypha-platform/storage-postgres', () => ({ db: { name: 'db' } }));
vi.mock('../../../common/server/verify-privy-auth-token', () => ({
  verifyPrivyAuthToken: mocks.verifyPrivyAuthToken,
}));
vi.mock('../../../people/server/queries', () => ({
  findPersonBySub: mocks.findPersonBySub,
}));
vi.mock('../../../space/server/queries', () => ({}));
vi.mock('../../../space/server/authorize-space-panel-interaction', () => ({}));
vi.mock('../queries', () => ({
  findMatrixUserIdsByPrivyUserIds: mocks.idsBySubs,
  findMatrixUserIdsByPersonIds: mocks.idsByPersonIds,
}));
vi.mock('../web3/get-link-by-matrix-user-id', () => ({
  getLinkByMatrixUserId: mocks.linkByMatrixId,
}));
vi.mock('../web3/get-link-by-privy-user-id', () => ({}));
vi.mock('../room-access', () => ({}));
vi.mock('../room-membership', () => ({}));
vi.mock('../room-records', () => ({}));
vi.mock('../matrix-http-client', () => ({}));

import { Environment } from '../../../coherence/types';
import {
  describeSessionGuard,
  SIGNED_IN_PERSON,
} from '../../../people/server/__tests__/describe-session-guard';
import {
  getLinkByMatrixUserIdAction,
  getMatrixUserIdsByPersonIdsAction,
  getMatrixUserIdsByPrivySubsAction,
} from '../actions';

const environment = Environment.PRODUCTION;
const storedLink = {
  id: 1,
  environment,
  privyUserId: 'did:privy:bob',
  matrixUserId: '@bob:test',
  encryptedAccessToken: 'sentinel-access-token',
  encryptedRefreshToken: 'sentinel-refresh-token',
  deviceId: 'sentinel-device',
  tokenExpiresAt: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

function reset() {
  vi.resetAllMocks();
  mocks.linkByMatrixId.mockResolvedValue(storedLink);
  mocks.idsBySubs.mockResolvedValue([
    { privyUserId: 'did:privy:bob', matrixUserId: '@bob:test' },
  ]);
  mocks.idsByPersonIds.mockResolvedValue([
    { personId: 8, matrixUserId: '@bob:test' },
  ]);
}

describeSessionGuard(
  {
    verifyPrivyAuthToken: mocks.verifyPrivyAuthToken,
    findPersonBySub: mocks.findPersonBySub,
    dataAccess: [mocks.linkByMatrixId, mocks.idsBySubs, mocks.idsByPersonIds],
    reset,
  },
  [
    {
      name: 'getLinkByMatrixUserIdAction',
      call: (authToken) =>
        getLinkByMatrixUserIdAction(
          { matrixUserId: '@bob:test', environment },
          { authToken },
        ),
      write: mocks.linkByMatrixId,
    },
    {
      name: 'getMatrixUserIdsByPrivySubsAction',
      call: (authToken) =>
        getMatrixUserIdsByPrivySubsAction(
          { privyUserIds: ['did:privy:bob'], environment },
          { authToken },
        ),
      write: mocks.idsBySubs,
    },
    {
      name: 'getMatrixUserIdsByPersonIdsAction',
      call: (authToken) =>
        getMatrixUserIdsByPersonIdsAction(
          { personIds: [8], environment },
          { authToken },
        ),
      write: mocks.idsByPersonIds,
    },
  ],
);

describe('what the lookups return to a signed-in person', () => {
  beforeEach(() => {
    reset();
    mocks.verifyPrivyAuthToken.mockResolvedValue({
      ok: true,
      userId: SIGNED_IN_PERSON.sub,
    });
    mocks.findPersonBySub.mockResolvedValue(SIGNED_IN_PERSON);
  });

  const lookUp = () =>
    getLinkByMatrixUserIdAction(
      { matrixUserId: '@bob:test', environment },
      { authToken: 'token' },
    );

  it('the link lookup returns the account id and nothing else', async () => {
    expect(await lookUp()).toStrictEqual({ privyUserId: 'did:privy:bob' });
  });

  it('the link lookup tries the other environments, then returns null', async () => {
    mocks.linkByMatrixId.mockReset();
    mocks.linkByMatrixId
      .mockRejectedValueOnce(new Error('unavailable'))
      .mockResolvedValueOnce(storedLink);
    expect(await lookUp()).toStrictEqual({ privyUserId: 'did:privy:bob' });

    mocks.linkByMatrixId.mockResolvedValue(null);
    expect(await lookUp()).toBeNull();
  });

  it('the batch lookups return only the pairs', async () => {
    expect(
      await getMatrixUserIdsByPrivySubsAction(
        { privyUserIds: ['did:privy:bob'], environment },
        { authToken: 'token' },
      ),
    ).toStrictEqual([
      { privyUserId: 'did:privy:bob', matrixUserId: '@bob:test' },
    ]);
    expect(
      await getMatrixUserIdsByPersonIdsAction(
        { personIds: [8], environment },
        { authToken: 'token' },
      ),
    ).toStrictEqual([{ personId: 8, matrixUserId: '@bob:test' }]);
  });
});
