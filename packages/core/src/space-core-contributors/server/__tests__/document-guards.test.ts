import { describe, expect, it, vi } from 'vitest';

vi.mock('drizzle-orm', () => ({
  eq: () => ({}),
}));
vi.mock('@hypha-platform/storage-postgres', () => ({
  documents: {
    id: 'id',
    slug: 'slug',
    label: 'label',
    web3ProposalId: 'web3ProposalId',
  },
  spaceCoreContributors: {
    status: 'status',
    documentId: 'documentId',
  },
}));

import {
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
          db: dbOf([
            [
              {
                label: CORE_CONTRIBUTOR_DOCUMENT_LABEL,
                web3ProposalId: null,
              },
            ],
          ]),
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
