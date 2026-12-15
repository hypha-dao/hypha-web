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

describe('deleteAgreementBySlug Compass restore', () => {
  beforeEach(() => {
    restoreSpaceContextSectionsAfterWithdrawnProposal.mockReset();
    restoreSpaceContextSectionsAfterWithdrawnProposal.mockResolvedValue(1);
    deleteUnacceptedProposedQuestByDocumentId.mockReset();
    deleteUnacceptedProposedQuestByDocumentId.mockResolvedValue(0);
  });

  it('restores Compass sections before deleting the documents row', async () => {
    const order: string[] = [];
    const db = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: () => [{ id: 6120 }],
          }),
        }),
      }),
      delete: () => {
        order.push('delete');
        return {
          where: () => ({
            returning: () => [
              { id: 6120, slug: 'ratify-compass:-short-term-goals-b165f22d' },
            ],
          }),
        };
      },
    } as never;

    restoreSpaceContextSectionsAfterWithdrawnProposal.mockImplementation(
      async () => {
        order.push('restore');
        return 1;
      },
    );

    await deleteAgreementBySlug(
      { slug: 'ratify-compass:-short-term-goals-b165f22d' },
      { db },
    );

    expect(
      restoreSpaceContextSectionsAfterWithdrawnProposal,
    ).toHaveBeenCalledWith({ documentId: 6120 }, { db });
    expect(order).toEqual(['restore', 'delete']);
  });
});
