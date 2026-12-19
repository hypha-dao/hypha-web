'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Info, Loader2 } from 'lucide-react';
import {
  useJwt,
  useMe,
  useTransferTokensMutation,
} from '@hypha-platform/core/client';
import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  Input,
  Label,
} from '@hypha-platform/ui';
import { MemberHomeSendTokensWidget } from '../../people/components/member-home-chat-widgets';
import { DepositInstructionsPanel } from '../../banking/components/deposit-instructions-fields';
import { BankRailActionPicker } from '../../banking/components/bank-rail-action-picker';
import { getDefaultBankCurrencyCodes } from '../../banking/bank-currency-display';
import type { BankCurrencyCode } from '../../banking/bank-currency-display';
import {
  getAvailableAddAccountRailOptions,
  hasApprovedBankCurrencies,
  isBankRailSelectable,
} from '../../banking/banking-ui';
import {
  useBankCustomerStatus,
  useOpenBankVerification,
  useProvisionVirtualAccount,
  useRequestBankOnboarding,
  useVirtualAccounts,
} from '../../banking/hooks';
import { useUserAssets } from '../../treasury/hooks/use-user-assets';
import {
  formatTokenAmount,
  isFiatStablecoinAddress,
} from './space-wallet-model';
import { WalletQrScanButton } from './wallet-qr-scan-button';
import { signerErrorMessage } from './signer-error';
import type { WalletPaymentQr } from '../payment-qr';

type DialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  personSlug: string;
};

type TransferDialogProps = DialogProps & {
  /**
   * The transfer by address only, for a delivery that offers the wallet's
   * on-chain transfers and nothing else: Send takes a typed or scanned
   * address (no directory, no memo, no top-up links), Withdraw has no bank
   * choice. Every transfer is also refused unless the signing wallet is the
   * wallet on the person's profile. Off by default (the main app).
   */
  addressOnly?: boolean;
};

function WalletDialog({
  open,
  onOpenChange,
  title,
  children,
  wide,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={
          wide
            ? 'max-h-[85vh] overflow-y-auto sm:max-w-2xl'
            : 'max-h-[85vh] overflow-y-auto sm:max-w-md'
        }
      >
        <DialogTitle className="pr-8 text-3">{title}</DialogTitle>
        {children}
      </DialogContent>
    </Dialog>
  );
}

function Choice({
  title,
  body,
  onClick,
  disabled,
}: {
  title: string;
  body: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      className="craft-card flex flex-col gap-1 p-4 text-left hover:bg-neutral-2 disabled:cursor-not-allowed disabled:opacity-50"
      onClick={onClick}
    >
      <span className="text-2 font-medium">{title}</span>
      <span className="text-1 text-neutral-11">{body}</span>
    </button>
  );
}

function BackButton({ onClick }: { onClick: () => void }) {
  const t = useTranslations('SpaceWallet');
  return (
    <button
      type="button"
      className="self-start text-1 text-neutral-11 underline-offset-2 hover:underline"
      onClick={onClick}
    >
      {t('back')}
    </button>
  );
}

