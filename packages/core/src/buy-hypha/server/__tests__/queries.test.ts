import { beforeEach, describe, expect, it, vi } from 'vitest';

const columns = vi.hoisted(() => ({
  personId: { name: 'person_id' },
  status: { name: 'status' },
  createdAt: { name: 'created_at' },
  transferReference: { name: 'transfer_reference' },
  bridgeActivityId: { name: 'bridge_activity_id' },
}));

vi.mock('server-only', () => ({}));
vi.mock('@hypha-platform/storage-postgres', () => ({
  investorBankTransfers: columns,
  people: { id: {}, slug: {}, email: {} },
  memberships: { personId: {}, spaceId: {} },
  spaces: { id: {}, slug: {} },
}));

vi.mock('drizzle-orm', async () => {
  const actual = await vi.importActual<typeof import('drizzle-orm')>(
    'drizzle-orm',
  );
  return {
    ...actual,
    eq: (col: { name?: string }, val: unknown) => ({
      op: 'eq',
      col: col.name ?? col,
      val,
    }),
    and: (...args: unknown[]) => ({ op: 'and', args }),
    desc: (col: { name?: string }) => ({
      op: 'desc',
      col: col.name ?? col,
    }),
  };
});

import {
  findInvestorPurchaseByPersonId,
  findInvestorPurchaseByReference,
} from '../queries';

type QueryChain = {
  select: () => QueryChain;
  from: () => QueryChain;
  where: (clause: unknown) => QueryChain;
  orderBy: (...args: unknown[]) => QueryChain;
  limit: (n: number) => Promise<unknown[]>;
};

function chainDb(rows: unknown[]) {
  const calls: { where?: unknown; orderBy?: unknown[] } = {};
  const chain: QueryChain = {
    select: vi.fn(() => chain),
    from: vi.fn(() => chain),
    where: vi.fn((clause: unknown) => {
      calls.where = clause;
      return chain;
    }),
    orderBy: vi.fn((...args: unknown[]) => {
      calls.orderBy = args;
      return chain;
    }),
    limit: vi.fn(async () => rows),
  };
  return { db: chain, calls };
}

describe('findInvestorPurchaseByPersonId', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads only the open pending purchase for the person', async () => {
    const { db, calls } = chainDb([]);
    await findInvestorPurchaseByPersonId({ personId: 42 }, { db: db as never });

    expect(calls.where).toEqual({
      op: 'and',
      args: [
        { op: 'eq', col: 'person_id', val: 42 },
        { op: 'eq', col: 'status', val: 'pending' },
      ],
    });
    expect(calls.orderBy).toEqual([{ op: 'desc', col: 'created_at' }]);
  });

  it('returns null when only received history exists', async () => {
    const { db } = chainDb([]);
    const result = await findInvestorPurchaseByPersonId(
      { personId: 42 },
      { db: db as never },
    );
    expect(result).toBeNull();
  });
});

describe('findInvestorPurchaseByReference', () => {
  it('looks up by the transfer reference so matching hits the pending row', async () => {
    const createdAt = new Date('2026-12-10T10:00:00.000Z');
    const pending = {
      id: 'repeat-pending',
      personId: 42,
      walletAddress: null,
      transferReference: 'HYPHA-FRESHREF',
      status: 'pending',
      intendedAmount: null,
      intendedCurrency: null,
      intendedHyphaAmount: null,
      intendedEurUsdRate: null,
      receivedAmount: null,
      receivedCurrency: null,
      bridgeActivityId: null,
      submittedAt: null,
      receivedAt: null,
      notifiedAt: null,
      createdAt,
      updatedAt: createdAt,
    };
    const { db, calls } = chainDb([pending]);
    const result = await findInvestorPurchaseByReference(
      { transferReference: 'HYPHA-FRESHREF' },
      { db: db as never },
    );

    expect(calls.where).toEqual({
      op: 'eq',
      col: 'transfer_reference',
      val: 'HYPHA-FRESHREF',
    });
    expect(result?.id).toBe('repeat-pending');
    expect(result?.status).toBe('pending');
    expect(result?.transferReference).toBe('HYPHA-FRESHREF');
  });
});
