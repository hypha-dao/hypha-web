import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const listSpaceContextSections = vi.hoisted(() => vi.fn());
const findSpaceBySlug = vi.hoisted(() => vi.fn());
const fetchProposalOutcomeSetsForSpace = vi.hoisted(() => vi.fn());
const ratifySpaceContextSectionsByDocumentId = vi.hoisted(() => vi.fn());
const revertSpaceContextSectionsByDocumentId = vi.hoisted(() => vi.fn());
const restoreSpaceContextSectionsAfterWithdrawnProposal = vi.hoisted(() =>
  vi.fn(),
);
const restoreOrphanProposedSpaceContextSections = vi.hoisted(() => vi.fn());

vi.mock('../queries', () => ({ listSpaceContextSections }));
// Only the row-only read is there to call: the full space read, which also
// loads every document of the space, is not.
vi.mock('../../../space/server/queries', () => ({
  findSpaceShellBySlug: findSpaceBySlug,
}));
vi.mock('../../../governance/server/resolve-document-proposal-status', () => ({
  fetchProposalOutcomeSetsForSpace,
}));
vi.mock('../mutations', () => ({
  ratifySpaceContextSectionsByDocumentId,
  revertSpaceContextSectionsByDocumentId,
  restoreSpaceContextSectionsAfterWithdrawnProposal,
  restoreOrphanProposedSpaceContextSections,
}));

import { syncSpaceContextProposalStatuses } from '../sync-proposal-status';

const emptyOutcomes = {
  accepted: new Set<number>(),
  rejected: new Set<number>(),
  withdrawn: new Set<number>(),
};

function overview(sections: object[]) {
  return {
    spaceSlug: 'hypha-platform',
    spaceTitle: 'Hypha Platform',
    sections,
    removedSections: [],
    ratifiedCount: 0,
    totalCount: sections.length,
  };
}

function proposedSection(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 4,
    spaceId: 95,
    sectionKey: 'objectives',
    status: 'proposed',
    proposalDocumentId: 6120,
    ...overrides,
  };
}

describe('syncSpaceContextProposalStatuses', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findSpaceBySlug.mockResolvedValue({
      id: 95,
      slug: 'hypha-platform',
      web3SpaceId: 241,
    });
    restoreOrphanProposedSpaceContextSections.mockResolvedValue(0);
    restoreSpaceContextSectionsAfterWithdrawnProposal.mockResolvedValue(1);
    revertSpaceContextSectionsByDocumentId.mockResolvedValue(1);
    ratifySpaceContextSectionsByDocumentId.mockResolvedValue(1);
    fetchProposalOutcomeSetsForSpace.mockResolvedValue(emptyOutcomes);
    listSpaceContextSections.mockResolvedValue(overview([proposedSection()]));
  });

  const db = {
    select: () => ({
      from: () => ({
        where: () => [{ id: 6120, web3ProposalId: 6346 }],
      }),
    }),
  } as never;

  it('restores a withdrawn proposal instead of leaving Compass On voting', async () => {
    restoreOrphanProposedSpaceContextSections.mockResolvedValue(1);
    listSpaceContextSections
      .mockResolvedValueOnce(overview([proposedSection()]))
      .mockResolvedValueOnce(
        overview([
          proposedSection({ status: 'draft', proposalDocumentId: null }),
        ]),
      );

    const result = await syncSpaceContextProposalStatuses(
      { spaceSlug: 'hypha-platform' },
      { db },
    );

    expect(restoreOrphanProposedSpaceContextSections).toHaveBeenCalledWith(
      { spaceId: 95 },
      { db },
    );
    expect(revertSpaceContextSectionsByDocumentId).not.toHaveBeenCalled();
    expect(result?.sections[0]).toMatchObject({
      status: 'draft',
      proposalDocumentId: null,
    });
  });

  it('restores when the on-chain proposal is withdrawn and the document remains', async () => {
    fetchProposalOutcomeSetsForSpace.mockResolvedValue({
      ...emptyOutcomes,
      withdrawn: new Set([6346]),
    });

    await syncSpaceContextProposalStatuses(
      { spaceSlug: 'hypha-platform' },
      { db },
    );

    expect(
      restoreSpaceContextSectionsAfterWithdrawnProposal,
    ).toHaveBeenCalledWith({ documentId: 6120 }, { db });
    expect(revertSpaceContextSectionsByDocumentId).not.toHaveBeenCalled();
  });

  it('keeps an active proposal On voting', async () => {
    await syncSpaceContextProposalStatuses(
      { spaceSlug: 'hypha-platform' },
      { db },
    );

    expect(
      restoreSpaceContextSectionsAfterWithdrawnProposal,
    ).not.toHaveBeenCalled();
    expect(revertSpaceContextSectionsByDocumentId).not.toHaveBeenCalled();
    expect(ratifySpaceContextSectionsByDocumentId).not.toHaveBeenCalled();
  });

  it('reverts a rejected or expired proposal with the rejected path', async () => {
    fetchProposalOutcomeSetsForSpace.mockResolvedValue({
      ...emptyOutcomes,
      rejected: new Set([6346]),
    });

    await syncSpaceContextProposalStatuses(
      { spaceSlug: 'hypha-platform' },
      { db },
    );

    expect(revertSpaceContextSectionsByDocumentId).toHaveBeenCalledWith(
      { documentId: 6120 },
      { db },
    );
    expect(
      restoreSpaceContextSectionsAfterWithdrawnProposal,
    ).not.toHaveBeenCalled();
  });
});
