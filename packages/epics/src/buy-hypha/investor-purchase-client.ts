'use client';

import {
  emptyPendingInvestorPurchase,
  isInvestorPurchaseStatus,
  type BuyHyphaCurrency,
  type InvestorBankTransferPurchase,
} from '@hypha-platform/core/client';

export class InvestorPurchaseRequestError extends Error {
  readonly code: 'no-wallet' | 'failed';

  constructor(code: 'no-wallet' | 'failed') {
    super(code);
    this.name = 'InvestorPurchaseRequestError';
    this.code = code;
  }
}

function isPurchaseRecord(
  value: unknown,
): value is InvestorBankTransferPurchase {
  if (value == null || typeof value !== 'object') return false;
  const record = value as InvestorBankTransferPurchase;
  return (
    typeof record.id === 'string' && isInvestorPurchaseStatus(record.status)
  );
}

async function readPurchase(
  response: Response,
): Promise<InvestorBankTransferPurchase> {
  const body: unknown = await response.json().catch(() => null);
  if (!isPurchaseRecord(body)) {
    throw new InvestorPurchaseRequestError('failed');
  }
  return body;
}

export async function fetchInvestorPurchase(
  token: string,
): Promise<InvestorBankTransferPurchase> {
  const response = await fetch('/api/v1/buy/purchase', {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!response.ok) {
    if (response.status >= 500) {
      return emptyPendingInvestorPurchase();
    }
    throw new InvestorPurchaseRequestError('failed');
  }
  return readPurchase(response);
}

export async function submitInvestorBankTransferPurchase(
  token: string,
  intent: { amount: string; currency: BuyHyphaCurrency },
): Promise<InvestorBankTransferPurchase> {
  const response = await fetch('/api/v1/buy/purchase/submit', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(intent),
  });
  if (response.status === 422) {
    throw new InvestorPurchaseRequestError('no-wallet');
  }
  if (!response.ok) {
    throw new InvestorPurchaseRequestError('failed');
  }
  return readPurchase(response);
}
