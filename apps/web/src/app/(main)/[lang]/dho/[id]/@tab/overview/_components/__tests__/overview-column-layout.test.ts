import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { OVERVIEW_COLUMN_CHILD_LAYOUT } from '../overview-column-layout';

const here = dirname(fileURLToPath(import.meta.url));

describe('OVERVIEW_COLUMN_CHILD_LAYOUT', () => {
  it('never reintroduces flex shrink / min-h-0 that crush fold tiles', () => {
    // flex-1 implies flex-shrink: 1; min-h-0 lets flex crush below content.
    // That combination painted holdings and governance on top of each other.
    expect(OVERVIEW_COLUMN_CHILD_LAYOUT).not.toMatch(/\bmin-h-0\b/);
    expect(OVERVIEW_COLUMN_CHILD_LAYOUT).not.toMatch(/\bflex-1\b/);
    expect(OVERVIEW_COLUMN_CHILD_LAYOUT).not.toMatch(/\]:shrink(?!-0)\b/);
    expect(OVERVIEW_COLUMN_CHILD_LAYOUT).toMatch(/\[&>\*\]:shrink-0/);
    expect(OVERVIEW_COLUMN_CHILD_LAYOUT).toMatch(/grow/);
  });
});

describe('space-dashboard-surface fold guard', () => {
  it('keeps a CSS min-content floor on overview column children', () => {
    const css = readFileSync(
      join(here, '../space-dashboard-surface.css'),
      'utf8',
    );
    expect(css).toMatch(/\[data-overview-column\]\s*>\s*\*/);
    expect(css).toMatch(/flex-shrink:\s*0/);
    expect(css).toMatch(/min-height:\s*min-content/);
  });

  it('clips the nested Ask sidebar dock so it cannot paint a right hairline', () => {
    const css = readFileSync(
      join(here, '../space-dashboard-surface.css'),
      'utf8',
    );
    expect(css).toMatch(
      /\[data-space-overview-ask\]\s+\[data-sidebar='wrapper'\]/,
    );
    expect(css).toMatch(/flex-direction:\s*column/);
    expect(css).toMatch(/border-right-style:\s*none/);
    expect(css).toMatch(
      /\[data-space-overview-ask\]\s+\[data-collapsible='icon'\]/,
    );
  });
});

describe('overview rail Ask chrome', () => {
  it('does not wrap Ask in the rail tile border used for Needs/Signals', () => {
    const dashboard = readFileSync(
      join(here, '../space-dashboard.tsx'),
      'utf8',
    );
    const bareStrip = dashboard.slice(
      dashboard.indexOf('const bareStrip'),
      dashboard.indexOf('return (', dashboard.indexOf('const bareStrip')),
    );
    expect(bareStrip).toMatch(/section === 'ask'/);
    expect(bareStrip).toMatch(/section === 'around'/);
    expect(bareStrip).toMatch(/section === 'stats'/);
  });
});

describe('holdings and governance stay content-sized', () => {
  it('does not mount overview holdings/governance in a min-h-0 flex-1 stack', () => {
    const holdings = readFileSync(
      join(here, '../home-token-holdings-dashboard.tsx'),
      'utf8',
    );
    // SpaceTokenHolderDiagrams outer shell — content-sized, container-aware.
    expect(holdings).toMatch(
      /export function SpaceTokenHolderDiagrams[\s\S]*?className="@container\/holdings flex min-w-0 flex-col gap-4"/,
    );
    expect(holdings).not.toMatch(
      /export function SpaceTokenHolderDiagrams[\s\S]*?className="flex h-full min-h-0 min-w-0 flex-col gap-4"/,
    );
    expect(holdings).toMatch(/@min-\[40rem\]\/holdings:grid-cols-2/);
    expect(holdings).not.toMatch(
      /export function SpaceTokenHolderDiagrams[\s\S]*?md:grid-cols-2/,
    );
    // SpaceGovernanceCharts stack — no h-full min-h-0 flex-1 last-child fill
    const governance = holdings.slice(
      holdings.indexOf('export function SpaceGovernanceCharts'),
    );
    expect(governance).not.toMatch(/min-h-0.*flex-1|flex-1.*min-h-0/);
    expect(governance).not.toMatch(/\[&>:last-child\]:min-h-0/);
    expect(governance).not.toMatch(/\[&>:last-child\]:flex-1/);
  });
});
