'use client';

import { useProposalVoting } from './useProposalVoting';
import { useProposalEvents } from './useProposalEvents';
import { useProposalActionActive } from './proposal-action-activity';
import { useJoinSpaceProposalHandler } from '@hypha-platform/core/client';
import { useCallback } from 'react';

export const useVote = ({
  documentId,
  proposalId,
  tokenSymbol,
  authToken,
}: {
  documentId?: number | null;
  proposalId?: number | null;
  tokenSymbol?: string | null;
  authToken?: string | null;
}) => {
  const voting = useProposalVoting({ proposalId });
  const { handleJoinSpaceExecutedProposal } = useJoinSpaceProposalHandler({
    authToken,
  });

  const onProposalExecuted = useCallback(
    async (transactionHash: string) => {
      if (proposalId) {
        await handleJoinSpaceExecutedProposal(
          Number(proposalId),
          transactionHash as `0x${string}`,
        );
      }
    },
    [proposalId, handleJoinSpaceExecutedProposal],
  );

  // The five chain watchers only run while this person acts on the proposal
  // (vote, expiry check, withdrawal) and for a bounded window after: reading a
  // proposal polls nothing.
  const watchEvents = useProposalActionActive(proposalId);

  const { isDeletingToken, isUpdatingToken } = useProposalEvents({
    enabled: watchEvents,
    documentId,
    proposalId,
    tokenSymbol,
    authToken,
    onProposalExecuted,
  });

  const handleCheckProposalExpiration = async () => {
    try {
      await voting.handleCheckProposalExpiration();
    } catch (error) {
      console.error('Error in check proposal expiration:', error);
      throw error;
    }
  };

  return {
    ...voting,
    handleCheckProposalExpiration,
    isDeletingToken,
    isUpdatingToken,
  };
};
