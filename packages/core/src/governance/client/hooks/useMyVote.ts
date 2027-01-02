'use client';

import { useMe, useProposalVoters } from '@hypha-platform/core/client';

/**
 * The signed-in member's own vote on a proposal.
 *
 * The voters list does not depend on who is asking, so it is requested while
 * the member's profile is still on its way, not after it: token, profile and
 * voters used to run one after the other, and "You voted" appeared last on
 * the page. A visitor who is known to be signed out has no vote to find, and
 * no request is made for them, as before.
 *
 * What is returned is unchanged: nothing is reported (no vote, not loading,
 * no error) until the member's address is known.
 */
export const useMyVote = (documentSlug?: string) => {
  const { person, isLoading: isPersonLoading } = useMe();
  const { voters, isLoading, error, mutate } = useProposalVoters(
    person?.address || isPersonLoading ? documentSlug : undefined,
  );

  if (!person?.address) {
    return { myVote: null, isLoading: false, error: undefined, mutate };
  }

  if (!voters || isLoading) {
    return { myVote: null, isLoading, error, mutate };
  }

  const myVoteData = voters.find(
    (v) => v.address.toLowerCase() === person.address?.toLowerCase(),
  );

  const myVote = myVoteData ? myVoteData.vote : null;

  return { myVote, isLoading, error, mutate };
};
