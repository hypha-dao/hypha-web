'use client';

import { FC, useCallback, useEffect, useRef, useState } from 'react';
import { Info, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Badge, Button } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

import {
  bankRailNeedsEndorsementRequest,
  getBankEndorsementStatusesForPanel,
  ownerText,
  type BankingOwnerContext,
} from '../banking-ui';
import { useRequestEndorsementKyc } from '../hooks/use-request-endorsement-kyc';
import { useRequestVerificationLink } from '../hooks/use-request-verification-link';
import {
  BANK_KYC_STATUSES,
  type BankCustomerPublicStatus,
  type BankEndorsementPublicStatus,
  type BankKycStatus,
  type BankPendingUbo,
  type BankVerificationProcedurePublic,
} from '../hooks/types';
import { openRequestedKycLink } from '../open-requested-kyc-link';
import { BankingSandboxDemoBar } from './banking-sandbox-demo-bar';

export type BankingProviderStatusPanelProps = {
  spaceSlug?: string;
  /** Owner-agnostic base path (e.g. person-scoped). Defaults to the space path. */
  basePath?: string;
  /** Whether this panel is for a space or an individual member's profile. Defaults to 'space'. */
  ownerContext?: BankingOwnerContext;
  status: BankCustomerPublicStatus | null | undefined;
  isLoading: boolean;
  isRefreshing: boolean;
  canManage: boolean;
  blockerMessage: string | null;
  onRefreshStatus: () => Promise<BankCustomerPublicStatus | null | undefined>;
  /** Full-page verification view (banking tab before any rail is approved). */
  showPageHeader?: boolean;
  onOpenGear?: () => void;
};

function getInProgressStatusLabel(
  kind: 'tos' | 'kyc' | 'sof',
  value: string | null | undefined,
  t: ReturnType<typeof useTranslations<'BankingTab'>>,
  tTos: ReturnType<typeof useTranslations<'BankingTab.tosStatus'>>,
): string {
  if (kind === 'sof') {
    return tTos('pending.title');
  }
  if (!value) {
    return '—';
  }
  if (kind === 'tos') {
    if (value === 'pending' || value === 'approved') {
      return tTos(`${value}.title`);
    }
    return value;
  }
  if ((BANK_KYC_STATUSES as readonly string[]).includes(value)) {
    return t(`status.${value as BankKycStatus}.title`);
  }
  return value;
}

const KYB_PROCEDURE_HINT_STATUSES = [
  'not_started',
  'incomplete',
  'awaiting_questionnaire',
  'awaiting_ubo',
  'under_review',
  'approved',
  'rejected',
  'paused',
  'offboarded',
] as const;

type KybProcedureHintStatus = (typeof KYB_PROCEDURE_HINT_STATUSES)[number];

/** Statuses that have person-specific copy (identity verification vs. business/KYB wording). */
const PERSON_OVERRIDDEN_KYB_HINTS = new Set<
  KybProcedureHintStatus | 'complete'
>(['complete', 'not_started', 'awaiting_ubo', 'approved']);

function getProcedureLinkHint(
  kind: 'tos' | 'kyc' | 'sof',
  procedure: BankVerificationProcedurePublic,
  tAdvanced: ReturnType<typeof useTranslations<'BankingTab.advanced'>>,
  ownerContext: BankingOwnerContext,
): string {
  if (kind === 'sof') {
    return tAdvanced('sofProcedureHint');
  }

  const kybHint = (status: KybProcedureHintStatus | 'complete') =>
    ownerContext === 'person' && PERSON_OVERRIDDEN_KYB_HINTS.has(status)
      ? tAdvanced(
          `procedureHints.kyb.person.${status}` as 'procedureHints.kyb.complete',
        )
      : tAdvanced(
          `procedureHints.kyb.${status}` as 'procedureHints.kyb.complete',
        );

  if (procedure.isComplete) {
    return kind === 'tos'
      ? tAdvanced('procedureHints.tos.complete')
      : kybHint('complete');
  }

  const status = procedure.status;
  if (kind === 'tos') {
    if (status === 'approved') {
      return tAdvanced('procedureHints.tos.complete');
    }
    if (status === 'pending') {
      return tAdvanced('procedureHints.tos.pending');
    }
    return tAdvanced('procedureHints.fallback');
  }

  if (
    status &&
    (KYB_PROCEDURE_HINT_STATUSES as readonly string[]).includes(status)
  ) {
    return kybHint(status as KybProcedureHintStatus);
  }

  return tAdvanced('procedureHints.fallback');
}

