'use client';

import { useBootCovering, useBootHold } from '@hypha-platform/epics/boot-hold';

import {
  TabLoadingSkeleton,
  type TabLoadingLayout,
} from './tab-loading-skeleton';

/** A hung segment must not pin the opening splash. */
const TAB_SEGMENT_HOLD_MS = 20_000;

type TabSegmentLoadingProps = {
  layout?: TabLoadingLayout;
  showTitle?: boolean;
  /** Distinct hold id when several segments can mount in one visit. */
  holdId?: string;
};

/**
 * First open: hold the splash and paint nothing underneath. Soft tab switches
 * after boot still show the skeleton mask.
 */
export function TabSegmentLoading({
  layout,
  showTitle,
  holdId = 'tab-segment-loading',
}: TabSegmentLoadingProps) {
  const covering = useBootCovering();
  useBootHold(holdId, true, TAB_SEGMENT_HOLD_MS);
  if (covering) return null;
  return <TabLoadingSkeleton layout={layout} showTitle={showTitle} />;
}
