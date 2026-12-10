import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findByBridge: vi.fn(),
  findByReference: vi.fn(),
  markReceived: vi.fn(),
  insertUnmatched: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('../queries', () => ({
  findInvestorPurchaseByBridgeActivityId: mocks.findByBridge,
  findInvestorPurchaseByReference: mocks.findByReference,
}));
vi.mock('../mutations', () => ({
  markInvestorPurchaseReceived: mocks.markReceived,
  insertUnmatchedInvestorDeposit: mocks.insertUnmatched,
  markInvestorPurchaseNotified: vi.fn(),
}));

import { ingestIncomingDeposits } from '../ingest-deposits';
import type { IncomingBankDeposit } from '../../match-deposit';
import type { InvestorBankTransferPurchase } from '../../investor-purchase';

const db = { name: 'ingest-db' } as never;
const NOW = '2026-12-09T10:00:00.000Z';

function purchase(
  overrides: Partial<InvestorBankTransferPurchase> = {},
): InvestorBankTransferPurchase {
  return {
    id: 'purchase-sentinel',
    personId: 42,
    walletAddress: '0xA11CE00000000000000000000000000000000B0B',
    transferReference: 'HYPHA-K7M2Q9NX',
    status: 'pending',
    intendedAmount: null,
    intendedCurrency: null,
    intendedHyphaAmount: null,
    receivedAmount: null,
    receivedCurrency: null,
    submittedAt: NOW,
    receivedAt: null,
    notifiedAt: null,
    createdAt: NOW,
    ...overrides,
  };
}

function deposit(
  overrides: Partial<IncomingBankDeposit> = {},
): IncomingBankDeposit {
  return {
    id: 'activity:bridge-sentinel',
    amount: '15000.00',
    currency: 'eur',
    state: 'payment_processed',
    occurredAt: NOW,
    raw: { deposit_message: 'HYPHA-K7M2Q9NX' },
    ...overrides,
  };
}

describe('ingestIncomingDeposits', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findByBridge.mockResolvedValue(null);
    mocks.findByReference.mockResolvedValue(null);
    mocks.markReceived.mockResolvedValue(null);
    mocks.insertUnmatched.mockResolvedValue(null);
  });

  it('matches a settled deposit to a pending purchase by reference', async () => {
    const pending = purchase();
    const received = purchase({
      status: 'received',
      receivedAmount: '15000.00',
      receivedCurrency: 'eur',
      receivedAt: NOW,
    });
    mocks.findByReference.mockResolvedValue(pending);
    mocks.markReceived.mockResolvedValue(received);

    const result = await ingestIncomingDeposits([deposit()], { db });

    expect(result.received).toBe(1);
    expect(result.unmatched).toBe(0);
    expect(result.toNotify).toEqual([
      { purchase: received, needsManualMatch: false },
    ]);
    expect(mocks.markReceived).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'purchase-sentinel',
        bridgeActivityId: 'activity:bridge-sentinel',
        receivedAmount: '15000.00',
        receivedCurrency: 'eur',
      }),
      { db },
    );
  });

  it('stores an unmatched deposit when no reference matches', async () => {
    const unmatched = purchase({
      id: 'unmatched-sentinel',
      personId: null,
      status: 'unmatched',
      transferReference: null,
    });
    mocks.insertUnmatched.mockResolvedValue(unmatched);

    const result = await ingestIncomingDeposits(
      [deposit({ raw: { memo: 'invoice-sentinel-absent' } })],
      { db },
    );

    expect(result.unmatched).toBe(1);
    expect(result.received).toBe(0);
    expect(result.toNotify[0]?.needsManualMatch).toBe(true);
  });

  it('does not notify twice for the same Bridge activity id', async () => {
    mocks.findByBridge.mockResolvedValue(
      purchase({
        status: 'received',
        notifiedAt: NOW,
        receivedAmount: '15000.00',
      }),
    );

    const result = await ingestIncomingDeposits([deposit(), deposit()], { db });

    expect(result.skipped).toBe(2);
    expect(result.toNotify).toEqual([]);
    expect(mocks.markReceived).not.toHaveBeenCalled();
    expect(mocks.insertUnmatched).not.toHaveBeenCalled();
  });

  it('does not re-notify a Bridge activity that is already stored', async () => {
    mocks.findByBridge.mockResolvedValue(
      purchase({ status: 'received', notifiedAt: null }),
    );

    const result = await ingestIncomingDeposits([deposit()], { db });

    expect(result.toNotify).toEqual([]);
    expect(result.skipped).toBe(1);
    expect(mocks.markReceived).not.toHaveBeenCalled();
    expect(mocks.insertUnmatched).not.toHaveBeenCalled();
  });

  it('skips unsettled deposits', async () => {
    const result = await ingestIncomingDeposits(
      [deposit({ state: 'awaiting_funds' })],
      { db },
    );
    expect(result.skipped).toBe(1);
    expect(mocks.findByBridge).not.toHaveBeenCalled();
  });

  it('matches the new pending row by reference after a prior received purchase', async () => {
    const pending = purchase({
      id: 'repeat-pending',
      transferReference: 'HYPHA-FRESHREF',
    });
    const received = purchase({
      id: 'repeat-pending',
      transferReference: 'HYPHA-FRESHREF',
      status: 'received',
      receivedAmount: '15000.00',
      receivedCurrency: 'eur',
      receivedAt: NOW,
    });
    mocks.findByReference.mockResolvedValue(pending);
    mocks.markReceived.mockResolvedValue(received);

    const result = await ingestIncomingDeposits(
      [deposit({ raw: { deposit_message: 'HYPHA-FRESHREF' } })],
      { db },
    );

    expect(result.received).toBe(1);
    expect(result.unmatched).toBe(0);
    expect(mocks.findByReference).toHaveBeenCalledWith(
      { transferReference: 'HYPHA-FRESHREF' },
      { db },
    );
    expect(mocks.markReceived).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'repeat-pending',
        bridgeActivityId: 'activity:bridge-sentinel',
      }),
      { db },
    );
  });

  it('does not rematch a received purchase by its old reference', async () => {
    mocks.findByReference.mockResolvedValue(
      purchase({
        id: 'old-received',
        transferReference: 'HYPHA-OLDREFXX',
        status: 'received',
        receivedAmount: '15000.00',
        receivedCurrency: 'eur',
        receivedAt: NOW,
      }),
    );
    mocks.insertUnmatched.mockResolvedValue(
      purchase({
        id: 'unmatched-repeat',
        personId: null,
        status: 'unmatched',
        transferReference: 'HYPHA-OLDREFXX',
      }),
    );

    const result = await ingestIncomingDeposits(
      [deposit({ raw: { deposit_message: 'HYPHA-OLDREFXX' } })],
      { db },
    );

    expect(mocks.markReceived).not.toHaveBeenCalled();
    expect(result.received).toBe(0);
    expect(result.unmatched).toBe(1);
    expect(result.toNotify[0]?.needsManualMatch).toBe(true);
  });
});
