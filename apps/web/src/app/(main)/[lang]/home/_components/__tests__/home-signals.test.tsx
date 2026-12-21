// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FIXED_NOW, MockLink, homeSignal, translate } from './home-test-utils';

vi.mock('next-intl', () => ({
  useTranslations: () => translate,
  useNow: () => FIXED_NOW,
  useFormatter: () => ({ relativeTime: () => '3h ago' }),
}));
vi.mock('next/link', () => ({ default: MockLink }));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}));
vi.mock('@hypha-platform/ui', () => ({}));
vi.mock('@hypha-platform/epics', () => ({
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
});
