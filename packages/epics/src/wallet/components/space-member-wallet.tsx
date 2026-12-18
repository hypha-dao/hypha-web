'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { QRCodeSVG } from 'qrcode.react';
import { ArrowUpFromLine, Landmark, Plus } from 'lucide-react';
import { useAuthentication } from '@hypha-platform/authentication';
import {
  bankQrPayload,
  getEnergyCommunityTokensForSpace,
  useJwt,
  useMe,
  useSpaceBySlug,
  useSpaceDetailsWeb3Rpc,
  useTransferTokensMutation,
  type MemberEnergyBankPay,
} from '@hypha-platform/core/client';
import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  Input,
  Label,
} from '@hypha-platform/ui';
import { cn, copyToClipboard } from '@hypha-platform/ui-utils';
import { useWalletTransfersEnabled } from '../../common/action-capabilities';
import { useSpaceMenuLabel } from '../../common/use-named-space-screen';
import { useMemberEnergyCommunities } from '../../people/components/member-home-energy-panel';
import { SpaceAccessDenied } from '../../spaces/components/space-access-denied';
import { UserSpaceState } from '../../spaces/hooks/use-user-space-state.web3.rpc';
import { useDisplayCurrency } from '../../treasury/hooks/use-display-currency';
import { useFundWallet } from '../../treasury/hooks/use-fund-wallet';
import {
  useSpaceEnergy,
  type SpaceEnergySource,
} from '../../treasury/hooks/use-space-energy';
import { useTokens } from '../../treasury/hooks/use-tokens';
import { useUserAssets } from '../../treasury/hooks/use-user-assets';
import {
  AddFundsDialog,
  SendFundsDialog,
  WithdrawFundsDialog,
} from './space-wallet-funds-dialogs';
import {
  balanceOf,
  basePaymentQr,
  collectSpaceIssuedTokens,
  communityPriceEurosPerKwh,
  energyCreditTokens,
  fiatUsdTotal,
  formatTokenAmount,
  groupIssuedTokensByType,
  isFiatStablecoinAddress,
  ownershipFigures,
  supplyOf,
  tokensOfType,
  type SpaceMemberTokenType,
  type WalletHolding,
  type WalletTokenRef,
} from './space-wallet-model';
import { signerErrorMessage } from './signer-error';

type SpaceMemberWalletProps = {
  lang: string;
  spaceSlug: string;
  /**
   * Show the balances only: no Add funds, Send, Withdraw or Pay buttons, none
   * of their dialogs and none of the wallet and funding hooks they use. For a
   * delivery that cannot offer those actions. Off by default (the main app).
   *
   * Where the delivery's capabilities enable wallet transfers (`wallet`, see
   * `useWalletTransfersEnabled`), a read-only wallet still offers its
   * on-chain transfers: Send and Withdraw to an address, and Pay to the
   * Space's treasury. Adding funds, bank flows, the directory of recipients
   * and the Space's bank details stay out, and every transfer is refused
   * unless the signing wallet is the wallet on the person's profile.
   */
  readOnly?: boolean;
};

function formatPercent(value: number, locale: string) {
  return `${new Intl.NumberFormat(locale, {
    maximumFractionDigits: 1,
  }).format(value)}%`;
}

function formatEuros(amount: string | null, locale: string) {
  if (amount == null) return null;
  const value = Number(amount);
  if (!Number.isFinite(value)) return null;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'EUR',
  }).format(value);
}

function WalletNotice({
  message,
  action,
  onAction,
}: {
  message: string;
  action: string;
  onAction: () => void;
}) {
  return (
    <div className="craft-card flex flex-col gap-3 p-5">
      <p className="text-2">{message}</p>
      <Button
        type="button"
        variant="outline"
        colorVariant="neutral"
        onClick={onAction}
      >
        {action}
      </Button>
    </div>
  );
}

