'use client';

import { useBootHold } from '@hypha-platform/epics/boot-hold';

/**
 * The overview segment shows this while the page is still resolving. The
 * shell's page gate would otherwise drop the splash onto that mask. Hold
 * until the real overview mounts and takes over with its own holds.
 */
const OVERVIEW_LOADING_HOLD_MS = 20_000;

export function OverviewLoadingHold() {
  useBootHold('overview-loading', true, OVERVIEW_LOADING_HOLD_MS);
  return null;
}
