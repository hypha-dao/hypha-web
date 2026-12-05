import { expect, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  verifyPrivyAuthToken: vi.fn(),
  findPersonBySub: vi.fn(),
  createEvent: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@hypha-platform/storage-postgres', () => ({ db: { name: 'db' } }));
vi.mock('../../../common/server/verify-privy-auth-token', () => ({
  verifyPrivyAuthToken: mocks.verifyPrivyAuthToken,
}));
vi.mock('../../../people/server/queries', () => ({
  findPersonBySub: mocks.findPersonBySub,
}));
vi.mock('../mutations', () => ({ createEvent: mocks.createEvent }));

import { createEventAction } from '../actions';
import { describeSessionGuard } from '../../../people/server/__tests__/describe-session-guard';

const event = {
  type: 'joinSpace',
  referenceEntity: 'space',
  referenceId: 1,
  parameters: {},
} as never;

describeSessionGuard(
  {
    verifyPrivyAuthToken: mocks.verifyPrivyAuthToken,
    findPersonBySub: mocks.findPersonBySub,
    dataAccess: [mocks.createEvent],
    reset: () => vi.clearAllMocks(),
  },
  [
    {
      name: 'createEventAction',
      call: (authToken) => createEventAction(event, { authToken }),
      write: mocks.createEvent,
      expectWrite: (write) =>
        expect(write).toHaveBeenCalledWith(
          expect.objectContaining({ type: 'joinSpace' }),
          { db: { name: 'db' } },
        ),
    },
  ],
);
