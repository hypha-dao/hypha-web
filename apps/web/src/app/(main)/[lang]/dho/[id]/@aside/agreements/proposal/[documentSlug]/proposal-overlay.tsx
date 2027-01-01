'use client';

import {
  ProposalDetail,
  ProposalOverlayShell,
  resolveInviteLeadImage,
  useSpaceDocumentsWithStatuses,
  PROPOSAL_DOCUMENTS_DEFAULT_ORDER,
  useDbTokens,
  holdDetailScreenSettled,
} from '@hypha-platform/epics';
import { useParams } from 'next/navigation';
import { useMembers } from '@web/hooks/use-members';
import { Locale } from '@hypha-platform/i18n';
import { useDocumentSlug } from '@web/hooks/use-document-slug';
import { useDocumentBySlug } from '@web/hooks/use-document-by-slug';
import { getDhoPathAgreements } from '../../../../@tab/agreements/constants';
import {
  useVote,
  useJwt,
  useProposalDetailsWeb3Rpc,
  useSpaceBySlug,
  useMyVote,
  extractRevertReason,
  isUserRejectedRequest,
} from '@hypha-platform/core/client';
import { LoadingBackdrop, Button } from '@hypha-platform/ui';
import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { ProposalOverlaySpace } from './proposal-overlay-space';

function parseRevertReason(
  error: unknown,
  unknownTransactionReason: string,
  unknownError: string,
): string {
  const raw =
    typeof error === 'string'
      ? error
      : (error as { message?: unknown } | null | undefined)?.message;
  const message = typeof raw === 'string' ? raw : '';

  const start = message.indexOf('Execution reverted with reason:');
  const end = message.indexOf('Request Arguments');

  if (start !== -1) {
    const reasonStart = start + 'Execution reverted with reason:'.length;
    const reason =
      end !== -1
        ? message.substring(reasonStart, end).trim()
        : message.substring(reasonStart).trim();
    return extractRevertReason(reason) || unknownTransactionReason;
  }
  return message || unknownError;
}

/**
 * The proposal detail over the agreements list. `space` is the space row the
 * server page already has: with it the space-scoped reads (space details,
 * membership, delegate, documents) start with the document request instead of
 * after the client's own space request.
 */
