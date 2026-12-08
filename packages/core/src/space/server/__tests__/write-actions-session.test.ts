import { expect, vi } from 'vitest';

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
  createSpace: mocks.createSpace,
  updateSpaceBySlug: mocks.updateSpaceBySlug,
}));
vi.mock('../authorize-space-panel-interaction', () => ({
  authorizeSpacePanelInteraction: mocks.authorizeSpacePanelInteraction,
}));

import { createSpaceAction, updateSpaceBySlugAction } from '../actions';
import { describeSessionGuard } from '../../../people/server/__tests__/describe-session-guard';

const db = { name: 'db' };
const spaceInput = { title: 'Garden', slug: 'garden' } as never;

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
        expect(write).toHaveBeenCalledWith(spaceInput, { db }),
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
