import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findByPerson: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('../queries', () => ({
  findInvestorPurchaseByPersonId: mocks.findByPerson,
}));

vi.mock('../../investor-purchase', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('../../investor-purchase')
  >();
  return {
    ...actual,
    createTransferReference: () => 'HYPHA-FRESHREF',
  };
});

vi.mock('@hypha-platform/storage-postgres', () => ({
  investorBankTransfers: { personId: 'person_id' },
}));

vi.mock('drizzle-orm', async () => {
  const actual = await vi.importActual<typeof import('drizzle-orm')>(
    'drizzle-orm',
  );
  return actual;
});

import { ensurePendingInvestorPurchase } from '../mutations';
import type { InvestorBankTransferPurchase } from '../../investor-purchase';

const NOW = '2026-12-09T10:00:00.000Z';

const existing: InvestorBankTransferPurchase = {
  id: 'purchase-sentinel',
  personId: 42,
  walletAddress: null,
  transferReference: 'HYPHA-ABCDEFGH',
  status: 'pending',
  intendedAmount: null,
  intendedCurrency: null,
  intendedHyphaAmount: null,
  receivedAmount: null,
  receivedCurrency: null,
  submittedAt: null,
  receivedAt: null,
  notifiedAt: null,
  createdAt: NOW,
};

function insertedPending() {
  const createdAt = new Date('2026-12-10T10:00:00.000Z');
  return {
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
}

describe('ensurePendingInvestorPurchase', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('reuses the existing pending purchase when the investor comes back', async () => {
    mocks.findByPerson.mockResolvedValue(existing);
    const db = {
      insert: vi.fn(() => {
        throw new Error('should not insert');
      }),
    };

    const result = await ensurePendingInvestorPurchase(
      { personId: 42 },
      { db: db as never },
    );

    expect(result.transferReference).toBe('HYPHA-ABCDEFGH');
    expect(result.id).toBe('purchase-sentinel');
    expect(db.insert).not.toHaveBeenCalled();
  });

  it('opens a new pending purchase with a fresh reference after a received one', async () => {
    mocks.findByPerson.mockResolvedValue(null);
    const row = insertedPending();
    const values = vi.fn(() => ({
      returning: vi.fn(async () => [row]),
    }));
    const db = {
      insert: vi.fn(() => ({ values })),
    };

    const result = await ensurePendingInvestorPurchase(
      { personId: 42 },
      { db: db as never },
    );

    expect(values).toHaveBeenCalledWith(
      expect.objectContaining({
        personId: 42,
        status: 'pending',
        transferReference: 'HYPHA-FRESHREF',
      }),
    );
    expect(result.id).toBe('repeat-pending');
    expect(result.status).toBe('pending');
    expect(result.transferReference).toBe('HYPHA-FRESHREF');
    expect(result.transferReference).not.toBe(existing.transferReference);
  });
});
