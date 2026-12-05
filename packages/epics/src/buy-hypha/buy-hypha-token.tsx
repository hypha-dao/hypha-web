'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import useSWR from 'swr';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, Loader2, LogOut, Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useAuthentication } from '@hypha-platform/authentication';
import {
  CURRENCY_FEEDS,
  extractRevertReason,
  getBalance,
  HYPHA_PRICE_USD,
  parseBuyAmount,
  parseFeedRate,
  publicClient,
  quoteHyphaBuy,
  sanitizeBuyAmount,
  TOKENS,
  useInvestInHyphaMutation,
  useMe,
  type BuyHyphaCurrency,
} from '@hypha-platform/core/client';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@hypha-platform/ui';
import { cn, copyToClipboard } from '@hypha-platform/ui-utils';

import { DepositInstructionsPanel } from '../banking/components/deposit-instructions-fields';
import { PersonAvatar } from '../people/components/person-avatar';
import {
  useVirtualAccounts,
  type BankVirtualAccountPublic,
} from '../banking/hooks';
import {
  isBlockchainErrorMessage,
  isInsufficientBalanceErrorMessage,
} from '../common/format-blockchain-error';
import { useFundWallet } from '../treasury/hooks';

const QUICK_AMOUNTS = [15000, 25000, 50000, 100000] as const;

/** Same exchanges as Fund a Space, so a buyer can send USDC from an account they already have. */
const EXCHANGE_LINKS = [
  { id: 'coinbase', label: 'Coinbase', href: 'https://www.coinbase.com' },
  { id: 'wirex', label: 'Wirex', href: 'https://wirexapp.com' },
  { id: 'kraken', label: 'Kraken', href: 'https://www.kraken.com' },
] as const;
const USDC = TOKENS.find((token) => token.symbol === 'USDC');

const chainlinkPriceFeedAbi = [
  {
    type: 'function',
    name: 'decimals',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint8' }],
  },
  {
    type: 'function',
    name: 'latestRoundData',
    stateMutability: 'view',
    inputs: [],
    outputs: [
      { name: 'roundId', type: 'uint80' },
      { name: 'answer', type: 'int256' },
      { name: 'startedAt', type: 'uint256' },
      { name: 'updatedAt', type: 'uint256' },
      { name: 'answeredInRound', type: 'uint80' },
    ],
  },
] as const;

type PayMethod = 'card' | 'bank' | 'crypto';

/** Same deposit accounts as Fund a Space. Missing destination means USDC. */
function settlesInUsdc(instructions: Record<string, unknown>) {
  const destination = instructions.destination_currency;
  if (typeof destination !== 'string' || destination.trim() === '') return true;
  return destination.toLowerCase() === 'usdc';
}

async function readUsdcBalance(address: `0x${string}`) {
  if (!USDC?.address) return 0;
  const balance = await getBalance(USDC.address, address);
  return balance.amount;
}

async function waitForUsdc(address: `0x${string}`, needed: number) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      const amount = await readUsdcBalance(address);
      if (amount + 1e-6 >= needed) return true;
    } catch {
      // The card payment can still be settling.
    }
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  return false;
}