function ProcedureRow({
  kind,
  title,
  procedure,
  openLinkLabel,
  t,
  tTos,
  tAdvanced,
  ownerContext,
  onRequestLink,
  isRequestingLink = false,
  actionNotice,
}: {
  kind: 'tos' | 'kyc' | 'sof';
  title: string;
  procedure: BankVerificationProcedurePublic;
  openLinkLabel: string;
  t: ReturnType<typeof useTranslations<'BankingTab'>>;
  tTos: ReturnType<typeof useTranslations<'BankingTab.tosStatus'>>;
  tAdvanced: ReturnType<typeof useTranslations<'BankingTab.advanced'>>;
  ownerContext: BankingOwnerContext;
  /** Requests a fresh Bridge link on click (links are single use and never stored). */
  onRequestLink?: () => void;
  isRequestingLink?: boolean;
  /** Short message under the action (error or "nothing outstanding"). */
  actionNotice?: { text: string; isError?: boolean } | null;
}) {
  const statusLabel = procedure.isComplete
    ? tAdvanced('stepCompleted')
    : getInProgressStatusLabel(kind, procedure.status, t, tTos);

  return (
    <div className="rounded-lg border border-border/80 bg-background-2/30 px-3 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-2 font-medium text-foreground">{title}</p>
        <Badge
          variant={procedure.isComplete ? 'soft' : 'outline'}
          colorVariant={procedure.isComplete ? 'success' : 'neutral'}
          className={cn(
            'pointer-events-none cursor-default text-1 shadow-none transition-none',
            'hover:shadow-none focus:ring-0 focus:ring-offset-0',
            procedure.isComplete
              ? 'hover:bg-success-3 hover:text-success-11'
              : 'hover:border-neutral-8 hover:bg-transparent hover:text-neutral-11 hover:ring-transparent',
          )}
        >
          {statusLabel}
        </Badge>
      </div>
      {onRequestLink ? (
        <div className="mt-3">
          {procedure.linkDisabled ? (
            <p className="text-1 text-muted-foreground">
              {getProcedureLinkHint(kind, procedure, tAdvanced, ownerContext)}
            </p>
          ) : (
            <Button
              type="button"
              colorVariant="accent"
              size="sm"
              className="w-fit"
              disabled={isRequestingLink}
              onClick={onRequestLink}
            >
              {openLinkLabel}
            </Button>
          )}
        </div>
      ) : null}
      {actionNotice ? (
        <p
          className={cn(
            'mt-2 text-1',
            actionNotice.isError ? 'text-destructive' : 'text-muted-foreground',
          )}
          role={actionNotice.isError ? 'alert' : undefined}
        >
          {actionNotice.text}
        </p>
      ) : null}
    </div>
  );
}

const KNOWN_BRIDGE_ENDORSEMENTS = [
  'base',
  'sepa',
  'spei',
  'pix',
  'faster_payments',
  'cop',
] as const;

function getEndorsementLabel(
  endorsement: string,
  tEndorsements: ReturnType<typeof useTranslations<'BankingTab.endorsements'>>,
): string {
  if ((KNOWN_BRIDGE_ENDORSEMENTS as readonly string[]).includes(endorsement)) {
    return tEndorsements(
      endorsement as (typeof KNOWN_BRIDGE_ENDORSEMENTS)[number],
    );
  }
  return endorsement.toUpperCase();
}

