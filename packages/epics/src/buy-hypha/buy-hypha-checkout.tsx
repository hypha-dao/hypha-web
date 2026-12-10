'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ArrowRight, Check, Landmark, Loader2, Wallet } from 'lucide-react';
import {
  formatEurUsdRate,
  formatInvestorAmount,
  formatInvestorInputAmount,
  getInvestorAmountSeparators,
  HYPHA_PRICE_USD,
  investorInputCaretIndex,
  parseBuyAmount,
  parseInvestorInputAmount,
  quoteHyphaBuy,
  type BuyHyphaCurrency,
} from '@hypha-platform/core/client';
import {
  Button,
  Image,
  Input,
  Label,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import EU from 'country-flag-icons/react/3x2/EU';
import US from 'country-flag-icons/react/3x2/US';

import { DepositInstructionsPanel } from '../banking/components/deposit-instructions-fields';
import { InlineCopyRow } from '../banking/components/inline-copy-row';
import type { BankVirtualAccountPublic } from '../banking/hooks/types';
import {
  InvestorPortalBanner,
  type InvestorPortalSpace,
} from './buy-hypha-banner';

export type { InvestorPortalSpace };

const HYPHA_TOKEN_SRC = '/placeholder/hypha-token-icon.svg';

export type BuyHyphaCheckoutView =
  | { kind: 'signed-out'; onSignIn: () => void }
  | { kind: 'loading' }
  | {
      kind: 'bank';
      accounts: BankVirtualAccountPublic[];
      transferReference: string;
      submitting: boolean;
      submitError: string | null;
      onSentTransfer: (amount: string, currency: BuyHyphaCurrency) => void;
      /** USD-per-EUR. `null` after a failed fetch; omit while loading. */
      eurUsdRate?: number | null;
      /** Bank instructions missing; keep the quote pair and disable submit. */
      bankUnavailable?: boolean;
      /** Refetch in progress; keep the quote pair and load only instructions. */
      bankLoading?: boolean;
      onRetry?: () => void;
    }
  | {
      kind: 'pending';
      walletAddress: string;
      transferReference: string;
      intendedAmount: string | null;
      intendedCurrency: string | null;
      intendedHyphaAmount: string | null;
    }
  | {
      kind: 'received';
      walletAddress: string;
      transferReference: string;
      intendedAmount: string | null;
      intendedCurrency: string | null;
      intendedHyphaAmount: string | null;
    }
  | { kind: 'unavailable'; onRetry: () => void };

type StepId = 'sign-in' | 'transfer' | 'confirm';
type StepState = 'complete' | 'current' | 'upcoming';

function TokenMark({ size }: { size: 40 | 64 | 72 }) {
  const box =
    size === 72 ? 'size-[4.5rem]' : size === 40 ? 'size-10' : 'size-16';
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-neutral-3',
        box,
      )}
    >
      <Image
        src={HYPHA_TOKEN_SRC}
        alt=""
        width={size}
        height={size}
        className={box}
      />
    </span>
  );
}

function RailCurrencyMark({ currency }: { currency: BuyHyphaCurrency }) {
  const Flag = currency === 'eur' ? EU : US;
  return (
    <span
      className="relative inline-flex size-10 shrink-0 overflow-hidden rounded-full"
      aria-hidden
    >
      <Flag className="absolute left-1/2 top-1/2 h-full w-[150%] max-w-none -translate-x-1/2 -translate-y-1/2" />
    </span>
  );
}

const heroNumeralClass =
  'min-w-0 text-6 tracking-[-0.03em] [font-family:var(--font-family-heading)] md:text-7';

function BuyShell({
  children,
  aside,
  space,
  beforeSplit,
}: {
  children: React.ReactNode;
  aside?: React.ReactNode;
  space?: InvestorPortalSpace | null;
  beforeSplit?: React.ReactNode;
}) {
  return (
    <main className="craft-page-canvas mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-5 py-8 pb-24 md:py-12 md:pb-12">
      {space ? <InvestorPortalBanner space={space} /> : null}
      {beforeSplit}
      <div className="flex flex-col items-start gap-8 lg:flex-row">
        <div className="flex min-w-0 w-full flex-1 flex-col gap-8">
          {children}
        </div>
        {aside ? (
          <aside className="flex w-full min-w-0 shrink-0 flex-col gap-6 lg:sticky lg:top-8 lg:w-80">
            {aside}
          </aside>
        ) : null}
      </div>
    </main>
  );
}

