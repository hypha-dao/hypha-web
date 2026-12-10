import type { InvestorBankTransfer } from '@hypha-platform/storage-postgres';
import type { InvestorBankTransferPurchase } from '../investor-purchase';
import { isInvestorPurchaseStatus } from '../investor-purchase';

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

export function mapInvestorBankTransfer(
  row: InvestorBankTransfer,
): InvestorBankTransferPurchase {
  const status = isInvestorPurchaseStatus(row.status) ? row.status : 'pending';
  return {
    id: row.id,
    personId: row.personId,
    walletAddress: row.walletAddress,
    transferReference: row.transferReference,
    status,
    intendedAmount: row.intendedAmount,
    intendedCurrency: row.intendedCurrency,
    intendedHyphaAmount: row.intendedHyphaAmount,
    intendedEurUsdRate: row.intendedEurUsdRate,
    receivedAmount: row.receivedAmount,
    receivedCurrency: row.receivedCurrency,
    submittedAt: iso(row.submittedAt),
    receivedAt: iso(row.receivedAt),
    notifiedAt: iso(row.notifiedAt),
    createdAt: iso(row.createdAt) ?? new Date(0).toISOString(),
  };
}