function BankDetailsForm({
  personSlug,
  initialName,
  initialEmail,
  onDone,
}: {
  personSlug: string;
  initialName: string;
  initialEmail: string;
  onDone: () => void;
}) {
  const t = useTranslations('SpaceWallet');
  const basePath = `/api/v1/people/${personSlug}/banking`;
  const { refresh } = useBankCustomerStatus({ basePath });
  const { requestOnboarding, isSubmitting, error } = useRequestBankOnboarding({
    basePath,
  });
  const [name, setName] = useState(initialName);
  const [email, setEmail] = useState(initialEmail);
  const missing = !name.trim() || !email.trim();

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (missing) return;
        void (async () => {
          try {
            await requestOnboarding({
              legalName: name.trim(),
              contactEmail: email.trim(),
              requestedRails: getDefaultBankCurrencyCodes(),
            });
            // No link to open here: the contact confirms by email and accepts the terms first.
            await refresh();
            onDone();
          } catch {
            // The hook keeps the message.
          }
        })();
      }}
    >
      <div className="flex flex-col gap-1">
        <Label htmlFor="bank-name">{t('bankName')}</Label>
        <Input
          id="bank-name"
          value={name}
          autoComplete="name"
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="bank-email">{t('bankEmail')}</Label>
        <Input
          id="bank-email"
          type="email"
          value={email}
          autoComplete="email"
          onChange={(event) => setEmail(event.target.value)}
        />
      </div>
      {missing ? (
        <p className="text-1 text-neutral-11">{t('bankMissingName')}</p>
      ) : null}
      {error ? <p className="text-1 text-error-11">{error}</p> : null}
      <Button
        type="submit"
        disabled={isSubmitting || missing}
        className="w-full"
      >
        {isSubmitting ? t('bankLoading') : t('bankContinue')}
      </Button>
    </form>
  );
}

