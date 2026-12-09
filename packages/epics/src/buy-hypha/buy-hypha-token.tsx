'use client';

import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useAuthentication } from '@hypha-platform/authentication';
import {
  createTransferReference,
  parseBuyAmount,
  type BuyHyphaCurrency,
  type InvestorBankTransferPurchase,
} from '@hypha-platform/core/client';

import { useVirtualAccounts } from '../banking/hooks';
import { BuyHyphaCheckout } from './buy-hypha-checkout';
import { resolveBuyHyphaView } from './buy-hypha-view';
import {
  readStubInvestorPurchase,
  submitInvestorBankTransferPurchase,
} from './investor-purchase-client';

/** Same deposit accounts as Fund a Space. Missing destination means USDC. */
function settlesInUsdc(instructions: Record<string, unknown>) {
  const destination = instructions.destination_currency;
  if (typeof destination !== 'string' || destination.trim() === '') return true;
  return destination.toLowerCase() === 'usdc';
}

function pendingFromStub(
  stored: InvestorBankTransferPurchase | null,
): InvestorBankTransferPurchase | null {
  return stored?.status === 'pending' ? stored : null;
}

export function BuyHyphaToken({ spaceSlug }: { spaceSlug: string | null }) {
  const t = useTranslations('BuyHypha');
  const { isAuthenticated, isLoading, login, user } = useAuthentication();
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<BuyHyphaCurrency>('eur');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [purchase, setPurchase] = useState<InvestorBankTransferPurchase | null>(
    null,
  );
  const [transferReference, setTransferReference] = useState<string | null>(
    null,
  );

  useEffect(() => {
    const stored = pendingFromStub(readStubInvestorPurchase());
    if (stored) {
      setPurchase(stored);
      setTransferReference(stored.transferReference);
      return;
    }
    setTransferReference(createTransferReference());
  }, []);

  const address = user?.wallet?.address;

  const {
    accounts,
    isLoading: accountsLoading,
    error: accountsError,
  } = useVirtualAccounts({
    basePath: spaceSlug ? `/api/v1/spaces/${spaceSlug}/funding` : undefined,
    enabled: Boolean(spaceSlug) && isAuthenticated,
  });

  const bankAccounts = useMemo(() => {
    const forCurrency = accounts.filter(
      (account) => account.currency.toLowerCase() === currency,
    );
    const settlingInUsdc = forCurrency.filter((account) =>
      settlesInUsdc(account.depositInstructions),
    );
    return settlingInUsdc.length > 0 ? settlingInUsdc : forCurrency;
  }, [accounts, currency]);

  const view = resolveBuyHyphaView({
    isAuthLoading: isLoading,
    isAuthenticated,
    address,
    spaceSlug,
    accountsLoading,
    accountsError: Boolean(accountsError),
    bankAccounts,
    purchaseStatus: purchase?.status === 'pending' ? 'pending' : null,
    purchaseWallet: purchase?.walletAddress ?? address ?? '',
    purchaseReference: purchase?.transferReference ?? transferReference ?? '',
    amount,
    currency,
    submitting,
    submitError,
    onSignIn: () => {
      login();
    },
    onAmountChange: (value) => {
      setAmount(value);
      setSubmitError(null);
    },
    onCurrencyChange: (next) => {
      setCurrency(next);
      setSubmitError(null);
    },
    onSentTransfer: () => {
      if (!address || submitting || !transferReference) return;
      setSubmitting(true);
      setSubmitError(null);
      try {
        const fiatAmount = parseBuyAmount(amount);
        const next = submitInvestorBankTransferPurchase({
          personId: null,
          walletAddress: address,
          amount: fiatAmount != null ? fiatAmount.toFixed(2) : null,
          currency,
          transferReference,
        });
        setPurchase(next);
      } catch {
        setSubmitError(t('error'));
      } finally {
        setSubmitting(false);
      }
    },
  });

  return <BuyHyphaCheckout view={view} />;
}
