import type { BuyHyphaCurrency } from '@hypha-platform/core/client';

import type { BankVirtualAccountPublic } from '../banking/hooks/types';
import type { BuyHyphaCheckoutView } from './buy-hypha-checkout';

export function resolveBuyHyphaView(input: {
  isAuthLoading: boolean;
  isAuthenticated: boolean;
  address: string | undefined;
  spaceSlug: string | null;
  accountsLoading: boolean;
  accountsError: boolean;
  bankAccounts: BankVirtualAccountPublic[];
  purchaseStatus: 'pending' | 'received' | 'minted' | null;
  purchaseWallet: string;
  purchaseReference: string;
  amount: string;
  currency: BuyHyphaCurrency;
  submitting: boolean;
  submitError: string | null;
  onSignIn: () => void;
  onAmountChange: (value: string) => void;
  onCurrencyChange: (currency: BuyHyphaCurrency) => void;
  onSentTransfer: () => void;
}): BuyHyphaCheckoutView {
  if (!input.isAuthenticated) {
    if (input.isAuthLoading) {
      return { kind: 'preparing' };
    }
    return { kind: 'signed-out', onSignIn: input.onSignIn };
  }

  if (
    input.purchaseStatus === 'received' ||
    input.purchaseStatus === 'minted'
  ) {
    return { kind: 'received', walletAddress: input.purchaseWallet };
  }

  if (input.purchaseStatus === 'pending') {
    return {
      kind: 'pending',
      walletAddress: input.purchaseWallet,
      transferReference: input.purchaseReference,
    };
  }

  if (!input.address) {
    return { kind: 'preparing' };
  }

  if (!input.spaceSlug) {
    return { kind: 'unavailable' };
  }

  if (input.accountsLoading && input.bankAccounts.length === 0) {
    return { kind: 'loading-account' };
  }

  if (input.accountsError || input.bankAccounts.length === 0) {
    return { kind: 'unavailable' };
  }

  return {
    kind: 'bank',
    amount: input.amount,
    currency: input.currency,
    accounts: input.bankAccounts,
    transferReference: input.purchaseReference,
    submitting: input.submitting,
    submitError: input.submitError,
    onAmountChange: input.onAmountChange,
    onCurrencyChange: input.onCurrencyChange,
    onSentTransfer: input.onSentTransfer,
  };
}
