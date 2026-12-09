import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  InvestorPurchaseRequestError,
  fetchInvestorPurchase,
  submitInvestorBankTransferPurchase,
} from '../investor-purchase-client';

const purchase = {
  id: 'purchase-sentinel',
  personId: 42,
  walletAddress: null,
  transferReference: 'HYPHA-K7M2Q9NX',
  status: 'pending',
  intendedAmount: null,
  intendedCurrency: null,
  intendedHyphaAmount: null,
  receivedAmount: null,
  receivedCurrency: null,
  submittedAt: null,
  receivedAt: null,
  notifiedAt: null,
  createdAt: '2026-12-09T10:00:00.000Z',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchInvestorPurchase', () => {
  it('returns the authenticated purchase', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => purchase,
      }),
    );
    const result = await fetchInvestorPurchase('token-sentinel');
    expect(result.transferReference).toBe('HYPHA-K7M2Q9NX');
    expect(fetch).toHaveBeenCalledWith(
      '/api/v1/buy/purchase',
      expect.objectContaining({
        headers: { Authorization: 'Bearer token-sentinel' },
      }),
    );
  });

  it('treats a 500 as no existing purchase', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        json: async () => ({ error: 'Failed to load purchase' }),
      }),
    );
    const result = await fetchInvestorPurchase('token-sentinel');
    expect(result.status).toBe('pending');
    expect(result.transferReference).toBeNull();
    expect(result.id).toBe('');
  });
});

describe('submitInvestorBankTransferPurchase', () => {
  it('maps a missing wallet to no-wallet', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 422,
        json: async () => ({ error: 'Your account needs a wallet.' }),
      }),
    );
    await expect(
      submitInvestorBankTransferPurchase('token-sentinel', {
        amount: '10000.00',
        currency: 'usd',
      }),
    ).rejects.toEqual(
      expect.objectContaining({
        name: 'InvestorPurchaseRequestError',
        code: 'no-wallet',
      } satisfies Partial<InvestorPurchaseRequestError>),
    );
  });
});
