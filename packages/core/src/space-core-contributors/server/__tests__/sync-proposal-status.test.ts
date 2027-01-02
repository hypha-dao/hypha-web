import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const mocks = vi.hoisted(() => ({
  listSpaceCoreContributors: vi.fn(),
  findSpaceShellBySlug: vi.fn(),
  attachProposalStatusToDocument: vi.fn(),
  fetchProposalOutcomeSetsForSpace: vi.fn(),
  activateCoreContributorByDocumentId: vi.fn(),
  rejectCoreContributorByDocumentId: vi.fn(),
  expireEndedCoreContributors: vi.fn(),
  readProposalExecutedAt: vi.fn(),
}));

vi.mock('drizzle-orm', () => ({
  inArray: vi.fn(),
}));
vi.mock('@hypha-platform/storage-postgres', () => ({
  documents: { id: 'id' },
}));
vi.mock('../queries', () => ({
  listSpaceCoreContributors: mocks.listSpaceCoreContributors,
}));
vi.mock('../../../space/server/queries', () => ({
  findSpaceShellBySlug: mocks.findSpaceShellBySlug,
}));
vi.mock('../../../governance/server/resolve-document-proposal-status', () => ({
  attachProposalStatusToDocument: mocks.attachProposalStatusToDocument,
  fetchProposalOutcomeSetsForSpace: mocks.fetchProposalOutcomeSetsForSpace,
}));
vi.mock('../mutations', () => ({
  activateCoreContributorByDocumentId:
    mocks.activateCoreContributorByDocumentId,
  rejectCoreContributorByDocumentId: mocks.rejectCoreContributorByDocumentId,
  expireEndedCoreContributors: mocks.expireEndedCoreContributors,
}));
vi.mock('../read-proposal-core-for-link', () => ({
  readProposalExecutedAt: mocks.readProposalExecutedAt,
}));

import { syncSpaceCoreContributorProposalStatuses } from '../sync-proposal-status';

const overview = {
  contributors: [
    { documentId: 10, status: 'proposed', person: { slug: 'vladhram' } },
  ],
};

describe('syncSpaceCoreContributorProposalStatuses executed-log start', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.expireEndedCoreContributors.mockResolvedValue(0);
    mocks.listSpaceCoreContributors.mockResolvedValue(overview);
    mocks.findSpaceShellBySlug.mockResolvedValue({ web3SpaceId: 7 });
    mocks.fetchProposalOutcomeSetsForSpace.mockResolvedValue({});
    mocks.attachProposalStatusToDocument.mockReturnValue({
      status: 'accepted',
    });
    mocks.activateCoreContributorByDocumentId.mockResolvedValue(1);
  });

  it('activates with the ProposalExecuted block time', async () => {
    const executedAt = new Date('2026-12-20T15:00:00.000Z');
    mocks.readProposalExecutedAt.mockResolvedValue(executedAt);
    const db = {
      select: () => ({
        from: () => ({
          where: async () => [{ id: 10, web3ProposalId: 42 }],
        }),
      }),
    };

    await syncSpaceCoreContributorProposalStatuses(
      { spaceSlug: 'qa3128-core-contributors' },
      { db: db as never },
    );

    expect(mocks.readProposalExecutedAt).toHaveBeenCalledWith(42);
    expect(mocks.activateCoreContributorByDocumentId).toHaveBeenCalledWith(
      { documentId: 10, at: executedAt },
      { db },
    );
  });

  it('leaves the role proposed when the executed log cannot be read', async () => {
    mocks.readProposalExecutedAt.mockResolvedValue(null);
    const db = {
      select: () => ({
        from: () => ({
          where: async () => [{ id: 10, web3ProposalId: 42 }],
        }),
      }),
    };

    await syncSpaceCoreContributorProposalStatuses(
      { spaceSlug: 'qa3128-core-contributors' },
      { db: db as never },
    );

    expect(mocks.readProposalExecutedAt).toHaveBeenCalledWith(42);
    expect(mocks.activateCoreContributorByDocumentId).not.toHaveBeenCalled();
  });

  it('expires ended terms after activation so a late first sync is not left active', async () => {
    const executedAt = new Date('2026-01-01T00:00:00.000Z');
    mocks.readProposalExecutedAt.mockResolvedValue(executedAt);
    const order: string[] = [];
    mocks.activateCoreContributorByDocumentId.mockImplementation(async () => {
      order.push('activate');
      return 1;
    });
    mocks.expireEndedCoreContributors.mockImplementation(async () => {
      order.push('expire');
      return 0;
    });
    const db = {
      select: () => ({
        from: () => ({
          where: async () => [{ id: 10, web3ProposalId: 42 }],
        }),
      }),
    };

    await syncSpaceCoreContributorProposalStatuses(
      { spaceSlug: 'qa3128-core-contributors' },
      { db: db as never },
    );

    expect(order).toEqual(['activate', 'expire']);
  });
});
