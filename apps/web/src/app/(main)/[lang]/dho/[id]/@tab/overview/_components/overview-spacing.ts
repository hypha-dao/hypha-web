/**
 * Overview spacing on the Hypha `@theme` scale in `packages/ui-utils`
 * (`--spacing-1` 4px … `--spacing-9` 64px).
 *
 * Banner → title matches Coherence / Signals / Quests (`py-4` = 16px).
 * Mission card → stat cards is `--spacing-9` plus an extra `--spacing-5` on
 * the stats row (64 + 24 = 88px) so that gap stays clearly larger than the
 * main-column stack (`gap-9` = 64px: cards → Quests, Quests → Top Signals,
 * Ask → Top Signals). Rail tiles use `--spacing-8` (48px) at every
 * breakpoint.
 */
export const OVERVIEW_PAGE_PAD_CLASS = 'py-4';

export const OVERVIEW_MISSION_TO_STATS_GAP_CLASS = 'gap-9';

export const OVERVIEW_MISSION_STATS_EXTRA_CLASS = 'mt-5';

export const OVERVIEW_MAIN_SECTION_GAP_CLASS = 'gap-9';

export const OVERVIEW_RAIL_SECTION_GAP_CLASS = 'gap-8';
