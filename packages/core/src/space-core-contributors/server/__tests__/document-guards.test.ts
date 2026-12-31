import { describe, expect, it, vi } from 'vitest';

vi.mock('drizzle-orm', () => ({
  eq: vi.fn((col, val) => ({ op: 'eq', col, val })),
  and: vi.fn((...parts) => ({ op: 'and', parts })),
  ne: vi.fn((col, val) => ({ op: 'ne', col, val })),
}));
vi.mock('@hypha-platform/storage-postgres', () => ({
  documents: {
    id: 'id',
    slug: 'slug',
    label: 'label',
    web3ProposalId: 'web3ProposalId',
    createdAt: 'createdAt',
    creatorId: 'creatorId',
    spaceId: 'spaceId',
  },
  people: {
    id: 'id',
    address: 'address',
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
  CORE_CONTRIBUTOR_RECEIPT_CLOCK_SKEW_MS,
  assertCoreContributorDocumentDeletable,
  stripCoreContributorWeb3ProposalRewrite,
} from '../document-guards';

const CORE_CONTRIBUTOR_DOCUMENT_LABEL = 'Core Contributor';
const CREATOR = '0x1111111111111111111111111111111111111111';
const HASH =
  '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' as const;

function createDb(responses: unknown[][]) {
  let i = 0;
  let selectCalls = 0;
  const wheres: unknown[] = [];
  const db = {
    select: () => {
      selectCalls += 1;
      return {
        from: () => ({
          where: (clause: unknown) => {
            wheres.push(clause);
            return {
              limit: async () => responses[i++] ?? [],
            };
          },
        }),
      };
    },
    get selectCalls() {
      return selectCalls;
    },
    get wheres() {
      return wheres;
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
  creatorId: 5,
  spaceId: 8,
};

function receipt(
  overrides: Partial<{
    proposalId: number;
    creator: `0x${string}`;
    blockTimestampSec: number;
    spaceId: number;
    executed: boolean;
    expired: boolean;
  }> = {},
) {
  return {
    proposalId: 42,
    creator: CREATOR as `0x${string}`,
    blockTimestampSec: Math.floor(createdAt.getTime() / 1000) + 12,
    spaceId: 7,
    executed: false,
    expired: false,
    ...overrides,
  };
}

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

  it('throws when a later web3ProposalId differs from the stored id', async () => {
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
    ).rejects.toThrow(
      'This proposal is already linked to a different on-chain id.',
    );
  });

  it('keeps a same-id retry and drops the id so ordinary edits still run', async () => {
    await expect(
      stripCoreContributorWeb3ProposalRewrite(
        {
          slug: 'cc',
          fields: { web3ProposalId: 42, title: 'Retry' } as never,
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
    ).resolves.toEqual({ title: 'Retry' });
  });

  it('drops a null web3ProposalId on an already linked Core Contributor document', async () => {
    await expect(
      stripCoreContributorWeb3ProposalRewrite(
        {
          slug: 'cc',
          fields: { web3ProposalId: null, title: 'Edit' } as never,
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
    ).resolves.toEqual({ title: 'Edit' });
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

  it('rejects a numeric-string web3ProposalId without a creation hash', async () => {
    await expect(
      stripCoreContributorWeb3ProposalRewrite(
        {
          slug: 'cc',
          fields: { web3ProposalId: '42' } as never,
        },
        { db: dbOf([[firstWriteDoc]]) },
      ),
    ).rejects.toThrow('The on-chain proposal id is not valid.');
  });

  it('rejects a first write of an id already stored on another Core Contributor document', async () => {
    const db = createDb([[firstWriteDoc], [{ id: 99 }]]);
    await expect(
      stripCoreContributorWeb3ProposalRewrite(
        { slug: 'cc', fields: { web3ProposalId: 42 } as never },
        { db: db as never },
      ),
    ).rejects.toThrow(
      'This on-chain proposal is already linked to another document.',
    );
    expect(JSON.stringify(db.wheres[1])).toContain(
      CORE_CONTRIBUTOR_DOCUMENT_LABEL,
    );
  });

  it('does not treat another non-Core Contributor document as a duplicate id', async () => {
    const db = createDb([[firstWriteDoc], []]);
    await expect(
      stripCoreContributorWeb3ProposalRewrite(
        { slug: 'cc', fields: { web3ProposalId: 42 } as never },
        { db: db as never },
      ),
    ).rejects.toThrow(
      'The creation transaction is required to link this proposal.',
    );
    expect(JSON.stringify(db.wheres[1])).toContain(
      CORE_CONTRIBUTOR_DOCUMENT_LABEL,
    );
  });

  it('rejects a first write without a creation transaction hash', async () => {
    await expect(
      stripCoreContributorWeb3ProposalRewrite(
        { slug: 'cc', fields: { web3ProposalId: 42 } as never },
        { db: dbOf([[firstWriteDoc], []]) },
      ),
    ).rejects.toThrow(
      'The creation transaction is required to link this proposal.',
    );
  });

  it('fails closed when the creation receipt cannot be read', async () => {
    const readCreationReceipt = vi.fn(async () => null);
    await expect(
      stripCoreContributorWeb3ProposalRewrite(
        {
          slug: 'cc',
          fields: { web3ProposalId: 42 } as never,
          creationTxHash: HASH,
        },
        { db: dbOf([[firstWriteDoc], []]), readCreationReceipt },
      ),
    ).rejects.toThrow('The creation transaction could not be verified.');
    expect(readCreationReceipt).toHaveBeenCalledWith(HASH);
  });

  it('rejects a first write whose receipt created a different proposal id', async () => {
    await expect(
      stripCoreContributorWeb3ProposalRewrite(
        {
          slug: 'cc',
          fields: { web3ProposalId: 42 } as never,
          creationTxHash: HASH,
        },
        {
          db: dbOf([[firstWriteDoc], []]),
          readCreationReceipt: async () => receipt({ proposalId: 99 }),
        },
      ),
    ).rejects.toThrow(
      'This creation transaction did not create that proposal.',
    );
  });

  it('rejects a first write whose receipt predates the document beyond clock skew', async () => {
    const tooOld =
      (createdAt.getTime() - CORE_CONTRIBUTOR_RECEIPT_CLOCK_SKEW_MS - 1000) /
      1000;
    await expect(
      stripCoreContributorWeb3ProposalRewrite(
        {
          slug: 'cc',
          fields: { web3ProposalId: 42 } as never,
          creationTxHash: HASH,
        },
        {
          db: dbOf([[firstWriteDoc], []]),
          readCreationReceipt: async () =>
            receipt({ blockTimestampSec: tooOld }),
        },
      ),
    ).rejects.toThrow('This creation transaction predates the document.');
  });

  it('rejects a first write whose on-chain creator is not the document creator', async () => {
    await expect(
      stripCoreContributorWeb3ProposalRewrite(
        {
          slug: 'cc',
          fields: { web3ProposalId: 42 } as never,
          creationTxHash: HASH,
        },
        {
          db: dbOf([
            [firstWriteDoc],
            [],
            [{ address: '0x2222222222222222222222222222222222222222' }],
          ]),
          readCreationReceipt: async () => receipt(),
        },
      ),
    ).rejects.toThrow(
      'This creation transaction was not submitted by the document creator.',
    );
  });

  it('keeps a first write of an executed or expired proposal so status sync can settle the role', async () => {
    const fields = { web3ProposalId: 42, title: 'Late link' };
    await expect(
      stripCoreContributorWeb3ProposalRewrite(
        {
          slug: 'cc',
          fields: { ...fields } as never,
          creationTxHash: HASH,
        },
        {
          db: dbOf([
            [firstWriteDoc],
            [],
            [{ address: CREATOR }],
            [{ web3SpaceId: 7 }],
          ]),
          readCreationReceipt: async () => receipt({ executed: true }),
        },
      ),
    ).resolves.toEqual(fields);
  });

  it('rejects a first write whose on-chain space is not the document space', async () => {
    await expect(
      stripCoreContributorWeb3ProposalRewrite(
        {
          slug: 'cc',
          fields: { web3ProposalId: 42 } as never,
          creationTxHash: HASH,
        },
        {
          db: dbOf([
            [firstWriteDoc],
            [],
            [{ address: CREATOR }],
            [{ web3SpaceId: 99 }],
          ]),
          readCreationReceipt: async () => receipt(),
        },
      ),
    ).rejects.toThrow('This on-chain proposal does not belong to this space.');
  });

  it('keeps a first write when the creation receipt matches this document', async () => {
    const fields = { web3ProposalId: 42, title: 'Link' };
    await expect(
      stripCoreContributorWeb3ProposalRewrite(
        {
          slug: 'cc',
          fields: fields as never,
          creationTxHash: HASH,
        },
        {
          db: dbOf([
            [firstWriteDoc],
            [],
            [{ address: CREATOR }],
            [{ web3SpaceId: 7 }],
          ]),
          readCreationReceipt: async () => receipt(),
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
