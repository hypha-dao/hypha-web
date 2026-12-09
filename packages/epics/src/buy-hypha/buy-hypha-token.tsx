'use client';

import { useCallback, useState } from 'react';
import { useTranslations } from 'next-intl';
import useSWR from 'swr';
import { useAuthentication } from '@hypha-platform/authentication';
import type { InvestorBankTransferPurchase } from '@hypha-platform/core/client';

import { useVirtualAccounts } from '../banking/hooks';
import { selectBuyHyphaBankAccounts } from './buy-hypha-accounts';
import { BuyHyphaCheckout } from './buy-hypha-checkout';
import { resolveBuyHyphaView } from './buy-hypha-view';
import {
  InvestorPurchaseRequestError,
  fetchInvestorPurchase,
  submitInvestorBankTransferPurchase,
} from './investor-purchase-client';

export function BuyHyphaToken({ spaceSlug }: { spaceSlug: string | null }) {
  const t = useTranslations('BuyHypha');
  const { isAuthenticated, isLoading, login, getAccessToken } =
    useAuthentication();
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    data: purchase,
    error: purchaseError,
    isLoading: purchaseLoading,
    mutate,
  } = useSWR<InvestorBankTransferPurchase>(
    isAuthenticated ? ['/api/v1/buy/purchase'] : null,
    async () => {
      const token = await getAccessToken();
      if (!token) {
        throw new InvestorPurchaseRequestError('failed');
      }
      return fetchInvestorPurchase(token);
    },
    {
      refreshInterval: (current) =>
        current?.status === 'pending' && current.submittedAt ? 15_000 : 0,
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
    },
  );

  const {
    accounts,
    isLoading: accountsLoading,
    error: accountsError,
  } = useVirtualAccounts({
    basePath: spaceSlug ? `/api/v1/spaces/${spaceSlug}/funding` : undefined,
    enabled: Boolean(spaceSlug) && isAuthenticated,
  });

  const bankAccounts = selectBuyHyphaBankAccounts(accounts);

  const onSentTransfer = useCallback(async () => {
    if (submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        throw new InvestorPurchaseRequestError('failed');
      }
      const next = await submitInvestorBankTransferPurchase(token);
      await mutate(next, { revalidate: false });
    } catch (error) {
      const noWallet =
        error instanceof InvestorPurchaseRequestError &&
        error.code === 'no-wallet';
      setSubmitError(noWallet ? t('noWallet') : t('error'));
    } finally {
      setSubmitting(false);
    }
  }, [getAccessToken, mutate, submitting, t]);

  const view = resolveBuyHyphaView({
    isAuthLoading: isLoading,
    isAuthenticated,
    spaceSlug,
    accountsLoading,
    accountsError: Boolean(accountsError),
    bankAccounts,
    purchaseLoading,
    purchaseError: Boolean(purchaseError),
    purchaseStatus:
      purchase?.status === 'pending' || purchase?.status === 'received'
        ? purchase.status
        : null,
    purchaseSubmitted: Boolean(purchase?.submittedAt),
    purchaseWallet: purchase?.walletAddress ?? '',
    purchaseReference: purchase?.transferReference ?? '',
    submitting,
    submitError,
    onSignIn: () => {
      login();
    },
    onSentTransfer: () => {
      void onSentTransfer();
    },
  });

  return <BuyHyphaCheckout view={view} />;
}
