import { describe, expect, it } from 'vitest';
import {
  googleCalendarUrl,
  icsFile,
  type CalendarEntry,
} from '../calendar-entry';

const NOW = new Date('2026-01-10T12:00:00Z');
const entry: CalendarEntry = {
  uid: 'demo@example.test',
  title: 'Demo evening',
  // 15:00 in Lisbon's summer time.
  startsAt: new Date('2026-07-01T15:00:00+01:00'),
  endsAt: new Date('2026-07-01T16:30:00+01:00'),
  location: 'https://meet.example.test/demo?a=1&b=2',
  description: 'https://app.example.test/events/demo',
  url: 'https://app.example.test/events/demo',
};
const file = (over: Partial<CalendarEntry> = {}) =>
  icsFile({ ...entry, ...over }, NOW);

describe('icsFile', () => {
  it('is one event in UTC', () => {
    expect(file()).toBe(
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Hypha//Calendar//EN',
        'METHOD:PUBLISH',
        'BEGIN:VEVENT',
        'UID:demo@example.test',
        'DTSTAMP:20260110T120000Z',
        'DTSTART:20260701T140000Z',
        'DTEND:20260701T153000Z',
        'SUMMARY:Demo evening',
        'LOCATION:https://meet.example.test/demo?a=1&b=2',
        'DESCRIPTION:https://app.example.test/events/demo',
        'URL:https://app.example.test/events/demo',
        'END:VEVENT',
        'END:VCALENDAR',
        '',
      ].join('\r\n'),
    );
  });

  it('leaves out what the event does not have', () => {
    const text = file({ location: null, description: '', url: undefined });
    expect(text).not.toMatch(/^(LOCATION|DESCRIPTION|URL)/m);
  });

  it('escapes text, so a title cannot add a property', () => {
    expect(file({ title: 'a, b; c\\d\r\nLOCATION:x\u0007' })).toContain(
      'SUMMARY:a\\, b\\; c\\\\d\\nLOCATION:x \r\n',
    );
  });

  it('folds long lines at 75 bytes without cutting a character', () => {
    const title = 'Дожд 🌧️ é '.repeat(20).trim();
    const text = file({ title });
    for (const line of text.split('\r\n'))
      expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    expect(text).not.toContain('\ufffd');
    expect(text.replace(/\r\n /g, '')).toContain(`SUMMARY:${title}\r\n`);
  });
});

describe('googleCalendarUrl', () => {
  it('carries the same event', () => {
    const url = new URL(googleCalendarUrl({ ...entry, title: 'A & B, ção' }));
    expect(url.origin + url.pathname).toBe(
      'https://calendar.google.com/calendar/render',
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      action: 'TEMPLATE',
      text: 'A & B, ção',
      dates: '20260701T140000Z/20260701T153000Z',
      location: entry.location,
      details: entry.description,
    });
  });
});