function WalletCard({
  label,
  meta,
  children,
  className,
}: {
  label: string;
  meta?: string | null;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('craft-card flex flex-col gap-4 p-5', className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-1 tracking-[0.12em] text-neutral-11 uppercase">
          {label}
        </p>
        {meta ? (
          <p className="text-1 tracking-[0.12em] text-neutral-11 uppercase">
            {meta}
          </p>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function Amount({
  value,
  symbol,
  hint,
}: {
  value: string;
  symbol?: string | null;
  hint?: string | null;
}) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-6 font-medium tabular-nums">{value}</p>
      {symbol ? (
        <p className="text-1 tracking-[0.12em] text-neutral-11 uppercase">
          {symbol}
        </p>
      ) : null}
      {hint ? <p className="text-1 text-neutral-11">{hint}</p> : null}
    </div>
  );
}

function TokenRows({
  tokens,
  holdings,
  locale,
}: {
  tokens: WalletTokenRef[];
  holdings: WalletHolding[];
  locale: string;
}) {
  const t = useTranslations('SpaceWallet');
  return (
    <ul className="flex flex-col gap-2">
      {tokens.map((token) => (
        <li
          key={token.address}
          className="flex items-baseline justify-between gap-3"
        >
          <span className="min-w-0 truncate text-2">
            {token.name || token.symbol || t('energyCredits')}
          </span>
          <span className="shrink-0 text-2 tabular-nums">
            {formatTokenAmount(balanceOf(holdings, token.address), locale)}
            {token.symbol ? ` ${token.symbol}` : ''}
          </span>
        </li>
      ))}
    </ul>
  );
}

function bankLines(bank: MemberEnergyBankPay | null) {
  if (!bank) return [];
  return [
    bank.accountName,
    bank.bankName,
    bank.iban,
    bank.bic,
    bank.accountNumber,
    bank.sortCode,
    bank.routingNumber,
  ].filter((line): line is string => Boolean(line && line.trim()));
}

function payableAddress(value: string | null | undefined) {
  const address = (value ?? '').trim();
  if (!/^0x[a-fA-F0-9]{40}$/.test(address)) return null;
  if (address.toLowerCase() === '0x0000000000000000000000000000000000000000') {
    return null;
  }
  return address;
}

function PayTreasuryForm({
  treasury,
  holdings,
  token,
  amount,
  onTokenChange,
  onAmountChange,
  checkSigner,
  onTransferringChange,
}: {
  treasury: string;
  holdings: WalletHolding[];
  token: string;
  amount: string;
  onTokenChange: (token: string) => void;
  onAmountChange: (amount: string) => void;
  checkSigner: boolean;
  onTransferringChange: (pending: boolean) => void;
}) {
  const t = useTranslations('SpaceWallet');
  const locale = useLocale();
  const { person } = useMe();
  const { jwt } = useJwt();
  const { transferTokens, isTransferring, transferError } =
    useTransferTokensMutation({
      authToken: jwt,
      signerGuard: checkSigner
        ? { profileAddress: person?.address ?? null }
        : undefined,
    });
  const [sent, setSent] = useState(false);
  useEffect(() => {
    onTransferringChange(isTransferring);
    return () => {
      onTransferringChange(false);
    };
  }, [isTransferring, onTransferringChange]);
  const stablecoins = holdings.filter(
    (holding) =>
      holding.address &&
      holding.value > 0 &&
      isFiatStablecoinAddress(holding.address),
  );
  const holding = stablecoins.find((coin) => coin.address === token);
  const parsed = Number(amount);
  const tooMuch =
    holding != null && Number.isFinite(parsed) && parsed > holding.value;
  const payable = holding != null && Number.isFinite(parsed) && parsed > 0;
  const ownAddress = person?.address?.trim() ?? '';

  if (!/^0x[a-fA-F0-9]{40}$/.test(ownAddress)) {
    return <p className="text-1 text-neutral-11">{t('cardNeedsWallet')}</p>;
  }

  if (sent) {
    return <p className="text-2">{t('payWalletSent')}</p>;
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!payable || tooMuch) {
          return;
        }
        void (async () => {
          try {
            await transferTokens({
              recipient: treasury,
              payouts: [{ amount, token }],
            });
            setSent(true);
          } catch {
            // transferError is shown below.
          }
        })();
      }}
    >
      {stablecoins.length > 1 ? (
        <div className="flex flex-col gap-1">
          <Label htmlFor="pay-token">{t('token')}</Label>
          <select
            id="pay-token"
            className="h-10 border border-border bg-background px-3 text-2"
            value={token}
            onChange={(event) => onTokenChange(event.target.value)}
          >
            {stablecoins.map((coin) => (
              <option key={coin.address} value={coin.address}>
                {coin.symbol} · {formatTokenAmount(coin.value, locale)}
              </option>
            ))}
          </select>
        </div>
      ) : stablecoins.length === 1 ? (
        <p className="text-1 text-neutral-11">
          {stablecoins[0]?.symbol} ·{' '}
          {formatTokenAmount(stablecoins[0]?.value ?? 0, locale)}
        </p>
      ) : (
        <p className="text-1 text-neutral-11">{t('payNoFunds')}</p>
      )}
      <div className="flex flex-col gap-1">
        <Label htmlFor="pay-amount">{t('amount')}</Label>
        <Input
          id="pay-amount"
          inputMode="decimal"
          value={amount}
          onChange={(event) =>
            onAmountChange(event.target.value.replace(',', '.'))
          }
        />
        {tooMuch ? (
          <p className="text-1 text-error-11">{t('withdrawTooMuch')}</p>
        ) : null}
      </div>
      {transferError ? (
        <p className="text-1 text-error-11">
          {signerErrorMessage(transferError, t) ??
            (transferError instanceof Error
              ? transferError.message
              : t('withdrawFailed'))}
        </p>
      ) : null}
      <Button
        type="submit"
        disabled={isTransferring || !payable || tooMuch}
        className="w-full"
      >
        {isTransferring ? t('bankLoading') : t('payWithWallet')}
      </Button>
    </form>
  );
}

