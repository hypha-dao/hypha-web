import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  verifyPrivyAuthToken: vi.fn(),
  findPersonBySub: vi.fn(),
  createAgreement: vi.fn(),
  updateAgreementBySlug: vi.fn(),
  deleteAgreementBySlug: vi.fn(),
  createToken: vi.fn(),
  updateToken: vi.fn(),
  deleteToken: vi.fn(),
  createTokenUpdate: vi.fn(),
  applyTokenUpdate: vi.fn(),
  deleteTokenUpdate: vi.fn(),
  findProposalOwner: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@hypha-platform/storage-postgres', () => ({ db: { name: 'db' } }));
vi.mock('../../../common/server/verify-privy-auth-token', () => ({
  verifyPrivyAuthToken: mocks.verifyPrivyAuthToken,
}));
vi.mock('../../../people/server/queries', () => ({
  findPersonBySub: mocks.findPersonBySub,
}));
vi.mock('../mutations', () => ({
  createAgreement: mocks.createAgreement,
  updateAgreementBySlug: mocks.updateAgreementBySlug,
  deleteAgreementBySlug: mocks.deleteAgreementBySlug,
  createToken: mocks.createToken,
  updateToken: mocks.updateToken,
  deleteToken: mocks.deleteToken,
  createTokenUpdate: mocks.createTokenUpdate,
  applyTokenUpdate: mocks.applyTokenUpdate,
  deleteTokenUpdate: mocks.deleteTokenUpdate,
}));
vi.mock('../assert-can-edit-proposal', () => ({
  assertCanEditProposal: vi.fn(async () => undefined),
}));
vi.mock('../../../matrix/server/room-access', () => ({
  checkRoomLink: vi.fn(async () => 'ok'),
  roomLinkRefusal: () => null,
}));
vi.mock('../../../matrix/server/room-records', () => ({
  findProposalOwner: mocks.findProposalOwner,
}));
vi.mock('../queries', () => ({
  findExchangeDepositEscrowIdsBySpaceId: vi.fn(),
  findTokenUpdateByAddress: vi.fn(),
  findTokenUpdateByDocumentId: vi.fn(),
  findTokenUpdateForSpaceTokenAddress: vi.fn(),
}));
vi.mock('../../../space-core-contributors/server/document-guards', () => ({
  stripCoreContributorWeb3ProposalRewrite: vi.fn(
    async ({ fields }: { fields: unknown }) => fields,
  ),
  assertCoreContributorDocumentDeletable: vi.fn(async () => undefined),
}));
vi.mock(
  '../../../space-core-contributors/server/read-proposal-core-for-link',
  () => ({
    readCreationReceiptForLink: vi.fn(async () => null),
  }),
);

import {
  applyTokenUpdateAction,
  createAgreementAction,
  createTokenAction,
  createTokenUpdateAction,
  deleteAgreementBySlugAction,
  deleteChangeEntryMethodBySlugAction,
  deleteTokenAction,
  deleteTokenUpdateAction,
  updateAgreementBySlugAction,
  updateTokenAction,
} from '../actions';
import {
  describeSessionGuard,
  SIGNED_IN_PERSON,
} from '../../../people/server/__tests__/describe-session-guard';

const db = { name: 'db' };
const input = (value: object) => value as never;

