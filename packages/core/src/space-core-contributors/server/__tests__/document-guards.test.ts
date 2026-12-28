import { describe, expect, it, vi } from 'vitest';

vi.mock('drizzle-orm', () => ({
  eq: vi.fn(),
  and: vi.fn(),
  ne: vi.fn(),
}));
vi.mock('@hypha-platform/storage-postgres', () => ({
  documents: {
    id: 'id',
    slug: 'slug',
    label: 'label',
    web3ProposalId: 'web3ProposalId',
    createdAt: 'createdAt',
    spaceId: 'spaceId',
  },
  spaces: {
    id: 'id',
    web3SpaceId: 'web3SpaceId',
  },
  spaceCoreContributors: {
    status: 'status',
    documentId: 'documentId',
  },
}));

import {
  CORE_CONTRIBUTOR_FIRST_WRITE_MAX_PROPOSAL_AGE_MS,
  assertCoreContributorDocumentDeletable,
  stripCoreContributorWeb3ProposalRewrite,
} from '../document-guards';

const CORE_CONTRIBUTOR_DOCUMENT_LABEL = 'Core Contributor';

function createDb(responses: unknown[][]) {
  let i = 0;
  let selectCalls = 0;
  const db = {
    select: () => {
      selectCalls += 1;
      return {
        from: () => ({
          where: () => ({
            limit: async () => responses[i++] ?? [],
          }),
        }),
      };
    },
    get selectCalls() {
      return selectCalls;
    },
  };
  return db;
}

const dbOf = (responses: unknown[][]) =>
  createDb(responses) as unknown as Parameters<
    typeof stripCoreContributorWeb3ProposalRewrite
  >[1]['db'];

const createdAt = new Date('2026-12-28T00:00:00.000Z');
const firstWriteDoc = {
  label: CORE_CONTRIBUTOR_DOCUMENT_LABEL,
  web3ProposalId: null,
  createdAt,
  spaceId: 3,
};

