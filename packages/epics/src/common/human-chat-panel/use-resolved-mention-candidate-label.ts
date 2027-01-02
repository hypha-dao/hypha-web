'use client';

import { useAuthentication } from '@hypha-platform/authentication';
import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import {
  useJwt,
  useUserPrivyIdByMatrixId,
  usePersonBySub,
} from '@hypha-platform/core/client';
import {
  looksLikeTechnicalMatrixDisplayName,
  matrixUserIdToCanonicalPrivySub,
  shortenMatrixIdForDisplay,
} from './matrix-room-member-display';

/** Minimal fields for Matrix→Person resolution (matches mention picker rows). */
export type MentionPickCandidate = {
  userId: string;
  displayLabel: string;
  privySub?: string;
  /** Name and photo already come from a Hypha profile, so nothing is looked up. */
  profileLoaded?: boolean;
  /** A batched profile lookup covers this row, so it must not start its own. */
  profilePending?: boolean;
};

export function formatHyphaPersonName(p: {
  name?: string | null;
  surname?: string | null;
  nickname?: string | null;
}): string {
  const full = [p.name, p.surname].filter(Boolean).join(' ').trim();
  if (full) return full;
  return p.nickname?.trim() ?? '';
}

/**
 * Same resolution as {@link HumanChatMentionCandidateRow}: Matrix → Privy link → Person profile,
 * else Matrix fallback label (may be shortened MXID for bridged users).
 */
export function useResolvedMentionCandidateLabel(
  candidate: MentionPickCandidate | null,
): {
  resolvedLabel: string;
  busy: boolean;
  avatarUrl?: string;
  /** True only while the row has no name to show; a pending photo never blocks. */
  pickDisabled: boolean;
} {
  const t = useTranslations('HumanChatPanel');
  const unknownLabel = t('unknownMember');
  const matrixUserId = candidate?.userId ?? '';
  const matrixFallbackLabel = candidate?.displayLabel ?? '';
  const privySub = candidate?.privySub;
  const profileLoaded = Boolean(candidate?.profileLoaded);
  const profilePending = !profileLoaded && Boolean(candidate?.profilePending);
  const needsOwnLookup = !profileLoaded && !profilePending;
  const canonicalSub = matrixUserId
    ? matrixUserIdToCanonicalPrivySub(matrixUserId)
    : null;
  const needsMatrixLinkLookup = Boolean(
    needsOwnLookup && matrixUserId && !privySub && !canonicalSub,
  );

  const { privyUserId: linkedSub, isLoading: loadingLink } =
    useUserPrivyIdByMatrixId({
      matrixUserId: needsMatrixLinkLookup ? matrixUserId : undefined,
    });
  const resolvedSub = needsOwnLookup
    ? privySub ?? canonicalSub ?? linkedSub
    : undefined;
  const { user } = useAuthentication();
  const { jwt, isLoadingJwt } = useJwt();
  const { person: fetchedPerson, isLoading: loadingPerson } = usePersonBySub({
    sub: resolvedSub,
  });
  const person = needsOwnLookup ? fetchedPerson : undefined;

  const resolvedLabel = useMemo(() => {
    if (!candidate) return '';
    const fromPerson = person ? formatHyphaPersonName(person) : '';
    if (fromPerson.trim()) return fromPerson;
    const fallback = matrixFallbackLabel.trim();
    if (
      fallback &&
      !looksLikeTechnicalMatrixDisplayName(fallback, matrixUserId)
    ) {
      return fallback;
    }
    return '';
  }, [candidate, matrixFallbackLabel, matrixUserId, person]);

  /**
   * Person fetch needs JWT; `usePersonBySub` is idle until then. Stay busy while auth is
   * still resolving JWT (but not forever when logged out — no user to wait for).
   */
  const jwtBlockingForPerson =
    Boolean(resolvedSub) &&
    ((user && isLoadingJwt && !jwt) || (!user && isLoadingJwt));
  /** True while Matrix→Privy link, JWT bootstrap, or Person profile is still loading. */
  const busy =
    Boolean(candidate) &&
    (profilePending ||
      (needsMatrixLinkLookup && loadingLink) ||
      (Boolean(resolvedSub) && (loadingPerson || jwtBlockingForPerson)));

  /** A shortened Matrix id is still shown when nothing better exists, but it is not a name. */
  const hasRealName =
    Boolean(resolvedLabel) &&
    resolvedLabel !== unknownLabel &&
    resolvedLabel !== shortenMatrixIdForDisplay(matrixUserId);

  const avatarUrl = person?.avatarUrl?.trim() || undefined;

  return {
    resolvedLabel,
    busy,
    avatarUrl,
    /**
     * Without a real name, wait for resolution to settle so we never insert a
     * shortened MXID or "Unknown member" by mistake.
     */
    pickDisabled: busy && !hasRealName,
  };
}