describeSessionGuard(
  {
    verifyPrivyAuthToken: mocks.verifyPrivyAuthToken,
    findPersonBySub: mocks.findPersonBySub,
    dataAccess: [
      mocks.createAgreement,
      mocks.updateAgreementBySlug,
      mocks.deleteAgreementBySlug,
      mocks.createToken,
      mocks.updateToken,
      mocks.deleteToken,
      mocks.createTokenUpdate,
      mocks.applyTokenUpdate,
      mocks.deleteTokenUpdate,
      mocks.findProposalOwner,
    ],
    reset: () => {
      vi.clearAllMocks();
      mocks.findProposalOwner.mockResolvedValue({
        spaceId: 1,
        creatorId: SIGNED_IN_PERSON.id,
      });
    },
  },
  [
    {
      name: 'createAgreementAction',
      call: (authToken) =>
        createAgreementAction(
          input({ title: 'T', slug: 't', chatRoomId: '!room:server' }),
          { authToken },
        ),
      write: mocks.createAgreement,
      expectWrite: (write) =>
        expect(write).toHaveBeenCalledWith(
          // A room sent with a new document is dropped.
          expect.not.objectContaining({ chatRoomId: expect.anything() }),
          { db },
        ),
    },
    {
      name: 'updateAgreementBySlugAction',
      call: (authToken) =>
        updateAgreementBySlugAction(input({ slug: 't' }), { authToken }),
      write: mocks.updateAgreementBySlug,
      expectWrite: (write) =>
        expect(write).toHaveBeenCalledWith({ slug: 't' }, { db }),
    },
    {
      name: 'deleteAgreementBySlugAction',
      call: (authToken) =>
        deleteAgreementBySlugAction({ slug: 't' }, { authToken }),
      write: mocks.deleteAgreementBySlug,
      expectWrite: (write) =>
        expect(write).toHaveBeenCalledWith({ slug: 't' }, { db }),
    },
    {
      name: 'deleteChangeEntryMethodBySlugAction',
      call: (authToken) =>
        deleteChangeEntryMethodBySlugAction({ slug: 't' }, { authToken }),
      write: mocks.deleteAgreementBySlug,
      expectWrite: (write) =>
        expect(write).toHaveBeenCalledWith({ slug: 't' }, { db }),
    },
    {
      name: 'createTokenAction',
      call: (authToken) =>
        createTokenAction(input({ symbol: 'TKN' }), {
          authToken: authToken as string,
        }),
      write: mocks.createToken,
      expectWrite: (write) =>
        expect(write).toHaveBeenCalledWith({ symbol: 'TKN' }, { db }),
    },
    {
      name: 'updateTokenAction',
      call: (authToken) =>
        updateTokenAction(input({ agreementId: 1 }), {
          authToken: authToken as string,
        }),
      write: mocks.updateToken,
      expectWrite: (write) =>
        expect(write).toHaveBeenCalledWith({ agreementId: 1 }, { db }),
    },
    {
      name: 'deleteTokenAction',
      call: (authToken) =>
        deleteTokenAction(input({ id: 1n }), {
          authToken: authToken as string,
        }),
      write: mocks.deleteToken,
      expectWrite: (write) =>
        expect(write).toHaveBeenCalledWith({ id: 1n }, { db }),
    },
    {
      name: 'createTokenUpdateAction',
      call: (authToken) =>
        createTokenUpdateAction(input({ documentId: 1 }), {
          authToken: authToken as string,
        }),
      write: mocks.createTokenUpdate,
      expectWrite: (write) =>
        expect(write).toHaveBeenCalledWith({ documentId: 1 }, { db }),
    },
    {
      name: 'applyTokenUpdateAction',
      call: (authToken) =>
        applyTokenUpdateAction(5, { authToken: authToken as string }),
      write: mocks.applyTokenUpdate,
      expectWrite: (write) => expect(write).toHaveBeenCalledWith(5, { db }),
    },
    {
      name: 'deleteTokenUpdateAction',
      call: (authToken) =>
        deleteTokenUpdateAction(5, { authToken: authToken as string }),
      write: mocks.deleteTokenUpdate,
      expectWrite: (write) => expect(write).toHaveBeenCalledWith(5, { db }),
    },
  ],
);

describe('deleteAgreementBySlugAction creator', () => {
  it.each([
    ['another person created it', 99],
    ['a space made it', null],
  ])('refuses a signed-in person when %s', async (_name, creatorId) => {
    vi.clearAllMocks();
    mocks.verifyPrivyAuthToken.mockResolvedValue({
      ok: true,
      userId: SIGNED_IN_PERSON.sub,
    });
    mocks.findPersonBySub.mockResolvedValue(SIGNED_IN_PERSON);
    mocks.findProposalOwner.mockResolvedValue({
      spaceId: 1,
      creatorId,
    });

    await expect(
      deleteAgreementBySlugAction({ slug: 't' }, { authToken: 'token' }),
    ).rejects.toThrow('Failed to delete agreement');
    expect(mocks.deleteAgreementBySlug).not.toHaveBeenCalled();
  });
});

describe('deleteChangeEntryMethodBySlugAction creator', () => {
  it.each([
    ['another person created it', 99],
    ['a space made it', null],
  ])('refuses a signed-in person when %s', async (_name, creatorId) => {
    vi.clearAllMocks();
    mocks.verifyPrivyAuthToken.mockResolvedValue({
      ok: true,
      userId: SIGNED_IN_PERSON.sub,
    });
    mocks.findPersonBySub.mockResolvedValue(SIGNED_IN_PERSON);
    mocks.findProposalOwner.mockResolvedValue({
      spaceId: 1,
      creatorId,
    });

    await expect(
      deleteChangeEntryMethodBySlugAction(
        { slug: 't' },
        { authToken: 'token' },
      ),
    ).rejects.toThrow('Failed to delete agreement');
    expect(mocks.deleteAgreementBySlug).not.toHaveBeenCalled();
  });
});