export function BuyHyphaToken({ spaceSlug }: { spaceSlug: string | null }) {
  const t = useTranslations('BuyHypha');
  const tNav = useTranslations('Navigation');
  const locale = useLocale();
  const { isAuthenticated, login, user } = useAuthentication();
  const resumeCard = useRef(false);
  const copyTimer = useRef<number | null>(null);
  const [amount, setAmount] = useState('15000');
  const [currency, setCurrency] = useState<BuyHyphaCurrency>('eur');
  const [method, setMethod] = useState<PayMethod>('card');
  const [busy, setBusy] = useState<'card' | 'buy' | null>(null);
  const [awaitingUsdc, setAwaitingUsdc] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [purchasedHypha, setPurchasedHypha] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const address = user?.wallet?.address;
  const fiatAmount = parseBuyAmount(amount);

  const { data: eurUsdRate, error: eurRateError } = useSWR(
    'buy-hypha-eur-usd',
    async () => {
      const feed = CURRENCY_FEEDS.EUR;
      const [decimals, round] = await Promise.all([
        publicClient.readContract({
          address: feed,
          abi: chainlinkPriceFeedAbi,
          functionName: 'decimals',
        }),
        publicClient.readContract({
          address: feed,
          abi: chainlinkPriceFeedAbi,
          functionName: 'latestRoundData',
        }),
      ]);
      const parsed = parseFeedRate(
        { answer: round[1], updatedAt: round[3] },
        Number(decimals),
      );
      if (!parsed.ok) throw new Error(parsed.reason);
      return parsed.rate;
    },
    { revalidateOnFocus: false },
  );

  const quote = useMemo(() => {
    if (fiatAmount == null) return null;
    if (currency === 'eur' && eurRateError) return null;
    return quoteHyphaBuy({
      fiatAmount,
      currency,
      eurUsdRate,
    });
  }, [currency, eurRateError, eurUsdRate, fiatAmount]);

  const { fundWallet } = useFundWallet({
    address,
    amount: quote?.usdcAmount,
    asset: 'USDC',
    defaultFundingMethod: 'card',
    title: t('cardTitle'),
    subtitle: t('cardSubtitle'),
  });
  const { investInHypha } = useInvestInHyphaMutation();

  const { data: usdcBalance, mutate: refreshBalance } = useSWR(
    address ? ['buy-hypha-usdc', address] : null,
    () => readUsdcBalance(address as `0x${string}`),
    { refreshInterval: 10000 },
  );

  const {
    accounts,
    isLoading: accountsLoading,
    error: accountsError,
  } = useVirtualAccounts({
    basePath: spaceSlug ? `/api/v1/spaces/${spaceSlug}/funding` : undefined,
    enabled: method === 'bank' && Boolean(spaceSlug) && isAuthenticated,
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

  const money = useMemo(() => {
    const code = currency === 'eur' ? 'EUR' : 'USD';
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: code,
    });
  }, [currency, locale]);

  const chipMoney = useMemo(() => {
    const code = currency === 'eur' ? 'EUR' : 'USD';
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: code,
      maximumFractionDigits: 0,
    });
  }, [currency, locale]);

  const hyphaFormat = useMemo(
    () =>
      new Intl.NumberFormat(locale, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
    [locale],
  );

  const priceLabel = t('price', {
    price: new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: 'USD',
    }).format(HYPHA_PRICE_USD),
  });

  const balanceKnown = usdcBalance != null;
  const enoughUsdc =
    !balanceKnown ||
    (quote != null && usdcBalance + 1e-6 >= Number(quote.usdcAmount));
  const cryptoReady =
    method === 'crypto' &&
    isAuthenticated &&
    balanceKnown &&
    enoughUsdc &&
    quote != null;
  const cryptoWaiting =
    method === 'crypto' && isAuthenticated && balanceKnown && !enoughUsdc;

  async function buyWithContract() {
    if (!quote) return;
    setBusy('buy');
    setStatus(null);
    try {
      await investInHypha({ usdcAmount: quote.usdcAmount });
      setPurchasedHypha(quote.hyphaAmount);
      setAwaitingUsdc(false);
      void refreshBalance();
    } catch (error) {
      const message = describePurchaseError(error, t('error'));
      if (message === 'insufficient') {
        setStatus(t('needUsdc', { amount: quote.usdcAmount }));
      } else if (message) {
        setStatus(message);
      }
    } finally {
      setBusy(null);
    }
  }

  async function payWithCard() {
    if (!quote || !address) return;
    setBusy('card');
    setStatus(null);
    try {
      const funded = await fundWallet();
      if (!funded) return;
      const ready = await waitForUsdc(address, Number(quote.usdcAmount));
      void refreshBalance();
      if (!ready) {
        setAwaitingUsdc(true);
        setStatus(t('cardPending'));
        return;
      }
      setAwaitingUsdc(true);
      await investInHypha({ usdcAmount: quote.usdcAmount });
      setPurchasedHypha(quote.hyphaAmount);
      setAwaitingUsdc(false);
      void refreshBalance();
    } catch (error) {
      const message = describePurchaseError(error, t('error'));
      if (message === 'insufficient') {
        setAwaitingUsdc(true);
        setStatus(t('cardPending'));
      } else if (message) {
        setStatus(message);
      }
    } finally {
      setBusy(null);
    }
  }

  const payWithCardRef = useRef(payWithCard);
  payWithCardRef.current = payWithCard;

  useEffect(() => {
    if (method !== 'card' || fiatAmount == null) {
      resumeCard.current = false;
      return;
    }
    if (!resumeCard.current || !isAuthenticated || !address || !quote) return;
    resumeCard.current = false;
    void payWithCardRef.current();
  }, [address, fiatAmount, isAuthenticated, method, quote]);

  useEffect(() => {
    return () => {
      if (copyTimer.current != null) window.clearTimeout(copyTimer.current);
    };
  }, []);

  function onPrimary() {
    if (!isAuthenticated) {
      resumeCard.current = method === 'card';
      login();
      return;
    }
    if (method === 'card' && !awaitingUsdc) {
      void payWithCard();
      return;
    }
    void buyWithContract();
  }

  function selectMethod(next: PayMethod) {
    setMethod(next);
    setStatus(null);
  }

  function selectAmount(value: string) {
    setAmount(sanitizeBuyAmount(value));
    setStatus(null);
    setAwaitingUsdc(false);
  }

  if (purchasedHypha) {
    return (
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-8 px-5 py-16">
        <div className="flex flex-col gap-3">
          <p className="craft-meta tracking-[0.14em] uppercase">
            {t('successTitle')}
          </p>
          <p className="craft-page-title text-9 tabular-nums">
            {hyphaFormat.format(Number(purchasedHypha))}
          </p>
          <p className="text-2 text-neutral-11">{t('hypha')}</p>
        </div>
        <Button
          type="button"
          className="h-12 w-full"
          onClick={() => setPurchasedHypha(null)}
        >
          {t('buyMore')}
        </Button>
      </main>
    );
  }

  const rateBlocked = currency === 'eur' && !quote && fiatAmount != null;
  const primaryDisabled =
    busy != null || !quote || (isAuthenticated && !address);
  const payLabel =
    fiatAmount != null
      ? t('payAmount', { amount: money.format(fiatAmount) })
      : t('payCard');

  const primaryLabel = !isAuthenticated
    ? tNav('getStarted')
    : busy === 'card'
    ? t('payingCard')
    : busy === 'buy'
    ? t('buying')
    : method === 'card' && !awaitingUsdc
    ? payLabel
    : t('buy');

  const showPrimary = (method !== 'bank' || !isAuthenticated) && !cryptoWaiting;

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-8 px-5 py-8 md:py-14">
      <header className="craft-page-header">
        <h1 className="craft-page-title text-6">{t('title')}</h1>
        <p className="craft-meta">{priceLabel}</p>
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
            value={amount}
            placeholder="0"
            onChange={(event) => selectAmount(event.target.value)}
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
                aria-pressed={currency === code}
                onClick={() => {
                  setCurrency(code);
                  setStatus(null);
                }}
                className={cn(
                  'h-10 px-3 text-[11px] font-semibold tracking-[0.12em] uppercase transition-colors duration-200',
                  currency === code
                    ? 'bg-accent-9 text-accent-contrast'
                    : 'bg-transparent text-neutral-11 hover:bg-neutral-2',
                )}
              >
                {code}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-4 border border-border">
          {QUICK_AMOUNTS.map((value) => {
            const selected = fiatAmount === value;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={selected}
                onClick={() => selectAmount(String(value))}
                className={cn(
                  'h-11 truncate border-r border-border px-1 text-1 tabular-nums transition-colors duration-200 last:border-r-0',
                  selected
                    ? 'bg-accent-9 text-accent-contrast'
                    : 'text-foreground hover:bg-neutral-2',
                )}
              >
                {chipMoney.format(value)}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-1" aria-live="polite">
        <span className="craft-meta tracking-[0.14em] uppercase">
          {t('youReceive')}
        </span>
        <p className="craft-page-title text-8 tabular-nums">
          {quote ? hyphaFormat.format(Number(quote.hyphaAmount)) : '—'}
          <span className="ms-2 text-2 text-neutral-11">{t('hypha')}</span>
        </p>
        {rateBlocked ? (
          <p className="craft-meta" role="status">
            {eurRateError ? t('rateUnavailable') : t('updatingRate')}
          </p>
        ) : null}
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="craft-meta tracking-[0.14em] uppercase">
          {t('payWith')}
        </legend>
        <div
          className="divide-y divide-border border border-border"
          role="radiogroup"
          aria-label={t('payWith')}
        >
          <PayRow
            selected={method === 'card'}
            title={t('card')}
            detail={t('cardDetail')}
            logos={<CardLogos />}
            onSelect={() => selectMethod('card')}
          />
          <PayRow
            selected={method === 'bank'}
            title={t('bank')}
            detail={t('bankDetail', {
              currency: currency === 'eur' ? 'EUR' : 'USD',
            })}
            logos={<BankLogo />}
            onSelect={() => selectMethod('bank')}
          />
          <PayRow
            selected={method === 'crypto'}
            title={t('crypto')}
            detail={t('cryptoDetail')}
            logos={<CryptoLogos />}
            onSelect={() => selectMethod('crypto')}
          />
        </div>
      </fieldset>

      {method === 'bank' && isAuthenticated ? (
        <BankPayment
          loading={accountsLoading}
          unavailable={!spaceSlug || Boolean(accountsError)}
          accounts={bankAccounts}
          amountLabel={fiatAmount != null ? money.format(fiatAmount) : null}
        />
      ) : null}

      {method === 'crypto' && isAuthenticated && address && !cryptoReady ? (
        <CryptoPayment
          address={address}
          copied={copied}
          sendAmount={
            quote && (!balanceKnown || !enoughUsdc) ? quote.usdcAmount : null
          }
          onCopy={() => {
            copyToClipboard(address);
            setCopied(true);
            if (copyTimer.current != null) {
              window.clearTimeout(copyTimer.current);
            }
            copyTimer.current = window.setTimeout(() => setCopied(false), 1600);
          }}
        />
      ) : null}

      {cryptoReady ? (
        <p className="text-2 text-foreground" role="status">
          {t('balance', {
            amount: hyphaFormat.format(usdcBalance ?? 0),
          })}
        </p>
      ) : null}

      {method === 'crypto' && isAuthenticated && !address ? (
        <p className="text-2 text-neutral-11" role="status">
          {t('preparing')}
        </p>
      ) : null}

      {status ? (
        <p className="text-2 text-foreground" role="status">
          {status}
        </p>
      ) : null}

      {showPrimary ? (
        <div className="sticky bottom-0 z-10 -mx-5 mt-auto border-t border-border bg-page-background px-5 py-3 md:static md:mx-0 md:border-0 md:bg-transparent md:px-0 md:py-0">
          <Button
            type="button"
            className="h-12 w-full"
            disabled={primaryDisabled}
            onClick={onPrimary}
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            {isAuthenticated && !address ? t('preparing') : primaryLabel}
          </Button>
        </div>
      ) : null}
    </main>
  );
}

function PayRow({
  selected,
  title,
  detail,
  logos,
  onSelect,
}: {
  selected: boolean;
  title: string;
  detail: string;
  logos: React.ReactNode;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        'flex w-full items-center gap-3 px-3 py-3 text-left transition-colors duration-200',
        selected ? 'bg-neutral-2' : 'bg-transparent hover:bg-neutral-2',
      )}
    >
      <span className="flex shrink-0 items-center">{logos}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-2 text-foreground">{title}</span>
        <span className="mt-0.5 block text-1 text-neutral-11">{detail}</span>
      </span>
      <span
        className={cn(
          'size-3 shrink-0 border border-foreground transition-colors duration-200',
          selected ? 'bg-foreground' : 'bg-transparent',
        )}
        aria-hidden
      />
    </button>
  );
}

