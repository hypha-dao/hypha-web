'use client';

import { FC, useCallback, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ActionGate, useActionStatus } from '../../common/action-capabilities';
import {
  useIsDelegate,
  useMe,
  useSpaceBySlug,
  useSpaceDetailsWeb3Rpc,
} from '@hypha-platform/core/client';
import { canConvertToBigInt } from '@hypha-platform/ui-utils';
import { useAuthentication } from '@hypha-platform/authentication';

import { Empty } from '../../common';
import {
  SpaceAccessDenied,
  useSpaceMember,
  UserSpaceState,
} from '../../spaces';
import {
  useBankCustomerStatus,
  useBankTransfers,
  useCreatePayoutAccount,
  useCreateTransfer,
  usePayoutAccounts,
  useProvisionVirtualAccount,
  useRequestBankOnboarding,
  useVirtualAccounts,
} from '../hooks';
import {
  hasAddAccountRailAvailable,
  hasApprovedBankCurrencies,
  isBankVerificationInProgress,
} from '../banking-ui';
import type { BankCurrencyCode } from '../bank-currency-display';
import type { BankPayoutAccountPublic } from '../hooks/types';
import { BankAccountsSection } from './bank-accounts-section';
import { BankingAdvancedDialog } from './banking-advanced-dialog';
import { AddBankCurrencyDialog } from './add-bank-currency-dialog';
import { AddPayoutAccountDialog } from './add-payout-account-dialog';
import { PayoutAccountDetailDialog } from './payout-account-detail-dialog';
import { CreateTransferDialog } from './create-transfer-dialog';
import { BankingInitialSetup } from './banking-initial-setup';
import { BankingPageSkeleton } from './banking-page-skeleton';
import { BankingProviderStatusPanel } from './banking-provider-status-panel';
import { PendingEmailConfirmationCard } from './pending-email-confirmation-card';

type BankingSectionProps = {
  spaceSlug: string;
  web3SpaceId?: number;
};

