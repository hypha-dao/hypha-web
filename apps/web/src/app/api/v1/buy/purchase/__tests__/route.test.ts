import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('next/server', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next/server')>();
  return {
    ...actual,
    after: (work: () => unknown) => {
      work();
    },
  };
});

const mocks = vi.hoisted(() => {
  class SignedInPersonRequiredError extends Error {
    constructor() {
      super('Sign in to continue.');
      this.name = 'SignedInPersonRequiredError';
    }
  }
  return {
    SignedInPersonRequiredError,
    requireSignedInPerson: vi.fn(),
    ensurePendingInvestorPurchase: vi.fn(),
    submitInvestorPurchase: vi.fn(),
    resolveInvestorWalletAddress: vi.fn(),
    verifyPrivyAuthToken: vi.fn(),
    notifyInvestorTransferSubmitted: vi.fn(),
    getFrankfurterEurUsd: vi.fn(),
  };
});

const { SignedInPersonRequiredError } = mocks;

vi.mock('@hypha-platform/core/server', () => ({
  connectionFor: () => ({}),
  requireSignedInPerson: mocks.requireSignedInPerson,
  ensurePendingInvestorPurchase: mocks.ensurePendingInvestorPurchase,
  submitInvestorPurchase: mocks.submitInvestorPurchase,
  resolveInvestorWalletAddress: mocks.resolveInvestorWalletAddress,
  verifyPrivyAuthToken: mocks.verifyPrivyAuthToken,
  SignedInPersonRequiredError: mocks.SignedInPersonRequiredError,
  getFrankfurterEurUsd: mocks.getFrankfurterEurUsd,
  parseInvestorIntent: (body: unknown, options?: { eurUsdRate?: number }) => {
    if (body == null || typeof body !== 'object') return null;
    const record = body as { amount?: unknown; currency?: unknown };
    if (record.currency !== 'eur' && record.currency !== 'usd') return null;
    if (
      typeof record.amount !== 'string' ||
      !/^\d+(\.\d{1,2})?$/.test(record.amount)
    ) {
      return null;
    }
    const value = Number(record.amount);
    if (!Number.isFinite(value) || value <= 0) return null;
    const rate =
      options?.eurUsdRate != null &&
      Number.isFinite(options.eurUsdRate) &&
      options.eurUsdRate > 0
        ? options.eurUsdRate
        : undefined;
    const hyphaAmount =
      record.currency === 'usd'
        ? (value / 0.25).toFixed(2)
        : rate != null
        ? ((value * rate) / 0.25).toFixed(2)
        : null;
    return {
      amount: value.toFixed(2),
      currency: record.currency,
      hyphaAmount,
      eurUsdRate:
        record.currency === 'eur' && rate != null ? rate.toFixed(6) : null,
    };
  },
}));
vi.mock('@hypha-platform/notifications/server', () => ({
  notifyInvestorTransferSubmitted: mocks.notifyInvestorTransferSubmitted,
}));
vi.mock('@web/lib/bank-customers/authenticate-bank-customer-request', () => ({
  extractBearerToken: (request: Request) => {
    const header = request.headers.get('Authorization');
    return header?.replace(/^Bearer\s+/i, '') ?? null;
  },
}));

import { GET } from '../route';
import { POST } from '../submit/route';

const WALLET = '0xA11CE00000000000000000000000000000000B0B';
const purchase = {
  id: 'purchase-sentinel',
  personId: 42,
  walletAddress: null as string | null,
  transferReference: 'HYPHA-K7M2Q9NX',
  status: 'pending',
  intendedAmount: null,
  intendedCurrency: null,
  intendedHyphaAmount: null,
  receivedAmount: null,
  receivedCurrency: null,
  submittedAt: null as string | null,
  receivedAt: null,
  notifiedAt: null,
  createdAt: '2026-12-09T10:00:00.000Z',
};

function get() {
  return GET(
    new NextRequest('http://localhost/api/v1/buy/purchase', {
      headers: { Authorization: 'Bearer token' },
    }),
  );
}

function post(
  body: { amount: string; currency: string } = {
    amount: '10000.00',
    currency: 'usd',
  },
) {
  return POST(
    new NextRequest('http://localhost/api/v1/buy/purchase/submit', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    }),
  );
}

describe('GET /api/v1/buy/purchase', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireSignedInPerson.mockResolvedValue({
      id: 42,
      slug: 'ada',
      email: 'ada@example.test',
      address: WALLET,
    });
    mocks.ensurePendingInvestorPurchase.mockResolvedValue(purchase);
  });

  it('returns 401 without a signed-in person', async () => {
    mocks.requireSignedInPerson.mockRejectedValue(
      new SignedInPersonRequiredError(),
    );
    const res = await get();
    expect(res.status).toBe(401);
    expect(mocks.ensurePendingInvestorPurchase).not.toHaveBeenCalled();
  });

  it('reuses the pending purchase for the authenticated person', async () => {
    const res = await get();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.transferReference).toBe('HYPHA-K7M2Q9NX');
    expect(mocks.ensurePendingInvestorPurchase).toHaveBeenCalledWith(
      { personId: 42 },
      expect.anything(),
    );
  });
});