function CardLogos() {
  return (
    <span className="flex items-center gap-1">
      <VisaMark />
      <MastercardMark />
    </span>
  );
}

function CryptoLogos() {
  return (
    <span className="flex items-center gap-1">
      <UsdcMark />
      <ExchangeMark id="coinbase" />
      <ExchangeMark id="wirex" />
      <ExchangeMark id="kraken" />
    </span>
  );
}

function VisaMark() {
  return (
    <span className="flex h-6 w-8 shrink-0 overflow-hidden border border-border bg-white">
      <svg aria-hidden viewBox="0 0 48 32" className="h-full w-full">
        <rect width="48" height="32" fill="#1A1F71" />
        <text
          x="24"
          y="21"
          textAnchor="middle"
          fill="#ffffff"
          fontSize="13"
          fontWeight="700"
          fontStyle="italic"
          letterSpacing="0.4"
        >
          VISA
        </text>
      </svg>
    </span>
  );
}

function MastercardMark() {
  return (
    <span className="flex h-6 w-8 shrink-0 overflow-hidden border border-border bg-white">
      <svg aria-hidden viewBox="0 0 48 32" className="h-full w-full">
        <circle cx="20" cy="16" r="8" fill="#EB001B" />
        <circle cx="28" cy="16" r="8" fill="#F79E1B" />
        <path
          d="M24 9.1c1.7 1.5 2.8 3.7 2.8 6.9s-1.1 5.4-2.8 6.9c-1.7-1.5-2.8-3.7-2.8-6.9s1.1-5.4 2.8-6.9z"
          fill="#FF5F00"
        />
      </svg>
    </span>
  );
}

