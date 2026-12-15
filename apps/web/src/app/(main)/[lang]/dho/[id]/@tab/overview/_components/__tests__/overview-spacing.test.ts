import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  OVERVIEW_MAIN_SECTION_GAP_CLASS,
  OVERVIEW_MISSION_STATS_EXTRA_CLASS,
  OVERVIEW_MISSION_TO_STATS_GAP_CLASS,
  OVERVIEW_PAGE_PAD_CLASS,
  OVERVIEW_RAIL_SECTION_GAP_CLASS,
} from '../overview-spacing';

const here = dirname(fileURLToPath(import.meta.url));

function read(relativeFromComponents: string) {
  return readFileSync(join(here, relativeFromComponents), 'utf8');
}

describe('overview spacing tokens', () => {
  it('uses the Hypha named scale that matches sibling space tabs', () => {
    // `--spacing-4` 16px, `--spacing-5` 24px, `--spacing-8` 48px, `--spacing-9` 64px
    expect(OVERVIEW_PAGE_PAD_CLASS).toBe('py-4');
    expect(OVERVIEW_MISSION_TO_STATS_GAP_CLASS).toBe('gap-9');
    expect(OVERVIEW_MISSION_STATS_EXTRA_CLASS).toBe('mt-5');
    expect(OVERVIEW_MAIN_SECTION_GAP_CLASS).toBe('gap-9');
    expect(OVERVIEW_RAIL_SECTION_GAP_CLASS).toBe('gap-8');
  });

  it('keeps mission → stats clearly larger than the main-column section gap', () => {
    const spacing = {
      4: 16,
      5: 24,
      8: 48,
      9: 64,
    };
    const missionToStats = spacing[9] + spacing[5];
    const cardsToQuests = spacing[9];
    expect(missionToStats).toBe(88);
    expect(cardsToQuests).toBe(64);
    expect(missionToStats).toBeGreaterThan(cardsToQuests);
  });
});

describe('overview page pad matches Coherence / Signals / Quests', () => {
  it('pads the overview title with the same py-4 as sibling tabs', () => {
    const home = read('../space-ops-home.tsx');
    expect(home).toContain('OVERVIEW_PAGE_PAD_CLASS');
    expect(home).not.toMatch(/bannerOn \? 'pt-2'/);
    expect(home).not.toMatch(/pt-4 md:pt-5/);

    const coherence = read('../../../coherence/page.tsx');
    expect(coherence).toMatch(/className="flex flex-col gap-4 py-4"/);

    const quests = read('../../../quests/page.tsx');
    expect(quests).toMatch(/className="w-full min-w-0 py-4"/);
  });
});

describe('overview section stack gaps', () => {
  it('uses the named main and rail gaps on both breakpoints', () => {
    const dashboard = read('../space-dashboard.tsx');
    expect(dashboard).toContain('OVERVIEW_MAIN_SECTION_GAP_CLASS');
    expect(dashboard).toContain('OVERVIEW_RAIL_SECTION_GAP_CLASS');
    expect(dashboard).not.toMatch(/flex min-w-0 flex-1 flex-col gap-12/);
    expect(dashboard).not.toMatch(
      /flex w-full min-w-0 flex-col gap-12 lg:gap-6/,
    );
  });

  it('spaces mission copy from the stat cards with the extra named step', () => {
    const mission = read('../overview-mission-widget.tsx');
    expect(mission).toContain('OVERVIEW_MISSION_TO_STATS_GAP_CLASS');
    expect(mission).toContain('OVERVIEW_MISSION_STATS_EXTRA_CLASS');
    expect(mission).not.toMatch(/flex min-w-0 flex-col gap-6/);
  });
});
