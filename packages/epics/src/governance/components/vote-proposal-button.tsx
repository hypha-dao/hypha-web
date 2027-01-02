import {
  DocumentStatus,
  useIsDelegate,
  useMyVote,
  useProposalDetailsWeb3Rpc,
} from '@hypha-platform/core/client';
import { Button } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import React from 'react';
import { useTranslations } from 'next-intl';
import { useSpaceMember } from '../../spaces';
import { formatISO, isPast } from 'date-fns';

/** Shared chrome for proposal-card vote CTAs — quiet craft outline, compact height. */
const voteButtonClassName =
  'h-8 max-h-8 min-h-8 shrink-0 px-3.5 text-[10px] tracking-[0.1em] border-border/55 shadow-none';

export const VoteProposalButton = ({
  documentSlug,
  web3ProposalId,
  web3SpaceId,
  proposalStatus,
  className,
}: {
  documentSlug?: string;
  web3ProposalId: number;
  web3SpaceId: number;
  proposalStatus?: DocumentStatus;
  className?: string;
}) => {
  const t = useTranslations('ProposalDetails.voteButton');
  const { myVote } = useMyVote(documentSlug);
  // The on-chain state only decides "confirm decision" on a proposal still on
  // vote. A settled card (accepted, rejected) shows the person's vote and
  // nothing else from it, so it is not read: that was one read per card, again
  // on every return to the tab.
  const isSettledCard =
    proposalStatus === 'accepted' || proposalStatus === 'rejected';
  const { proposalDetails } = useProposalDetailsWeb3Rpc({
    proposalId: isSettledCard ? null : web3ProposalId,
  });
  const { isMember } = useSpaceMember({
    spaceId: web3SpaceId,
  });
  const { isDelegate } = useIsDelegate({
    spaceId: web3SpaceId,
  });
  const output = React.useMemo(() => {
    const expired = proposalDetails?.expired;
    const executed = proposalDetails?.executed;
    const endTime = formatISO(new Date(proposalDetails?.endTime || new Date()));
    const needsDecision = isPast(new Date(endTime)) && !executed && !expired;
    if (!isMember && !isDelegate) {
      return null;
    }
    if (proposalStatus === 'onVoting' && needsDecision) {
      return (
        <Button
          size="sm"
          className={cn(
            voteButtonClassName,
            'border-foreground/20 bg-foreground/[0.03] hover:border-foreground/35 hover:bg-foreground/5',
            className,
          )}
          variant="outline"
          colorVariant="accent"
        >
          {t('confirmDecision')}
        </Button>
      );
    }
    const isSettled =
      proposalStatus === 'accepted' || proposalStatus === 'rejected';
    switch (myVote) {
      case 'yes':
        return (
          <Button
            size="sm"
            className={cn(
              voteButtonClassName,
              'border-success-8/70 bg-success-3 text-success-11 hover:bg-success-4',
              className,
            )}
            variant="outline"
            colorVariant="success"
            disabled={isSettled}
          >
            {t('youVotedYes')}
          </Button>
        );
      case 'no':
        return (
          <Button
            size="sm"
            className={cn(
              voteButtonClassName,
              'border-error-8/70 bg-error-3 text-error-11 hover:bg-error-4',
              className,
            )}
            variant="outline"
            colorVariant="error"
            disabled={isSettled}
          >
            {t('youVotedNo')}
          </Button>
        );
      default:
        return (
          <Button
            size="sm"
            className={cn(
              voteButtonClassName,
              isSettled
                ? 'border-border/50 text-muted-foreground'
                : 'border-foreground/20 bg-foreground/[0.03] hover:border-foreground/35 hover:bg-foreground/5',
              className,
            )}
            variant="outline"
            colorVariant="accent"
            disabled={isSettled}
          >
            {isSettled ? t('noVote') : t('voteNow')}
          </Button>
        );
    }
  }, [
    proposalStatus,
    myVote,
    proposalDetails,
    isMember,
    isDelegate,
    t,
    className,
  ]);
  return output;
};
