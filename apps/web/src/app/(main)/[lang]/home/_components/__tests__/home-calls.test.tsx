// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HomeWidgetSlot } from '@hypha-platform/core/home-layout';

import { FIXED_NOW, MockLink, homeCall, translate } from './home-test-utils';

vi.mock('next-intl', () => ({
  useTranslations: () => translate,
  useFormatter: () => ({
    dateTime: (
      date: Date,
      options?: { weekday?: string; day?: string; month?: string },
    ) =>
      options?.weekday
        ? `weekday:${new Intl.DateTimeFormat('en-US', {
            weekday: 'short',
            timeZone: 'UTC',
          }).format(date)}`
        : options?.day
        ? `day:${date.getUTCDate()}`
        : options?.month
        ? `month:${date.getUTCMonth() + 1}`
        : `time:${date.toISOString().slice(11, 16)}`,
  }),
}));
vi.mock('next/link', () => ({ default: MockLink }));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}));
vi.mock(
  '@hypha-platform/epics',
  async () => (await import('./home-test-utils')).homeEpicsStubs,
);
vi.mock(
  '@hypha-platform/ui',
  async () => (await import('./home-test-utils')).homeUiStubs,
);

import { HomeCallsWidget } from '../home-calls';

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

function renderWidget(
  calls = [live, upcoming],
  {
    today = new Set(calls.map((call) => call.id)),
    slot = 'rail',
    failed = false,
    spaceFiltered = false,
    onClearSpaces = () => undefined,
  }: {
    today?: ReadonlySet<string>;
    slot?: HomeWidgetSlot;
    failed?: boolean;
    spaceFiltered?: boolean;
    onClearSpaces?: () => void;
  } = {},
) {
  return render(
    <HomeCallsWidget
      lang="en"
      slot={slot}
      calls={calls}
      today={today}
      now={FIXED_NOW}
      failed={failed}
      spaceFiltered={spaceFiltered}
      onClearSpaces={onClearSpaces}
      onRetry={() => undefined}
    />,
  );
}

