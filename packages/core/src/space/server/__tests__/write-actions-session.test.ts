import { expect, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  verifyPrivyAuthToken: vi.fn(),
  findPersonBySub: vi.fn(),
  createSpace: vi.fn(),
  updateSpaceBySlug: vi.fn(),
  deleteSpaceBySlug: vi.fn(),
  updateSpaceById: vi.fn(),
  updateSpaceConfigurationById: vi.fn(),
  findSpaceById: vi.fn(),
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
  deleteSpaceBySlug: mocks.deleteSpaceBySlug,
  updateSpaceById: mocks.updateSpaceById,
  updateSpaceConfigurationById: mocks.updateSpaceConfigurationById,
}));
vi.mock('../queries', () => ({ findSpaceById: mocks.findSpaceById }));
vi.mock('../authorize-space-panel-interaction', () => ({
  authorizeSpacePanelInteraction: mocks.authorizeSpacePanelInteraction,
}));

import {
  createSpaceAction,
  deleteSpaceBySlugAction,
  updateSpaceBySlugAction,
} from '../actions';
import { describeSessionGuard } from '../../../people/server/__tests__/describe-session-guard';

const db = { name: 'db' };
const spaceInput = { title: 'Garden', slug: 'garden' } as never;

describeSessionGuard(
  {
    verifyPrivyAuthToken: mocks.verifyPrivyAuthToken,
    findPersonBySub: mocks.findPersonBySub,
    dataAccess: [
      mocks.createSpace,
      mocks.updateSpaceBySlug,
      mocks.deleteSpaceBySlug,
      mocks.updateSpaceById,
      mocks.updateSpaceConfigurationById,
      mocks.findSpaceById,
    ],
    reset: () => vi.clearAllMocks(),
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
        updateSpaceBySlugAction({ slug: 'garden', title: 'Orchard' } as never, {
          authToken,
        }),
      write: mocks.updateSpaceBySlug,
      expectWrite: (write) =>
        expect(write).toHaveBeenCalledWith(
          { slug: 'garden', title: 'Orchard' },
          { db },
        ),
    },
    {
      name: 'deleteSpaceBySlugAction',
      call: (authToken) =>
        deleteSpaceBySlugAction({ slug: 'garden' }, { authToken }),
      write: mocks.deleteSpaceBySlug,
      expectWrite: (write) =>
        expect(write).toHaveBeenCalledWith({ slug: 'garden' }, { db }),
    },
  ],
);
