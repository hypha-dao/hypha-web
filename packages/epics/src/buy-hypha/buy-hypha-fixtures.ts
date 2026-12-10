import type { InvestorBankTransferPurchase } from '@hypha-platform/core/client';
import type { BankVirtualAccountPublic } from '../banking/hooks/types';

/** Sample Hypha Platform EUR SEPA account for local preview and tests. */
export const BUY_HYPHA_PREVIEW_EUR_ACCOUNT: BankVirtualAccountPublic = {
  id: 'va-preview-eur',
  currency: 'eur',
  paymentRail: 'sepa',
  depositInstructions: {
    account_holder_name: 'Hypha DAO',
    iban: 'LU204080000025759864',
    bic: 'BCIRLULL',
    bank_name: 'Banking Circle S.A.',
    destination_currency: 'usdc',
  },
  destinationAddress: '0x1111111111111111111111111111111111111111',
  status: 'activated',
  createdAt: '2026-01-15T00:00:00.000Z',
};

/** Sample Hypha Platform USD ACH account for local preview and tests. */
export const BUY_HYPHA_PREVIEW_USD_ACCOUNT: BankVirtualAccountPublic = {
  id: 'va-preview-usd',
  currency: 'usd',
  paymentRail: 'ach',
  depositInstructions: {
    account_holder_name: 'Hypha DAO',
    bank_routing_number: '021000021',
    bank_account_number: '123456789012',
    bank_name: 'Lead Bank',
    destination_currency: 'usdc',
  },
  destinationAddress: '0x1111111111111111111111111111111111111111',
  status: 'activated',
  createdAt: '2026-01-15T00:00:00.000Z',
};

export const BUY_HYPHA_PREVIEW_ACCOUNTS = [
  BUY_HYPHA_PREVIEW_EUR_ACCOUNT,
  BUY_HYPHA_PREVIEW_USD_ACCOUNT,
] as const;

export const BUY_HYPHA_PREVIEW_WALLET =
  '0xA11CE00000000000000000000000000000000B0B' as const;

export const BUY_HYPHA_PREVIEW_PURCHASE: InvestorBankTransferPurchase = {
  id: 'purchase-preview',
  personId: 1,
  walletAddress: BUY_HYPHA_PREVIEW_WALLET,
  transferReference: 'HYPHA-K7M2Q9NX',
  status: 'pending',
  intendedAmount: '10000.00',
  intendedCurrency: 'usd',
  intendedHyphaAmount: '40000.00',
  receivedAmount: null,
  receivedCurrency: null,
  createdAt: '2026-12-09T09:00:00.000Z',
  submittedAt: '2026-12-09T09:00:00.000Z',
  receivedAt: null,
  notifiedAt: null,
};