export const BankingSection: FC<BankingSectionProps> = ({
  spaceSlug,
  web3SpaceId,
}) => {
  const t = useTranslations('BankingTab');
  const tCommon = useTranslations('Common');
  const tNotStarted = useTranslations('BankingTab.notStarted');
  const locale = useLocale();
  const { isAuthenticated } = useAuthentication();
  const bankingStatus = useActionStatus('banking-write');
  const tSpaces = useTranslations('Spaces');
  const { space } = useSpaceBySlug(spaceSlug);
  const { person } = useMe();
  const {
    status,
    isError: isStatusError,
    isLoading: isStatusLoading,
    isRefreshing: isStatusRefreshing,
    refresh,
  } = useBankCustomerStatus({ spaceSlug });

  const hasCustomer = status != null;
  const showBankingListings = hasCustomer && hasApprovedBankCurrencies(status);

  const {
    accounts: virtualAccounts,
    isLoading: virtualAccountsLoading,
    refresh: refreshVirtualAccounts,
  } = useVirtualAccounts({
    spaceSlug,
    enabled: isAuthenticated && showBankingListings,
  });
  const {
    accounts: payoutAccounts,
    isLoading: payoutAccountsLoading,
    refresh: refreshPayoutAccounts,
  } = usePayoutAccounts({
    spaceSlug,
    enabled: isAuthenticated && showBankingListings,
  });
  const {
    transfers,
    isLoading: transfersLoading,
    refresh: refreshTransfers,
  } = useBankTransfers({
    spaceSlug,
    enabled: isAuthenticated && showBankingListings,
  });

  const {
    requestOnboarding,
    isSubmitting: isOnboarding,
    error: onboardingError,
    clearError: clearOnboardingError,
  } = useRequestBankOnboarding({ spaceSlug });

  const {
    createTransfer,
    isCreating: isCreatingTransfer,
    error: createTransferError,
    clearError: clearCreateTransferError,
  } = useCreateTransfer({ spaceSlug });

  const {
    createAccount,
    creatingCurrency,
    error: createAccountError,
    clearError: clearCreateAccountError,
  } = useProvisionVirtualAccount({ spaceSlug });

  const {
    createPayoutAccount,
    isCreating: isCreatingPayoutAccount,
    error: createPayoutAccountError,
    clearError: clearCreatePayoutAccountError,
  } = useCreatePayoutAccount({ spaceSlug });

  const [gearOpen, setGearOpen] = useState(false);
  const [createTransferOpen, setCreateTransferOpen] = useState(false);
  const [addCurrencyDialogOpen, setAddCurrencyDialogOpen] = useState(false);
  const [addPayoutDialogOpen, setAddPayoutDialogOpen] = useState(false);
  const [detailAccount, setDetailAccount] =
    useState<BankPayoutAccountPublic | null>(null);
  /** #2288 — re-shows BankingInitialSetup so the submitter can retype the email and resend. */
  const [showEmailConfirmationResend, setShowEmailConfirmationResend] =
    useState(false);

  const needsProviderStatusRefresh =
    hasCustomer && status != null && !status.approvalRegistered;

  const refreshBankingState = useCallback(async () => {
    const updated = await refresh();
    if (hasApprovedBankCurrencies(updated)) {
      void refreshVirtualAccounts();
      void refreshTransfers();
      void refreshPayoutAccounts();
    }
    return updated;
  }, [
    refresh,
    refreshPayoutAccounts,
    refreshTransfers,
    refreshVirtualAccounts,
  ]);

  const handleGearOpenChange = useCallback(
    (open: boolean) => {
      setGearOpen(open);
      if (open && needsProviderStatusRefresh) {
        void refreshBankingState();
      }
    },
    [needsProviderStatusRefresh, refreshBankingState],
  );

  const resolvedWeb3SpaceId =
    web3SpaceId ??
    (space?.web3SpaceId != null && canConvertToBigInt(space.web3SpaceId)
      ? Number(space.web3SpaceId)
      : undefined);

  const { spaceDetails } = useSpaceDetailsWeb3Rpc({
    spaceId: resolvedWeb3SpaceId,
  });
  const { isMember } = useSpaceMember({ spaceId: resolvedWeb3SpaceId });
  const { isDelegate } = useIsDelegate({ spaceId: resolvedWeb3SpaceId });

  const hasOnChainSpace = resolvedWeb3SpaceId != null;
  const hasTreasuryAddress = Boolean(spaceDetails?.executor);
  const canManage =
    isAuthenticated &&
    (isMember || isDelegate) &&
    hasOnChainSpace &&
    hasTreasuryAddress;

  const blockerMessage =
    !isMember && !isDelegate
      ? tCommon('joinSpaceToUse')
      : !hasOnChainSpace
      ? t('blockers.notOnChain')
      : !hasTreasuryAddress
      ? t('blockers.noTreasury')
      : null;

  const verificationInProgress = isBankVerificationInProgress(status);

  const openVerificationGear = useCallback(() => {
    setGearOpen(true);
    if (needsProviderStatusRefresh) {
      void refreshBankingState();
    }
  }, [needsProviderStatusRefresh, refreshBankingState]);

  const fallbackLegalName = space?.title?.trim() ?? '';
  const fallbackContactEmail = person?.email?.trim() ?? '';

  const canAddAccount = hasAddAccountRailAvailable(status, virtualAccounts);

  const openSpaceAccountDisabled = verificationInProgress || !canAddAccount;
  const openPayoutAccountDisabled = verificationInProgress;

  const openPayoutAccountDisabledReason = verificationInProgress
    ? 'finishVerificationFirst'
    : null;

  const openSpaceAccountDisabledReason = verificationInProgress
    ? 'finishVerificationFirst'
    : !canAddAccount
    ? 'allCurrenciesCovered'
    : null;

  const handleInitialSetupSubmit = useCallback(
    async (input: {
      legalName: string;
      contactEmail: string;
      currencies: BankCurrencyCode[];
    }) => {
      clearOnboardingError();
      await requestOnboarding({
        legalName: input.legalName,
        contactEmail: input.contactEmail,
        requestedRails: input.currencies,
      });
      setShowEmailConfirmationResend(false);
      // No link is opened here: Bridge links are requested on click (terms come first, via the
      // confirmation email), so there is nothing to open after setup.
      await refresh();
    },
    [clearOnboardingError, refresh, requestOnboarding],
  );

  if (isStatusLoading) {
    return <BankingPageSkeleton />;
  }

  if (!isAuthenticated) {
    return <SpaceAccessDenied userState={UserSpaceState.NOT_LOGGED_IN} />;
  }

  // A delivery that cannot perform the banking writes (transfers, onboarding,
  // KYC, payout accounts) shows none of the tools. Live in the main app.
  if (bankingStatus !== 'live') {
    return (
      <Empty>
        <div className="flex flex-col items-center gap-4">
          <p>{tSpaces('accessDeniedReadOnly')}</p>
          <ActionGate
            kind="banking-write"
            fullAppPath={`/${locale}/dho/${spaceSlug}/banking`}
            label={tCommon('openInFullApp')}
          >
            {null}
          </ActionGate>
        </div>
      </Empty>
    );
  }

  if (isStatusError) {
    return (
      <Empty>
        <p>{t('errorFetchStatus')}</p>
      </Empty>
    );
  }

  if (
    !hasCustomer ||
    (status?.pendingEmailConfirmation && showEmailConfirmationResend)
  ) {
    if (!canManage) {
      return (
        <p className="text-2 text-muted-foreground">
          {blockerMessage ?? tNotStarted('description')}
        </p>
      );
    }

    return (
      <BankingInitialSetup
        initialLegalName={fallbackLegalName}
        initialContactEmail={fallbackContactEmail}
        isSubmitting={isOnboarding}
        error={onboardingError}
        onSubmit={handleInitialSetupSubmit}
      />
    );
  }

  if (status?.pendingEmailConfirmation) {
    return (
      <PendingEmailConfirmationCard
        onResend={
          canManage ? () => setShowEmailConfirmationResend(true) : undefined
        }
      />
    );
  }

  if (!showBankingListings) {
    if (!canManage && blockerMessage) {
      return <p className="text-2 text-muted-foreground">{blockerMessage}</p>;
    }

    return (
      <BankingProviderStatusPanel
        spaceSlug={spaceSlug}
        status={status}
        isLoading={false}
        isRefreshing={false}
        canManage={canManage}
        blockerMessage={blockerMessage}
        onRefreshStatus={refreshBankingState}
        showPageHeader
      />
    );
  }

  return (
    <div className="flex w-full flex-col gap-6">
      <BankAccountsSection
        isAuthenticated={isAuthenticated}
        canManage={canManage}
        openSpaceAccountDisabled={openSpaceAccountDisabled}
        openSpaceAccountDisabledReason={openSpaceAccountDisabledReason}
        gearSlot={
          <BankingAdvancedDialog
            spaceSlug={spaceSlug}
            status={status}
            isLoading={false}
            isRefreshing={false}
            canManage={canManage}
            blockerMessage={blockerMessage}
            open={gearOpen}
            onOpenChange={handleGearOpenChange}
            onRefreshStatus={refreshBankingState}
          />
        }
        onOpenSpaceAccount={() => {
          clearCreateAccountError();
          setAddCurrencyDialogOpen(true);
        }}
        onOpenPayoutAccount={() => {
          clearCreatePayoutAccountError();
          setAddPayoutDialogOpen(true);
        }}
        onPayoutAccountClick={(account) => setDetailAccount(account)}
        openPayoutAccountDisabled={openPayoutAccountDisabled}
        openPayoutAccountDisabledReason={openPayoutAccountDisabledReason}
        payoutAccounts={payoutAccounts}
        payoutAccountsLoading={payoutAccountsLoading}
        depositsProps={{
          virtualAccounts,
          virtualAccountsLoading,
          canManage,
        }}
        transfersProps={{
          transfers,
          transfersLoading,
          hasBankCustomer: true,
          canManage,
          newTransferDisabled: verificationInProgress,
          newTransferDisabledReason: verificationInProgress
            ? 'finishVerificationFirst'
            : null,
          onNewTransfer: () => {
            clearCreateTransferError();
            setCreateTransferOpen(true);
          },
        }}
      />

      <CreateTransferDialog
        open={createTransferOpen}
        onOpenChange={setCreateTransferOpen}
        spaceSlug={spaceSlug}
        status={status}
        isSubmitting={isCreatingTransfer}
        error={createTransferError}
        onOpenGear={openVerificationGear}
        onSubmit={async (input) => {
          try {
            await createTransfer(input);
            setCreateTransferOpen(false);
            void refreshTransfers();
            void refresh();
          } catch (err) {
            if (err instanceof Error && err.message.includes('verification')) {
              openVerificationGear();
            }
            throw err;
          }
        }}
      />

      <AddBankCurrencyDialog
        open={addCurrencyDialogOpen}
        onOpenChange={setAddCurrencyDialogOpen}
        spaceSlug={spaceSlug}
        status={status}
        existingAccounts={virtualAccounts}
        submittingCurrency={creatingCurrency}
        error={createAccountError}
        onOpenGear={openVerificationGear}
        onAddCurrency={async ({ currency, destinationCurrency }) => {
          clearCreateAccountError();
          try {
            await createAccount(currency, { destinationCurrency });
            setAddCurrencyDialogOpen(false);
            void refreshVirtualAccounts();
            void refresh();
          } catch {
            // hook sets error
          }
        }}
      />

      <AddPayoutAccountDialog
        open={addPayoutDialogOpen}
        onOpenChange={setAddPayoutDialogOpen}
        isSubmitting={isCreatingPayoutAccount}
        error={createPayoutAccountError}
        defaultAccountOwnerName={fallbackLegalName}
        defaultBusinessName={fallbackLegalName}
        status={status}
        onSubmit={async (input) => {
          clearCreatePayoutAccountError();
          const result = await createPayoutAccount(input);
          void refreshPayoutAccounts();
          return result.account;
        }}
        onSuccess={(account) => {
          setAddPayoutDialogOpen(false);
          setDetailAccount(account);
        }}
      />

      <PayoutAccountDetailDialog
        open={detailAccount != null}
        account={detailAccount}
        onOpenChange={(open) => {
          if (!open) setDetailAccount(null);
        }}
      />
    </div>
  );
};
