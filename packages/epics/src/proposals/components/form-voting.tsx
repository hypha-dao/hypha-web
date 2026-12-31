'use client';

import { Button, Skeleton, Separator, Image } from '@hypha-platform/ui';
import { WithdrawResubmitBanner } from './withdraw-resubmit-banner';
import { ProgressLine } from './progress-line';
import { intervalToDuration, isPast } from 'date-fns';
import { VoterList } from '../../governance/components/voter-list';
import {
  useMyVote,
  useIsDelegate,
  type SpaceDetails,
  useMe,
  useWithdrawProposal,
  useJwt,
  useAgreementMutationsWeb2Rsc,
  useSpaceMinProposalDuration,
  type Person,
  type Space,
  normalizeProposalDocumentLabel,
  SPACE_CONTEXT_DOCUMENT_LABEL,
  sectionKeysFromProposalMarkdown,
  useSpaceBySlug,
} from '@hypha-platform/core/client';
import { getTokenUpdateByDocumentIdAction } from '@hypha-platform/core/governance/server/actions';
import {
  buildUpdateIssuedTokenResubmitPayload,
  RESUBMIT_UPDATE_ISSUED_TOKEN_EMBEDDED_FIELD,
  type DecodedUpdateTokenWhitelist,
  type UpdateTokenProposalSnapshot,
} from '../update-issued-token-resubmit';
import { useSpaceMember } from '../../spaces';
import { getDurationParts } from '@hypha-platform/ui-utils';
import { useTheme } from 'next-themes';
import { useVoteEnabled } from '../../common/action-capabilities';
import { useEffect, useRef, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  RESUBMIT_FORM_DATA_KEY,
  RESUBMIT_PROPOSAL_DATA_KEY,
  getCreateRouteSegmentForProposalLabel,
} from '../../utils/resubmit-proposal-template';

function isVoteFinalized(
  executed?: boolean,
  expired?: boolean,
  proposalStatus?: string | null,
): boolean {
  return Boolean(
    executed ||
      expired ||
      proposalStatus === 'accepted' ||
      proposalStatus === 'rejected',
  );
}

function formatTimeRemaining(
  endTime: string,
  tProposalDetails: any,
  executed?: boolean,
  expired?: boolean,
  proposalStatus?: string | null,
): string {
  if (isVoteFinalized(executed, expired, proposalStatus)) {
    return tProposalDetails('voting.voteClosed');
  }

  const end = new Date(endTime);
  if (!endTime || Number.isNaN(end.getTime())) {
    return tProposalDetails('voting.voteClosingSoon');
  }

  if (isPast(end)) {
    return tProposalDetails('voting.voteClosingSoon');
  }

  const duration = intervalToDuration({
    start: new Date(),
    end,
  });

  const parts = [];
  if (duration.days) parts.push(`${duration.days}d`);
  if (duration.hours) parts.push(`${duration.hours}h`);
  if (duration.minutes) parts.push(`${duration.minutes}m`);

  return parts.length
    ? tProposalDetails('voting.voteWillCloseIn', { duration: parts.join(' ') })
    : tProposalDetails('voting.voteClosingSoon');
}

/** @deprecated use getCreateRouteSegmentForProposalLabel */
const getCreateRouteForLabel = getCreateRouteSegmentForProposalLabel;

