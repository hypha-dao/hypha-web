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
  submitting: boolean;
  submitError: string | null;
  onSignIn: () => void;
  onSentTransfer: () => void;
}): BuyHyphaCheckoutView {
  if (!input.isAuthenticated) {
    if (input.isAuthLoading) {
      return { kind: 'preparing' };
    }
    return { kind: 'signed-out', onSignIn: input.onSignIn };
  }

  if (input.purchaseStatus === 'received') {
    return {
      kind: 'received',
      walletAddress: input.purchaseWallet,
      transferReference: input.purchaseReference,
    };
  }

  if (input.purchaseStatus === 'pending' && input.purchaseSubmitted) {
    return {
      kind: 'pending',
      walletAddress: input.purchaseWallet,
      transferReference: input.purchaseReference,
    };
  }

  if (input.purchaseLoading && !input.purchaseReference) {
    return { kind: 'preparing' };
  }

  if (input.purchaseError && !input.purchaseReference) {
    return { kind: 'unavailable' };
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
    accounts: input.bankAccounts,
    transferReference: input.purchaseReference,
    submitting: input.submitting,
    submitError: input.submitError,
    onSentTransfer: input.onSentTransfer,
  };
}
