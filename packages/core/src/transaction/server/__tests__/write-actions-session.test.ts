import { expect, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  verifyPrivyAuthToken: vi.fn(),
  findPersonBySub: vi.fn(),
  createTransfer: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@hypha-platform/storage-postgres', () => ({ db: { name: 'db' } }));
vi.mock('../../../common/server/verify-privy-auth-token', () => ({
  verifyPrivyAuthToken: mocks.verifyPrivyAuthToken,
}));
vi.mock('../../../people/server/queries', () => ({
  findPersonBySub: mocks.findPersonBySub,
}));
vi.mock('../mutations', () => ({ createTransfer: mocks.createTransfer }));

import { createTransferAction } from '../actions';
import { describeSessionGuard } from '../../../people/server/__tests__/describe-session-guard';

describeSessionGuard(
  {
    verifyPrivyAuthToken: mocks.verifyPrivyAuthToken,
    findPersonBySub: mocks.findPersonBySub,
    dataAccess: [mocks.createTransfer],
    reset: () => vi.clearAllMocks(),
  },
  [
    {
      name: 'createTransferAction',
      call: (authToken) =>
        createTransferAction(
          { transactionHash: '0xabc', memo: 'm' },
          { authToken },
        ),
      write: mocks.createTransfer,
      expectWrite: (write) =>
        expect(write).toHaveBeenCalledWith(
          { transactionHash: '0xabc', memo: 'm' },
          { db: { name: 'db' } },
        ),
    },
  ],
);
