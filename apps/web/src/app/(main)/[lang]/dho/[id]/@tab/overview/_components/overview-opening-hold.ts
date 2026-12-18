'use client';

import { useBootHold } from '@hypha-platform/epics/boot-hold';

/** A hung section must not pin the splash. */
const OVERVIEW_OPENING_HOLD_MS = 20_000;

/**
 * Keep the opening frame up while a visible overview section is still
 * fetching. The member page alone is not the screen: mission, stats, quests,
 * signals, calls, and treasury each paint their own mask after it.
 */
export function useOverviewOpeningHold(id: string, holding: boolean) {
  useBootHold(id, holding, OVERVIEW_OPENING_HOLD_MS);
}
