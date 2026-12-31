// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { getLocaleMessagesSync } from '@hypha-platform/i18n/messages';

import {
  OVERVIEW_MISSION_COPY,
  OVERVIEW_SECTION_HEADING_ICON,
  OVERVIEW_SECTION_TITLE,
  OverviewEmptyState,
  OverviewMissionCopy,
  OverviewMissionStatCard,
  OverviewSectionHeader,
} from '../overview-ops-chrome';

afterEach(cleanup);

describe('OverviewSectionHeader', () => {
  it('renders a left icon and the shared title class', () => {
    render(
      <OverviewSectionHeader
        icon={(props) => <svg data-testid="section-icon" {...props} />}
        title="Mission"
      />,
    );
    expect(screen.getByRole('heading', { name: 'Mission' }).className).toBe(
      OVERVIEW_SECTION_TITLE,
    );
    expect(screen.getByTestId('section-icon').getAttribute('class')).toBe(
      OVERVIEW_SECTION_HEADING_ICON,
    );
  });
});

describe('OVERVIEW_SECTION_TITLE', () => {
  it('truncates long titles beside the see-more control', () => {
    expect(OVERVIEW_SECTION_TITLE).toMatch(/\btruncate\b/);
  });

  it('matches the Agreements proposal-card title size and weight', () => {
    expect(OVERVIEW_SECTION_TITLE).toBe(
      'craft-page-title min-w-0 flex-1 truncate text-3 font-medium lg:!text-3',
    );
    expect(OVERVIEW_SECTION_TITLE).toMatch(/\bcraft-page-title\b/);
    expect(OVERVIEW_SECTION_TITLE).toMatch(/\btext-3\b/);
    expect(OVERVIEW_SECTION_TITLE).toMatch(/\bfont-medium\b/);
    expect(OVERVIEW_SECTION_TITLE).not.toMatch(/\btext-6\b/);
    expect(OVERVIEW_SECTION_TITLE).not.toMatch(/\btext-base\b/);
    expect(OVERVIEW_SECTION_TITLE).not.toMatch(/\bfont-semibold\b/);
    // `text-3` is 16px; Hypha `--spacing-4` is also 16px, so `size-4` matches.
    expect(OVERVIEW_SECTION_HEADING_ICON).toBe(
      'size-4 shrink-0 text-neutral-11',
    );
  });
});

describe('OverviewMissionCopy', () => {
  it('renders heading and body in the same overview body copy style', () => {
    render(
      <OverviewMissionCopy
        heading="We grow food together."
        body="Everyone is welcome."
      />,
    );
    const heading = screen.getByText('We grow food together.');
    const body = screen.getByText('Everyone is welcome.');
    expect(heading.tagName).toBe('P');
    expect(body.tagName).toBe('P');
    expect(heading.className).toBe(body.className);
    expect(heading.className).toBe(OVERVIEW_MISSION_COPY);
    expect(heading.className).toMatch(/\btext-2\b/);
    expect(heading.className).toMatch(/\bfont-normal\b/);
    expect(heading.className).toMatch(/\btext-neutral-11\b/);
    expect(heading.className).not.toMatch(
      /font-medium|font-semibold|font-bold/,
    );
    expect(heading.className).not.toMatch(/\btext-3\b/);
    expect(heading.className).not.toMatch(/\btext-foreground\b/);
    expect(heading.getAttribute('style') ?? '').not.toMatch(
      /font-family-heading/,
    );
  });
});

describe('OverviewMissionStatCard', () => {
  it('shows icon, title, arrow and number without a subtitle', () => {
    render(
      <OverviewMissionStatCard
        href="/en/dho/demo/members"
        icon={() => <svg data-testid="stat-icon" />}
        label="Members"
        amount="12"
      />,
    );
    const card = screen.getByRole('link');
    expect(screen.getByTestId('stat-icon')).toBeTruthy();
    expect(screen.getByText('Members')).toBeTruthy();
    expect(screen.getByText('12')).toBeTruthy();
    expect(card.querySelectorAll('p')).toHaveLength(1);
    expect(screen.queryByText('1 person · 0 member spaces')).toBeNull();
    expect(card.className).toMatch(/\bp-3\b/);
    expect(card.className).not.toMatch(/\bsm:p-5\b/);
  });
});

describe('Top signals empty-state copy', () => {
  it('explains what a signal is and leaves the quests empty body unchanged', () => {
    const ops = getLocaleMessagesSync('en').messages.OverviewOps as Record<
      string,
      string
    >;
    const topSignalsEmptyBody =
      "Signals are where members share what's on their mind — ideas, updates, and things worth the space's attention.";
    expect(ops.topSignalsEmptyBody).toBe(topSignalsEmptyBody);
    expect(ops.missionEmptyBody).toBe(
      'Write a short mission so members share a clear purpose.',
    );
    expect(ops.missionEmptyBody).not.toMatch(/compass/i);
    const spaces = getLocaleMessagesSync('en').messages.Spaces as Record<
      string,
      string
    >;
    expect(spaces.overviewSectionMission).toBe('Mission');
    expect(spaces.overviewSectionStats).toBe('Stats');
    expect(spaces.overviewSectionTreasury).toBe('Treasury (Version 1)');
    expect(spaces.overviewSectionLiquidTreasury).toBe('Treasury (Version 2)');
    expect(spaces).not.toHaveProperty('overviewSectionCalendar');
    expect(ops).not.toHaveProperty('calendarEmpty');
    expect(ops).not.toHaveProperty('pageTitle');
    const common = getLocaleMessagesSync('en').messages.Common as Record<
      string,
      string
    >;
    expect(common.overview).toBe('Overview');
    expect(ops.questsEmptyBody).toBe(
      'Active quests give the space a shared target, a lead, and a reward. Start one to rally members.',
    );
    expect(ops.questsLastUpdated).toBe('Last updated {when}');
    expect(ops).not.toHaveProperty('coreContributorsEmpty');
    expect(ops).not.toHaveProperty('coreContributorsEmptyBody');
    const coreContributor = getLocaleMessagesSync('en').messages
      .CoreContributor as Record<string, string>;
    expect(coreContributor.emptyAll).toBe('No core contributors.');
    expect(ops.topSignalsCreatedBy).toBe('Created by');
    expect(ops).not.toHaveProperty('topSignalsCreated');
    expect(ops).not.toHaveProperty('topSignalsUpdated');
    expect(ops).not.toHaveProperty('upcomingCallsRoom');
    expect(ops).not.toHaveProperty('upcomingCallsAddAll');
    expect(ops).not.toHaveProperty('upcomingCallsAddOne');
    expect(ops).not.toHaveProperty('upcomingCallsIcsDescriptionWithUrl');
    expect(ops).not.toHaveProperty('upcomingCallsIcsDescriptionOpen');
    expect(ops).not.toHaveProperty('upcomingCallsSeeAll');
    expect(ops).not.toHaveProperty('missionMembersSub');
    expect(ops).not.toHaveProperty('missionQuestsSub');
    expect(ops).not.toHaveProperty('missionSignalsSub');
    expect(ops).not.toHaveProperty('missionAgreementsSub');

    render(
      <OverviewEmptyState
        title="No new signals this week"
        description={topSignalsEmptyBody}
      />,
    );
    expect(screen.getByText(topSignalsEmptyBody)).toBeTruthy();
  });
});