function PayInvoiceDialog({
  open,
  onOpenChange,
  amountLabel,
  settleAmount,
  billLoading,
  spaceTitle,
  bank,
  treasuryAddress,
  treasuryLoading,
  holdings,
  bankDetails,
  checkSigner,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  amountLabel: string | null;
  settleAmount: string | null;
  billLoading: boolean;
  spaceTitle: string;
  bank: MemberEnergyBankPay | null;
  treasuryAddress: string | null;
  treasuryLoading: boolean;
  holdings: WalletHolding[];
  /** Show the Space's bank account block (lines and bank QR). */
  bankDetails: boolean;
  /** Refuse the treasury transfer unless the signer is the profile's wallet. */
  checkSigner: boolean;
}) {
  const t = useTranslations('SpaceWallet');
  const lines = bankLines(bank);
  const bankAmount =
    settleAmount && /^\d+\.\d{2}$/.test(settleAmount) ? settleAmount : null;
  const beneficiary = bank?.accountName?.trim() || spaceTitle || 'Space';
  const bankQr = bankQrPayload(bank, bankAmount, beneficiary);
  const stablecoins = holdings.filter(
    (holding) =>
      holding.address &&
      holding.value > 0 &&
      isFiatStablecoinAddress(holding.address),
  );
  const defaultToken =
    stablecoins.find((coin) => coin.symbol === 'EURC')?.address ??
    stablecoins[0]?.address ??
    '';
  const euroAmount =
    settleAmount && /^\d+\.\d{2}$/.test(settleAmount) && settleAmount !== '0.00'
      ? settleAmount
      : '';
  const [token, setToken] = useState<string | null>(null);
  // An edited amount, kept with the coin it was typed for.
  const [edit, setEdit] = useState<{ token: string; amount: string } | null>(
    null,
  );
  // A later refresh can drop the selected coin. Fall back to one the member holds.
  const payToken =
    stablecoins.find((coin) => coin.address === token)?.address ?? defaultToken;
  // The bill is denominated in euros. Prefill that number only for EURC.
  const paySymbol = stablecoins.find(
    (coin) => coin.address === payToken,
  )?.symbol;
  const payAmount =
    edit != null && edit.token === payToken
      ? edit.amount
      : paySymbol === 'EURC'
      ? euroAmount
      : '';
  const treasuryQr = basePaymentQr({
    treasury: treasuryAddress,
    token: payToken,
    amount: payAmount,
  });

  const [transferPending, setTransferPending] = useState(false);

  function closeInvoice(next: boolean) {
    // Closing while a wallet signature is in flight would unmount the form
    // that tracks it and let a reopened form submit again.
    if (!next && transferPending) return;
    if (!next) {
      setToken(null);
      setEdit(null);
    }
    onOpenChange(next);
  }

  function changePayToken(next: string) {
    setToken(next);
    // An edited amount belongs to the previous token.
    setEdit(null);
  }

  // Typing an amount pins the coin shown, so a holdings refresh cannot move
  // the amount to another coin.
  function changePayAmount(next: string) {
    setToken(payToken);
    setEdit({ token: payToken, amount: next });
  }

  return (
    <Dialog open={open} onOpenChange={closeInvoice}>
      <DialogContent className="sm:max-w-md">
        <DialogTitle className="pr-8 text-3">{t('payTitle')}</DialogTitle>
        <p className="text-1 text-neutral-11">
          {settleAmount === '0.00'
            ? t('billClear')
            : amountLabel
            ? t('payDue', { amount: amountLabel })
            : billLoading
            ? '…'
            : t('billUnavailable')}
        </p>
        {bankDetails ? (
          <div className="flex flex-col gap-1">
            <p className="text-1 tracking-[0.12em] text-neutral-11 uppercase">
              {t('bankAccount')}
            </p>
            {lines.length > 0 ? (
              lines.map((line) => (
                <button
                  key={line}
                  type="button"
                  className="break-all text-left text-2 underline-offset-2 hover:underline"
                  onClick={() => copyToClipboard(line)}
                >
                  {line}
                </button>
              ))
            ) : (
              <p className="text-1 text-neutral-11">{t('bankMissing')}</p>
            )}
            {!treasuryAddress && !treasuryLoading && bankQr ? (
              <>
                <p className="text-1 text-neutral-11">{t('scanHint')}</p>
                <div className="flex justify-center bg-white p-4">
                  <QRCodeSVG
                    value={bankQr}
                    size={180}
                    bgColor="#ffffff"
                    fgColor="#111111"
                    level="M"
                    title={spaceTitle || t('payTitle')}
                  />
                </div>
              </>
            ) : null}
          </div>
        ) : null}
        <div className="flex flex-col gap-2">
          <p className="text-1 tracking-[0.12em] text-neutral-11 uppercase">
            {t('treasury')}
          </p>
          {spaceTitle ? (
            <p className="text-2 font-medium">{spaceTitle}</p>
          ) : null}
          {treasuryAddress && treasuryQr ? (
            <>
              <p className="text-1 text-neutral-11">{t('treasuryHint')}</p>
              <div className="flex justify-center bg-white p-4">
                <QRCodeSVG
                  value={treasuryQr}
                  size={180}
                  bgColor="#ffffff"
                  fgColor="#111111"
                  level="M"
                  title={spaceTitle || t('payTitle')}
                />
              </div>
              <button
                type="button"
                className="break-all text-left text-1 text-neutral-11 underline-offset-2 hover:underline"
                onClick={() => copyToClipboard(treasuryAddress)}
              >
                {treasuryAddress}
              </button>
              <PayTreasuryForm
                treasury={treasuryAddress}
                holdings={holdings}
                token={payToken}
                amount={payAmount}
                onTokenChange={changePayToken}
                onAmountChange={changePayAmount}
                checkSigner={checkSigner}
                onTransferringChange={setTransferPending}
              />
            </>
          ) : treasuryLoading ? (
            <p className="text-1 text-neutral-11">{t('treasuryLoading')}</p>
          ) : (
            <p className="text-1 text-neutral-11">{t('treasuryMissing')}</p>
          )}
        </div>
        <Button
          type="button"
          variant="outline"
          colorVariant="neutral"
          onClick={() => closeInvoice(false)}
        >
          {t('cancel')}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

export function SpaceMemberWallet({
  spaceSlug,
  readOnly = false,
}: SpaceMemberWalletProps) {
  const t = useTranslations('SpaceWallet');
  const walletTransfers = useWalletTransfersEnabled();
  // Read-only, with the on-chain transfers lifted by the delivery's
  // capabilities (see `readOnly`).
  const transfersOnly = readOnly && walletTransfers;
  const canTransfer = !readOnly || transfersOnly;
  const screenTitle = useSpaceMenuLabel(spaceSlug, 'wallet');
  const tTypes = useTranslations('AgreementFlow');
  const locale = useLocale();
  const { isAuthenticated, isLoading: isAuthLoading } = useAuthentication();
  const {
    person,
    isLoading: isPersonLoading,
    meError,
    revalidate: revalidateMe,
  } = useMe();
  const { space } = useSpaceBySlug(spaceSlug);
  const { spaceDetails, isLoading: isTreasuryLoading } = useSpaceDetailsWeb3Rpc(
    { spaceId: space?.web3SpaceId },
  );
  const { data: energy } = useSpaceEnergy(spaceSlug);
  const {
    tokens: catalogue,
    isLoading: isCatalogueLoading,
    error: catalogueError,
    revalidateTokens,
  } = useTokens({
    spaceSlug,
  });
  const {
    assets,
    isLoading: isAssetsLoading,
    error: assetsError,
    incomplete: assetsIncomplete,
    hasCompleteSnapshot,
    manualUpdate: reloadAssets,
  } = useUserAssets({
    personSlug: person?.slug,
  });
  const fundsUnavailable =
    (Boolean(assetsError) && assets.length === 0) ||
    (assetsIncomplete && !hasCompleteSnapshot);
  const {
    communities,
    isLoading: isBillLoading,
    error: billError,
    refresh: refreshBill,
  } = useMemberEnergyCommunities(person?.slug);
  const { formatFromUsd } = useDisplayCurrency();
  const fundAddress = person?.address as `0x${string}` | undefined;
  const [payOpen, setPayOpen] = useState(false);
  const [fundsDialog, setFundsDialog] = useState<
    'add' | 'send' | 'withdraw' | null
  >(null);

  const energyEnabled = energy?.enabled === true;
  const memberTokens = useMemo(
    () =>
      assets.flatMap((asset) => {
        if (!asset.address) return [];
        return [
          {
            holding: {
              address: asset.address,
              symbol: asset.symbol,
              value: asset.value,
              usdEqual: asset.usdEqual,
              supplyTotal: asset.supply?.total ?? null,
            } satisfies WalletHolding,
            issued: {
              address: asset.address,
              type: asset.type || null,
              name: asset.name,
              symbol: asset.symbol,
              spaceSlug: asset.space?.slug ?? null,
            },
          },
        ];
      }),
    [assets],
  );
  const holdings = useMemo(
    () => memberTokens.map((entry) => entry.holding),
    [memberTokens],
  );
  const issued = useMemo(
    () =>
      collectSpaceIssuedTokens({
        spaceSlug,
        energyTokenAddress: energy?.activation?.energyTokenAddress,
        catalogue: (catalogueError ? [] : catalogue).map((token) => ({
          address: token.address,
          type: token.type,
          name: token.name,
          symbol: token.symbol,
          spaceSlug: token.space?.slug ?? null,
        })),
        energyCommunityTokens: getEnergyCommunityTokensForSpace(spaceSlug).map(
          (token) => ({
            address: token.address,
            type: token.type,
            name: token.name,
            symbol: token.symbol,
          }),
        ),
        heldByMember: memberTokens.map((entry) => entry.issued),
      }),
    [
      catalogue,
      catalogueError,
      energy?.activation?.energyTokenAddress,
      memberTokens,
      spaceSlug,
    ],
  );

  if (!isAuthLoading && !isAuthenticated) {
    return <SpaceAccessDenied userState={UserSpaceState.NOT_LOGGED_IN} />;
  }

  if (meError && !person?.slug && !isPersonLoading) {
    return (
      <WalletNotice
        message={t('loadFailed')}
        action={t('retry')}
        onAction={() => {
          void revalidateMe();
        }}
      />
    );
  }

  if (!person?.slug && !isPersonLoading && !isAuthLoading) {
    return <SpaceAccessDenied userState={UserSpaceState.NOT_LOGGED_IN} />;
  }

  // Auth + identity only. Energy, catalogue, and assets stream in so the
  // header and Funds card can paint without waiting on the energy route.
  const waiting = isAuthLoading || isPersonLoading;

  if (waiting || !person?.slug) {
    return (
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="craft-card h-40 animate-pulse bg-neutral-3" />
        <div className="craft-card h-40 animate-pulse bg-neutral-3" />
        <div className="craft-card h-40 animate-pulse bg-neutral-3" />
        <div className="craft-card h-40 animate-pulse bg-neutral-3" />
      </div>
    );
  }

  const community =
    communities.find((entry) => entry.spaceSlug === spaceSlug) ?? null;
  const treasuryAddress =
    payableAddress(community?.treasuryAddress) ??
    payableAddress(spaceDetails?.executor) ??
    null;
  const treasuryLoading =
    treasuryAddress == null && space?.web3SpaceId != null && isTreasuryLoading;
  const openFunds = (dialog: 'add' | 'send' | 'withdraw') => () =>
    setFundsDialog(dialog);
  const assetsPending =
    Boolean(person.slug) && isAssetsLoading && !hasCompleteSnapshot;
  const fundsLabel = assetsPending
    ? '…'
    : fundsUnavailable
    ? '—'
    : formatFromUsd(fiatUsdTotal(holdings));

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-2">
        <p className="text-1 tracking-[0.12em] text-neutral-11 uppercase">
          {t('eyebrow')}
        </p>
        <h1 className="craft-page-title text-6 font-medium">{screenTitle}</h1>
      </header>
      {assetsError || assetsIncomplete ? (
        <WalletNotice
          message={t('assetsFailed')}
          action={t('retry')}
          onAction={() => {
            void reloadAssets();
          }}
        />
      ) : null}
      {billError ? (
        <WalletNotice
          message={t('billFailed')}
          action={t('retry')}
          onAction={() => {
            void refreshBill();
          }}
        />
      ) : null}
      {catalogueError ? (
        <WalletNotice
          message={t('catalogueFailed')}
          action={t('retry')}
          onAction={() => {
            void revalidateTokens();
          }}
        />
      ) : null}
      {energyEnabled ? (
        <EnergyWallet
          issued={issued}
          holdings={holdings}
          energyTokenAddress={energy?.activation?.energyTokenAddress}
          sources={energy?.sources}
          locale={locale}
          fundsLabel={fundsLabel}
          billAmount={community?.settleAmount ?? null}
          billLoading={isBillLoading}
          onAdd={readOnly ? undefined : openFunds('add')}
          onSend={canTransfer ? openFunds('send') : undefined}
          onWithdraw={canTransfer ? openFunds('withdraw') : undefined}
          canPay={canTransfer}
          bankDetails={!readOnly}
          checkSigner={transfersOnly}
          spaceTitle={space?.title || community?.spaceTitle || spaceSlug}
          bank={community?.bank ?? null}
          treasuryAddress={treasuryAddress}
          treasuryLoading={treasuryLoading}
          payOpen={payOpen}
          onPayOpenChange={setPayOpen}
        />
      ) : (
        <TokenTypeWallet
          issued={issued}
          holdings={holdings}
          locale={locale}
          fundsLabel={fundsLabel}
          onAdd={readOnly ? undefined : openFunds('add')}
          onSend={canTransfer ? openFunds('send') : undefined}
          onWithdraw={canTransfer ? openFunds('withdraw') : undefined}
          catalogueLoading={isCatalogueLoading}
          catalogueFailed={Boolean(catalogueError)}
          typeLabel={(type, part) =>
            tTypes(
              `plugins.issueNewToken.general.tokenTypeOptions.${type}.${part}` as Parameters<
                typeof tTypes
              >[0],
            )
          }
        />
      )}
      {readOnly ? null : (
        <AddFundsWithCard
          open={fundsDialog === 'add'}
          onOpenChange={(open) => setFundsDialog(open ? 'add' : null)}
          personSlug={person.slug}
          address={fundAddress}
        />
      )}
      {canTransfer ? (
        <>
          <SendFundsDialog
            open={fundsDialog === 'send'}
            onOpenChange={(open) => setFundsDialog(open ? 'send' : null)}
            personSlug={person.slug}
            addressOnly={transfersOnly}
          />
          <WithdrawFundsDialog
            open={fundsDialog === 'withdraw'}
            onOpenChange={(open) => setFundsDialog(open ? 'withdraw' : null)}
            personSlug={person.slug}
            addressOnly={transfersOnly}
          />
        </>
      ) : null}
    </div>
  );
}

/**
 * Add funds, with the card on-ramp. The Privy funding hook lives here, not in
 * the wallet, so a read-only wallet never mounts it.
 */
function AddFundsWithCard({
  open,
  onOpenChange,
  personSlug,
  address,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  personSlug: string;
  address: `0x${string}` | undefined;
}) {
  const t = useTranslations('SpaceWallet');
  const { fundWallet } = useFundWallet({
    address,
    title: t('addFunds'),
    subtitle: t('fundsHint'),
  });
  return (
    <AddFundsDialog
      open={open}
      onOpenChange={onOpenChange}
      personSlug={personSlug}
      canUseCard={Boolean(address)}
      onCard={() => {
        void fundWallet();
      }}
    />
  );
}

function EnergyWallet({
  issued,
  holdings,
  energyTokenAddress,
  sources,
  locale,
  fundsLabel,
  billAmount,
  billLoading,
  onAdd,
  onSend,
  onWithdraw,
  canPay,
  bankDetails,
  checkSigner,
  spaceTitle,
  bank,
  treasuryAddress,
  treasuryLoading,
  payOpen,
  onPayOpenChange,
}: {
  issued: WalletTokenRef[];
  holdings: WalletHolding[];
  energyTokenAddress?: string | null;
  sources?: SpaceEnergySource[];
  locale: string;
  fundsLabel: string;
  billAmount: string | null;
  billLoading: boolean;
  onAdd?: () => void;
  onSend?: () => void;
  onWithdraw?: () => void;
  /** Offer Pay invoice (the treasury transfer); otherwise a treasury card. */
  canPay: boolean;
  /** Show the Space's bank details in Pay invoice. */
  bankDetails: boolean;
  /** Refuse the treasury transfer unless the signer is the profile's wallet. */
  checkSigner: boolean;
  spaceTitle: string;
  bank: MemberEnergyBankPay | null;
  treasuryAddress: string | null;
  treasuryLoading: boolean;
  payOpen: boolean;
  onPayOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations('SpaceWallet');
  const credits = energyCreditTokens(issued, energyTokenAddress);
  const ownership = tokensOfType(issued, 'ownership');
  const impact = tokensOfType(issued, 'impact');
  const billLabel = formatEuros(billAmount, locale);
  const billIsClear = billAmount === '0.00';
  const spacePrice = communityPriceEurosPerKwh(sources);
  const spacePriceLabel =
    spacePrice == null
      ? null
      : new Intl.NumberFormat(locale, {
          style: 'currency',
          currency: 'EUR',
          minimumFractionDigits: 2,
          maximumFractionDigits: 4,
        }).format(spacePrice);

  return (
    <>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <WalletCard label={t('energyCredits')} meta={t('balance')}>
          {credits.length > 1 ? (
            <TokenRows tokens={credits} holdings={holdings} locale={locale} />
          ) : (
            <Amount
              value={formatTokenAmount(
                credits[0] ? balanceOf(holdings, credits[0].address) : 0,
                locale,
              )}
              symbol={credits[0]?.symbol}
              hint={t('energyCreditsHint')}
            />
          )}
        </WalletCard>

        <FundsCard
          fundsLabel={fundsLabel}
          onAdd={onAdd}
          onSend={onSend}
          onWithdraw={onWithdraw}
        />

        <WalletCard label={t('bill')} meta={t('toSettle')}>
          <Amount
            value={billLoading && billAmount == null ? '…' : billLabel ?? '—'}
            hint={
              billLabel == null && !billLoading
                ? t('billUnavailable')
                : billIsClear
                ? t('billClear')
                : t('billHint')
            }
          />
          {canPay ? (
            <Button
              type="button"
              variant="outline"
              colorVariant="neutral"
              className="w-full"
              onClick={() => onPayOpenChange(true)}
            >
              {t('payInvoice')}
            </Button>
          ) : null}
        </WalletCard>

        <WalletCard label={t('savings')} meta={t('thisMonth')}>
          <Amount value="—" hint={t('savingsUnavailable')} />
          {spacePriceLabel ? (
            <p className="text-1 text-neutral-11">
              {t('savingsPrice', { price: spacePriceLabel })}
            </p>
          ) : null}
        </WalletCard>

        {impact.length > 0 ? (
          <TokenBalanceCard
            label={t('impact')}
            hint={t('impactHint')}
            tokens={impact}
            holdings={holdings}
            locale={locale}
          />
        ) : null}

        {ownership.length > 0 ? (
          <OwnershipCard
            tokens={ownership}
            holdings={holdings}
            locale={locale}
            className="lg:col-span-2"
          />
        ) : null}

        {!canPay ? (
          <TreasuryCard
            spaceTitle={spaceTitle}
            treasuryAddress={treasuryAddress}
            treasuryLoading={treasuryLoading}
          />
        ) : null}
      </div>
      {canPay ? (
        <PayInvoiceDialog
          open={payOpen}
          onOpenChange={onPayOpenChange}
          amountLabel={billLabel}
          settleAmount={billAmount}
          billLoading={billLoading}
          spaceTitle={spaceTitle}
          bank={bank}
          treasuryAddress={treasuryAddress}
          treasuryLoading={treasuryLoading}
          holdings={holdings}
          bankDetails={bankDetails}
          checkSigner={checkSigner}
        />
      ) : null}
    </>
  );
}

/**
 * The treasury address of the Space and the QR of it, to read and copy. No
 * form: used where the wallet cannot send (see `readOnly`).
 */
function TreasuryCard({
  spaceTitle,
  treasuryAddress,
  treasuryLoading,
}: {
  spaceTitle: string;
  treasuryAddress: string | null;
  treasuryLoading: boolean;
}) {
  const t = useTranslations('SpaceWallet');
  const qr = basePaymentQr({
    treasury: treasuryAddress,
    token: '',
    amount: '',
  });
  return (
    <WalletCard label={t('treasury')} meta={spaceTitle}>
      {treasuryAddress && qr ? (
        <>
          <p className="text-1 text-neutral-11">{t('treasuryHint')}</p>
          <div className="flex justify-center bg-white p-4">
            <QRCodeSVG
              value={qr}
              size={180}
              bgColor="#ffffff"
              fgColor="#111111"
              level="M"
              title={spaceTitle || t('treasury')}
            />
          </div>
          <button
            type="button"
            className="break-all text-left text-1 text-neutral-11 underline-offset-2 hover:underline"
            onClick={() => copyToClipboard(treasuryAddress)}
          >
            {treasuryAddress}
          </button>
        </>
      ) : treasuryLoading ? (
        <p className="text-1 text-neutral-11">{t('treasuryLoading')}</p>
      ) : (
        <p className="text-1 text-neutral-11">{t('treasuryMissing')}</p>
      )}
    </WalletCard>
  );
}

function FundsCard({
  fundsLabel,
  onAdd,
  onSend,
  onWithdraw,
}: {
  fundsLabel: string;
  onAdd?: () => void;
  onSend?: () => void;
  onWithdraw?: () => void;
}) {
  const t = useTranslations('SpaceWallet');
  // Each action shows only with its handler; without any (a read-only
  // wallet) the card shows the figure only.
  const actionable = Boolean(onAdd || onSend || onWithdraw);

  return (
    <WalletCard label={t('funds')} meta={t('available')}>
      <Amount value={fundsLabel} hint={t('fundsHint')} />
      {actionable ? (
        <div className="flex flex-col gap-2">
          {onAdd ? (
            <Button type="button" className="w-full" onClick={onAdd}>
              <Plus className="size-3.5" strokeWidth={1.5} aria-hidden />
              {t('addFunds')}
            </Button>
          ) : null}
          <div
            className={cn(
              'grid gap-2',
              onSend && onWithdraw ? 'grid-cols-2' : 'grid-cols-1',
            )}
          >
            {onSend ? (
              <Button
                type="button"
                variant="outline"
                colorVariant="neutral"
                className="w-full"
                onClick={onSend}
              >
                <ArrowUpFromLine
                  className="size-3.5"
                  strokeWidth={1.5}
                  aria-hidden
                />
                {t('sendFunds')}
              </Button>
            ) : null}
            {onWithdraw ? (
              <Button
                type="button"
                variant="outline"
                colorVariant="neutral"
                className="w-full"
                onClick={onWithdraw}
              >
                <Landmark className="size-3.5" strokeWidth={1.5} aria-hidden />
                {t('withdrawFunds')}
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </WalletCard>
  );
}

function TokenBalanceCard({
  label,
  hint,
  tokens,
  holdings,
  locale,
  className,
}: {
  label: string;
  hint: string;
  tokens: WalletTokenRef[];
  holdings: WalletHolding[];
  locale: string;
  className?: string;
}) {
  const t = useTranslations('SpaceWallet');
  const single = tokens.length === 1 ? tokens[0] : null;
  return (
    <WalletCard
      label={label}
      meta={single ? t('balance') : t('issuedCount', { count: tokens.length })}
      className={className}
    >
      {single ? (
        <Amount
          value={formatTokenAmount(balanceOf(holdings, single.address), locale)}
          symbol={single.symbol}
          hint={hint}
        />
      ) : (
        <>
          <TokenRows tokens={tokens} holdings={holdings} locale={locale} />
          <p className="text-1 text-neutral-11">{hint}</p>
        </>
      )}
    </WalletCard>
  );
}

function OwnershipCard({
  tokens,
  holdings,
  locale,
  className,
}: {
  tokens: WalletTokenRef[];
  holdings: WalletHolding[];
  locale: string;
  className?: string;
}) {
  const t = useTranslations('SpaceWallet');
  const single = tokens.length === 1 ? tokens[0] : null;
  const figures = single
    ? ownershipFigures(
        balanceOf(holdings, single.address),
        supplyOf(holdings, single.address),
      )
    : null;

  return (
    <WalletCard
      label={t('ownership')}
      meta={
        figures?.percent != null
          ? formatPercent(figures.percent, locale)
          : t('balance')
      }
      className={className}
    >
      {single && figures ? (
        <div className="flex flex-col gap-1">
          <p className="text-6 font-medium tabular-nums">
            {formatTokenAmount(figures.owned, locale)}
          </p>
          {single.symbol ? (
            <p className="text-1 tracking-[0.12em] text-neutral-11 uppercase">
              {single.symbol}
            </p>
          ) : null}
          {figures.total != null ? (
            <p className="text-1 text-neutral-11">
              {t('ownedOf', {
                owned: formatTokenAmount(figures.owned, locale),
                total: formatTokenAmount(figures.total, locale),
              })}
            </p>
          ) : null}
          {figures.percent != null ? (
            <p className="text-1 text-neutral-11">
              {t('ownershipShare', {
                percent: formatPercent(figures.percent, locale),
              })}
            </p>
          ) : (
            <p className="text-1 text-neutral-11">{t('ownershipHint')}</p>
          )}
        </div>
      ) : (
        <TokenRows tokens={tokens} holdings={holdings} locale={locale} />
      )}
    </WalletCard>
  );
}

function TokenTypeWallet({
  issued,
  holdings,
  locale,
  fundsLabel,
  onAdd,
  onSend,
  onWithdraw,
  catalogueLoading,
  catalogueFailed,
  typeLabel,
}: {
  issued: WalletTokenRef[];
  holdings: WalletHolding[];
  locale: string;
  fundsLabel: string;
  onAdd?: () => void;
  onSend?: () => void;
  onWithdraw?: () => void;
  catalogueLoading?: boolean;
  catalogueFailed: boolean;
  typeLabel: (
    type: SpaceMemberTokenType,
    part: 'label' | 'description',
  ) => string;
}) {
  const t = useTranslations('SpaceWallet');
  const groups = groupIssuedTokensByType(issued);

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <FundsCard
          fundsLabel={fundsLabel}
          onAdd={onAdd}
          onSend={onSend}
          onWithdraw={onWithdraw}
        />
        {groups.map((group) => (
          <TokenBalanceCard
            key={group.type}
            label={typeLabel(group.type, 'label')}
            hint={typeLabel(group.type, 'description')}
            tokens={group.tokens}
            holdings={holdings}
            locale={locale}
          />
        ))}
        {catalogueLoading && groups.length === 0 ? (
          <div className="craft-card h-40 animate-pulse bg-neutral-3" />
        ) : null}
      </div>
      {groups.length === 0 && !catalogueFailed && !catalogueLoading ? (
        <p className="text-2 text-neutral-11">{t('noTokens')}</p>
      ) : null}
    </div>
  );
}