function VirtualBankAccountFlow({ personSlug }: { personSlug: string }) {
  const t = useTranslations('SpaceWallet');
  const { person } = useMe();
  const basePath = `/api/v1/people/${personSlug}/banking`;
  const { status, isLoading, isError, isRefreshing, refresh } =
    useBankCustomerStatus({
      basePath,
    });
  const openVerification = useOpenBankVerification({ basePath });
  const [verificationFailed, setVerificationFailed] = useState(false);
  const openBankVerification = async (
    current: Parameters<typeof openVerification>[0],
  ) => {
    setVerificationFailed(false);
    if ((await openVerification(current)) === 'failed') {
      setVerificationFailed(true);
    }
  };
  const approved = Boolean(status && hasApprovedBankCurrencies(status));
  const {
    accounts,
    isLoading: accountsLoading,
    error: accountsError,
    refresh: refreshAccounts,
  } = useVirtualAccounts({ basePath, enabled: approved });
  const {
    createAccount,
    creatingCurrency,
    error: createError,
  } = useProvisionVirtualAccount({ basePath });
  const [editing, setEditing] = useState(false);

  const options = useMemo(
    () =>
      status && approved
        ? getAvailableAddAccountRailOptions(status, accounts)
        : [],
    [accounts, approved, status],
  );
  const pickerOptions = useMemo(
    () =>
      options.map((option) => ({
        id: option.railKey,
        currency: option.currency as BankCurrencyCode,
        endorsement: option.endorsement,
        operationalStatus: option.operationalStatus,
        destinationCurrencies: option.destinationCurrencies,
        defaultDestinationCurrency: option.defaultDestinationCurrency,
      })),
    [options],
  );
  const defaultOption =
    pickerOptions.find((option) =>
      isBankRailSelectable(option.operationalStatus),
    ) ?? pickerOptions[0];
  const defaultId = defaultOption?.id ?? '';
  const defaultDestination =
    defaultOption?.defaultDestinationCurrency ??
    defaultOption?.destinationCurrencies[0] ??
    'usdc';
  const [selectedId, setSelectedId] = useState(defaultId);
  const [destinationCurrency, setDestinationCurrency] =
    useState(defaultDestination);

  useEffect(() => {
    setSelectedId(defaultId);
    setDestinationCurrency(defaultDestination);
  }, [defaultDestination, defaultId]);

  const legalName = [person?.name, person?.surname].filter(Boolean).join(' ');
  const email = person?.email?.trim() ?? '';

  if (isLoading && status == null && !isError) {
    return (
      <p className="flex items-center gap-2 text-1 text-neutral-11">
        <Loader2 className="size-4 animate-spin" aria-hidden />
        {t('bankLoading')}
      </p>
    );
  }

  if (isError && status == null) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-1 text-neutral-11">{t('bankStatusFailed')}</p>
        <Button
          type="button"
          variant="outline"
          colorVariant="neutral"
          disabled={isRefreshing}
          onClick={() => {
            void refresh();
          }}
        >
          {isRefreshing ? t('bankLoading') : t('bankRefresh')}
        </Button>
      </div>
    );
  }

  if (!status || editing) {
    return (
      <BankDetailsForm
        personSlug={personSlug}
        initialName={legalName}
        initialEmail={email}
        onDone={() => setEditing(false)}
      />
    );
  }

  if (status.pendingEmailConfirmation) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-2">{t('bankCheckEmail')}</p>
        <Button
          type="button"
          variant="outline"
          colorVariant="neutral"
          onClick={() => setEditing(true)}
        >
          {t('bankChangeEmail')}
        </Button>
        <Button
          type="button"
          variant="outline"
          colorVariant="neutral"
          disabled={isRefreshing}
          onClick={() => {
            void refresh();
          }}
        >
          {isRefreshing ? t('bankLoading') : t('bankRefresh')}
        </Button>
      </div>
    );
  }

  if (!approved) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-2">{t('bankVerifying')}</p>
        <Button type="button" onClick={() => void openBankVerification(status)}>
          {t('bankContinueVerification')}
        </Button>
        {verificationFailed ? (
          <p className="text-1 text-error-11">
            {t('bankVerificationLinkFailed')}
          </p>
        ) : null}
        <Button
          type="button"
          variant="outline"
          colorVariant="neutral"
          disabled={isRefreshing}
          onClick={() => {
            void refresh();
          }}
        >
          {isRefreshing ? t('bankLoading') : t('bankRefresh')}
        </Button>
      </div>
    );
  }

  const selected = options.find((option) => option.railKey === selectedId);
  const selectable = Boolean(
    selected && isBankRailSelectable(selected.operationalStatus),
  );

  return (
    <div className="flex flex-col gap-4">
      <p className="text-1 text-neutral-11">{t('bankReady')}</p>
      {accountsLoading ? (
        <p className="text-1 text-neutral-11">{t('bankLoading')}</p>
      ) : accountsError && accounts.length === 0 ? (
        <div className="flex flex-col gap-3">
          <p className="text-1 text-neutral-11">{t('bankAccountsFailed')}</p>
          <Button
            type="button"
            variant="outline"
            colorVariant="neutral"
            onClick={() => {
              void refreshAccounts();
            }}
          >
            {t('bankRefresh')}
          </Button>
        </div>
      ) : (
        accounts.map((account) => (
          <DepositInstructionsPanel key={account.id} account={account} />
        ))
      )}
      {accountsError && accounts.length === 0 ? null : pickerOptions.length >
        0 ? (
        <BankRailActionPicker
          mode="account"
          options={pickerOptions}
          selectedId={selectedId}
          onSelectedIdChange={(id) => {
            setSelectedId(id);
            const next = pickerOptions.find((option) => option.id === id);
            setDestinationCurrency(
              next?.defaultDestinationCurrency ??
                next?.destinationCurrencies[0] ??
                'usdc',
            );
          }}
          destinationCurrency={destinationCurrency}
          onDestinationCurrencyChange={setDestinationCurrency}
          primaryActionLabel={
            selectable
              ? accounts.length > 0
                ? t('bankAddCurrency')
                : t('bankOpen')
              : t('bankContinueVerification')
          }
          alternateActionLabel={t('bankContinueVerification')}
          primaryActionLoading={creatingCurrency != null}
          onPrimaryAction={() => {
            if (!selected || !selectable) {
              void openBankVerification(status);
              return;
            }
            void createAccount(selected.currency as BankCurrencyCode, {
              destinationCurrency,
            })
              .then(() => refreshAccounts())
              .catch(() => undefined);
          }}
        />
      ) : null}
      {createError ? (
        <p className="text-1 text-error-11">{createError}</p>
      ) : null}
      {verificationFailed ? (
        <p className="text-1 text-error-11">
          {t('bankVerificationLinkFailed')}
        </p>
      ) : null}
    </div>
  );
}