function EndorsementValidationsList({
  spaceSlug,
  basePath,
  endorsements,
  t,
  tAdvanced,
  tOpenAccount,
  tEndorsements,
  onOpenGear,
  onRefreshStatus,
  disableNewEndorsementRequests = false,
}: {
  spaceSlug?: string;
  basePath?: string;
  endorsements: BankEndorsementPublicStatus[];
  t: ReturnType<typeof useTranslations<'BankingTab'>>;
  tAdvanced: ReturnType<typeof useTranslations<'BankingTab.advanced'>>;
  tOpenAccount: ReturnType<typeof useTranslations<'BankingTab.openAccount'>>;
  tEndorsements: ReturnType<typeof useTranslations<'BankingTab.endorsements'>>;
  onOpenGear?: () => void;
  onRefreshStatus: () => Promise<BankCustomerPublicStatus | null | undefined>;
  /** When true, "Request Rail" buttons for not-yet-requested currencies are disabled. */
  disableNewEndorsementRequests?: boolean;
}) {
  const { requestEndorsementKyc, isLoading: isVerifying } =
    useRequestEndorsementKyc({ spaceSlug, basePath });
  const { requestVerificationLink, isLoading: isOpeningForm } =
    useRequestVerificationLink({ spaceSlug, basePath });

  const verifyInFlight = useRef(false);
  const [verifyFailed, setVerifyFailed] = useState(false);

  const formInFlight = useRef(false);
  const handleOpenForm = useCallback(async () => {
    // Synchronous guard: a double click must not open two tabs or fetch two single-use links.
    if (formInFlight.current) return;
    formInFlight.current = true;
    setVerifyFailed(false);
    try {
      await openRequestedKycLink(() => requestVerificationLink('kyc'));
    } catch {
      setVerifyFailed(true);
      return;
    } finally {
      formInFlight.current = false;
    }
    await onRefreshStatus();
  }, [onRefreshStatus, requestVerificationLink]);

  const handleVerify = useCallback(
    async (endorsement: string) => {
      // Synchronous guard: a double click must not open two tabs or fetch two single-use links.
      if (verifyInFlight.current) return;
      verifyInFlight.current = true;
      setVerifyFailed(false);
      try {
        await openRequestedKycLink(async () => {
          const { kycLinkUrl } = await requestEndorsementKyc(endorsement);
          return kycLinkUrl;
        });
      } catch {
        setVerifyFailed(true);
        return;
      } finally {
        verifyInFlight.current = false;
      }
      onOpenGear?.();
      await onRefreshStatus();
    },
    [onOpenGear, onRefreshStatus, requestEndorsementKyc],
  );

  if (endorsements.length === 0) {
    return null;
  }

  return (
    <div className="rounded-lg border border-border/80 bg-background-2/30 px-3 py-3">
      <p className="text-2 font-medium text-foreground">
        {tAdvanced('currencyValidationsTitle')}
      </p>
      <dl className="mt-3 flex flex-col gap-2">
        {endorsements.map((entry) => (
          <div
            key={entry.endorsement}
            className="flex items-center justify-between gap-3 py-0.5"
          >
            <dt className="min-w-0 text-2 font-medium text-foreground">
              {getEndorsementLabel(entry.endorsement, tEndorsements)}
            </dt>
            <dd className="flex shrink-0 items-center gap-2">
              <Badge
                variant="outline"
                colorVariant={
                  entry.operationalStatus === 'approved'
                    ? 'accent'
                    : entry.operationalStatus === 'rejected'
                    ? 'error'
                    : 'neutral'
                }
                className="pointer-events-none cursor-default text-1 shadow-none"
              >
                {tAdvanced(
                  `currencyStatus.${entry.operationalStatus}` as
                    | 'currencyStatus.approved'
                    | 'currencyStatus.pending'
                    | 'currencyStatus.rejected'
                    | 'currencyStatus.not_approved'
                    | 'currencyStatus.not_requested',
                )}
              </Badge>
              {bankRailNeedsEndorsementRequest(entry.operationalStatus) ? (
                disableNewEndorsementRequests ? (
                  <span
                    className="inline-flex shrink-0"
                    title={tAdvanced('requestRailDisabledInitialSetup')}
                  >
                    <Button
                      type="button"
                      colorVariant="accent"
                      className="h-auto min-h-0 shrink-0 px-2.5 py-1 text-1 leading-tight"
                      disabled
                    >
                      {tOpenAccount('requestRail')}
                    </Button>
                  </span>
                ) : (
                  <Button
                    type="button"
                    colorVariant="accent"
                    className="h-auto min-h-0 shrink-0 px-2.5 py-1 text-1 leading-tight"
                    disabled={isVerifying}
                    onClick={() => void handleVerify(entry.endorsement)}
                  >
                    {tOpenAccount('requestRail')}
                  </Button>
                )
              ) : entry.validation?.action?.type === 'request' &&
                !entry.validation.linkDisabled ? (
                <Button
                  type="button"
                  colorVariant="accent"
                  className="h-auto min-h-0 shrink-0 px-2 py-0.5 text-1 leading-tight"
                  disabled={isOpeningForm}
                  onClick={() => void handleOpenForm()}
                >
                  {t('actions.openVerificationForm')}
                </Button>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>
      {verifyFailed ? (
        <p className="mt-2 text-1 text-destructive" role="alert">
          {tAdvanced('verificationLinkFailed')}
        </p>
      ) : null}
    </div>
  );
}

function UboPendingNotice({
  ubos,
  tAdvanced,
}: {
  ubos: BankPendingUbo[];
  tAdvanced: ReturnType<typeof useTranslations<'BankingTab.advanced'>>;
}) {
  const count = ubos.length;
  const emails = ubos.map((u) => u.email).filter(Boolean) as string[];

  return (
    <div className="rounded-lg border border-border/80 bg-background-2/30 px-3 py-3">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-2 font-medium text-foreground">
            {tAdvanced('uboPendingTitle')}
          </p>
          <p className="mt-1 text-1 text-muted-foreground">
            {tAdvanced('uboPendingDescription', { count })}
          </p>
          {emails.length > 0 ? (
            <p className="mt-1 text-1 text-muted-foreground">
              {tAdvanced('uboPendingEmailsLabel')} {emails.join(', ')}
            </p>
          ) : null}
        </div>
        <span
          title={tAdvanced('uboPendingTooltip')}
          className="mt-0.5 shrink-0 cursor-help"
        >
          <Info className="h-4 w-4 text-muted-foreground" />
        </span>
      </div>
    </div>
  );
}

function ProviderValidationsSection({
  spaceSlug,
  basePath,
  status,
  t,
  tTos,
  tAdvanced,
  tOpenAccount,
  tEndorsements,
  showProcedures,
  onOpenGear,
  onRefreshStatus,
  ownerContext,
}: {
  spaceSlug?: string;
  basePath?: string;
  status: NonNullable<BankCustomerPublicStatus>;
  t: ReturnType<typeof useTranslations<'BankingTab'>>;
  tTos: ReturnType<typeof useTranslations<'BankingTab.tosStatus'>>;
  tAdvanced: ReturnType<typeof useTranslations<'BankingTab.advanced'>>;
  tOpenAccount: ReturnType<typeof useTranslations<'BankingTab.openAccount'>>;
  tEndorsements: ReturnType<typeof useTranslations<'BankingTab.endorsements'>>;
  showProcedures: boolean;
  onOpenGear?: () => void;
  onRefreshStatus: () => Promise<BankCustomerPublicStatus | null | undefined>;
  ownerContext: BankingOwnerContext;
}) {
  const { requestEndorsementKyc, isLoading: isRequestingSof } =
    useRequestEndorsementKyc({ spaceSlug, basePath });

  // The link is requested on click (dedicated=true), never prefetched with the status.
  // An empty url means nothing is outstanding: refresh status instead of opening a tab.
  // `base` is the endorsement Bridge adds to every customer, and SoF shows up on it whenever it
  // is outstanding anywhere (sandbox, 2026-12-08), so it is the one to request.
  const { requestVerificationLink, isLoading: isRequestingProcedure } =
    useRequestVerificationLink({ spaceSlug, basePath });
  const procedureInFlight = useRef(false);
  // Which procedure's last request failed (a non-dedicated link is never empty: that throws).
  const [failedProcedure, setFailedProcedure] = useState<'tos' | 'kyc' | null>(
    null,
  );

  const handleRequestProcedure = useCallback(
    async (kind: 'tos' | 'kyc') => {
      // Synchronous guard: a double click must not open two tabs or fetch two single-use links.
      if (procedureInFlight.current) return;
      procedureInFlight.current = true;
      setFailedProcedure(null);
      try {
        await openRequestedKycLink(() => requestVerificationLink(kind));
      } catch {
        setFailedProcedure(kind);
        return;
      } finally {
        procedureInFlight.current = false;
      }
      await onRefreshStatus();
    },
    [onRefreshStatus, requestVerificationLink],
  );

  const sofInFlight = useRef(false);
  const [sofNotice, setSofNotice] = useState<
    'failed' | 'nothing_outstanding' | null
  >(null);

  const handleRequestSof = useCallback(async () => {
    // Synchronous guard: a double click must not open two tabs or fetch two single-use links.
    if (sofInFlight.current) return;
    sofInFlight.current = true;
    setSofNotice(null);
    try {
      const result = await openRequestedKycLink(async () => {
        const { kycLinkUrl } = await requestEndorsementKyc(
          'base',
          'source_of_funds',
        );
        return kycLinkUrl;
      });
      if (result === 'nothing_outstanding') {
        setSofNotice('nothing_outstanding');
      }
    } catch {
      setSofNotice('failed');
      return;
    } finally {
      sofInFlight.current = false;
    }
    await onRefreshStatus();
  }, [onRefreshStatus, requestEndorsementKyc]);

  const sofQuestionnaire = showProcedures
    ? status.pendingRequirements?.sofQuestionnaire
    : null;
  // Once the status no longer asks for SoF, drop a stale notice so a later requirement starts clean.
  const sofStillRequired = Boolean(sofQuestionnaire);
  useEffect(() => {
    if (!sofStillRequired) setSofNotice(null);
  }, [sofStillRequired]);

  const pendingUbos =
    showProcedures && status.pendingRequirements?.pendingUbos?.length
      ? status.pendingRequirements.pendingUbos
      : null;

  const sofProcedure: BankVerificationProcedurePublic | null = sofQuestionnaire
    ? {
        key: 'sof',
        status: 'pending',
        isComplete: false,
        linkDisabled: false,
      }
    : null;

  return (
    <section className="rounded-lg border border-border bg-card p-4">
      <h3 className="text-2 font-semibold text-foreground">
        {tAdvanced('providerValidationsTitle')}
      </h3>

      <p className="mt-2 text-1 text-muted-foreground">
        {tAdvanced('dataMinimizationNotice')}
      </p>

      <div className="mt-3 flex flex-col gap-3">
        {showProcedures && status.procedures ? (
          <>
            <ProcedureRow
              kind="tos"
              title={tAdvanced('tosProcedure')}
              procedure={status.procedures.tos}
              openLinkLabel={t('actions.viewTerms')}
              t={t}
              tTos={tTos}
              tAdvanced={tAdvanced}
              ownerContext={ownerContext}
              onRequestLink={
                status.procedures.tos.action?.type === 'request'
                  ? () => void handleRequestProcedure('tos')
                  : undefined
              }
              isRequestingLink={isRequestingProcedure}
              actionNotice={
                failedProcedure === 'tos'
                  ? {
                      text: tAdvanced('verificationLinkFailed'),
                      isError: true,
                    }
                  : null
              }
            />
            <ProcedureRow
              kind="kyc"
              title={ownerText(tAdvanced, ownerContext, 'kybProcedure')}
              procedure={status.procedures.kyc}
              openLinkLabel={t('actions.openVerificationForm')}
              t={t}
              tTos={tTos}
              tAdvanced={tAdvanced}
              ownerContext={ownerContext}
              onRequestLink={
                status.procedures.kyc.action?.type === 'request'
                  ? () => void handleRequestProcedure('kyc')
                  : undefined
              }
              isRequestingLink={isRequestingProcedure}
              actionNotice={
                failedProcedure === 'kyc'
                  ? {
                      text: tAdvanced('verificationLinkFailed'),
                      isError: true,
                    }
                  : null
              }
            />
            {sofProcedure ? (
              <ProcedureRow
                kind="sof"
                title={tAdvanced('sofProcedure')}
                procedure={sofProcedure}
                openLinkLabel={tAdvanced('sofProcedureLink')}
                t={t}
                tTos={tTos}
                tAdvanced={tAdvanced}
                ownerContext={ownerContext}
                onRequestLink={() => void handleRequestSof()}
                isRequestingLink={
                  isRequestingSof || sofNotice === 'nothing_outstanding'
                }
                actionNotice={
                  sofNotice === 'failed'
                    ? {
                        text: tAdvanced('verificationLinkFailed'),
                        isError: true,
                      }
                    : sofNotice === 'nothing_outstanding'
                    ? { text: tAdvanced('sofNothingOutstanding') }
                    : null
                }
              />
            ) : null}
          </>
        ) : null}

        <EndorsementValidationsList
          spaceSlug={spaceSlug}
          basePath={basePath}
          endorsements={getBankEndorsementStatusesForPanel(status)}
          t={t}
          tAdvanced={tAdvanced}
          tOpenAccount={tOpenAccount}
          tEndorsements={tEndorsements}
          onOpenGear={onOpenGear}
          onRefreshStatus={onRefreshStatus}
          disableNewEndorsementRequests={showProcedures}
        />

        {pendingUbos ? (
          <UboPendingNotice ubos={pendingUbos} tAdvanced={tAdvanced} />
        ) : null}
      </div>
    </section>
  );
}

export const BankingProviderStatusPanel: FC<
  BankingProviderStatusPanelProps
> = ({
  spaceSlug,
  basePath,
  status,
  isLoading,
  isRefreshing,
  canManage,
  blockerMessage,
  onRefreshStatus,
  showPageHeader = false,
  onOpenGear,
  ownerContext = 'space',
}) => {
  const t = useTranslations('BankingTab');
  const tTos = useTranslations('BankingTab.tosStatus');
  const tAdvanced = useTranslations('BankingTab.advanced');
  const tOpenAccount = useTranslations('BankingTab.openAccount');
  const tEndorsements = useTranslations('BankingTab.endorsements');

  const renderBody = () => {
    if (isLoading) {
      return (
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span className="text-2">{t('loading')}</span>
        </div>
      );
    }

    if (status == null) {
      return (
        <p className="text-2 text-muted-foreground">
          {ownerText(tAdvanced, ownerContext, 'noCustomer')}
        </p>
      );
    }

    return (
      <div className="flex flex-col gap-3">
        {status.approvalRegistered ? (
          <p className="text-2 text-muted-foreground">
            {tAdvanced('approvedSummary')}
          </p>
        ) : null}
        <ProviderValidationsSection
          spaceSlug={spaceSlug}
          basePath={basePath}
          status={status}
          t={t}
          tTos={tTos}
          tAdvanced={tAdvanced}
          tOpenAccount={tOpenAccount}
          tEndorsements={tEndorsements}
          showProcedures={!status.approvalRegistered}
          onOpenGear={onOpenGear}
          onRefreshStatus={onRefreshStatus}
          ownerContext={ownerContext}
        />
      </div>
    );
  };

  return (
    <div
      className={cn(
        'flex w-full max-w-lg flex-col gap-4',
        showPageHeader && 'mx-auto',
      )}
    >
      {showPageHeader ? (
        <div className="min-w-0">
          <h2 className="text-3 font-semibold tracking-tight text-foreground">
            {tAdvanced('dialogTitle')}
          </h2>
          <p className="mt-1 text-2 text-muted-foreground">
            {tAdvanced('dialogDescription')}
          </p>
        </div>
      ) : null}

      {blockerMessage ? (
        <p className="text-2 text-muted-foreground">{blockerMessage}</p>
      ) : null}

      {renderBody()}

      {!isLoading &&
      status != null &&
      !status.approvalRegistered &&
      !status.isApproved ? (
        <BankingSandboxDemoBar
          spaceSlug={spaceSlug}
          basePath={basePath}
          canManage={canManage}
          isRefreshing={isRefreshing}
          onRefreshStatus={onRefreshStatus}
          ownerContext={ownerContext}
        />
      ) : null}
    </div>
  );
};
