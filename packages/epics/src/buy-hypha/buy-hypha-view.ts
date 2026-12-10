import type { BuyHyphaCurrency } from '@hypha-platform/core/client';
import type { BankVirtualAccountPublic } from '../banking/hooks/types';
import type { BuyHyphaCheckoutView } from './buy-hypha-checkout';

export function resolveBuyHyphaView(input: {
  isAuthLoading: boolean;
  isAuthenticated: boolean;
  spaceSlug: string | null;
  accountsLoading: boolean;
  accountsError: boolean;
  bankAccounts: BankVirtualAccountPublic[];
  purchaseLoading: boolean;
  purchaseError: boolean;
  purchaseStatus: 'pending' | 'received' | null;
  purchaseSubmitted: boolean;
  purchaseWallet: string;
  purchaseReference: string;
  purchaseIntendedAmount: string | null;
  purchaseIntendedCurrency: string | null;
  purchaseIntendedHyphaAmount: string | null;
  walletHref: string;
  investingAgain: boolean;
  submitting: boolean;
  submitError: string | null;
  onSignIn: () => void;
  onSentTransfer: (amount: string, currency: BuyHyphaCurrency) => void;
  onInvestAgain: () => void;
  onRetry: () => void;
  eurUsdRate?: number | null;
}): BuyHyphaCheckoutView {
  if (!input.isAuthenticated) {
    if (input.isAuthLoading) {
      return { kind: 'loading' };
    }
    return { kind: 'signed-out', onSignIn: input.onSignIn };
  }

  // One pending row per person (partial unique index). A second pending
  // purchase with a new reference needs a migration, so Invest again returns
  // to the transfer step with this purchase's existing reference.
  if (input.purchaseStatus === 'received' && !input.investingAgain) {
    return {
      kind: 'received',
      walletAddress: input.purchaseWallet,
      walletHref: input.walletHref,
      onInvestAgain: input.onInvestAgain,
    };
  }

  if (input.purchaseSubmitted && !input.investingAgain) {
    return {
      kind: 'pending',
      walletAddress: input.purchaseWallet,
      walletHref: input.walletHref,
      onInvestAgain: input.onInvestAgain,
    };
  }

  if (
    input.purchaseLoading &&
    !input.purchaseError &&
    !input.purchaseReference
  ) {
    return { kind: 'loading' };
  }

  const bankLoading = input.accountsLoading;
  const bankUnavailable =
    !bankLoading &&
    (!input.spaceSlug ||
      input.accountsError ||
      input.bankAccounts.length === 0);

  return {
    kind: 'bank',
    accounts: input.bankAccounts,
    transferReference: input.purchaseReference,
    submitting: input.submitting,
    submitError: input.submitError,
    onSentTransfer: input.onSentTransfer,
    eurUsdRate: input.eurUsdRate,
    bankUnavailable,
    bankLoading,
    onRetry: input.onRetry,
  };
}