function BankLogo() {
  return (
    <svg aria-hidden viewBox="0 0 32 32" className="size-6">
      <rect width="32" height="32" fill="#0E2A47" />
      <path fill="#ffffff" d="M16 6 26 12H6L16 6Z" />
      <path
        fill="#ffffff"
        d="M7 14h3v9H7zm7.5 0h3v9h-3zM22 14h3v9h-3zM6 24h20v2H6z"
      />
    </svg>
  );
}

function UsdcMark() {
  return (
    <svg aria-hidden viewBox="0 0 32 32" className="size-6">
      <circle cx="16" cy="16" r="16" fill="#2775CA" />
      <circle
        cx="16"
        cy="16"
        r="11"
        fill="none"
        stroke="#ffffff"
        strokeWidth="1.2"
      />
      <text
        x="16"
        y="21"
        textAnchor="middle"
        fill="#ffffff"
        fontSize="14"
        fontWeight="700"
      >
        $
      </text>
    </svg>
  );
}

function BankPayment({
  loading,
  unavailable,
  accounts,
  amountLabel,
}: {
  loading: boolean;
  unavailable: boolean;
  accounts: BankVirtualAccountPublic[];
  amountLabel: string | null;
}) {
  const t = useTranslations('BuyHypha');

  if (loading && accounts.length === 0) {
    return (
      <p className="text-2 text-neutral-11" role="status">
        {t('bankLoading')}
      </p>
    );
  }
  if (unavailable || accounts.length === 0) {
    return <p className="text-2 text-neutral-11">{t('bankUnavailable')}</p>;
  }

  return (
    <div className="flex flex-col gap-4">
      {amountLabel ? (
        <p className="text-2 text-foreground">
          {t('bankToAccount', { amount: amountLabel })}
        </p>
      ) : null}
      <p className="text-2 text-neutral-11">{t('bankNote')}</p>
      {accounts.map((account) => (
        <DepositInstructionsPanel key={account.id} account={account} />
      ))}
    </div>
  );
}

