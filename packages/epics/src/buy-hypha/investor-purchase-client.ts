'use client';

import {
  createPendingInvestorPurchase,
  isInvestorPurchaseStatus,
  type CreatePendingInvestorPurchaseInput,
  type InvestorBankTransferPurchase,
} from '@hypha-platform/core/client';

const STORAGE_KEY = 'hypha.buy.investor-purchase.v1';

function isPurchaseRecord(
  value: unknown,
): value is InvestorBankTransferPurchase {
  if (value == null || typeof value !== 'object') return false;
  const record = value as InvestorBankTransferPurchase;
  return (
    typeof record.id === 'string' &&
    typeof record.walletAddress === 'string' &&
    typeof record.transferReference === 'string' &&
    isInvestorPurchaseStatus(record.status)
  );
}

/** Reads the phase-1 stub. Production never treats this as a received transfer. */
export function readStubInvestorPurchase(): InvestorBankTransferPurchase | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isPurchaseRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function writeStubInvestorPurchase(
  purchase: InvestorBankTransferPurchase,
): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(purchase));
}

/**
 * Records that the investor has sent the bank transfer.
 *
 * This phase only creates a `pending` record (session stub). It does not
 * confirm Bridge receipt and never returns `received` or `minted`.
 */
export function submitInvestorBankTransferPurchase(
  input: CreatePendingInvestorPurchaseInput,
): InvestorBankTransferPurchase {
  const purchase = createPendingInvestorPurchase(input);
  writeStubInvestorPurchase(purchase);
  return purchase;
}
