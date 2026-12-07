'use client';

import { useSyncExternalStore } from 'react';

/**
 * Choice for a space in Focus, and on the narrow messages layout: every
 * conversation, or only that space. One plain localStorage string (`all` or
 * `space`) so the space messages screen and the chat side panel stay on the
 * same scope. Not a database column and not a JSON document.
 */
export const MOBILE_MESSAGES_SCOPE_KEY = 'hypha.mobile-messages-scope';
export const MOBILE_MESSAGES_SCOPE_EVENT = 'hypha:mobile-messages-scope';

export type MobileMessagesScope = 'all' | 'space';

/** In-session override when localStorage cannot persist the choice. */
let memoryScope: MobileMessagesScope | null = null;

export function isMobileMessagesScope(
  value: unknown,
): value is MobileMessagesScope {
  return value === 'all' || value === 'space';
}

export function readMobileMessagesScope(): MobileMessagesScope {
  if (typeof window === 'undefined') return 'space';
  if (memoryScope) return memoryScope;
  try {
    const value = window.localStorage.getItem(MOBILE_MESSAGES_SCOPE_KEY);
    return isMobileMessagesScope(value) ? value : 'space';
  } catch {
    return 'space';
  }
}

export function writeMobileMessagesScope(scope: MobileMessagesScope) {
  if (typeof window === 'undefined') return;
  if (!isMobileMessagesScope(scope)) return;
  try {
    window.localStorage.setItem(MOBILE_MESSAGES_SCOPE_KEY, scope);
    memoryScope = null;
  } catch {
    memoryScope = scope;
  }
  window.dispatchEvent(new Event(MOBILE_MESSAGES_SCOPE_EVENT));
}

export function subscribeMobileMessagesScope(
  onChange: (scope: MobileMessagesScope) => void,
): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const sync = () => onChange(readMobileMessagesScope());
  const onStorage = (event: StorageEvent) => {
    if (event.key && event.key !== MOBILE_MESSAGES_SCOPE_KEY) return;
    memoryScope = null;
    sync();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(MOBILE_MESSAGES_SCOPE_EVENT, sync);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(MOBILE_MESSAGES_SCOPE_EVENT, sync);
  };
}

/**
 * Slug the list should keep. When the choice applies (Focus, or the narrow
 * messages layout), `all` drops the slug so the menu and the side panel both
 * show every message. Otherwise the list stays on this space.
 */
export function messagesListSpaceSlug(input: {
  spaceSlug?: string | null;
  scope: MobileMessagesScope;
  choiceApplies: boolean;
}): string | undefined {
  const slug = input.spaceSlug?.trim();
  if (!slug) return undefined;
  if (!input.choiceApplies) return slug;
  return input.scope === 'space' ? slug : undefined;
}

function subscribeScope(onStoreChange: () => void) {
  return subscribeMobileMessagesScope(() => {
    onStoreChange();
  });
}

export function useMobileMessagesScope(): MobileMessagesScope {
  return useSyncExternalStore(
    subscribeScope,
    readMobileMessagesScope,
    () => 'space' as const,
  );
}
