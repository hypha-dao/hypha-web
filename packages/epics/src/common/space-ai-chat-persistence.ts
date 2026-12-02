'use client';

import type { StoredOnboardingChatMessage } from './ai-onboarding-context';

const STORAGE_PREFIX = 'hypha:space-ai-chat:';

/** Same-tab notice so overview Ask and the left rail stay on one transcript. */
export const SPACE_AI_CHAT_UPDATED_EVENT = 'hypha:space-ai-chat-updated';

export type SpaceAiChatUpdatedDetail = {
  spaceSlug: string;
  messageCount: number;
};

function storageKey(spaceSlug: string): string {
  return `${STORAGE_PREFIX}${spaceSlug.trim()}`;
}

function notifySpaceAiChatUpdated(
  spaceSlug: string,
  messageCount: number,
): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<SpaceAiChatUpdatedDetail>(SPACE_AI_CHAT_UPDATED_EVENT, {
      detail: { spaceSlug, messageCount },
    }),
  );
}

export function saveSpaceAiChatMessages(
  spaceSlug: string,
  messages: StoredOnboardingChatMessage[],
): void {
  if (typeof window === 'undefined') return;
  const slug = spaceSlug.trim();
  if (!slug) return;
  try {
    window.sessionStorage.setItem(storageKey(slug), JSON.stringify(messages));
    notifySpaceAiChatUpdated(slug, messages.length);
  } catch {
    // Ignore quota / private mode failures.
  }
}

export function readSpaceAiChatMessages(
  spaceSlug: string,
): StoredOnboardingChatMessage[] | undefined {
  if (typeof window === 'undefined') return undefined;
  const slug = spaceSlug.trim();
  if (!slug) return undefined;
  try {
    const raw = window.sessionStorage.getItem(storageKey(slug));
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return undefined;
    return parsed.filter(
      (entry): entry is StoredOnboardingChatMessage =>
        !!entry &&
        typeof entry === 'object' &&
        typeof (entry as StoredOnboardingChatMessage).id === 'string' &&
        typeof (entry as StoredOnboardingChatMessage).role === 'string',
    );
  } catch {
    return undefined;
  }
}

export function clearSpaceAiChatMessages(spaceSlug: string): void {
  if (typeof window === 'undefined') return;
  const slug = spaceSlug.trim();
  if (!slug) return;
  window.sessionStorage.removeItem(storageKey(slug));
  notifySpaceAiChatUpdated(slug, 0);
}