export function SendFundsDialog({
  open,
  onOpenChange,
  personSlug,
  addressOnly = false,
}: TransferDialogProps) {
  const t = useTranslations('SpaceWallet');
  const { person } = useMe();
  const name = [person?.name, person?.surname].filter(Boolean).join(' ');
  const [transferPending, setTransferPending] = useState(false);

  return (
    <WalletDialog
      open={open}
      onOpenChange={(next) => {
        // Closing while a wallet signature is in flight would unmount the form
        // that tracks it and let a reopened form submit again.
        if (!next && transferPending) return;
        onOpenChange(next);
      }}
      title={t('sendTitle')}
      wide
    >
      <MemberHomeSendTokensWidget
        personSlug={personSlug}
        hasWallet={Boolean(person?.address)}
        people={[]}
        spaces={[]}
        fallbackName={name || personSlug}
        framed={false}
        onTransferringChange={setTransferPending}
        {...(addressOnly
          ? {
              recipients: 'address' as const,
              memo: false,
              topUp: false,
              checkSigner: true,
            }
          : {})}
      />
    </WalletDialog>
  );
}

export function AddFundsDialog({
  open,
  onOpenChange,
  personSlug,
  onCard,
  canUseCard,
}: DialogProps & { onCard: () => void; canUseCard: boolean }) {
  const t = useTranslations('SpaceWallet');
  const [step, setStep] = useState<'choose' | 'bank'>('choose');

  return (
    <WalletDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setStep('choose');
        onOpenChange(next);
      }}
      title={t('addChooseTitle')}
      wide={step === 'bank'}
    >
      {step === 'choose' ? (
        <div className="flex flex-col gap-2">
          <Choice
            title={t('addCardTitle')}
            body={t('addCardBody')}
            disabled={!canUseCard}
            onClick={() => {
              onOpenChange(false);
              window.setTimeout(onCard, 200);
            }}
          />
          {!canUseCard ? (
            <p className="text-1 text-neutral-11">{t('cardNeedsWallet')}</p>
          ) : null}
          <Choice
            title={t('addBankTitle')}
            body={t('addBankBody')}
            onClick={() => setStep('bank')}
          />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <BackButton onClick={() => setStep('choose')} />
          <VirtualBankAccountFlow personSlug={personSlug} />
        </div>
      )}
    </WalletDialog>
  );
}

const BASE_ADDRESS = /^0x[a-fA-F0-9]{40}$/;