function PriceLine({ className }: { className?: string } = {}) {
  const t = useTranslations('BuyHypha');
  const locale = useLocale();
  const price = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
  }).format(HYPHA_PRICE_USD);

  return (
    <p
      className={cn('text-2 text-muted-foreground', className)}
      style={{ wordSpacing: '0.18em' }}
    >
      {`1 ${t('hypha')} = ${price}`}
    </p>
  );
}

function TokenCard({ showHowItWorks = true }: { showHowItWorks?: boolean }) {
  const t = useTranslations('BuyHypha');

  return (
    <div className="craft-card flex flex-col gap-5 p-5">
      <div className="flex items-center gap-4">
        <TokenMark size={64} />
        <div className="min-w-0">
          <p className="text-4 font-medium text-foreground">{t('hypha')}</p>
          <PriceLine />
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <p className="craft-meta tracking-[0.12em] uppercase">
          {t('whatYouGet')}
        </p>
        <p className="text-2 text-foreground">{t('whatYouGetBody')}</p>
      </div>
      {showHowItWorks ? <HowItWorks compact /> : null}
    </div>
  );
}

function HowItWorks({ compact = false }: { compact?: boolean }) {
  const t = useTranslations('BuyHypha');
  const steps = [
    { icon: Wallet, title: t('stepSignIn'), body: t('stepSignInBody') },
    { icon: Landmark, title: t('stepTransfer'), body: t('stepTransferBody') },
    { icon: Check, title: t('stepConfirm'), body: t('stepConfirmBody') },
  ];

  return (
    <div className="flex flex-col gap-4">
      <p
        className={cn(
          'craft-meta tracking-[0.12em] uppercase',
          compact && 'text-muted-foreground',
        )}
      >
        {t('howItWorks')}
      </p>
      <ol className="flex flex-col gap-4">
        {steps.map((step, index) => {
          const Icon = step.icon;
          return (
            <li key={step.title} className="flex items-start gap-3">
              <span className="craft-icon-box" aria-hidden>
                <Icon />
              </span>
              <div className="min-w-0">
                <p className="text-2 font-medium text-foreground">
                  <span className="tabular-nums text-muted-foreground">
                    {index + 1}.
                  </span>{' '}
                  {step.title}
                </p>
                <p className="craft-meta mt-1">{step.body}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function SignedInTransferLayout({
  children,
  space,
  hero,
}: {
  children: React.ReactNode;
  space?: InvestorPortalSpace | null;
  hero?: React.ReactNode;
}) {
  const t = useTranslations('BuyHypha');

  return (
    <BuyShell
      aside={<TokenCard />}
      space={space}
      beforeSplit={
        <>
          <StepIndicator current="transfer" />
          <header className="craft-page-header flex flex-col gap-2">
            <h1 className="craft-page-title text-6">{t('headline')}</h1>
            <p className="text-2 text-neutral-11">{t('tagline')}</p>
          </header>
          {hero}
        </>
      }
    >
      {children}
    </BuyShell>
  );
}

function LoadingCards() {
  return (
    <div className="flex flex-col gap-8" aria-hidden>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-stretch">
        <div className="craft-card flex min-h-[10rem] flex-1 flex-col gap-4 p-5 md:p-6">
          <div className="h-3 w-24 animate-pulse bg-neutral-4" />
          <div className="h-10 w-2/3 animate-pulse bg-neutral-4" />
        </div>
        <div className="flex items-center justify-center">
          <div className="size-8 animate-pulse border border-border bg-neutral-4" />
        </div>
        <div className="craft-card flex min-h-[10rem] flex-1 flex-col gap-4 p-5 md:p-6">
          <div className="h-3 w-28 animate-pulse bg-neutral-4" />
          <div className="h-10 w-1/2 animate-pulse bg-neutral-4" />
          <div className="h-3 w-40 animate-pulse bg-neutral-4" />
        </div>
      </div>
      <div className="craft-card flex flex-col gap-3 p-5">
        <div className="h-8 w-40 animate-pulse bg-neutral-4" />
        <div className="h-3 w-full animate-pulse bg-neutral-4" />
        <div className="h-3 w-5/6 animate-pulse bg-neutral-4" />
        <div className="h-3 w-2/3 animate-pulse bg-neutral-4" />
      </div>
    </div>
  );
}

function StepIndicator({ current }: { current: StepId }) {
  const t = useTranslations('BuyHypha');
  const order: StepId[] = ['sign-in', 'transfer', 'confirm'];
  const labels: Record<StepId, string> = {
    'sign-in': t('stepSignIn'),
    transfer: t('stepTransfer'),
    confirm: t('stepConfirm'),
  };
  const currentIndex = order.indexOf(current);

  return (
    <ol className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-0">
      {order.map((id, index) => {
        const state: StepState =
          index < currentIndex
            ? 'complete'
            : index === currentIndex
            ? 'current'
            : 'upcoming';
        return (
          <li key={id} className="flex min-w-0 items-center gap-3 sm:flex-1">
            <span
              className={cn(
                'craft-icon-box text-[11px] font-semibold tracking-[0.12em]',
                state === 'complete' && 'border-foreground text-foreground',
                state === 'current' && 'border-foreground text-foreground',
                state === 'upcoming' && 'text-muted-foreground',
              )}
              aria-current={state === 'current' ? 'step' : undefined}
            >
              {state === 'complete' ? <Check aria-hidden /> : index + 1}
            </span>
            <span
              className={cn(
                'text-[11px] font-semibold tracking-[0.12em] uppercase',
                state === 'upcoming'
                  ? 'text-muted-foreground'
                  : 'text-foreground',
              )}
            >
              {labels[id]}
            </span>
            {index < order.length - 1 ? (
              <span
                className="mx-3 hidden h-px flex-1 bg-border sm:block"
                aria-hidden
              />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

function StatusTimeline({ received }: { received: boolean }) {
  const t = useTranslations('BuyHypha');
  const items = [
    { label: t('timelineSignedIn'), done: true },
    { label: t('timelineSent'), done: true },
    { label: t('timelineReceived'), done: received },
  ];

  return (
    <ol className="flex flex-col gap-3">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-3">
          <span
            className={cn(
              'craft-icon-box',
              item.done
                ? 'border-foreground text-foreground'
                : 'text-muted-foreground',
            )}
            aria-hidden
          >
            {item.done ? <Check /> : <ArrowRight />}
          </span>
          <span
            className={cn(
              'text-2',
              item.done ? 'text-foreground' : 'text-muted-foreground',
            )}
          >
            {item.label}
          </span>
        </li>
      ))}
    </ol>
  );
}

function railLabel(
  account: BankVirtualAccountPublic,
  eurLabel: string,
  usdLabel: string,
) {
  const currency = account.currency.toLowerCase();
  if (currency === 'eur') return eurLabel;
  if (currency === 'usd') return usdLabel;
  return account.currency.toUpperCase();
}

function accountCurrency(account: BankVirtualAccountPublic): BuyHyphaCurrency {
  return account.currency.toLowerCase() === 'eur' ? 'eur' : 'usd';
}

function InvestmentSummary({
  amount,
  currency,
  hyphaAmount,
}: {
  amount: string | null;
  currency: string | null;
  hyphaAmount: string | null;
}) {
  const t = useTranslations('BuyHypha');
  const locale = useLocale();
  if (!amount) return null;
  const code = (currency ?? '').toUpperCase();
  const fiat = Number(amount);
  const parsed = Number(hyphaAmount);
  const fiatLabel = Number.isFinite(fiat)
    ? formatInvestorAmount(fiat, locale)
    : amount;

  return (
    <div className="flex flex-col gap-2">
      <p className="text-2 text-foreground">
        {t('intendedAmount')}: {fiatLabel}
        {code ? ` ${code}` : ''}
      </p>
      {hyphaAmount && Number.isFinite(parsed) ? (
        <p className="text-2 text-foreground">
          {t('youReceive')} {formatInvestorAmount(parsed, locale)} {t('hypha')}
        </p>
      ) : (
        <p className="text-2 text-neutral-11">{t('eurHyphaLater')}</p>
      )}
    </div>
  );
}

export function BuyHyphaCheckout({
  view,
  space,
}: {
  view: BuyHyphaCheckoutView;
  space?: InvestorPortalSpace | null;
}) {
  const t = useTranslations('BuyHypha');
  const tNav = useTranslations('Navigation');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<BuyHyphaCurrency>('eur');

  if (view.kind === 'signed-out') {
    return (
      <BuyShell aside={<TokenCard showHowItWorks={false} />} space={space}>
        <header className="craft-page-header flex flex-col gap-4">
          <div className="flex items-center gap-4">
            <TokenMark size={72} />
            <h1 className="craft-page-title text-7">{t('headline')}</h1>
          </div>
          <p className="max-w-xl text-2 text-neutral-11">{t('tagline')}</p>
        </header>
        <div>
          <Button type="button" size="lg" onClick={view.onSignIn}>
            {tNav('signIn')}
          </Button>
        </div>
        <HowItWorks />
      </BuyShell>
    );
  }

  if (view.kind === 'loading') {
    return (
      <SignedInTransferLayout space={space}>
        <p className="text-2 text-neutral-11" role="status">
          {t('preparing')}
        </p>
        <LoadingCards />
      </SignedInTransferLayout>
    );
  }

  if (view.kind === 'unavailable') {
    return (
      <SignedInTransferLayout space={space}>
        <div className="craft-card flex flex-col items-start gap-4 p-5">
          <p className="text-2 text-foreground" role="alert">
            {t('bankUnavailable')}
          </p>
          <Button type="button" variant="outline" onClick={view.onRetry}>
            {t('retry')}
          </Button>
        </div>
      </SignedInTransferLayout>
    );
  }

  if (view.kind === 'pending' || view.kind === 'received') {
    const received = view.kind === 'received';
    return (
      <BuyShell aside={<TokenCard />} space={space}>
        <StepIndicator current="confirm" />
        <div className="craft-card flex flex-col gap-5 p-5">
          <header className="craft-page-header flex flex-col gap-2">
            <h1 className="craft-page-title text-6">
              {received ? t('receivedTitle') : t('pendingTitle')}
            </h1>
            <p className="text-2 text-neutral-11">
              {received ? t('receivedBody') : t('pendingBody')}
            </p>
            {received ? (
              <p className="text-2 font-medium text-foreground">
                {t('thankYou')}
              </p>
            ) : null}
          </header>
          <StatusTimeline received={received} />
          <InvestmentSummary
            amount={view.intendedAmount}
            currency={view.intendedCurrency}
            hyphaAmount={view.intendedHyphaAmount}
          />
          <div className="flex flex-col gap-2">
            {view.walletAddress ? (
              <InlineCopyRow
                label={t('walletAddress')}
                value={view.walletAddress}
              />
            ) : null}
            <InlineCopyRow
              label={t('reference')}
              value={view.transferReference}
            />
          </div>
        </div>
      </BuyShell>
    );
  }

  return (
    <BankView
      view={view}
      space={space}
      amount={amount}
      currency={currency}
      onAmountChange={setAmount}
      onCurrencyChange={setCurrency}
    />
  );
}

function BankInstructionsSkeleton() {
  const t = useTranslations('BuyHypha');
  return (
    <div className="flex flex-col gap-3" role="status">
      <p className="text-2 text-neutral-11">{t('bankLoading')}</p>
      <div className="h-3 w-full animate-pulse bg-neutral-4" aria-hidden />
      <div className="h-3 w-5/6 animate-pulse bg-neutral-4" aria-hidden />
      <div className="h-3 w-2/3 animate-pulse bg-neutral-4" aria-hidden />
    </div>
  );
}

function BankView({
  view,
  space,
  amount,
  currency,
  onAmountChange,
  onCurrencyChange,
}: {
  view: Extract<BuyHyphaCheckoutView, { kind: 'bank' }>;
  space?: InvestorPortalSpace | null;
  amount: string;
  currency: BuyHyphaCurrency;
  onAmountChange: (amount: string) => void;
  onCurrencyChange: (currency: BuyHyphaCurrency) => void;
}) {
  const t = useTranslations('BuyHypha');
  const locale = useLocale();
  const amountInputRef = useRef<HTMLInputElement>(null);
  const pendingCaret = useRef<{
    digitsBefore: number;
    afterDecimal: boolean;
  } | null>(null);
  const selected = view.accounts.find(
    (account) => accountCurrency(account) === currency,
  );
  const parsedAmount = parseBuyAmount(amount);
  const quote =
    parsedAmount != null
      ? quoteHyphaBuy({
          fiatAmount: parsedAmount,
          currency,
          eurUsdRate: view.eurUsdRate ?? undefined,
        })
      : null;
  const hyphaValue = quote ? Number(quote.hyphaAmount) : undefined;
  const quoted = quote != null && Number.isFinite(hyphaValue);
  const showEurFallback =
    parsedAmount != null &&
    currency === 'eur' &&
    !quoted &&
    view.eurUsdRate === null;
  const bankUnavailable = Boolean(view.bankUnavailable);
  const bankLoading = Boolean(view.bankLoading);
  const canSubmit =
    parsedAmount != null &&
    !view.submitting &&
    !bankUnavailable &&
    !bankLoading;

  useLayoutEffect(() => {
    const pending = pendingCaret.current;
    const input = amountInputRef.current;
    if (!pending || !input) return;
    const displayed = formatInvestorInputAmount(amount, locale);
    const { decimal } = getInvestorAmountSeparators(locale);
    const pos = investorInputCaretIndex(
      displayed,
      pending.digitsBefore,
      pending.afterDecimal,
      decimal,
    );
    input.setSelectionRange(pos, pos);
    pendingCaret.current = null;
  }, [amount, locale]);

  const quotePair = (
    <div
      data-testid="quote-pair"
      className="flex flex-col gap-3 lg:flex-row lg:items-stretch"
    >
      <div className="craft-card flex flex-1 flex-col gap-4 p-5 md:min-h-[10rem] md:p-6">
        <Label
          htmlFor="investor-amount"
          className="craft-meta tracking-[0.12em] uppercase"
        >
          {t('youInvest')}
        </Label>
        <div className="flex min-w-0 items-center gap-3">
          <Input
            ref={amountInputRef}
            id="investor-amount"
            size={1}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            value={formatInvestorInputAmount(amount, locale)}
            rootClassName="h-auto min-h-0 w-0 min-w-0 flex-1 overflow-hidden"
            className={cn(
              heroNumeralClass,
              'h-auto min-h-[2.5rem] w-full min-w-0 rounded-none border-0 bg-transparent px-0 py-0 tabular-nums placeholder:text-muted-foreground focus-visible:border-0',
            )}
            onChange={(event) => {
              const input = event.currentTarget;
              const displayed = input.value;
              const caret = input.selectionStart ?? displayed.length;
              const { decimal } = getInvestorAmountSeparators(locale);
              const before = displayed.slice(0, caret);
              pendingCaret.current = {
                digitsBefore: before.replace(/\D/g, '').length,
                afterDecimal:
                  before.includes(decimal) ||
                  (decimal !== '.' && before.includes('.')),
              };
              onAmountChange(parseInvestorInputAmount(displayed, locale));
            }}
          />
          <span className="flex shrink-0 items-center gap-2">
            <RailCurrencyMark currency={currency} />
            <span className="text-4 font-medium text-foreground">
              {currency.toUpperCase()}
            </span>
          </span>
        </div>
      </div>

      <div className="flex items-center justify-center lg:w-10" aria-hidden>
        <span className="flex size-8 items-center justify-center border border-border bg-background-2">
          <ArrowRight
            className="size-3.5 rotate-90 text-muted-foreground lg:rotate-0"
            strokeWidth={1.25}
          />
        </span>
      </div>

      <div className="craft-card flex flex-1 flex-col gap-4 p-5 md:min-h-[10rem] md:p-6">
        <p className="craft-meta tracking-[0.12em] uppercase">
          {t('youReceive')}
        </p>
        {showEurFallback ? (
          <p className="text-2 text-neutral-11">{t('eurHyphaLater')}</p>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <p
                className={cn(
                  heroNumeralClass,
                  'min-w-0 flex-1 tabular-nums',
                  quoted ? 'text-foreground' : 'text-muted-foreground',
                )}
              >
                {quoted
                  ? formatInvestorAmount(hyphaValue as number, locale)
                  : '0'}
              </p>
              <TokenMark size={40} />
              <span className="text-4 font-medium text-foreground">
                {t('hypha')}
              </span>
            </div>
            <div className="flex flex-col gap-1">
              <PriceLine />
              {currency === 'eur' && view.eurUsdRate != null ? (
                <p className="text-2 text-muted-foreground">
                  {t('eurUsdRate', {
                    rate: formatEurUsdRate(view.eurUsdRate, locale),
                  })}
                </p>
              ) : null}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <SignedInTransferLayout space={space} hero={quotePair}>
      {view.transferReference ? (
        <div className="craft-card flex flex-col gap-3 p-5">
          <p className="craft-meta tracking-[0.12em] uppercase">
            {t('reference')}
          </p>
          <InlineCopyRow value={view.transferReference} />
          <p className="craft-meta">{t('referenceHint')}</p>
          <p className="text-2 text-foreground">{t('sendThisAmount')}</p>
        </div>
      ) : null}

      <div className="craft-card flex flex-col gap-4 p-5">
        {view.accounts[0] ? (
          <Tabs
            value={selected?.id ?? view.accounts[0].id}
            onValueChange={(id) => {
              const account = view.accounts.find((item) => item.id === id);
              if (account) onCurrencyChange(accountCurrency(account));
            }}
          >
            <TabsList>
              {view.accounts.map((account) => (
                <TabsTrigger key={account.id} value={account.id}>
                  {railLabel(account, t('railEur'), t('railUsd'))}
                </TabsTrigger>
              ))}
            </TabsList>
            {view.accounts.map((account) => (
              <TabsContent key={account.id} value={account.id}>
                {bankLoading || bankUnavailable ? null : (
                  <DepositInstructionsPanel
                    account={account}
                    hideShareButton
                    hideTreasuryDestination
                  />
                )}
              </TabsContent>
            ))}
          </Tabs>
        ) : (
          <Tabs
            value={currency}
            onValueChange={(value) => {
              onCurrencyChange(value === 'usd' ? 'usd' : 'eur');
            }}
          >
            <TabsList>
              <TabsTrigger value="eur">{t('railEur')}</TabsTrigger>
              <TabsTrigger value="usd">{t('railUsd')}</TabsTrigger>
            </TabsList>
          </Tabs>
        )}
        {bankLoading ? (
          <BankInstructionsSkeleton />
        ) : bankUnavailable ? (
          <div className="flex flex-col items-start gap-4">
            <p className="text-2 text-foreground" role="alert">
              {t('bankUnavailable')}
            </p>
            {view.onRetry ? (
              <Button type="button" variant="outline" onClick={view.onRetry}>
                {t('retry')}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {view.submitError ? (
        <p className="text-2 text-foreground" role="alert">
          {view.submitError}
        </p>
      ) : null}

      <div className="sticky bottom-0 z-10 -mx-5 mt-auto border-t border-border bg-page-background px-5 py-3 md:static md:mx-0 md:border-0 md:bg-transparent md:px-0 md:py-0">
        <Button
          type="button"
          className="w-full md:w-auto"
          disabled={!canSubmit}
          onClick={() => {
            if (parsedAmount == null) return;
            view.onSentTransfer(parsedAmount.toFixed(2), currency);
          }}
        >
          {view.submitting ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden />
          ) : null}
          {view.submitting ? t('submitting') : t('sentTransfer')}
        </Button>
      </div>
    </SignedInTransferLayout>
  );
}
