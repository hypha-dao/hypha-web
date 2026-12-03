'use client';

import { useEffect, useState } from 'react';
import {
  readRecentSpaceSlugs,
  subscribeRecentSpaceSlugs,
} from './recent-space-history';
import {
  readAppLayoutMode,
  subscribeAppLayoutMode,
  type AppLayoutMode,
} from './app-layout-mode';

/** Saved layout. Complete until the stored choice is read, so the first paint matches today. */
export function useAppLayoutMode(): AppLayoutMode {
  const [mode, setMode] = useState<AppLayoutMode>('complete');
  useEffect(() => {
    setMode(readAppLayoutMode());
    return subscribeAppLayoutMode(setMode);
  }, []);
  return mode;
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