export function ProposalOverlay({
  space: spaceFromServer,
}: {
  space?: ProposalOverlaySpace | null;
}) {
  const tAgreementFlow = useTranslations('AgreementFlow');
  const { jwt: authToken } = useJwt();
  const { id, lang } = useParams();
  const documentSlug = useDocumentSlug();
  const { document, isLoading } = useDocumentBySlug(documentSlug);
  const {
    proposalDetails,
    isLoading: isLoadingProposal,
    error: proposalError,
    refreshUntilVoteApplied,
  } = useProposalDetailsWeb3Rpc({
    proposalId: document?.web3ProposalId as number,
  });
  // While the document says this is a proposal (has a web3ProposalId) but the
  // on-chain details haven't arrived yet, keep the voting block in its loading
  // state. Otherwise quorum/unity/vote bars briefly render as 0 and then jump
  // to their real values - the visible "flicker" when opening the modal. Stop
  // waiting once the RPC read errors, otherwise the skeleton would be stuck
  // forever (proposalDetails never arrives) instead of surfacing the failure.
  // The head and the body do not wait on it: they come from the document.
  const isProposalDataPending =
    document?.web3ProposalId != null && !proposalDetails && !proposalError;
  // The nav bars hold their screen prefetch on this URL until the proposal
  // and its vote are in, so a dozen other screens do not load ahead of it.
  const isProposalSettled = !isLoading && !isProposalDataPending;
  useEffect(() => {
    if (!isProposalSettled) return;
    return holdDetailScreenSettled();
  }, [isProposalSettled]);
  const { mutate: votersMutate, myVote } = useMyVote(documentSlug);
  const {
    handleAccept,
    handleReject,
    handleCheckProposalExpiration,
    isCheckingExpiration,
  } = useVote({
    documentId: document?.id,
    proposalId: document?.web3ProposalId,
    authToken: authToken,
    tokenSymbol: proposalDetails?.tokens[0]?.symbol,
  });
  const { space: spaceFromClient } = useSpaceBySlug(id as string);
  // The client's space request is only the fallback for a page that came
  // without the server's row.
  const space = spaceFromServer ?? spaceFromClient;
  // The whole roster is only read to resubmit an Update Token proposal, so it
  // is not asked for on any other proposal.
  const { persons: resubmitPersons, spaces: resubmitSpaces } = useMembers({
    spaceSlug: document?.label === 'Update Token' ? space?.slug : undefined,
    paginationDisabled: true,
  });
  const { update } = useSpaceDocumentsWithStatuses({
    spaceSlug: space?.slug as string,
    spaceId: space?.web3SpaceId as number,
    order: PROPOSAL_DOCUMENTS_DEFAULT_ORDER,
  });
  const { tokens } = useDbTokens();
  const proposalLeadImage = useMemo(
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
  const [progress, setProgress] = useState(0);
  const [voteMessage, setVoteMessage] = useState(
    tAgreementFlow('proposalLoader.processingVote'),
  );
  const [voteError, setVoteError] = useState<string | null>(null);
  const [canRetry, setCanRetry] = useState(false);

  const voteAndRefresh = async (voteFn: () => Promise<unknown>) => {
    setIsVoting(true);
    setProgress(0);
    setVoteMessage(tAgreementFlow('proposalLoader.processingVote'));
    setVoteError(null);
    setCanRetry(false);

    try {
      await voteFn();
      setProgress(25);
      setVoteMessage(tAgreementFlow('proposalLoader.savingVote'));
      await update();
      setProgress(70);
      setVoteMessage(tAgreementFlow('proposalLoader.gettingUpdatedData'));
      // Refresh the on-chain proposal details alongside the voters list so the
      // quorum/unity bars reflect the new vote the instant the loading overlay
      // closes, instead of waiting up to 10s for the next background poll. The
      // RPC read can briefly lag the just-mined vote, so retry until the tally
      // actually changes rather than trusting a single (possibly stale) read.
      await Promise.all([votersMutate(), refreshUntilVoteApplied()]);
      setProgress(100);
      setVoteMessage(tAgreementFlow('proposalLoader.voteProcessed'));
    } catch (err: unknown) {
      // Wallet cancel must return to the proposal — do not leave the loading
      // backdrop stuck on voteError.
      if (isUserRejectedRequest(err)) {
        setProgress(0);
        setVoteError(null);
        setCanRetry(false);
        setVoteMessage(tAgreementFlow('proposalLoader.processingVote'));
        return;
      }
      const parsedMessage = parseRevertReason(
        err,
        tAgreementFlow('proposalLoader.transactionRevertedUnknownReason'),
        tAgreementFlow('proposalLoader.unknownErrorOccurred'),
      );
      console.error('Error during vote process:', parsedMessage);
      setProgress(70);
      setVoteMessage(tAgreementFlow('proposalLoader.somethingWentWrong'));
      setVoteError(parsedMessage);
      setCanRetry(true);
    } finally {
      setIsVoting(false);
    }
  };

  useEffect(() => {
    if (myVote !== null && !isLoadingProposal && !isLoading) {
      setIsVoting(false);
      setProgress(100);
      setVoteMessage(tAgreementFlow('proposalLoader.voteProcessed'));
    }
  }, [myVote, votersMutate, isLoading, isLoadingProposal, tAgreementFlow]);

  const handleOnAccept = async () => voteAndRefresh(handleAccept);
  const handleOnReject = async () => voteAndRefresh(handleReject);

  const handleOnCheckProposalExpiration = async () => {
    try {
      await handleCheckProposalExpiration();
      await update();
    } catch (err) {
      console.debug(err);
    }
  };

  return (
    <ProposalOverlayShell>
      <LoadingBackdrop
        progress={progress}
        isLoading={isVoting || !!voteError}
        message={
          voteError ? (
            <div className="text-center space-y-2">
              <div className="text-error-9 font-medium ml-6 mr-6">
                {voteError}
              </div>
              {canRetry && (
                <Button
                  onClick={() => {
                    setVoteError(null);
                    setProgress(0);
                    setVoteMessage('');
                  }}
                  className="rounded-lg justify-start text-white w-fit"
                >
                  {tAgreementFlow('proposalLoader.retry')}
                </Button>
              )}
            </div>
          ) : isLoading ? (
            <span>{tAgreementFlow('proposalLoader.pleaseWait')}</span>
          ) : (
            <span>{voteMessage}</span>
          )
        }
        className="-m-4 lg:-m-7"
      >
        <ProposalDetail
          documentId={document?.id}
          membersForWhitelist={resubmitPersons?.data}
          spacesForWhitelist={resubmitSpaces?.data}
          closeUrl={getDhoPathAgreements(lang as Locale, id as string)}
          onAccept={handleOnAccept}
          onReject={handleOnReject}
          onCheckProposalExpiration={handleOnCheckProposalExpiration}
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
          isLoading={isLoading}
          isProposalDataPending={isProposalDataPending}
          leadImage={proposalLeadImage}
          spaceLeadImage={
            spaceFromServer ? spaceFromServer.leadImage ?? null : undefined
          }
          videoUrl={document?.videoUrl}
          attachments={document?.attachments}
          proposalId={document?.web3ProposalId}
          web3SpaceId={space?.web3SpaceId ?? undefined}
          spaceSlug={space?.slug || ''}
          label={document?.label || ''}
          documentSlug={documentSlug}
          chatRoomId={document?.chatRoomId}
          chatRoomResolved={!isLoading}
          dbTokens={tokens || []}
          onWithdrawSuccess={async () => {
            await update();
          }}
        />
      </LoadingBackdrop>
    </ProposalOverlayShell>
  );
}
