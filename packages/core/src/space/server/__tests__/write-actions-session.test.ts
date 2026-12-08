import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  verifyPrivyAuthToken: vi.fn(),
  findPersonBySub: vi.fn(),
  createSpace: vi.fn(),
  updateSpaceBySlug: vi.fn(),
  authorizeSpacePanelInteraction: vi.fn(),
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
vi.mock('../authorize-space-panel-interaction', () => ({
  authorizeSpacePanelInteraction: mocks.authorizeSpacePanelInteraction,
}));

import { createSpaceAction, updateSpaceBySlugAction } from '../actions';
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
    dataAccess: [mocks.createSpace, mocks.updateSpaceBySlug],
    reset: () => {
      vi.clearAllMocks();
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
