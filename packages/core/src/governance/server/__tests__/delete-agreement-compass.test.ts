import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const restoreSpaceContextSectionsAfterWithdrawnProposal = vi.hoisted(() =>
  vi.fn(),
);
const deleteUnacceptedProposedQuestByDocumentId = vi.hoisted(() => vi.fn());

vi.mock('../../../space-context/server/mutations', () => ({
  restoreSpaceContextSectionsAfterWithdrawnProposal,
}));
vi.mock(
  '../../../space-quests/server/delete-proposed-quest-for-document',
  () => ({
    deleteUnacceptedProposedQuestByDocumentId,
  }),
);

import { deleteAgreementBySlug } from '../mutations';

const SLUG = 'ratify-compass:-short-term-goals-b165f22d';

describe('deleteAgreementBySlug Compass restore', () => {
  beforeEach(() => {
    restoreSpaceContextSectionsAfterWithdrawnProposal.mockReset();
    restoreSpaceContextSectionsAfterWithdrawnProposal.mockResolvedValue(1);
    deleteUnacceptedProposedQuestByDocumentId.mockReset();
    deleteUnacceptedProposedQuestByDocumentId.mockResolvedValue(0);
  });

  it('restores Compass sections before deleting the documents row', async () => {
    const order: string[] = [];
    const tx = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: () => ({
              for: () => [],
            }),
          }),
        }),
      }),
      delete: () => {
        order.push('delete');
        return {
          where: () => ({
            returning: () => [{ id: 6120, slug: SLUG }],
          }),
        };
      },
    };
    const db = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: () => [{ id: 6120 }],
          }),
        }),
      }),
      transaction: async (cb: (inner: typeof tx) => Promise<unknown>) => cb(tx),
    } as never;

    restoreSpaceContextSectionsAfterWithdrawnProposal.mockImplementation(
      async () => {
        order.push('restore');
        return 1;
      },
    );

    await deleteAgreementBySlug({ slug: SLUG }, { db });

    expect(
      restoreSpaceContextSectionsAfterWithdrawnProposal,
    ).toHaveBeenCalledWith({ documentId: 6120 }, { db: tx });
    expect(deleteUnacceptedProposedQuestByDocumentId).toHaveBeenCalledWith(
      { documentId: 6120 },
      { db: tx },
    );
    expect(order).toEqual(['restore', 'delete']);
  });

  it('leaves sections proposed and linked if the documents delete fails', async () => {
    const section = {
      status: 'proposed',
      proposalDocumentId: 6120 as number | null,
    };
    restoreSpaceContextSectionsAfterWithdrawnProposal.mockImplementation(
      async () => {
        section.status = 'draft';
        section.proposalDocumentId = null;
        return 1;
      },
    );

    const tx = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: () => ({
              for: () => [],
            }),
          }),
        }),
      }),
      delete: () => {
        throw new Error('Failed to delete agreement');
      },
    };
    const db = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: () => [{ id: 6120 }],
          }),
        }),
      }),
      transaction: async (cb: (inner: typeof tx) => Promise<unknown>) => {
        const snapshot = { ...section };
        try {
          return await cb(tx);
        } catch (error) {
          section.status = snapshot.status;
          section.proposalDocumentId = snapshot.proposalDocumentId;
          throw error;
        }
      },
    } as never;

    await expect(deleteAgreementBySlug({ slug: SLUG }, { db })).rejects.toThrow(
      'Failed to delete agreement',
    );

    expect(section).toEqual({
      status: 'proposed',
      proposalDocumentId: 6120,
    });
    expect(
      restoreSpaceContextSectionsAfterWithdrawnProposal,
    ).toHaveBeenCalledWith({ documentId: 6120 }, { db: tx });
  });

  it('refuses to delete while an active core contributor role is locked', async () => {
    let deleted = false;
    const tx = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: () => ({
              for: () => [{ status: 'active' }],
            }),
          }),
        }),
      }),
      delete: () => {
        deleted = true;
        return {
          where: () => ({
            returning: () => [{ id: 6120, slug: SLUG }],
          }),
        };
      },
    };
    const db = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: () => [{ id: 6120 }],
          }),
        }),
      }),
      transaction: async (cb: (inner: typeof tx) => Promise<unknown>) => cb(tx),
    } as never;

    await expect(deleteAgreementBySlug({ slug: SLUG }, { db })).rejects.toThrow(
      'An active core contributor role cannot be deleted with this proposal.',
    );
    expect(deleted).toBe(false);
  });
});

describe('deleteAgreementBySlug core contributor on-chain outcome', () => {
  const document = { id: 6120, web3ProposalId: 42, spaceId: 8 };

  function dbForProposedRole(
    lockedStatus: 'proposed' | 'active',
    onDeleted: () => void,
  ) {
    let selects = 0;
    const tx = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: () => ({
              for: () => [{ status: lockedStatus }],
            }),
          }),
        }),
      }),
      delete: () => {
        onDeleted();
        return {
          where: () => ({
            returning: () => [{ id: 6120, slug: SLUG }],
          }),
        };
      },
    };
    return {
      select: () => {
        selects += 1;
        const rows =
          selects === 1
            ? [document]
            : selects === 2
            ? [{ status: 'proposed' }]
            : [{ web3SpaceId: 7 }];
        return {
          from: () => ({
            where: () => ({
              limit: () => rows,
            }),
          }),
        };
      },
      transaction: async (cb: (inner: typeof tx) => Promise<unknown>) => cb(tx),
    } as never;
  }

  it('refuses to delete a proposed role whose on-chain proposal was accepted', async () => {
    let deleted = false;
    const readCoreContributorOnChainOutcome = vi.fn(async () => 'accepted');

    await expect(
      deleteAgreementBySlug(
        { slug: SLUG },
        {
          db: dbForProposedRole('proposed', () => {
            deleted = true;
          }),
          readCoreContributorOnChainOutcome,
        },
      ),
    ).rejects.toThrow(
      'An accepted core contributor proposal cannot be deleted.',
    );
    expect(deleted).toBe(false);
    expect(readCoreContributorOnChainOutcome).toHaveBeenCalledWith({
      web3ProposalId: 42,
      web3SpaceId: 7,
    });
  });

  it('fails closed when the on-chain outcome cannot be read', async () => {
    let deleted = false;
    await expect(
      deleteAgreementBySlug(
        { slug: SLUG },
        {
          db: dbForProposedRole('proposed', () => {
            deleted = true;
          }),
          readCoreContributorOnChainOutcome: async () => null,
        },
      ),
    ).rejects.toThrow(
      'Could not verify this core contributor proposal on chain.',
    );
    expect(deleted).toBe(false);
  });

  it('deletes a proposed role whose on-chain proposal is still voting', async () => {
    let deleted = false;
    await deleteAgreementBySlug(
      { slug: SLUG },
      {
        db: dbForProposedRole('proposed', () => {
          deleted = true;
        }),
        readCoreContributorOnChainOutcome: async () => 'open',
      },
    );
    expect(deleted).toBe(true);
  });

  it('rechecks the locked row and refuses if it became active', async () => {
    let deleted = false;
    await expect(
      deleteAgreementBySlug(
        { slug: SLUG },
        {
          db: dbForProposedRole('active', () => {
            deleted = true;
          }),
          readCoreContributorOnChainOutcome: async () => 'open',
        },
      ),
    ).rejects.toThrow(
      'An active core contributor role cannot be deleted with this proposal.',
    );
    expect(deleted).toBe(false);
  });
});
