import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createPendingInvestorPurchase,
  createTransferReference,
  isInvestorPurchaseStatus,
} from '../investor-purchase';

describe('createTransferReference', () => {
  it('formats HYPHA- plus eight characters from the supplied bytes', () => {
    expect(
      createTransferReference(Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7])),
    ).toBe('HYPHA-ABCDEFGH');
  });

  it('rejects short byte arrays', () => {
    expect(() => createTransferReference(Uint8Array.from([1, 2, 3]))).toThrow(
      /8 bytes/,
    );
  });
});

describe('createPendingInvestorPurchase', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-09T09:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('records a pending purchase with the wallet, amount, and reference', () => {
    const purchase = createPendingInvestorPurchase({
      id: 'purchase-sentinel',
      personId: 42,
      walletAddress: '0x1111111111111111111111111111111111111111',
      amount: '15000.00',
      currency: 'eur',
      transferReference: 'HYPHA-TESTREF1',
    });

    expect(purchase).toEqual({
      id: 'purchase-sentinel',
      personId: 42,
      walletAddress: '0x1111111111111111111111111111111111111111',
      amount: '15000.00',
      currency: 'eur',
      transferReference: 'HYPHA-TESTREF1',
      status: 'pending',
      createdAt: '2026-12-09T09:00:00.000Z',
      submittedAt: '2026-12-09T09:00:00.000Z',
      receivedAt: null,
      mintedAt: null,
    });
  });

  it('never marks the stub record received or minted', () => {
    const purchase = createPendingInvestorPurchase({
      id: 'purchase-sentinel',
      personId: null,
      walletAddress: '0x1111111111111111111111111111111111111111',
      amount: null,
      currency: 'usd',
      transferReference: 'HYPHA-TESTREF1',
    });

    expect(purchase.status).toBe('pending');
    expect(purchase.receivedAt).toBeNull();
    expect(purchase.mintedAt).toBeNull();
  });
});

describe('isInvestorPurchaseStatus', () => {
  it('accepts the closed status list', () => {
    expect(isInvestorPurchaseStatus('pending')).toBe(true);
    expect(isInvestorPurchaseStatus('received')).toBe(true);
    expect(isInvestorPurchaseStatus('minted')).toBe(true);
    expect(isInvestorPurchaseStatus('paid')).toBe(false);
  });
});