export const FormVoting = ({
  unity,
  quorum,
  endTime,
  executed,
  expired,
  isLoading,
  onAccept,
  onReject,
  isCheckingExpiration,
  isVoting,
  documentSlug,
  isAuthenticated,
  web3SpaceId,
  spaceDetails,
  proposalStatus,
  hideDurationData,
  proposalId,
  proposalCreator,
  onWithdrawSuccess,
  documentTitle,
  documentDescription,
  documentLeadImage,
  documentVideoUrl,
  documentAttachments,
  spaceSlug,
  closeUrl,
  label,
  documentId,
  updateTokenProposalSnapshot,
  redeemResubmitPayload,
  proposalTemplateData,
  updateTokenDecodedWhitelist,
  membersForUpdateTokenResubmit,
  spacesForUpdateTokenResubmit,
  dbSpacesForUpdateTokenResubmit,
  isOwnershipTokenForUpdateTokenResubmit,
  readOnly = false,
  blockResubmit = false,
}: {
  unity: number;
  quorum: number;
  endTime: string;
  expired?: boolean;
  executed?: boolean;
  isLoading?: boolean;
  onAccept: () => void;
  onReject: () => void;
  isCheckingExpiration: boolean;
  isVoting?: boolean;
  documentSlug: string;
  isAuthenticated?: boolean;
  web3SpaceId?: number;
  spaceDetails?: SpaceDetails;
  proposalStatus?: string | null;
  hideDurationData?: boolean;
  proposalId?: number | null;
  proposalCreator?: `0x${string}` | null;
  onWithdrawSuccess?: () => void;
  documentTitle?: string;
  documentDescription?: string;
  documentLeadImage?: string;
  documentVideoUrl?: string | null;
  documentAttachments?: (string | { name: string; url: string })[];
  spaceSlug?: string;
  closeUrl?: string;
  label?: string;
  documentId?: number;
  updateTokenProposalSnapshot?: UpdateTokenProposalSnapshot | null;
  redeemResubmitPayload?: {
    token: string;
    amount: string;
    conversions: { asset: string; percentage: string }[];
  };
  proposalTemplateData?: Record<string, unknown>;
  /** Decoded whitelist addresses from the update-token proposal transactions */
  updateTokenDecodedWhitelist?: DecodedUpdateTokenWhitelist | null;
  membersForUpdateTokenResubmit?: Person[];
  spacesForUpdateTokenResubmit?: Space[];
  dbSpacesForUpdateTokenResubmit?: Space[];
  /** When DB has no type yet, use for whitelist from/to mapping (ownership = receive-only UI) */
  isOwnershipTokenForUpdateTokenResubmit?: boolean;
  /** No vote, withdraw or resubmit controls (white-label pages). Off by default. */
  readOnly?: boolean;
  /** Hide Resubmit while template data for this proposal type is not ready. */
  blockResubmit?: boolean;
}) => {
  const tCommon = useTranslations('Common');
  const tSpaces = useTranslations('Spaces');
  const tProposalDetails = useTranslations('ProposalDetails');
  const { myVote, mutate: mutateMyVote } = useMyVote(documentSlug);
  const { isMember } = useSpaceMember({ spaceId: web3SpaceId as number });
  const { isDelegate } = useIsDelegate({ spaceId: web3SpaceId as number });
  const { space: spaceFromDb } = useSpaceBySlug(spaceSlug ?? '');
  const { theme } = useTheme();
  // `readOnly` keeps the page display-only, except where this delivery can vote
  // (a host with login): vote, withdraw follow the `vote` capability.
  const voteEnabled = useVoteEnabled();
  const canAct = !readOnly || voteEnabled;
  const { person } = useMe();
  const { jwt } = useJwt();
  const router = useRouter();
  const params = useParams();
  const lang = params?.lang as string;
  const { withdrawProposal, isWithdrawing } = useWithdrawProposal({
    proposalId: proposalId ?? null,
  });
  const { deleteAgreementBySlug } = useAgreementMutationsWeb2Rsc(jwt);

  const [localVote, setLocalVote] = useState<'no' | 'yes' | null>(null);
  const [isError, setIsError] = useState(false);
  const wasVotingRef = useRef(false);

  useEffect(() => {
    const voting = Boolean(isVoting);
    if (wasVotingRef.current && !voting) {
      // Vote finished or was cancelled. Drop optimistic local choice when the
      // chain vote never landed — otherwise Cancel leaves Yes/No disabled.
      if (!myVote) {
        setLocalVote(null);
      }
      if (mutateMyVote) {
        void mutateMyVote().catch((error) => {
          console.error('Failed to refresh vote after submission:', error);
        });
      }
    }
    wasVotingRef.current = voting;
  }, [isVoting, mutateMyVote, myVote]);

  const isCreator = Boolean(
    proposalCreator &&
      person?.address &&
      proposalCreator.toLowerCase() === person.address.toLowerCase(),
  );

  const showWithdrawBlock =
    isCreator &&
    !executed &&
    !expired &&
    !isPast(new Date(endTime)) &&
    proposalStatus === 'onVoting';

  const deleteDocument = async () => {
    if (!documentSlug || !jwt) return;

    try {
      await deleteAgreementBySlug({ slug: documentSlug });
    } catch (error) {
      console.error('Error deleting document:', error);
    }
  };

  const handleWithdraw = async () => {
    try {
      setIsError(false);
      const result = await withdrawProposal();
      if (result == null) {
        throw new Error('Failed to withdraw proposal');
      }
      await deleteDocument();
      await onWithdrawSuccess?.();
      await new Promise((resolve) => setTimeout(resolve, 200));
      if (closeUrl) {
        router.push(closeUrl);
      } else {
        router.refresh();
      }
    } catch (error) {
      console.error('Error withdrawing proposal:', error);
      setIsError(true);
    }
  };

  const handleResubmit = async () => {
    try {
      setIsError(false);
      const tokenPurchaseFromTemplate =
        label === 'Token Purchase' && proposalTemplateData
          ? (
              proposalTemplateData as {
                spaceTokenPurchaseForm?: {
                  tokenAddress?: string;
                  activatePurchase?: boolean;
                  purchaseCurrency?: string;
                  purchasePrice?: number;
                  tokensAvailableForPurchase?: number;
                };
              }
            ).spaceTokenPurchaseForm
          : undefined;

      let updateIssuedTokenResubmitPayload: ReturnType<
        typeof buildUpdateIssuedTokenResubmitPayload
      > = null;

      if (label === 'Update Token') {
        let dbRow: Awaited<
          ReturnType<typeof getTokenUpdateByDocumentIdAction>
        > | null = null;
        if (documentId != null && jwt) {
          try {
            dbRow = await getTokenUpdateByDocumentIdAction(documentId, {
              authToken: jwt,
            });
          } catch {
            dbRow = null;
          }
        }
        updateIssuedTokenResubmitPayload =
          buildUpdateIssuedTokenResubmitPayload({
            dbRow: dbRow
              ? {
                  tokenAddress: dbRow.tokenAddress,
                  data: dbRow.data,
                }
              : null,
            snapshot: updateTokenProposalSnapshot ?? null,
            decodedWhitelistFromProposal:
              updateTokenDecodedWhitelist ?? undefined,
            dbSpacesForWhitelistMapping: dbSpacesForUpdateTokenResubmit,
            membersForWhitelistMapping: membersForUpdateTokenResubmit,
            spacesForWhitelistMapping: spacesForUpdateTokenResubmit,
            isOwnershipTokenForWhitelist:
              isOwnershipTokenForUpdateTokenResubmit,
          });
      }

      const proposalData = {
        resubmitTemplateSegment: getCreateRouteSegmentForProposalLabel(label),
        title: documentTitle || '',
        description: documentDescription || '',
        leadImage: documentLeadImage || undefined,
        videoUrl: documentVideoUrl || undefined,
        attachments: documentAttachments || undefined,
        ...(proposalTemplateData ?? {}),
        ...(redeemResubmitPayload
          ? { redeemResubmit: redeemResubmitPayload }
          : {}),
        ...(tokenPurchaseFromTemplate
          ? {
              tokenAddress: tokenPurchaseFromTemplate.tokenAddress || '',
              activatePurchase: Boolean(
                tokenPurchaseFromTemplate.activatePurchase,
              ),
              ...(tokenPurchaseFromTemplate.purchaseCurrency !== undefined
                ? {
                    purchaseCurrency:
                      tokenPurchaseFromTemplate.purchaseCurrency as
                        | 'USD'
                        | 'EUR',
                  }
                : {}),
              ...(tokenPurchaseFromTemplate.purchasePrice !== undefined &&
              Number.isFinite(tokenPurchaseFromTemplate.purchasePrice)
                ? { purchasePrice: tokenPurchaseFromTemplate.purchasePrice }
                : {}),
              ...(tokenPurchaseFromTemplate.tokensAvailableForPurchase !==
                undefined &&
              Number.isFinite(
                tokenPurchaseFromTemplate.tokensAvailableForPurchase,
              )
                ? {
                    tokensAvailableForPurchase:
                      tokenPurchaseFromTemplate.tokensAvailableForPurchase,
                  }
                : {}),
            }
          : {}),
        ...(label === 'Update Token' && updateIssuedTokenResubmitPayload
          ? {
              [RESUBMIT_UPDATE_ISSUED_TOKEN_EMBEDDED_FIELD]:
                updateIssuedTokenResubmitPayload,
            }
          : {}),
        ...(normalizeProposalDocumentLabel(label) ===
        SPACE_CONTEXT_DOCUMENT_LABEL
          ? {
              spaceContextSectionKeys: sectionKeysFromProposalMarkdown(
                documentDescription || '',
              ),
              ...(typeof spaceFromDb?.id === 'number'
                ? { spaceContextSpaceId: spaceFromDb.id }
                : {}),
              ...(spaceSlug ? { spaceContextSpaceSlug: spaceSlug } : {}),
            }
          : {}),
      };

      sessionStorage.setItem(
        RESUBMIT_PROPOSAL_DATA_KEY,
        JSON.stringify(proposalData),
      );

      const saved = sessionStorage.getItem(RESUBMIT_PROPOSAL_DATA_KEY);
      if (!saved) {
        console.error('Failed to save resubmit data to sessionStorage');
        return;
      }

      const result = await withdrawProposal();
      if (result == null) {
        throw new Error('Failed to withdraw proposal');
      }
      await deleteDocument();
      await onWithdrawSuccess?.();

      await new Promise((resolve) => setTimeout(resolve, 200));

      if (spaceSlug && lang) {
        const routePath = getCreateRouteForLabel(label);

        let createPath: string;
        if (routePath === '') {
          createPath = `/${lang}/dho/${spaceSlug}/agreements/create`;
        } else {
          createPath = `/${lang}/dho/${spaceSlug}/agreements/create/${routePath}`;
        }

        const sectionKeys = sectionKeysFromProposalMarkdown(
          documentDescription || '',
        );
        if (
          normalizeProposalDocumentLabel(label) ===
            SPACE_CONTEXT_DOCUMENT_LABEL &&
          sectionKeys.length > 0
        ) {
          createPath = `${createPath}?sections=${encodeURIComponent(
            sectionKeys.join(','),
          )}`;
        }

        router.push(createPath);
      } else {
        router.refresh();
      }
    } catch (error) {
      console.error('Error resubmitting proposal:', error);
      sessionStorage.removeItem(RESUBMIT_PROPOSAL_DATA_KEY);
      sessionStorage.removeItem(RESUBMIT_FORM_DATA_KEY);
      setIsError(true);
    }
  };

  const isDisabled =
    isVoting ||
    !isAuthenticated ||
    isCheckingExpiration ||
    (!isMember && !isDelegate);
  const tooltipMessage = !isAuthenticated
    ? tCommon('signIn')
    : !isMember && !isDelegate
    ? tCommon('joinSpaceToUse')
    : '';

  function getVoteLabels(spaceDetails?: SpaceDetails) {
    if (!spaceDetails) {
      return {
        reject: tProposalDetails('voting.voteNo'),
        accept: tProposalDetails('voting.voteYes'),
      };
    }

    const quorum = Number(spaceDetails.quorum);
    const unity = Number(spaceDetails.unity);

    if (quorum === 0 && unity === 100) {
      return {
        reject: tProposalDetails('voting.object'),
        accept: tProposalDetails('voting.consent'),
      };
    }

    if (quorum === 100 && unity === 100) {
      return {
        reject: tProposalDetails('voting.no'),
        accept: tProposalDetails('voting.hellYeah'),
      };
    }

    if (quorum === 100 && unity === 0) {
      return {
        reject: tProposalDetails('voting.notSure'),
        accept: tProposalDetails('voting.looksGood'),
      };
    }

    return {
      reject: tProposalDetails('voting.voteNo'),
      accept: tProposalDetails('voting.voteYes'),
    };
  }

  const labels = getVoteLabels(spaceDetails);

  const hideTargets = () => {
    return proposalStatus === 'accepted' || proposalStatus === 'rejected';
  };

  const spaceIdBigInt = web3SpaceId ? BigInt(web3SpaceId) : undefined;

  const { duration } = useSpaceMinProposalDuration({
    spaceId: spaceIdBigInt as bigint,
  });

  const handleAccept = () => {
    setLocalVote('yes');
    onAccept();
  };

  const handleReject = () => {
    setLocalVote('no');
    onReject();
  };

  const showVotedMessage = myVote || localVote;
  const voteText = myVote || localVote;

  const votingEnd = new Date(endTime);
  const votingPeriodEnded =
    Boolean(endTime) && !Number.isNaN(votingEnd.getTime()) && isPast(votingEnd);

  const votingInProgress =
    Boolean(isVoting) &&
    proposalStatus === 'onVoting' &&
    !executed &&
    !expired &&
    !votingPeriodEnded;

  const isRejectDisabled =
    isDisabled || votingInProgress || voteText === 'no' || votingPeriodEnded;
  const isAcceptDisabled =
    isDisabled || votingInProgress || voteText === 'yes' || votingPeriodEnded;

  const hasUserVoted = Boolean(myVote ?? localVote);

  return (
    <div className="flex flex-col gap-7 text-neutral-11">
      <VoterList documentSlug={documentSlug} />
      <div className="flex flex-col gap-6">
        <Skeleton
          width="100%"
          height="48px"
          loading={isLoading}
          className="rounded-lg"
        >
          <ProgressLine
            label={tProposalDetails('voting.quorumMinParticipation')}
            value={quorum}
            target={
              spaceDetails?.quorum ? Number(spaceDetails.quorum) : undefined
            }
            indicatorColor="bg-accent-12"
            hideTargets={hideTargets()}
            hasUserVoted={hasUserVoted}
          />
        </Skeleton>
        <Skeleton
          width="100%"
          height="48px"
          loading={isLoading}
          className="rounded-lg"
        >
          <ProgressLine
            label={tProposalDetails('voting.unityMinAlignment')}
            value={unity}
            target={
              spaceDetails?.unity ? Number(spaceDetails.unity) : undefined
            }
            indicatorColor="bg-accent-9"
            hideTargets={hideTargets()}
            hasUserVoted={hasUserVoted}
          />
        </Skeleton>
      </div>
      {votingInProgress ? (
        <div
          className="rounded-none border border-border/70 bg-background-2 px-4 py-3 text-sm text-foreground"
          role="status"
          aria-live="polite"
        >
          <span className="font-medium">
            {tProposalDetails('voting.submittingVote')}
          </span>
        </div>
      ) : null}
      <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-end sm:justify-between sm:gap-3">
        <Skeleton
          width="100%"
          height="28px"
          loading={isLoading}
          className="min-w-0 rounded-lg"
        >
          <div className="flex min-w-0 flex-col gap-3">
            <Skeleton
              loading={isLoading}
              width={120}
              height={40}
              className="rounded-lg"
            >
              {hideDurationData ? null : Number(duration) === 0 ? (
                <div className="flex h-fit min-w-0 items-center gap-2">
                  <Image
                    className="max-h-[24px] max-w-[24px] min-h-[24px] min-w-[24px]"
                    width={24}
                    height={24}
                    src={
                      theme === 'light'
                        ? '/placeholder/auto-execution-icon-light.svg'
                        : '/placeholder/auto-execution-icon.svg'
                    }
                    alt={tProposalDetails('voting.proposalVotingIconAlt')}
                  />
                  <div className="flex min-w-0 flex-col">
                    <span className="text-1 font-medium text-accent-11">
                      {tProposalDetails('voting.autoExecution')}
                    </span>
                    <span className="text-[9px] font-medium text-accent-11">
                      {spaceDetails?.quorum}%{' '}
                      {tProposalDetails('labels.quorum')} |{' '}
                      {spaceDetails?.unity}% {tProposalDetails('labels.unity')}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="flex h-fit min-w-0 items-center gap-2">
                  <Image
                    className="max-h-[24px] max-w-[24px] min-h-[24px] min-w-[24px]"
                    width={24}
                    height={24}
                    src={
                      theme === 'light'
                        ? '/placeholder/non-auto-execution-icon-light.svg'
                        : '/placeholder/non-auto-execution-icon.svg'
                    }
                    alt={tProposalDetails('voting.proposalVotingIconAlt')}
                  />
                  <div className="flex min-w-0 flex-col">
                    <span className="text-1 font-medium text-accent-11">
                      {tProposalDetails('voting.toVote', {
                        duration: (() => {
                          const { unit, count } = getDurationParts(
                            Number(duration),
                          );
                          return tCommon(
                            unit === 'hours' ? 'durationHours' : 'durationDays',
                            { count },
                          );
                        })(),
                      })}
                    </span>
                    <span className="text-[9px] font-medium text-accent-11">
                      {spaceDetails?.quorum}%{' '}
                      {tProposalDetails('labels.quorum')} |{' '}
                      {spaceDetails?.unity}% {tProposalDetails('labels.unity')}
                    </span>
                  </div>
                </div>
              )}
            </Skeleton>
            <div className="text-1 min-w-0 text-pretty">
              {formatTimeRemaining(
                endTime,
                tProposalDetails,
                executed,
                expired,
                proposalStatus,
              )}
            </div>
          </div>
        </Skeleton>
        {!canAct ||
        isVoteFinalized(executed, expired, proposalStatus) ? null : (
          <div className="flex w-full min-w-0 flex-col gap-2 sm:w-auto sm:max-w-[min(100%,22rem)] sm:items-end">
            <div className="grid w-full grid-cols-2 gap-2">
              <Button
                variant="outline"
                colorVariant="accent"
                className="h-auto min-h-10 min-w-0 whitespace-normal px-2 text-center text-balance leading-tight active:bg-accent-9 sm:px-4"
                onClick={handleReject}
                disabled={isRejectDisabled}
                title={tooltipMessage || labels.reject}
              >
                {labels.reject}
              </Button>
              <Button
                variant="outline"
                colorVariant="accent"
                className="h-auto min-h-10 min-w-0 whitespace-normal px-2 text-center text-balance leading-tight active:bg-accent-9 sm:px-4"
                onClick={handleAccept}
                disabled={isAcceptDisabled}
                title={tooltipMessage || labels.accept}
              >
                {labels.accept}
              </Button>
            </div>
            {showVotedMessage && (
              <div className="text-2 text-neutral-10">
                {tProposalDetails('voting.youVoted', {
                  vote:
                    voteText === 'yes'
                      ? tProposalDetails('voting.voteValueYes')
                      : tProposalDetails('voting.voteValueNo'),
                })}
              </div>
            )}
          </div>
        )}
      </div>
      {canAct && showWithdrawBlock && (
        <WithdrawResubmitBanner
          onWithdraw={handleWithdraw}
          onResubmit={handleResubmit}
          isWithdrawing={isWithdrawing}
          hideResubmit={
            readOnly ||
            getCreateRouteSegmentForProposalLabel(label) ===
              'issue-new-token' ||
            label === 'Quest' ||
            blockResubmit
          }
        />
      )}
      {isError ? <div>{tSpaces('errorOhSnap')}</div> : null}
      {label === 'Quest' &&
      !isVoteFinalized(executed, expired, proposalStatus) ? (
        <p className="text-[10px] text-neutral-11">
          {tProposalDetails('voting.questActivationNote')}
        </p>
      ) : null}
    </div>
  );
};
