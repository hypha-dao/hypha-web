import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findByPerson: vi.fn(),
  insert: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('../queries', () => ({
  findInvestorPurchaseByPersonId: mocks.findByPerson,
}));

const insertValues = vi.fn();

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

describe('ensurePendingInvestorPurchase', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    insertValues.mockReset();
  });

  it('reuses the existing reference when the investor comes back', async () => {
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
});
