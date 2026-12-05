'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  readRecentSpaceSlugs,
  subscribeRecentSpaceSlugs,
} from './recent-space-history';
import {
  readAppLayoutMode,
  subscribeAppLayoutMode,
  type AppLayoutMode,
} from './app-layout-mode';

function subscribeLayoutMode(onStoreChange: () => void) {
  return subscribeAppLayoutMode(() => {
    onStoreChange();
  });
}

/**
 * Saved layout. Complete on the server; the stored choice on the client so a
 * Focus (or Expanded) pick is still Focus the next time they open the app.
 */
export function useAppLayoutMode(): AppLayoutMode {
  return useSyncExternalStore(
    subscribeLayoutMode,
    readAppLayoutMode,
    () => 'complete',
  );
}

/** Last space the member opened. Focus uses it when the current page is not a space. */
export function useRecentSpaceSlug(): string | null {
  const [slug, setSlug] = useState<string | null>(null);
  useEffect(() => {
    const sync = (slugs: string[]) => setSlug(slugs[0] ?? null);
    sync(readRecentSpaceSlugs());
    return subscribeRecentSpaceSlugs(sync);
  }, []);
  return slug;
}
