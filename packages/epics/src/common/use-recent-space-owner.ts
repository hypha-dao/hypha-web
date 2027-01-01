'use client';

import { useSyncExternalStore } from 'react';

import {
  currentRecentSpaceOwner,
  subscribeRecentSpaceOwner,
} from './recent-space-history';

const nobodyOnServer = () => null;

/**
 * Whose visit history is read now (null: nobody's). For a component that
 * reads the history while rendering, such as the last space to reopen: it
 * renders again when the owner is known or changes.
 */
export function useRecentSpaceOwner(): string | null {
  return useSyncExternalStore(
    subscribeRecentSpaceOwner,
    currentRecentSpaceOwner,
    nobodyOnServer,
  );
}