function CryptoPayment({
  address,
  copied,
  sendAmount,
  onCopy,
}: {
  address: string;
  copied: boolean;
  sendAmount: string | null;
  onCopy: () => void;
}) {
  const t = useTranslations('BuyHypha');
  const tFund = useTranslations('MyWallet.fundSpace.details');
  const shortAddress = `${address.slice(0, 6)}...${address.slice(-4)}`;

  return (
    <div className="flex flex-col items-center gap-5 border border-border px-4 py-5">
      {sendAmount ? (
        <p className="text-center text-2 text-foreground">
          {t('sendUsdc', { amount: sendAmount })}
        </p>
      ) : null}
      <div className="border border-border bg-white p-4">
        <QRCodeSVG
          value={address}
          size={180}
          bgColor="#ffffff"
          fgColor="#111111"
          level="M"
          aria-label={t('cryptoAddress')}
        />
      </div>
      <button
        type="button"
        onClick={onCopy}
        className="flex w-full items-center justify-between gap-3 text-left transition-colors duration-200 hover:bg-neutral-2"
      >
        <span className="min-w-0">
          <span className="block text-1 text-neutral-11">
            {t('cryptoAddress')}
          </span>
          <span className="block truncate font-mono text-2 text-foreground">
            {shortAddress}
          </span>
        </span>
        <span className="flex size-10 shrink-0 items-center justify-center text-foreground">
          {copied ? (
            <Check className="size-4" aria-hidden />
          ) : (
            <Copy className="size-4" aria-hidden />
          )}
          <span className="sr-only">
            {copied ? tFund('copied') : tFund('copy')}
          </span>
        </span>
      </button>
      <p className="text-center text-1 text-neutral-11">{tFund('baseOnly')}</p>
      <div className="grid w-full grid-cols-3 border border-border">
        {EXCHANGE_LINKS.map((link) => (
          <a
            key={link.id}
            href={link.href}
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-16 flex-col items-center justify-center gap-1.5 border-r border-border text-foreground transition-colors duration-200 last:border-r-0 hover:bg-neutral-2"
          >
            <ExchangeMark id={link.id} />
            <span className="text-1">{link.label}</span>
          </a>
        ))}
      </div>
    </div>
  );
}

