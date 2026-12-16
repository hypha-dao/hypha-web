// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const scheduled = vi.hoisted(() => ({
  items: [] as unknown[],
  isLoading: false,
  error: null as Error | null,
}));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'en',
  useTimeZone: () => 'UTC',
  useFormatter: () => ({
    dateTime: () => '12:00',
    number: (n: number) => String(n),
  }),
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('@hypha-platform/core/client', () => ({
  useScheduledItems: () => ({
    scheduledItems: scheduled.items,
    isLoading: scheduled.isLoading,
    error: scheduled.error,
  }),
  buildScheduledItemJoinPath: () => '/join',
  isJoinableScheduledItem: () => false,
}));

vi.mock('@hypha-platform/epics', () => ({
  SPACE_SECTION_NAV_ICONS: {
    calendar: (props: { className?: string }) => (
      <svg data-testid="calendar-icon" className={props.className} />
    ),
  },
}));

import { OverviewUpcomingCallsWidget } from '../overview-upcoming-calls-widget';

function callItem(overrides: Record<string, unknown> = {}) {
  return {
    id: 3,
    spaceId: 1,
    creatorId: 1,
    title: 'Live now',
    description: null,
    type: 'call',
    startsAt: new Date(2026, 5, 15, 11, 0, 0),
    endsAt: new Date(2026, 5, 15, 13, 0, 0),
    allDay: false,
    timezone: 'UTC',
    location: null,
    meetingUrl: null,
    color: null,
    recurrenceRule: null,
    recurrenceUntil: null,
    matrixRoomId: null,
    matrixAutoLink: false,
    reminderMinutesBefore: null,
    coherenceId: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('OverviewUpcomingCallsWidget', () => {
  beforeEach(() => {
    scheduled.items = [];
    scheduled.isLoading = false;
    scheduled.error = null;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 5, 15, 12, 0, 0));
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('has no See all control when empty; Open calendar remains', () => {
    render(
      <OverviewUpcomingCallsWidget spaceSlug="demo" home="/en/dho/demo" />,
    );
    expect(screen.queryByText('upcomingCallsSeeAll')).toBeNull();
    expect(screen.queryByText('See all')).toBeNull();
    expect(screen.getByText('upcomingCallsEmptyCta')).toBeTruthy();
  });

  it('has no See all or add-to-calendar controls when populated', () => {
    scheduled.items = [callItem()];
    render(
      <OverviewUpcomingCallsWidget spaceSlug="demo" home="/en/dho/demo" />,
    );
    expect(screen.getByText('Live now')).toBeTruthy();
    expect(screen.queryByText('upcomingCallsSeeAll')).toBeNull();
    expect(screen.queryByText('See all')).toBeNull();
    expect(screen.queryByText('upcomingCallsAddAll')).toBeNull();
    expect(screen.queryByLabelText('upcomingCallsAddOne')).toBeNull();
  });

  it('keeps the time range on one line and uses a compact JOIN', () => {
    scheduled.items = [callItem({ meetingUrl: 'https://example.test/join' })];
    render(
      <OverviewUpcomingCallsWidget spaceSlug="demo" home="/en/dho/demo" />,
    );
    const time = screen.getByText('12:00 – 12:00');
    expect(time.className).toMatch(/\bwhitespace-nowrap\b/);
    const join = screen.getByRole('link', { name: /upcomingCallsJoin/ });
    expect(join.className).toMatch(/\bh-6\b/);
    expect(join.className).toMatch(/\bmin-h-6\b/);
    expect(join.className).toMatch(/\bpx-2\b/);
    expect(join.className).toMatch(/text-\[10px\]/);
    expect(screen.queryByText('upcomingCallsRoom')).toBeNull();
    expect(screen.queryByText('upcomingCallsAddAll')).toBeNull();
    expect(screen.queryByLabelText('upcomingCallsAddOne')).toBeNull();
  });
});
