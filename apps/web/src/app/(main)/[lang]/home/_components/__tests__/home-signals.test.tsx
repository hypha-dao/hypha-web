// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FIXED_NOW, MockLink, homeSignal, translate } from './home-test-utils';

vi.mock('next-intl', () => ({
  useTranslations: () => translate,
  useNow: () => FIXED_NOW,
  useFormatter: () => ({
    relativeTime: () => '3h ago',
    dateTime: (date: Date) => date.toISOString().slice(0, 10),
  }),
}));
vi.mock('next/link', () => ({ default: MockLink }));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}));
vi.mock('@hypha-platform/ui', () => ({}));
vi.mock('@hypha-platform/epics', () => ({
  SPACE_SECTION_NAV_ICONS: {
    agreements: () => <svg data-testid="section-icon-agreements" />,
    quests: () => <svg data-testid="section-icon-quests" />,
    coherence: () => <svg data-testid="section-icon-coherence" />,
    calendar: () => <svg data-testid="section-icon-calendar" />,
  },
  resolveSpaceDisplayLogoUrl: () => null,
  ActionGate: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  getSignalPath: (lang: string, space: string, slug: string) =>
    `/${lang}/dho/${space}/signals/${slug}`,
  signalDiscussionCount: (messages: number) => messages,
  signalOneLiner: (text: string) => text,
  SignalTypeBadge: ({ type }: { type: string }) => <span>{type}</span>,
  SignalUpvoteButton: () => <button type="button">vote</button>,
  useSignalRoomActivity: () => ({}),
  useSignalVotingMode: () => ({
    votingMode: null,
    status: 'ready',
    retry: () => undefined,
  }),
}));

import { HomeSignalsSection } from '../home-signals';

function renderSection(signals = [homeSignal()], total = signals.length) {
  render(
    <HomeSignalsSection
      lang="en"
      signals={signals}
      total={total}
      loading={false}
      failed={false}
      onRetry={() => undefined}
      onVoted={async () => undefined}
    />,
  );
}

describe('HomeSignalsSection', () => {
  afterEach(cleanup);

  it('titles the section Signals this week with the 7-day count', () => {
    renderSection([homeSignal(), homeSignal({ id: 302, slug: 'second' })], 2);
    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading.id).toBe('new-signals');
    expect(heading.textContent).toBe('signalsThisWeekTitle:{"count":2}');
    expect(within(heading).getByTestId('section-icon-coherence')).toBeTruthy();
    expect(screen.getAllByTestId('home-signal-card')).toHaveLength(2);
  });

  it('says there were no signals in the last 7 days when the window is empty', () => {
    renderSection([], 0);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'signalsThisWeekTitle:{"count":0}',
    );
    expect(screen.getByText('signalsEmpty')).toBeTruthy();
    expect(screen.queryByTestId('home-signal-card')).toBeNull();
  });

  it('shows a signal deadline, marked once it has passed', () => {
    renderSection(
      [
        homeSignal({
          id: 311,
          slug: 'soon',
          dueAt: '2026-11-25T12:00:00.000Z',
        }),
        homeSignal({
          id: 312,
          slug: 'late',
          dueAt: '2026-11-10T12:00:00.000Z',
        }),
        homeSignal({ id: 313, slug: 'none', dueAt: null }),
      ],
      3,
    );
    const due = screen.getAllByTestId('home-signal-due');
    expect(due.map((entry) => entry.textContent)).toEqual([
      'questDue:{"date":"2026-11-25"}',
      'questDue:{"date":"2026-11-10"}',
    ]);
    expect(due[0]?.className).not.toContain('text-error-11');
    expect(due[1]?.className).toContain('text-error-11');
  });
});
