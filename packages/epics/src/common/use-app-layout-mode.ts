'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useIsMobile } from '@hypha-platform/ui';
import {
  readRecentSpaceSlugs,
  subscribeRecentSpaceSlugs,
} from './recent-space-history';
import {
  layoutModeForViewport,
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
 * Layout in effect for this screen. Complete on the server; the stored choice
 * on the client so a Focus (or Expanded) pick is still that choice the next
 * time they open the app on iPad or desktop. A phone always uses Focus, and
 * that does not overwrite the stored choice.
 */
export function useAppLayoutMode(): AppLayoutMode {
  const stored = useSyncExternalStore(
    subscribeLayoutMode,
    readAppLayoutMode,
    () => 'complete' as const,
  );
  const isPhone = useIsMobile() === true;
  return layoutModeForViewport(stored, isPhone);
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
