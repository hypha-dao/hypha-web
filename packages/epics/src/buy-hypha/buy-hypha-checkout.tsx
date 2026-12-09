'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Loader2 } from 'lucide-react';
import {
  HYPHA_PRICE_USD,
  parseBuyAmount,
  quoteHyphaBuy,
  sanitizeBuyAmount,
  type BuyHyphaCurrency,
} from '@hypha-platform/core/client';
import { Button } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

import { DepositInstructionsPanel } from '../banking/components/deposit-instructions-fields';
import { InlineCopyRow } from '../banking/components/inline-copy-row';
import type { BankVirtualAccountPublic } from '../banking/hooks/types';

export type BuyHyphaCheckoutView =
  | { kind: 'signed-out'; onSignIn: () => void }
  | { kind: 'preparing' }
  | { kind: 'loading-account' }
  | {
      kind: 'bank';
      amount: string;
      currency: BuyHyphaCurrency;
      accounts: BankVirtualAccountPublic[];
      transferReference: string;
      submitting: boolean;
      submitError: string | null;
      onAmountChange: (value: string) => void;
      onCurrencyChange: (currency: BuyHyphaCurrency) => void;
      onSentTransfer: () => void;
    }
  | {
      kind: 'pending';
      walletAddress: string;
      transferReference: string;
    }
  | { kind: 'received'; walletAddress: string }
  | { kind: 'unavailable' };

function BuyShell({
  children,
  centered = false,
}: {
  children: React.ReactNode;
  centered?: boolean;
}) {
  return (
    <main
      className={cn(
        'mx-auto flex w-full max-w-md flex-1 flex-col gap-8 px-5 py-8 md:py-14',
        centered && 'justify-center py-16',
      )}
    >
      {children}
    </main>
  );
}

function PriceLine() {
  const t = useTranslations('BuyHypha');
  const locale = useLocale();
  const price = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
  }).format(HYPHA_PRICE_USD);

  return <p className="craft-meta">{t('price', { price })}</p>;
}

export function BuyHyphaCheckout({ view }: { view: BuyHyphaCheckoutView }) {
  const t = useTranslations('BuyHypha');
  const tNav = useTranslations('Navigation');

  if (view.kind === 'signed-out') {
    return (
      <BuyShell centered>
        <header className="craft-page-header">
          <h1 className="craft-page-title text-6">{t('headline')}</h1>
        </header>
        <Button type="button" className="h-12 w-full" onClick={view.onSignIn}>
          {tNav('signIn')}
        </Button>
      </BuyShell>
    );
  }

  if (view.kind === 'preparing') {
    return (
      <BuyShell centered>
        <p className="text-2 text-neutral-11" role="status">
          {t('preparing')}
        </p>
      </BuyShell>
    );
  }

  if (view.kind === 'loading-account') {
    return (
      <BuyShell centered>
        <p className="text-2 text-neutral-11" role="status">
          {t('bankLoading')}
        </p>
      </BuyShell>
    );
  }

  if (view.kind === 'unavailable') {
    return (
      <BuyShell centered>
        <header className="craft-page-header">
          <h1 className="craft-page-title text-6" role="alert">
            {t('bankUnavailable')}
          </h1>
        </header>
      </BuyShell>
    );
  }

  if (view.kind === 'pending') {
    return (
      <BuyShell centered>
        <header className="craft-page-header">
          <h1 className="craft-page-title text-6">{t('pendingTitle')}</h1>
          <p className="text-2 text-neutral-11">{t('pendingBody')}</p>
        </header>
        <div className="flex flex-col gap-2">
          <InlineCopyRow
            label={t('walletAddress')}
            value={view.walletAddress}
          />
          <InlineCopyRow
            label={t('reference')}
            value={view.transferReference}
          />
        </div>
      </BuyShell>
    );
  }

  if (view.kind === 'received') {
    return (
      <BuyShell centered>
        <header className="craft-page-header">
          <h1 className="craft-page-title text-6">{t('receivedTitle')}</h1>
          <p className="text-2 text-neutral-11">{t('receivedBody')}</p>
        </header>
        <InlineCopyRow label={t('walletAddress')} value={view.walletAddress} />
      </BuyShell>
    );
  }

  return <BankView view={view} />;
}

function BankView({
  view,
}: {
  view: Extract<BuyHyphaCheckoutView, { kind: 'bank' }>;
}) {
  const t = useTranslations('BuyHypha');
  const locale = useLocale();
  const fiatAmount = parseBuyAmount(view.amount);
  const quote =
    fiatAmount != null && view.currency === 'usd'
      ? quoteHyphaBuy({ fiatAmount, currency: 'usd' })
      : null;
  const money = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: view.currency === 'eur' ? 'EUR' : 'USD',
  });
  const hyphaFormat = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  return (
    <BuyShell>
      <header className="craft-page-header">
        <h1 className="craft-page-title text-6">{t('headline')}</h1>
        <PriceLine />
      </header>

      <div className="flex flex-col gap-4">
        <label
          htmlFor="buy-hypha-amount"
          className="craft-meta tracking-[0.14em] uppercase"
        >
          {t('youPay')}
        </label>
        <div className="flex items-end justify-between gap-3 border-b border-border pb-2">
          <input
            id="buy-hypha-amount"
            inputMode="decimal"
            autoComplete="off"
            value={view.amount}
            placeholder="0"
            onChange={(event) =>
              view.onAmountChange(sanitizeBuyAmount(event.target.value))
            }
            className="craft-page-title w-full min-w-0 bg-transparent text-8 tabular-nums outline-none placeholder:text-neutral-7 sm:text-9"
          />
          <div
            className="mb-2 flex shrink-0 border border-border"
            role="group"
            aria-label={t('youPay')}
          >
            {(['eur', 'usd'] as const).map((code) => (
              <button
                key={code}
                type="button"
                aria-pressed={view.currency === code}
                onClick={() => view.onCurrencyChange(code)}
                className={cn(
                  'h-10 px-3 text-[11px] font-semibold tracking-[0.12em] uppercase transition-colors duration-200',
                  view.currency === code
                    ? 'bg-accent-9 text-accent-contrast'
                    : 'bg-transparent text-neutral-11 hover:bg-neutral-2',
                )}
              >
                {code}
              </button>
            ))}
          </div>
        </div>
        {quote ? (
          <p className="text-2 text-neutral-11">
            {t('youReceive')}{' '}
            <span className="tabular-nums text-foreground">
              {hyphaFormat.format(Number(quote.hyphaAmount))}
            </span>{' '}
            {t('hypha')}
          </p>
        ) : fiatAmount != null ? (
          <p className="text-2 text-foreground">
            {t('bankToAccount', { amount: money.format(fiatAmount) })}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-3">
        <InlineCopyRow label={t('reference')} value={view.transferReference} />
        {view.accounts.map((account) => (
          <DepositInstructionsPanel key={account.id} account={account} />
        ))}
      </div>

      {view.submitError ? (
        <p className="text-2 text-foreground" role="alert">
          {view.submitError}
        </p>
      ) : null}

      <div className="sticky bottom-0 z-10 -mx-5 mt-auto border-t border-border bg-page-background px-5 py-3 md:static md:mx-0 md:border-0 md:bg-transparent md:px-0 md:py-0">
        <Button
          type="button"
          className="h-12 w-full"
          disabled={view.submitting}
          onClick={view.onSentTransfer}
        >
          {view.submitting ? (
            <Loader2 className="size-4 animate-spin" aria-hidden />
          ) : null}
          {view.submitting ? t('submitting') : t('sentTransfer')}
        </Button>
      </div>
    </BuyShell>
  );
}
