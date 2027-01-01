'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  extractRevertReason,
  isUserRejectedRequest,
  useJwt,
  useMyVote,
  useProposalDetailsWeb3Rpc,
  useSpaceBySlug,
  useVote,
} from '@hypha-platform/core/client';
import {
  getDhoPathAgreements,
  ProposalDetail,
  ProposalOverlayShell,
  resolveInviteLeadImage,
  useDbTokens,
} from '@hypha-platform/epics';
import type { Locale } from '@hypha-platform/i18n';
import { Button, LoadingBackdrop } from '@hypha-platform/ui';
import { useDocumentBySlug } from '@web/hooks/use-document-by-slug';
import { useMembers } from '@web/hooks/use-members';

function voteErrorMessage(
  error: unknown,
  unknownTransactionReason: string,
  unknownError: string,
): string {
  const message =
    typeof error === 'string'
      ? error
      : error instanceof Error
      ? error.message
      : '';
  const marker = 'Execution reverted with reason:';
  const start = message.indexOf(marker);
  if (start === -1) return message || unknownError;
  const end = message.indexOf('Request Arguments');
  const reason = message
    .substring(start + marker.length, end === -1 ? undefined : end)
    .trim();
  return extractRevertReason(reason) || unknownTransactionReason;
}

/**
 * The Agreements proposal modal, opened over Home or the proposals list.
 * Voting happens here with FormVoting. Once a vote goes through the modal
 * closes and the caller drops the row.
 */
export function HomeProposalModal({
  lang,
  spaceSlug,
  documentSlug,
  onClose,
  onVoted,
}: {
  lang: Locale;
  spaceSlug: string;
  documentSlug: string;
  onClose: () => void;
  onVoted: () => void;
}) {
  const tAgreementFlow = useTranslations('AgreementFlow');
  const { jwt: authToken } = useJwt();
  const { document, isLoading } = useDocumentBySlug(documentSlug);
  const { proposalDetails, error: proposalError } = useProposalDetailsWeb3Rpc({
    proposalId: document?.web3ProposalId ?? null,
  });
  const isProposalDataPending =
    document?.web3ProposalId != null && !proposalDetails && !proposalError;
  const { mutate: votersMutate } = useMyVote(documentSlug);
  const {
    handleAccept,
    handleReject,
    handleCheckProposalExpiration,
    isCheckingExpiration,
  } = useVote({
    documentId: document?.id,
    proposalId: document?.web3ProposalId,
    authToken,
    tokenSymbol: proposalDetails?.tokens[0]?.symbol,
  });
  const { space } = useSpaceBySlug(spaceSlug);
  const { persons, spaces } = useMembers({
    spaceSlug,
    paginationDisabled: true,
  });
  const { tokens } = useDbTokens();
  const leadImage = useMemo(
    () =>
      resolveInviteLeadImage({
        leadImage: document?.leadImage,
        label: document?.label,
        title: document?.title,
        spaceLeadImage: space?.leadImage,
      }),
    [document?.leadImage, document?.label, document?.title, space?.leadImage],
  );
  const [isVoting, setIsVoting] = useState(false);
  const [voteError, setVoteError] = useState<string | null>(null);

  const vote = async (cast: () => Promise<unknown>) => {
    setIsVoting(true);
    setVoteError(null);
    try {
      await cast();
      void votersMutate();
      onVoted();
    } catch (error) {
      if (isUserRejectedRequest(error)) return;
      setVoteError(
        voteErrorMessage(
          error,
          tAgreementFlow('proposalLoader.transactionRevertedUnknownReason'),
          tAgreementFlow('proposalLoader.unknownErrorOccurred'),
        ),
      );
    } finally {
      setIsVoting(false);
    }
  };

  return (
    <ProposalOverlayShell>
      <LoadingBackdrop
        progress={isVoting ? 50 : 70}
        isLoading={isVoting || Boolean(voteError)}
        message={
          voteError ? (
            <div className="space-y-2 text-center">
              <div className="mx-6 font-medium text-error-9">{voteError}</div>
              <Button
                onClick={() => setVoteError(null)}
                className="w-fit justify-start rounded-lg text-white"
              >
                {tAgreementFlow('proposalLoader.retry')}
              </Button>
            </div>
          ) : (
            <span>{tAgreementFlow('proposalLoader.processingVote')}</span>
          )
        }
        className="-m-4 lg:-m-7"
      >
        {/*
          The shell pads its panel, and the detail's CLOSE bar is the first
          thing in it. Pulling the detail up by that padding puts the bar at
          the top edge, with no empty band above it.
        */}
        <div className="-mt-4 lg:-mt-7" data-testid="home-proposal-detail">
          <ProposalDetail
            documentId={document?.id}
            membersForWhitelist={persons?.data}
            spacesForWhitelist={spaces?.data}
            closeUrl={getDhoPathAgreements(lang, spaceSlug)}
            onClose={onClose}
            onAccept={() => vote(handleAccept)}
            onReject={() => vote(handleReject)}
            onCheckProposalExpiration={async () => {
              try {
                await handleCheckProposalExpiration();
              } catch (error) {
                console.debug(error);
              }
            }}
            isCheckingExpiration={isCheckingExpiration}
            isVoting={isVoting}
            content={document?.description}
            creator={{
              id: document?.creator?.id ?? document?.creatorId,
              avatar: document?.creator?.avatarUrl || '',
              name: document?.creator?.name || '',
              surname: document?.creator?.surname || '',
              address: document?.creator?.address || '',
            }}
            title={document?.title}
            status={document?.state}
            isLoading={isLoading || isProposalDataPending}
            leadImage={leadImage}
            videoUrl={document?.videoUrl}
            attachments={document?.attachments}
            proposalId={document?.web3ProposalId}
            web3SpaceId={space?.web3SpaceId ?? undefined}
            spaceSlug={spaceSlug}
            label={document?.label || ''}
            documentSlug={documentSlug}
            chatRoomId={document?.chatRoomId}
            chatRoomResolved={!isLoading}
            dbTokens={tokens || []}
            onWithdrawSuccess={async () => {
              onClose();
            }}
          />
        </div>
      </LoadingBackdrop>
    </ProposalOverlayShell>
  );
}
