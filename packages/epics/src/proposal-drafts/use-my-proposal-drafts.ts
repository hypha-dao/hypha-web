'use client';

import useSWR from 'swr';
import { useAuthentication } from '@hypha-platform/authentication';
import { listProposalDraftsRequest } from './requests';

export const PROPOSAL_DRAFTS_SWR_KEY = 'proposal-drafts' as const;

/** Matches every cached drafts list of a space (one per signed-in person). */
export function proposalDraftsSwrMatcher(spaceSlug: string) {
  return (key: unknown) =>
    Array.isArray(key) &&
    key[0] === PROPOSAL_DRAFTS_SWR_KEY &&
    key[1] === spaceSlug;
}

/** The signed-in person's own proposal drafts in a space, newest first. */
export function useMyProposalDrafts(spaceSlug: string | undefined) {
  const { getAccessToken, user, isLoading: authLoading } = useAuthentication();
  const viewerKey = authLoading ? null : user?.id ?? null;

  const { data, error, isLoading, mutate } = useSWR(
    spaceSlug && viewerKey
      ? [PROPOSAL_DRAFTS_SWR_KEY, spaceSlug, viewerKey]
      : null,
    ([, slug]) =>
      listProposalDraftsRequest({ spaceSlug: slug, getAccessToken }),
    { revalidateOnFocus: true },
  );

  return {
    drafts: data ?? [],
    error,
    isLoading: authLoading || (Boolean(viewerKey) && isLoading),
    refresh: mutate,
  };
}
