import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  verifyPrivyAuthToken: vi.fn(),
  findPersonBySub: vi.fn(),
  createSpace: vi.fn(),
  updateSpaceBySlug: vi.fn(),
  authorizeSpacePanelInteraction: vi.fn(),
  checkRoomLink: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@hypha-platform/storage-postgres', () => ({ db: { name: 'db' } }));
vi.mock('../../../common/server/verify-privy-auth-token', () => ({
  verifyPrivyAuthToken: mocks.verifyPrivyAuthToken,
}));
vi.mock('../../../people/server/queries', () => ({
  findPersonBySub: mocks.findPersonBySub,
}));
vi.mock('../mutations', () => ({
  updateSpaceBySlug: mocks.updateSpaceBySlug,
}));
vi.mock('../create-verified-space', () => ({
  createVerifiedSpace: mocks.createSpace,
}));
vi.mock('../../../matrix/server/room-access', () => ({
  checkRoomLink: mocks.checkRoomLink,
  roomLinkRefusal: () => null,
}));
vi.mock('../authorize-space-panel-interaction', () => ({
  authorizeSpacePanelInteraction: mocks.authorizeSpacePanelInteraction,
}));

import { createSpaceAction, updateSpaceBySlugAction } from '../actions';
import {
  SpaceIdentityConflictError,
  SpaceIdentityRefusedError,
  SpaceIdentityUnavailableError,
} from '../space-identity-errors';
import { describeSessionGuard } from '../../../people/server/__tests__/describe-session-guard';

const db = { name: 'db' };
const spaceInput = {
  title: 'Garden',
  description: 'A garden',
  slug: 'garden',
  parentId: null,
  web3SpaceId: 12,
  address: '0xAbCdEf0123456789aBcDeF0123456789ABcdef01',
} as never;

describeSessionGuard(
  {
    verifyPrivyAuthToken: mocks.verifyPrivyAuthToken,
    findPersonBySub: mocks.findPersonBySub,
    dataAccess: [
      mocks.createSpace,
      mocks.updateSpaceBySlug,
      mocks.checkRoomLink,
    ],
    reset: () => {
      vi.clearAllMocks();
      mocks.checkRoomLink.mockResolvedValue('ok');
      mocks.authorizeSpacePanelInteraction.mockResolvedValue({
        authorized: true,
        person: { id: 7 },
      });
    },
  },
  [
    {
      name: 'createSpaceAction',
      call: (authToken) => createSpaceAction(spaceInput, { authToken }),
      write: mocks.createSpace,
      expectWrite: (write) =>
        expect(write).toHaveBeenCalledWith(
          expect.objectContaining(spaceInput as object),
          { db, authToken: 'token' },
        ),
    },
    {
      name: 'updateSpaceBySlugAction',
      call: (authToken) =>
        updateSpaceBySlugAction(
          { slug: 'garden', chatRoomId: '!room:example.org' },
          {
            authToken,
          },
        ),
      write: mocks.updateSpaceBySlug,
      expectWrite: (write) =>
        expect(write).toHaveBeenCalledWith(
          { slug: 'garden', chatRoomId: '!room:example.org' },
          { db },
        ),
    },
  ],
);

describe('createSpaceAction input', () => {
  it.each([
    ['no id', { web3SpaceId: undefined }],
    ['no address', { address: undefined }],
    ['a malformed address', { address: '0x12' }],
    ['a zero id', { web3SpaceId: 0 }],
  ])('refuses %s and writes nothing', async (_name, change) => {
    vi.clearAllMocks();
    mocks.verifyPrivyAuthToken.mockResolvedValue({ ok: true, userId: 'u' });
    mocks.findPersonBySub.mockResolvedValue({ id: 7 });
    await expect(
      createSpaceAction({ ...(spaceInput as object), ...change } as never, {
        authToken: 'token',
      }),
    ).rejects.toThrow();
    expect(mocks.createSpace).not.toHaveBeenCalled();
  });
});

describe('createSpaceAction outcome', () => {
  const signIn = () => {
    vi.clearAllMocks();
    mocks.verifyPrivyAuthToken.mockResolvedValue({ ok: true, userId: 'u' });
    mocks.findPersonBySub.mockResolvedValue({ id: 7 });
  };

  it('returns the created space', async () => {
    signIn();
    mocks.createSpace.mockResolvedValue({ id: 1 });
    await expect(
      createSpaceAction(spaceInput, { authToken: 'token' }),
    ).resolves.toEqual({ ok: true, space: { id: 1 } });
  });

  it.each([
    ['a refusal', new SpaceIdentityRefusedError('not_creator')],
    ['a conflict', new SpaceIdentityConflictError()],
    ['an unavailable check', new SpaceIdentityUnavailableError()],
  ])('returns %s with its code instead of throwing', async (_name, error) => {
    signIn();
    mocks.createSpace.mockRejectedValue(error);
    await expect(
      createSpaceAction(spaceInput, { authToken: 'token' }),
    ).resolves.toEqual({ ok: false, code: error.code, message: error.message });
  });

  it('throws any other failure', async () => {
    signIn();
    const failure = new Error('db down');
    mocks.createSpace.mockRejectedValue(failure);
    await expect(
      createSpaceAction(spaceInput, { authToken: 'token' }),
    ).rejects.toBe(failure);
  });
});
