'use client';

import { useCallback, useState } from 'react';
import { useTranslations } from 'next-intl';
import useSWR from 'swr';
import { useAuthentication } from '@hypha-platform/authentication';
import {
  useSpaceBySlug,
  type BuyHyphaCurrency,
  type InvestorBankTransferPurchase,
} from '@hypha-platform/core/client';
import type { InvestorPortalSpace } from './buy-hypha-banner';

import { useVirtualAccounts } from '../banking/hooks';
import { selectBuyHyphaBankAccounts } from './buy-hypha-accounts';
import { BuyHyphaCheckout } from './buy-hypha-checkout';
import { resolveBuyHyphaView } from './buy-hypha-view';
import {
  InvestorPurchaseRequestError,
  fetchInvestorPurchase,
  submitInvestorBankTransferPurchase,
} from './investor-purchase-client';

export function BuyHyphaToken({
  spaceSlug,
  space: initialSpace,
}: {
  spaceSlug: string | null;
  space?: InvestorPortalSpace | null;
}) {
  const t = useTranslations('BuyHypha');
  const { isAuthenticated, isLoading, login, getAccessToken, user } =
    useAuthentication();
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    data: purchase,
    error: purchaseError,
    isLoading: purchaseLoading,
    mutate,
  } = useSWR<InvestorBankTransferPurchase>(
    isAuthenticated && user?.id ? ['/api/v1/buy/purchase', user.id] : null,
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
    refresh: refreshAccounts,
  } = useVirtualAccounts({
    basePath: spaceSlug ? `/api/v1/spaces/${spaceSlug}/funding` : undefined,
    enabled: Boolean(spaceSlug) && isAuthenticated,
  });
  const [retrying, setRetrying] = useState(false);

  const bankAccounts = selectBuyHyphaBankAccounts(accounts);

  const { data: eurUsd, isLoading: eurUsdLoading } = useSWR<{
    rate: number | null;
  }>(isAuthenticated ? '/api/v1/buy/eur-usd' : null, async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) return { rate: null };
    const body: unknown = await response.json();
    if (body == null || typeof body !== 'object') return { rate: null };
    const rate = (body as { rate?: unknown }).rate;
    return {
      rate:
        typeof rate === 'number' && Number.isFinite(rate) && rate > 0
          ? rate
          : null,
    };
  });
  const eurUsdRate = eurUsdLoading ? undefined : eurUsd?.rate ?? null;

  const onRetry = useCallback(() => {
    if (!spaceSlug && typeof window !== 'undefined') {
      window.location.reload();
      return;
    }
    setRetrying(true);
    void Promise.all([mutate(), refreshAccounts()]).finally(() => {
      setRetrying(false);
    });
  }, [mutate, refreshAccounts, spaceSlug]);

  const { space: liveSpace } = useSpaceBySlug(spaceSlug ?? '');
  const space: InvestorPortalSpace | null = liveSpace
    ? {
        title: liveSpace.title,
        description: liveSpace.description,
        leadImage: liveSpace.leadImage ?? null,
        logoUrl: liveSpace.logoUrl ?? null,
      }
    : initialSpace ?? null;

  const onSentTransfer = useCallback(
    async (amount: string, currency: BuyHyphaCurrency) => {
      if (submitting) return;
      setSubmitting(true);
      setSubmitError(null);
      try {
        const token = await getAccessToken();
        if (!token) {
          throw new InvestorPurchaseRequestError('failed');
        }
        const next = await submitInvestorBankTransferPurchase(token, {
          amount,
          currency,
        });
        await mutate(next, { revalidate: false });
      } catch (error) {
        const noWallet =
          error instanceof InvestorPurchaseRequestError &&
          error.code === 'no-wallet';
        setSubmitError(noWallet ? t('noWallet') : t('error'));
      } finally {
        setSubmitting(false);
      }
    },
    [getAccessToken, mutate, submitting, t],
  );

  const view = resolveBuyHyphaView({
    isAuthLoading: isLoading,
    isAuthenticated,
    spaceSlug,
    accountsLoading: accountsLoading || retrying,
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
    purchaseIntendedAmount: purchase?.intendedAmount ?? null,
    purchaseIntendedCurrency: purchase?.intendedCurrency ?? null,
    purchaseIntendedHyphaAmount: purchase?.intendedHyphaAmount ?? null,
    submitting,
    submitError,
    onSignIn: () => {
      login();
    },
    onSentTransfer: (amount, currency) => {
      void onSentTransfer(amount, currency);
    },
    onRetry,
    eurUsdRate,
  });

  return <BuyHyphaCheckout view={view} space={space} />;
}
