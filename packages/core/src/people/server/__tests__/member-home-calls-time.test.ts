import { afterEach, describe, expect, it } from 'vitest';

import type { ScheduledItem } from '../../../schedule/types';
import { selectUpcomingCalls } from '../../../space/overview-ops';
import { callOccurrencesInWindow } from '../member-home-feed-scan';

/**
 * Home expands a weekly call on the server; the space overview expands the
 * same row in the browser. Both must name the same instant, on either side of
 * a clock change and whatever time zone the machine is in.
 */

const NOW = new Date('2026-12-30T19:46:00.000Z');
/** Home's window: the next seven days. */
const WINDOW = {
  from: NOW,
  to: new Date(NOW.getTime() + 7 * 86_400_000),
};
/** The server runs in UTC; browsers do not. */
const JANUARY_OFFSET_MINUTES: Record<string, number> = {
  UTC: 0,
  'Europe/Berlin': -60,
  'Europe/Kyiv': -120,
  'Africa/Johannesburg': -120,
  'America/New_York': 300,
  'America/Santiago': 180,
};
const MACHINE_ZONES = Object.keys(JANUARY_OFFSET_MINUTES);

function weeklyCall(overrides: Partial<ScheduledItem>): ScheduledItem {
  const startsAt = overrides.startsAt ?? new Date('2026-07-07T16:00:00.000Z');
  return {
    id: 5,
    spaceId: 1,
    creatorId: 1,
    title: 'Build Council',
    description: null,
    type: 'call',
    startsAt,
    endsAt: new Date(startsAt.getTime() + 3_600_000),
    allDay: false,
    timezone: '',
    location: null,
    meetingUrl: null,
    color: null,
    recurrenceRule: 'FREQ=WEEKLY;BYDAY=TU',
    recurrenceUntil: null,
    matrixRoomId: null,
    matrixAutoLink: false,
    reminderMinutesBefore: null,
    coherenceId: null,
    createdAt: startsAt,
    updatedAt: startsAt,
    ...overrides,
  } as ScheduledItem;
}

/** The clock a viewer two hours ahead of UTC reads. */
function clockAtUtcPlus2(date: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Etc/GMT-2',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

describe('call times on Home and on the space overview', () => {
  const machineZone = process.env.TZ;
  afterEach(() => {
    if (machineZone === undefined) delete process.env.TZ;
    else process.env.TZ = machineZone;
  });

  it.each(MACHINE_ZONES)(
    'agree for a weekly call that started in summer, read in winter (machine in %s)',
    (zone) => {
      // Started 7 July at 16:00 UTC, no stored time zone.
      const call = weeklyCall({});

      process.env.TZ = 'UTC';
      const home = callOccurrencesInWindow(call, WINDOW);
      process.env.TZ = zone;
      // The switch is real: local midnight moves with the zone.
      expect(new Date(2027, 0, 5).getTimezoneOffset()).toBe(
        JANUARY_OFFSET_MINUTES[zone],
      );
      const overview = selectUpcomingCalls([call], NOW, 3);

      expect(home.map((row) => row.start.toISOString())).toEqual([
        '2027-01-05T16:00:00.000Z',
      ]);
      expect(overview[0]?.start.toISOString()).toBe(
        home[0]?.start.toISOString(),
      );
      expect(overview[0]?.end.toISOString()).toBe(home[0]?.end.toISOString());
      expect(clockAtUtcPlus2(home[0]!.start)).toBe('Tue, Jan 5, 06:00 PM');
      // The server gives the same answer wherever it runs.
      expect(
        callOccurrencesInWindow(call, WINDOW).map((row) =>
          row.start.toISOString(),
        ),
      ).toEqual(['2027-01-05T16:00:00.000Z']);
    },
  );

  it.each(MACHINE_ZONES)(
    'agree for a weekly call that started in winter (machine in %s)',
    (zone) => {
      const call = weeklyCall({
        id: 6,
        title: 'Alignment council',
        startsAt: new Date('2026-11-02T17:00:00.000Z'),
        recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO',
        timezone: null,
      });

      process.env.TZ = 'UTC';
      const home = callOccurrencesInWindow(call, WINDOW);
      process.env.TZ = zone;
      const overview = selectUpcomingCalls([call], NOW, 3);

      expect(home.map((row) => row.start.toISOString())).toEqual([
        '2027-01-04T17:00:00.000Z',
      ]);
      expect(overview[0]?.start.toISOString()).toBe(
        home[0]?.start.toISOString(),
      );
      expect(clockAtUtcPlus2(home[0]!.start)).toBe('Mon, Jan 4, 07:00 PM');
    },
  );
});