describe('stripCoreContributorWeb3ProposalRewrite', () => {
  it('leaves fields unchanged when web3ProposalId is not being written', async () => {
    const db = createDb([]);
    const fields = { title: 'Keep' };
    await expect(
      stripCoreContributorWeb3ProposalRewrite(
        { slug: 'cc', fields: fields as never },
        { db: db as never },
      ),
    ).resolves.toEqual(fields);
    expect(db.selectCalls).toBe(0);
  });

  it('keeps the first web3ProposalId write on a Core Contributor document', async () => {
    const fields = { web3ProposalId: 42, title: 'Link' };
    await expect(
      stripCoreContributorWeb3ProposalRewrite(
        { slug: 'cc', fields: fields as never },
        {
          db: dbOf([[firstWriteDoc]]),
        },
      ),
    ).resolves.toEqual(fields);
  });

  it('drops a later web3ProposalId rewrite on a Core Contributor document', async () => {
    await expect(
      stripCoreContributorWeb3ProposalRewrite(
        {
          slug: 'cc',
          fields: { web3ProposalId: 99, title: 'Rewrite' } as never,
        },
        {
          db: dbOf([
            [
              {
                label: CORE_CONTRIBUTOR_DOCUMENT_LABEL,
                web3ProposalId: 42,
              },
            ],
          ]),
        },
      ),
    ).resolves.toEqual({ title: 'Rewrite' });
  });

  it('does not strip web3ProposalId on other proposal types', async () => {
    const fields = { web3ProposalId: 99, title: 'Funding' };
    await expect(
      stripCoreContributorWeb3ProposalRewrite(
        { slug: 'funding', fields: fields as never },
        {
          db: dbOf([[{ label: 'Funding', web3ProposalId: 7 }]]),
        },
      ),
    ).resolves.toEqual(fields);
  });

  it('rejects a first write of an id already stored on another document', async () => {
    await expect(
      stripCoreContributorWeb3ProposalRewrite(
        { slug: 'cc', fields: { web3ProposalId: 42 } as never },
        {
          db: dbOf([[firstWriteDoc], [{ id: 99 }]]),
        },
      ),
    ).rejects.toThrow(
      'This on-chain proposal is already linked to another document.',
    );
  });

  it('rejects a first write whose on-chain space does not match', async () => {
    const readProposalCore = vi.fn(async () => ({
      spaceId: 9n,
      startTime: BigInt(Math.floor(createdAt.getTime() / 1000) + 30),
    }));
    await expect(
      stripCoreContributorWeb3ProposalRewrite(
        { slug: 'cc', fields: { web3ProposalId: 42 } as never },
        {
          db: dbOf([[firstWriteDoc], [], [{ web3SpaceId: 3 }]]),
          readProposalCore,
        },
      ),
    ).rejects.toThrow('This on-chain proposal does not belong to this space.');
    expect(readProposalCore).toHaveBeenCalledWith(42);
  });

  it('rejects a first write of a proposal that started well before the document', async () => {
    const startTime = BigInt(
      Math.floor(
        (createdAt.getTime() -
          CORE_CONTRIBUTOR_FIRST_WRITE_MAX_PROPOSAL_AGE_MS -
          1000) /
          1000,
      ),
    );
    await expect(
      stripCoreContributorWeb3ProposalRewrite(
        { slug: 'cc', fields: { web3ProposalId: 42 } as never },
        {
          db: dbOf([[firstWriteDoc], [], [{ web3SpaceId: 3 }]]),
          readProposalCore: async () => ({
            spaceId: 3n,
            startTime,
          }),
        },
      ),
    ).rejects.toThrow(
      'This on-chain proposal existed before this document was created.',
    );
  });

  it('keeps a first write when chain data matches this space and is not older than the document', async () => {
    const fields = { web3ProposalId: 42, title: 'Link' };
    await expect(
      stripCoreContributorWeb3ProposalRewrite(
        { slug: 'cc', fields: fields as never },
        {
          db: dbOf([[firstWriteDoc], [], [{ web3SpaceId: 3 }]]),
          readProposalCore: async () => ({
            spaceId: 3n,
            startTime: BigInt(Math.floor(createdAt.getTime() / 1000) + 12),
          }),
        },
      ),
    ).resolves.toEqual(fields);
  });

  it('keeps a first write when the chain core cannot be verified', async () => {
    const fields = { web3ProposalId: 42, title: 'Link' };
    await expect(
      stripCoreContributorWeb3ProposalRewrite(
        { slug: 'cc', fields: fields as never },
        {
          db: dbOf([[firstWriteDoc], []]),
          readProposalCore: async () => null,
        },
      ),
    ).resolves.toEqual(fields);
  });
});

describe('assertCoreContributorDocumentDeletable', () => {
  it('allows deleting when there is no document or role', async () => {
    await expect(
      assertCoreContributorDocumentDeletable(
        { slug: 'missing' },
        { db: dbOf([[]]) },
      ),
    ).resolves.toBeUndefined();

    await expect(
      assertCoreContributorDocumentDeletable(
        { slug: 'draft' },
        { db: dbOf([[{ id: 1 }], []]) },
      ),
    ).resolves.toBeUndefined();
  });

  it.each(['proposed', 'rejected'] as const)(
    'allows deleting a document whose role is %s',
    async (status) => {
      await expect(
        assertCoreContributorDocumentDeletable(
          { slug: 'cc' },
          { db: dbOf([[{ id: 1 }], [{ status }]]) },
        ),
      ).resolves.toBeUndefined();
    },
  );

  it('blocks deleting a document whose core contributor role is active', async () => {
    await expect(
      assertCoreContributorDocumentDeletable(
        { slug: 'cc' },
        { db: dbOf([[{ id: 1 }], [{ status: 'active' }]]) },
      ),
    ).rejects.toThrow(
      'An active core contributor role cannot be deleted with this proposal.',
    );
  });
});