describe('HomeCallsWidget', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(FIXED_NOW);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('is titled Calls with the total, its anchor and the calendar icon', () => {
    renderWidget();
    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading.id).toBe('calls');
    expect(heading.textContent).toContain('callsTitle:{"count":2}');
    expect(heading.textContent).not.toContain('Today');
    expect(
      heading.querySelector('[data-testid="section-icon-calendar"]'),
    ).not.toBeNull();
    expect(screen.getByText('callsSubtitle')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'seeAll' }).getAttribute('href'),
    ).toBe('/en/home/calls');
  });

  it('shows JOIN only on the live call and ADD TO CALENDAR only on the upcoming one', () => {
    renderWidget();
    const [liveRow, upcomingRow] = screen.getAllByTestId('home-call-row');
    expect(liveRow?.getAttribute('data-call-phase')).toBe('live');
    expect(liveRow?.textContent).toContain('liveNow');
    expect(liveRow?.querySelector('a')?.getAttribute('href')).toBe(
      '/en/dho/hypha-platform?joinCall=1',
    );
    expect(liveRow?.querySelector('a')?.textContent).toContain('join');
    expect(
      liveRow?.querySelector('button[aria-label="addToCalendar"]'),
    ).toBeNull();

    expect(upcomingRow?.getAttribute('data-call-phase')).toBe('upcoming');
    expect(upcomingRow?.textContent).not.toContain('liveNow');
    expect(
      upcomingRow?.querySelector('button[aria-label="addToCalendar"]'),
    ).not.toBeNull();
    expect(upcomingRow?.querySelector('a')).toBeNull();
  });

  it('lays a row out like the Space Overview calls widget', () => {
    renderWidget([upcoming]);
    const row = screen.getByTestId('home-call-row');
    expect(row.textContent).toContain('weekday:Sun');
    expect(row.textContent).toContain('day:15');
    expect(row.textContent).toContain('month:11');
    expect(row.textContent).toContain('time:17:30 – time:18:30');
    expect(row.textContent).toContain('today');
    expect(row.textContent).toContain('Hypha Platform');
  });

  it('marks only the calls of the current day as Today', () => {
    const thursday = homeCall({
      id: 'thursday-call',
      itemId: 903,
      title: 'Energy circle',
      startsAt: '2026-11-19T10:00:00.000Z',
      endsAt: '2026-11-19T11:00:00.000Z',
    });
    renderWidget([upcoming, thursday], { today: new Set(['upcoming-call']) });
    const [todayRow, laterRow] = screen.getAllByTestId('home-call-row');
    expect(todayRow?.textContent).toContain('today');
    expect(laterRow?.textContent).not.toContain('today');
    expect(laterRow?.textContent).toContain('weekday:Thu');
  });

  it('spells out ADD TO CALENDAR in the main column and keeps the icon in the rail', () => {
    renderWidget([upcoming], { slot: 'main' });
    expect(
      screen.getByRole('button', { name: 'addToCalendar' }).textContent,
    ).toBe('addToCalendar');
    cleanup();
    renderWidget([upcoming], { slot: 'rail' });
    expect(
      screen.getByRole('button', { name: 'addToCalendar' }).textContent,
    ).toBe('');
  });

  it('downloads a .ics file for an upcoming call', () => {
    const createObjectURL = vi.fn(() => 'blob:sentinel-ics-987654321');
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clicks: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicks.push(this.download);
    });
    renderWidget([upcoming]);
    fireEvent.click(screen.getByRole('button', { name: /addToCalendar/ }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = (createObjectURL.mock.calls[0] as unknown as [Blob])[0];
    expect(blob.type).toBe('text/calendar;charset=utf-8');
    expect(clicks).toEqual(['tokenomics-office-hours.ics']);
  });

  it('drops JOIN once the live call has ended', () => {
    const ended = homeCall({
      startsAt: '2026-11-15T15:00:00.000Z',
      endsAt: '2026-11-15T16:00:00.000Z',
    });
    renderWidget([ended]);
    const row = screen.getByTestId('home-call-row');
    expect(row.querySelector('a')).toBeNull();
    expect(row.querySelector('button')).toBeNull();
  });

  it('shows three calls and loads the rest on request', () => {
    const calls = Array.from({ length: 5 }, (_, index) =>
      homeCall({
        id: `call-${index}`,
        itemId: 910 + index,
        title: `Call ${index}`,
        startsAt: `2026-11-${16 + index}T10:00:00.000Z`,
        endsAt: `2026-11-${16 + index}T11:00:00.000Z`,
      }),
    );
    renderWidget(calls, { today: new Set() });
    expect(screen.getAllByTestId('home-call-row')).toHaveLength(3);
    expect(screen.getByTestId('home-load-more-count').textContent).toBe(
      'showingCount:{"shown":3,"total":5}',
    );
    fireEvent.click(screen.getByTestId('home-load-more'));
    expect(screen.getAllByTestId('home-call-row')).toHaveLength(5);
  });

  it('says there are no upcoming calls, with a (0) count', () => {
    renderWidget([]);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toContain(
      'callsTitle:{"count":0}',
    );
    expect(screen.getByTestId('home-calls-empty').textContent).toBe(
      'callsWidgetEmpty',
    );
  });

  it('offers to clear the space filter when it leaves no calls', () => {
    const onClearSpaces = vi.fn();
    renderWidget([], { spaceFiltered: true, onClearSpaces });
    expect(screen.getByTestId('home-calls-empty').textContent).toContain(
      'callsEmptyFiltered',
    );
    fireEvent.click(screen.getByRole('button', { name: 'clearFilter' }));
    expect(onClearSpaces).toHaveBeenCalledTimes(1);
  });

  it('keeps the widget with a retry when the calls failed to load', () => {
    renderWidget([], { failed: true });
    expect(screen.getByRole('alert').textContent).toContain(
      'couldNotLoad:{"section":"sectionCalls"}',
    );
    expect(screen.queryByTestId('home-calls-empty')).toBeNull();
  });
});
