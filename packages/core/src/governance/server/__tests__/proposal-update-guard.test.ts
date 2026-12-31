import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  verifyPrivyAuthToken: vi.fn(),
  findPersonBySub: vi.fn(),
  updateAgreementBySlug: vi.fn(),
  findProposalOwner: vi.fn(),
  findSpaceById: vi.fn(),
  authorizeSpacePanelInteraction: vi.fn(),
  checkRoomLink: vi.fn(),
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
  createAgreement: vi.fn(),
  updateAgreementBySlug: mocks.updateAgreementBySlug,
  deleteAgreementBySlug: vi.fn(),
  createToken: vi.fn(),
  updateToken: vi.fn(),
  deleteToken: vi.fn(),
  createTokenUpdate: vi.fn(),
  applyTokenUpdate: vi.fn(),
  deleteTokenUpdate: vi.fn(),
}));
vi.mock('../queries', () => ({
  findExchangeDepositEscrowIdsBySpaceId: vi.fn(),
  findTokenUpdateByAddress: vi.fn(),
  findTokenUpdateByDocumentId: vi.fn(),
  findTokenUpdateForSpaceTokenAddress: vi.fn(),
}));
vi.mock('../../../matrix/server/room-records', () => ({
  findProposalOwner: mocks.findProposalOwner,
}));
vi.mock('../../../matrix/server/room-access', () => ({
  checkRoomLink: mocks.checkRoomLink,
  roomLinkRefusal: (check: string) =>
    check === 'linked'
      ? 'This chat room is already used elsewhere.'
      : check === 'unfit'
      ? 'This chat room cannot be used here.'
      : null,
}));
vi.mock('../../../space/server/queries', () => ({
  findSpaceById: mocks.findSpaceById,
}));
vi.mock('../../../space/server/authorize-space-panel-interaction', () => ({
  authorizeSpacePanelInteraction: mocks.authorizeSpacePanelInteraction,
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
  updateAgreementBySlugAction,
  updateChangeEntryMethodBySlugAction,
} from '../actions';

const db = { name: 'db' };
const input = (value: object) => value as never;
const NO_MEMBERSHIP = 'You must be a space member or delegate.';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.verifyPrivyAuthToken.mockResolvedValue({ ok: true, userId: 'ada' });
  mocks.findPersonBySub.mockResolvedValue({ id: 7 });
  mocks.updateAgreementBySlug.mockResolvedValue({ id: 1 });
  mocks.findProposalOwner.mockResolvedValue({ spaceId: 3, creatorId: 99 });
  mocks.findSpaceById.mockResolvedValue({ id: 3, slug: 'garden' });
  mocks.authorizeSpacePanelInteraction.mockResolvedValue({ authorized: true });
  mocks.checkRoomLink.mockResolvedValue('ok');
});

describe('updating a proposal', () => {
  it('writes only the fields a proposal update may carry', async () => {
    await updateAgreementBySlugAction(
      input({
        slug: 'p',
        leadImage: 'a.png',
        videoUrl: 'https://youtu.be/a',
        attachments: [],
        web3ProposalId: 5,
        spaceId: 9,
        creatorId: 1,
        state: 'accepted',
        status: 'x',
        label: 'y',
      }),
      { authToken: 'token' },
    );

    expect(mocks.updateAgreementBySlug).toHaveBeenCalledWith(
      {
        slug: 'p',
        leadImage: 'a.png',
        videoUrl: 'https://youtu.be/a',
        attachments: [],
        web3ProposalId: 5,
      },
      { db },
    );
  });

  it('lets a member or delegate of its space change it', async () => {
    await updateAgreementBySlugAction(input({ slug: 'p', web3ProposalId: 5 }), {
      authToken: 'token',
    });

    expect(mocks.authorizeSpacePanelInteraction).toHaveBeenCalledWith({
      spaceSlug: 'garden',
      authToken: 'token',
    });
    expect(mocks.updateAgreementBySlug).toHaveBeenCalledTimes(1);
  });

  it('lets its creator change it without a membership read', async () => {
    mocks.findProposalOwner.mockResolvedValue({ spaceId: 3, creatorId: 7 });

    await updateAgreementBySlugAction(input({ slug: 'p', web3ProposalId: 5 }), {
      authToken: 'token',
    });

    expect(mocks.authorizeSpacePanelInteraction).not.toHaveBeenCalled();
    expect(mocks.updateAgreementBySlug).toHaveBeenCalledTimes(1);
  });

  it('refuses anyone else, and a proposal that does not exist', async () => {
    mocks.authorizeSpacePanelInteraction.mockResolvedValue({
      authorized: false,
      message: NO_MEMBERSHIP,
    });
    await expect(
      updateAgreementBySlugAction(input({ slug: 'p', web3ProposalId: 5 }), {
        authToken: 'token',
      }),
    ).rejects.toThrow(NO_MEMBERSHIP);

    mocks.findProposalOwner.mockResolvedValue(null);
    await expect(
      updateAgreementBySlugAction(input({ slug: 'nope' }), {
        authToken: 'token',
      }),
    ).rejects.toThrow('Proposal not found');
    expect(mocks.updateAgreementBySlug).not.toHaveBeenCalled();
  });

  it.each([
    ['linked', 'This chat room is already used elsewhere.'],
    ['unfit', 'This chat room cannot be used here.'],
  ])('refuses a room that is %s', async (check, message) => {
    mocks.checkRoomLink.mockResolvedValue(check);

    await expect(
      updateAgreementBySlugAction(
        input({ slug: 'p', chatRoomId: '!room:example.org' }),
        { authToken: 'token' },
      ),
    ).rejects.toThrow(message);
    expect(mocks.checkRoomLink).toHaveBeenCalledWith(
      {
        roomId: '!room:example.org',
        owner: { kind: 'proposal', slug: 'p' },
        personId: 7,
      },
      { db },
    );
    expect(mocks.updateAgreementBySlug).not.toHaveBeenCalled();
  });
});

describe('updating a change-entry-method proposal', () => {
  it('needs a verified session before anything is read', async () => {
    mocks.verifyPrivyAuthToken.mockResolvedValue({
      ok: false,
      reason: 'invalid',
    });

    await expect(
      updateChangeEntryMethodBySlugAction(input({ slug: 'p' }), {
        authToken: 'forged',
      }),
    ).rejects.toThrow('Sign in to continue.');
    expect(mocks.findProposalOwner).not.toHaveBeenCalled();
    expect(mocks.updateAgreementBySlug).not.toHaveBeenCalled();
  });

  it('refuses a person who is neither creator nor member', async () => {
    mocks.authorizeSpacePanelInteraction.mockResolvedValue({
      authorized: false,
      message: NO_MEMBERSHIP,
    });

    await expect(
      updateChangeEntryMethodBySlugAction(input({ slug: 'p' }), {
        authToken: 'token',
      }),
    ).rejects.toThrow(NO_MEMBERSHIP);
    expect(mocks.updateAgreementBySlug).not.toHaveBeenCalled();
  });

  it('writes only its declared fields and never a room', async () => {
    await updateChangeEntryMethodBySlugAction(
      input({
        slug: 'p',
        image: 'i.png',
        web3ProposalId: 5,
        spaceId: 9,
        chatRoomId: '!room:example.org',
      }),
      { authToken: 'token' },
    );

    expect(mocks.updateAgreementBySlug).toHaveBeenCalledWith(
      { slug: 'p', image: 'i.png', web3ProposalId: 5 },
      { db },
    );
  });
});
