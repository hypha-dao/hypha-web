// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FIXED_NOW, MockLink, homeCall, translate } from './home-test-utils';

vi.mock('next-intl', () => ({
  useTranslations: () => translate,
  useFormatter: () => ({
    dateTime: (date: Date, options?: { weekday?: string }) =>
      options?.weekday
        ? `weekday:${new Intl.DateTimeFormat('en-US', {
            weekday: 'long',
            timeZone: 'UTC',
          }).format(date)}`
        : '5:30 PM',
    dateTimeRange: () => '4:00–5:00 PM',
  }),
}));
vi.mock('next/link', () => ({ default: MockLink }));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}));
vi.mock('@hypha-platform/epics', () => ({
  SPACE_SECTION_NAV_ICONS: {
    agreements: () => <svg data-testid="section-icon-agreements" />,
    quests: () => <svg data-testid="section-icon-quests" />,
    coherence: () => <svg data-testid="section-icon-coherence" />,
    calendar: () => <svg data-testid="section-icon-calendar" />,
  },
  resolveSpaceDisplayLogoUrl: () => null,
}));

import { HomeCallsSection } from '../home-calls';

const live = homeCall({
  id: 'live-call',
  title: 'Build Council',
  startsAt: '2026-11-15T16:00:00.000Z',
  endsAt: '2026-11-15T17:00:00.000Z',
  matrixAutoLink: true,
});
const upcoming = homeCall({
  id: 'upcoming-call',
  itemId: 902,
  title: 'Tokenomics office hours',
  startsAt: '2026-11-15T17:30:00.000Z',
  endsAt: '2026-11-15T18:30:00.000Z',
  matrixAutoLink: false,
  meetingUrl: 'https://meet.example.org/office-hours',
});

function renderSection(
  calls = [live, upcoming],
  today: ReadonlySet<string> = new Set(calls.map((call) => call.id)),
) {
  return render(
    <HomeCallsSection
      lang="en"
      calls={calls}
      today={today}
      now={FIXED_NOW}
      loading={false}
      failed={false}
      onRetry={() => undefined}
    />,
  );
}

describe('HomeCallsSection', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(FIXED_NOW);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('titles the section Calls this week with the total and its anchor', () => {
    renderSection();
    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading.id).toBe('calls-this-week');
    expect(heading.textContent).toContain('callsThisWeekTitle:{"count":2}');
    expect(
      screen.getByRole('link', { name: 'seeAll' }).getAttribute('href'),
    ).toBe('/en/home/calls');
  });

  it('shows JOIN only on the live call and ADD TO CALENDAR only on the upcoming one', () => {
    renderSection();
    const [liveRow, upcomingRow] = screen.getAllByTestId('home-call-row');
    expect(liveRow?.getAttribute('data-call-phase')).toBe('live');
    expect(liveRow?.textContent).toContain('liveNow');
    expect(liveRow?.querySelector('a')?.getAttribute('href')).toBe(
      '/en/dho/hypha-platform?joinCall=1',
    );
    expect(liveRow?.textContent).not.toContain('addToCalendar');

    expect(upcomingRow?.getAttribute('data-call-phase')).toBe('upcoming');
    expect(upcomingRow?.textContent).toContain('addToCalendar');
    expect(upcomingRow?.textContent).not.toContain('join');
    expect(upcomingRow?.querySelector('a')).toBeNull();
  });

  it('downloads a .ics file for an upcoming call', () => {
    const createObjectURL = vi.fn(
      (_blob: Blob) => 'blob:sentinel-ics-987654321',
    );
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clicks: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicks.push(this.download);
    });
    renderSection([upcoming]);
    fireEvent.click(screen.getByRole('button', { name: /addToCalendar/ }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0]?.[0];
    expect(blob?.type).toBe('text/calendar;charset=utf-8');
    expect(clicks).toEqual(['tokenomics-office-hours.ics']);
  });

  it('drops JOIN once the live call has ended', () => {
    const ended = homeCall({
      startsAt: '2026-11-15T15:00:00.000Z',
      endsAt: '2026-11-15T16:00:00.000Z',
    });
    renderSection([ended]);
    const row = screen.getByTestId('home-call-row');
    expect(row.querySelector('a')).toBeNull();
    expect(row.querySelector('button')).toBeNull();
  });

  it('shows the empty state with a (0) count', () => {
    renderSection([]);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toContain(
      'callsThisWeekTitle:{"count":0}',
    );
    expect(screen.getByText('callsThisWeekEmpty')).toBeTruthy();
  });

  it("names the weekday on calls after today, not on today's", () => {
    const thursday = homeCall({
      id: 'thursday-call',
      itemId: 903,
      title: 'Energy circle',
      description: null,
      startsAt: '2026-11-19T10:00:00.000Z',
      endsAt: '2026-11-19T11:00:00.000Z',
    });
    renderSection([upcoming, thursday], new Set(['upcoming-call']));
    const [todayRow, laterRow] = screen.getAllByTestId('home-call-row');
    expect(todayRow?.textContent).not.toContain('weekday:');
    expect(laterRow?.textContent).toContain('weekday:Thursday');
  });
});