describe('POST /api/v1/buy/purchase/submit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireSignedInPerson.mockResolvedValue({
      id: 42,
      slug: 'ada',
      email: 'ada@example.test',
      address: WALLET,
    });
    mocks.verifyPrivyAuthToken.mockResolvedValue({
      ok: true,
      userId: 'did:privy:ada',
    });
    mocks.ensurePendingInvestorPurchase.mockResolvedValue(purchase);
    mocks.resolveInvestorWalletAddress.mockResolvedValue(WALLET);
    mocks.submitInvestorPurchase.mockResolvedValue({
      ...purchase,
      walletAddress: WALLET,
      submittedAt: '2026-12-09T10:01:00.000Z',
    });
    mocks.notifyInvestorTransferSubmitted.mockResolvedValue(undefined);
    mocks.getFrankfurterEurUsd.mockResolvedValue(null);
  });

  it('returns 401 without a signed-in person', async () => {
    mocks.requireSignedInPerson.mockRejectedValue(
      new SignedInPersonRequiredError(),
    );
    const res = await post();
    expect(res.status).toBe(401);
    expect(mocks.submitInvestorPurchase).not.toHaveBeenCalled();
  });

  it('returns 400 without a valid amount', async () => {
    const res = await post({ amount: '', currency: 'usd' });
    expect(res.status).toBe(400);
    expect(mocks.submitInvestorPurchase).not.toHaveBeenCalled();
  });

  it('persists the authenticated wallet, not a client-supplied one', async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(mocks.resolveInvestorWalletAddress).toHaveBeenCalledWith({
      person: expect.objectContaining({ id: 42 }),
      privyUserId: 'did:privy:ada',
    });
    expect(mocks.submitInvestorPurchase).toHaveBeenCalledWith(
      {
        personId: 42,
        walletAddress: WALLET,
        intendedAmount: '10000.00',
        intendedCurrency: 'usd',
        intendedHyphaAmount: '40000.00',
        intendedEurUsdRate: null,
      },
      expect.anything(),
    );
    expect(mocks.getFrankfurterEurUsd).not.toHaveBeenCalled();
    expect(mocks.notifyInvestorTransferSubmitted).toHaveBeenCalledWith({
      slug: 'ada',
      email: 'ada@example.test',
      transferReference: 'HYPHA-K7M2Q9NX',
    });
  });

  it('quotes EUR from the server ECB rate', async () => {
    mocks.getFrankfurterEurUsd.mockResolvedValue({
      rate: 1.08,
      date: '2026-12-08',
    });
    const res = await post({ amount: '10000.00', currency: 'eur' });
    expect(res.status).toBe(200);
    expect(mocks.submitInvestorPurchase).toHaveBeenCalledWith(
      {
        personId: 42,
        walletAddress: WALLET,
        intendedAmount: '10000.00',
        intendedCurrency: 'eur',
        intendedHyphaAmount: '43200.00',
        intendedEurUsdRate: '1.080000',
      },
      expect.anything(),
    );
  });

  it('stores EUR without a HYPHA quote when the rate is unavailable', async () => {
    mocks.getFrankfurterEurUsd.mockResolvedValue(null);
    const res = await post({ amount: '10000.00', currency: 'eur' });
    expect(res.status).toBe(200);
    expect(mocks.submitInvestorPurchase).toHaveBeenCalledWith(
      {
        personId: 42,
        walletAddress: WALLET,
        intendedAmount: '10000.00',
        intendedCurrency: 'eur',
        intendedHyphaAmount: null,
        intendedEurUsdRate: null,
      },
      expect.anything(),
    );
  });

  it('returns the purchase when the confirmation email fails', async () => {
    mocks.notifyInvestorTransferSubmitted.mockRejectedValue(
      new Error('onesignal-sentinel'),
    );
    const res = await post();
    expect(res.status).toBe(200);
    expect(mocks.submitInvestorPurchase).toHaveBeenCalled();
    const body = await res.json();
    expect(body.submittedAt).toBe('2026-12-09T10:01:00.000Z');
  });

  it('does not notify again on a second submit', async () => {
    mocks.ensurePendingInvestorPurchase.mockResolvedValue({
      ...purchase,
      submittedAt: '2026-12-09T10:01:00.000Z',
      walletAddress: WALLET,
    });
    const res = await post();
    expect(res.status).toBe(200);
    expect(mocks.notifyInvestorTransferSubmitted).not.toHaveBeenCalled();
  });
});
