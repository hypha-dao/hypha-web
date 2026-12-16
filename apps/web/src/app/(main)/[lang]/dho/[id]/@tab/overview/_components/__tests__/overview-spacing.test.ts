import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  OVERVIEW_MAIN_SECTION_GAP_CLASS,
  OVERVIEW_PAGE_PAD_CLASS,
  OVERVIEW_RAIL_SECTION_GAP_CLASS,
} from '../overview-spacing';

const here = dirname(fileURLToPath(import.meta.url));

function read(relativeFromComponents: string) {
  return readFileSync(join(here, relativeFromComponents), 'utf8');
}

describe('overview spacing tokens', () => {
  it('uses the Hypha named scale that matches sibling space tabs', () => {
    // `--spacing-4` 16px, `--spacing-8` 48px, `--spacing-9` 64px
    expect(OVERVIEW_PAGE_PAD_CLASS).toBe('py-4');
    expect(OVERVIEW_MAIN_SECTION_GAP_CLASS).toBe('gap-9');
    expect(OVERVIEW_RAIL_SECTION_GAP_CLASS).toBe('gap-8');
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

  it('treats mission and stats as sibling sections in the main stack', () => {
    const dashboard = read('../space-dashboard.tsx');
    expect(dashboard).toContain("section === 'stats'");
    expect(dashboard).toContain('OverviewStatsWidget');
    const mission = read('../overview-mission-widget.tsx');
    expect(mission).not.toContain('OverviewMissionStatCard');
    expect(mission).not.toMatch(/flex min-w-0 flex-col gap-9/);
  });

  it('tightens mission card padding and header-to-body gap', () => {
    const mission = read('../overview-mission-widget.tsx');
    expect(mission).toMatch(
      /OverviewWidgetShell className="flex flex-col gap-3 p-4 sm:p-5"/,
    );
    expect(mission).not.toMatch(/gap-4 sm:gap-5/);
    expect(mission).not.toMatch(/p-5 sm:p-7/);
  });

  it('tightens upcoming-calls header, timezone line, and first row', () => {
    const upcoming = read('../overview-upcoming-calls-widget.tsx');
    expect(upcoming).toMatch(
      /OverviewWidgetShell className="flex flex-col gap-4"/,
    );
    expect(upcoming).toMatch(/flex min-w-0 flex-col gap-2/);
    expect(upcoming).not.toMatch(
      /OverviewWidgetShell className="flex flex-col gap-6"/,
    );
  });
});