function WithdrawToAddress({
  onTransferringChange,
  checkSigner = false,
}: {
  onTransferringChange?: (pending: boolean) => void;
  /** Refuse unless the signing wallet is the profile's wallet. */
  checkSigner?: boolean;
}) {
  const t = useTranslations('SpaceWallet');
  const locale = useLocale();
  const { person } = useMe();
  const { jwt } = useJwt();
  const {
    assets,
    isLoading,
    error: assetsError,
    manualUpdate: reloadAssets,
  } = useUserAssets({ personSlug: person?.slug });
  const { transferTokens, isTransferring, transferError } =
    useTransferTokensMutation({
      authToken: jwt,
      signerGuard: checkSigner
        ? { profileAddress: person?.address ?? null }
        : undefined,
    });
  const ownAddress = person?.address?.trim() ?? '';
  const stablecoins = assets.filter(
    (asset) =>
      asset.address &&
      asset.value > 0 &&
      isFiatStablecoinAddress(asset.address),
  );
  const [recipient, setRecipient] = useState('');
  const [token, setToken] = useState('');
  const [tokenChosen, setTokenChosen] = useState(false);
  const [amount, setAmount] = useState('');
  const [sent, setSent] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  // A scanned or picked token must stay selected even if holdings refresh.
  const tokenAddress = tokenChosen
    ? token
    : stablecoins.find((asset) => asset.address === token)?.address ??
      stablecoins[0]?.address ??
      '';
  const holding = stablecoins.find((asset) => asset.address === tokenAddress);
  const tokenAvailable = Boolean(holding);
  const chosenMissing = tokenChosen && Boolean(tokenAddress) && !tokenAvailable;
  const showTokenSelect = stablecoins.length > 1 || chosenMissing;
  const parsed = Number(amount);
  const tooMuch =
    holding != null && Number.isFinite(parsed) && parsed > holding.value;
  const recipientTrimmed = recipient.trim();
  const recipientValid = BASE_ADDRESS.test(recipientTrimmed);

  useEffect(() => {
    onTransferringChange?.(isTransferring);
    return () => {
      onTransferringChange?.(false);
    };
  }, [isTransferring, onTransferringChange]);

  if (!BASE_ADDRESS.test(ownAddress)) {
    return <p className="text-1 text-neutral-11">{t('cardNeedsWallet')}</p>;
  }

  if (sent) {
    return <p className="text-2">{t('withdrawSent')}</p>;
  }

  if (!isLoading && assetsError && assets.length === 0) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-1 text-neutral-11">{t('assetsFailed')}</p>
        <Button
          type="button"
          variant="outline"
          colorVariant="neutral"
          onClick={() => {
            void reloadAssets();
          }}
        >
          {t('retry')}
        </Button>
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (
          !recipientValid ||
          !tokenAddress ||
          !tokenAvailable ||
          !Number.isFinite(parsed) ||
          parsed <= 0 ||
          tooMuch
        ) {
          return;
        }
        void (async () => {
          try {
            await transferTokens({
              recipient: recipientTrimmed,
              payouts: [{ amount, token: tokenAddress }],
            });
            setSent(true);
          } catch {
            // transferError is shown below.
          }
        })();
      }}
    >
      <div className="flex items-center gap-3 border border-warning-6 bg-warning-2 px-3 py-2.5 text-2 text-neutral-12">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-full border border-info-8 text-info-11">
          <Info className="size-3" strokeWidth={2} aria-hidden />
        </span>
        <p>{t('baseNetworkNote')}</p>
      </div>
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="withdraw-address">{t('baseAddress')}</Label>
          <WalletQrScanButton
            onScan={(payment: WalletPaymentQr) => {
              const scannedToken = payment.tokenAddress?.toLowerCase();
              const matched = scannedToken
                ? stablecoins.find(
                    (asset) => asset.address?.toLowerCase() === scannedToken,
                  )
                : undefined;
              if (scannedToken && !matched?.address) {
                setScanError(t('scanRejected'));
                return;
              }
              setScanError(null);
              setRecipient(payment.recipient);
              if (matched?.address) {
                setToken(matched.address);
                setTokenChosen(true);
              }
              if (payment.amount != null) setAmount(payment.amount);
            }}
          />
        </div>
        <Input
          id="withdraw-address"
          value={recipient}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          placeholder="0x"
          onChange={(event) => setRecipient(event.target.value)}
        />
        {scanError ? (
          <p className="text-1 text-error-11">{scanError}</p>
        ) : recipientTrimmed && !recipientValid ? (
          <p className="text-1 text-error-11">{t('invalidAddress')}</p>
        ) : (
          <p className="text-1 text-neutral-11">{t('baseAddressHint')}</p>
        )}
        <button
          type="button"
          className="self-start text-1 text-neutral-11 underline-offset-2 hover:underline"
          onClick={() => setRecipient(ownAddress)}
        >
          {t('useYourAddress')}
        </button>
      </div>
      {showTokenSelect ? (
        <div className="flex flex-col gap-1">
          <Label htmlFor="withdraw-token">{t('token')}</Label>
          <select
            id="withdraw-token"
            className="h-10 border border-border bg-background px-3 text-2"
            value={tokenAvailable ? tokenAddress : ''}
            onChange={(event) => {
              setToken(event.target.value);
              setTokenChosen(true);
            }}
          >
            {chosenMissing ? (
              <option value="" disabled>
                {t('withdrawTokenGone')}
              </option>
            ) : null}
            {stablecoins.map((asset) => (
              <option key={asset.address} value={asset.address}>
                {asset.symbol} · {formatTokenAmount(asset.value, locale)}
              </option>
            ))}
          </select>
          {chosenMissing ? (
            <p className="text-1 text-error-11">{t('withdrawTokenGone')}</p>
          ) : null}
        </div>
      ) : stablecoins.length === 1 ? (
        <p className="text-1 text-neutral-11">
          {stablecoins[0]?.symbol} ·{' '}
          {formatTokenAmount(stablecoins[0]?.value ?? 0, locale)}
        </p>
      ) : isLoading ? null : (
        <p className="text-1 text-neutral-11">{t('noStablecoins')}</p>
      )}
      <div className="flex flex-col gap-1">
        <Label htmlFor="withdraw-amount">{t('amount')}</Label>
        <Input
          id="withdraw-amount"
          inputMode="decimal"
          value={amount}
          onChange={(event) => {
            // Typing an amount pins the token shown, so a holdings refresh
            // cannot move the amount to another token.
            if (!tokenChosen && tokenAddress) {
              setToken(tokenAddress);
              setTokenChosen(true);
            }
            setAmount(event.target.value.replace(',', '.'));
          }}
        />
        {chosenMissing ? null : tooMuch ? (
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
        disabled={
          isTransferring ||
          !recipientValid ||
          !tokenAddress ||
          !tokenAvailable ||
          !Number.isFinite(parsed) ||
          parsed <= 0 ||
          tooMuch
        }
        className="w-full"
      >
        {isTransferring ? t('bankLoading') : t('confirmWithdraw')}
      </Button>
    </form>
  );
}