export function BuyAccountButton() {
  const t = useTranslations('Navigation');
  const { isAuthenticated, isLoading, login, logout, user } =
    useAuthentication();
  const { person, isLoading: profileLoading } = useMe();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted || isLoading) {
    return <span className="size-9" aria-hidden />;
  }

  if (!isAuthenticated) {
    return (
      <div className="flex items-center gap-2">
        <Button
          type="button"
          className="h-10 px-4"
          onClick={() => {
            void login();
          }}
        >
          {t('signIn')}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="hidden h-10 px-4 sm:inline-flex"
          onClick={() => {
            void login();
          }}
        >
          {t('getStarted')}
        </Button>
      </div>
    );
  }

  const profileName = [person?.name, person?.surname]
    .filter(Boolean)
    .join(' ')
    .trim();
  const label = user?.email ?? shortWallet(user?.wallet?.address);
  const avatarName = profileName || label || undefined;

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={t('openProfileMenu')}
          aria-haspopup="menu"
          className="flex h-[36px] items-center gap-2 pe-2 text-foreground transition-colors duration-200 hover:bg-neutral-2"
        >
          <PersonAvatar
            size="toolbar"
            shape="square"
            avatarSrc={person?.avatarUrl}
            userName={avatarName}
            isLoading={profileLoading && !person}
            showPresence={false}
          />
          {label ? (
            <span className="hidden max-w-36 truncate text-1 sm:inline">
              {label}
            </span>
          ) : null}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={6}
        className="min-w-44 rounded-none"
      >
        {label || person?.avatarUrl ? (
          <div className="flex items-center gap-2 px-2 py-2">
            <PersonAvatar
              size="sm"
              shape="square"
              avatarSrc={person?.avatarUrl}
              userName={avatarName}
              showPresence={false}
            />
            {label ? (
              <p className="min-w-0 truncate text-1 text-neutral-11">{label}</p>
            ) : null}
          </div>
        ) : null}
        <DropdownMenuItem
          onClick={() => {
            void logout(false);
          }}
        >
          <LogOut aria-hidden />
          {t('logout')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function shortWallet(address: string | undefined) {
  if (!address) return null;
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

export function BuyThemeToggle() {
  const t = useTranslations('Navigation');
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const dark = resolvedTheme === 'dark';

  return (
    <button
      type="button"
      aria-label={dark ? t('switchToLightMode') : t('switchToDarkMode')}
      className="flex size-9 items-center justify-center text-neutral-11 transition-colors duration-200 hover:bg-neutral-2 hover:text-foreground"
      onClick={() => setTheme(dark ? 'light' : 'dark')}
    >
      {mounted ? (
        dark ? (
          <Sun className="size-4" strokeWidth={1.5} aria-hidden />
        ) : (
          <Moon className="size-4" strokeWidth={1.5} aria-hidden />
        )
      ) : (
        <span className="size-4" aria-hidden />
      )}
    </button>
  );
}

function ExchangeMark({ id }: { id: (typeof EXCHANGE_LINKS)[number]['id'] }) {
  if (id === 'coinbase') {
    return (
      <svg aria-hidden viewBox="0 0 20 20" className="size-6">
        <circle cx="10" cy="10" r="10" fill="#0052FF" />
        <circle cx="10" cy="10" r="4.2" fill="white" />
      </svg>
    );
  }

  if (id === 'wirex') {
    return (
      <svg aria-hidden viewBox="0 0 20 20" className="size-6">
        <rect width="20" height="20" fill="#1973F6" />
        <path
          d="M4.2 5.4H7.2L10 9.1L12.8 5.4H15.8L11.7 10L15.8 14.6H12.8L10 10.9L7.2 14.6H4.2L8.3 10L4.2 5.4Z"
          fill="white"
        />
      </svg>
    );
  }

  return (
    <svg aria-hidden viewBox="0 0 20 20" className="size-6">
      <rect width="20" height="20" fill="#5741D9" />
      <path
        d="M4 6.2C4 5.3 4.7 4.6 5.6 4.6H14.4C15.3 4.6 16 5.3 16 6.2V9.2C16 10.1 15.3 10.8 14.4 10.8H5.6C4.7 10.8 4 10.1 4 9.2V6.2Z"
        fill="white"
      />
      <circle cx="7.2" cy="14.4" r="1.6" fill="white" />
      <circle cx="12.8" cy="14.4" r="1.6" fill="white" />
    </svg>
  );
}

function describePurchaseError(error: unknown, fallback: string) {
  if (!(error instanceof Error)) return fallback;
  if (error.message.toLowerCase().includes('user rejected')) return null;
  const match = error.message.match(/Execution reverted with reason: (.*?)\./);
  const reason =
    match?.[1] != null ? extractRevertReason(match[1]) : error.message;
  if (isInsufficientBalanceErrorMessage(reason)) return 'insufficient';
  if (isBlockchainErrorMessage(reason)) return reason;
  return fallback;
}
