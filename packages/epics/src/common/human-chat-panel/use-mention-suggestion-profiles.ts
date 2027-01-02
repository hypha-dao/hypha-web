'use client';

import { useMemo } from 'react';
import { usePeopleBySubs } from '@hypha-platform/core/client';

import type { ChatMentionCandidate } from './human-chat-panel-chat-bar';
import { matrixUserIdToCanonicalPrivySub } from './matrix-room-member-display';
import { formatHyphaPersonName } from './use-resolved-mention-candidate-label';

/** Privy sub to look up for a row, or null when there is nothing to look up in the batch. */
function suggestionProfileSub(candidate: ChatMentionCandidate): string | null {
  if (candidate.profileLoaded) return null;
  if (candidate.skills?.length || candidate.agentIcon) return null;
  return (
    candidate.privySub?.trim() ||
    matrixUserIdToCanonicalPrivySub(candidate.userId)
  );
}

/**
 * Hypha names and photos for the visible `@` rows, in one request.
 *
 * Next.js runs server actions one after another, so a lookup per row makes the
 * last row wait for every row before it.
 */
export function useMentionSuggestionProfiles(
  suggestions: ChatMentionCandidate[],
): ChatMentionCandidate[] {
  const subs = useMemo(
    () =>
      suggestions
        .map(suggestionProfileSub)
        .filter((sub): sub is string => Boolean(sub)),
    [suggestions],
  );
  const { peopleBySub, pendingSubs, isLoading } = usePeopleBySubs({ subs });
  if (subs.length === 0) return suggestions;

  return suggestions.map((candidate) => {
    const sub = suggestionProfileSub(candidate);
    if (!sub) return candidate;
    const person = peopleBySub.get(sub);
    if (person) {
      return {
        ...candidate,
        displayLabel: formatHyphaPersonName(person) || candidate.displayLabel,
        avatarUrl: person.avatarUrl?.trim() || candidate.avatarUrl,
        profileLoaded: true,
      };
    }
    return isLoading && pendingSubs.has(sub)
      ? { ...candidate, profilePending: true }
      : candidate;
  });
}