export function WithdrawFundsDialog({
  open,
  onOpenChange,
  personSlug,
  addressOnly = false,
}: TransferDialogProps) {
  const t = useTranslations('SpaceWallet');
  // By address only: the address form is the whole dialog (no bank choice).
  const firstStep = addressOnly ? 'address' : 'choose';
  const [step, setStep] = useState<'choose' | 'address' | 'bank'>(firstStep);
  const [transferPending, setTransferPending] = useState(false);

  return (
    <WalletDialog
      open={open}
      onOpenChange={(next) => {
        // Closing while a wallet signature is in flight would remount the form
        // and let a second submit race the first writeContract.
        if (!next && transferPending) return;
        if (!next) setStep(firstStep);
        onOpenChange(next);
      }}
      title={
        step === 'address' ? t('confirmWithdraw') : t('withdrawChooseTitle')
      }
      wide={step === 'bank'}
    >
      {step === 'choose' ? (
        <div className="flex flex-col gap-2">
          <Choice
            title={t('withdrawAddressTitle')}
            body={t('withdrawAddressBody')}
            onClick={() => setStep('address')}
          />
          <Choice
            title={t('withdrawBankTitle')}
            body={t('withdrawBankBody')}
            onClick={() => setStep('bank')}
          />
        </div>
      ) : null}
      {/* Keep the address form mounted so a pending transfer is not reset by Back. */}
      <div className={step === 'address' ? 'flex flex-col gap-4' : 'hidden'}>
        {addressOnly ? null : (
          <BackButton
            onClick={() => {
              if (transferPending) return;
              setStep('choose');
            }}
          />
        )}
        <WithdrawToAddress
          onTransferringChange={setTransferPending}
          checkSigner={addressOnly}
        />
      </div>
      {step === 'bank' && !addressOnly ? (
        <div className="flex flex-col gap-4">
          <BackButton onClick={() => setStep('choose')} />
          <VirtualBankAccountFlow personSlug={personSlug} />
        </div>
      ) : null}
    </WalletDialog>
  );
}
