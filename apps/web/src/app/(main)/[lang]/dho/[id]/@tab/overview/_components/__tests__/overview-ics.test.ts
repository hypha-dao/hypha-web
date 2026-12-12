import { describe, expect, it } from 'vitest';

import {
  buildIcsCalendar,
  escapeIcsText,
  foldIcsLine,
  formatIcsUtc,
} from '../overview-ics';

describe('overview ICS generator', () => {
  const stamp = new Date('2026-06-15T12:00:00.000Z');

  it('formats UTC timestamps as YYYYMMDDTHHMMSSZ', () => {
    expect(formatIcsUtc(new Date('2026-01-02T03:04:05.000Z'))).toBe(
      '20260102T030405Z',
    );
  });

  it('escapes commas, semicolons, backslashes and newlines in TEXT', () => {
    expect(escapeIcsText('Hello, world; path\\n')).toBe(
      'Hello\\, world\\; path\\\\n',
    );
    expect(escapeIcsText('line1\nline2')).toBe('line1\\nline2');
  });

  it('writes a single VEVENT with UTC times and the call-room URL', () => {
    const ics = buildIcsCalendar(
      [
        {
          uid: 'hypha-call-7@hypha.earth',
          title: 'Weekly, all-hands',
          description: 'Call room: https://app.hypha.earth/join/7',
          startsAt: new Date('2026-06-16T17:00:00.000Z'),
          endsAt: new Date('2026-06-16T18:00:00.000Z'),
          url: 'https://app.hypha.earth/join/7',
        },
      ],
      stamp,
    );
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('DTSTAMP:20260615T120000Z');
    expect(ics).toContain('DTSTART:20260616T170000Z');
    expect(ics).toContain('DTEND:20260616T180000Z');
    expect(ics).toContain('SUMMARY:Weekly\\, all-hands');
    expect(ics).toContain(
      'DESCRIPTION:Call room: https://app.hypha.earth/join/7',
    );
    expect(ics).toContain('URL:https://app.hypha.earth/join/7');
    expect(ics).toContain('UID:hypha-call-7@hypha.earth');
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
  });

  it('writes every listed call into one VCALENDAR', () => {
    const ics = buildIcsCalendar(
      [
        {
          uid: 'a@hypha.earth',
          title: 'First',
          startsAt: new Date('2026-06-16T10:00:00.000Z'),
          endsAt: new Date('2026-06-16T11:00:00.000Z'),
          url: 'https://app.hypha.earth/join/a',
        },
        {
          uid: 'b@hypha.earth',
          title: 'Second',
          startsAt: new Date('2026-06-17T10:00:00.000Z'),
          endsAt: new Date('2026-06-17T11:00:00.000Z'),
          url: 'https://app.hypha.earth/join/b',
        },
      ],
      stamp,
    );
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics).toContain('SUMMARY:First');
    expect(ics).toContain('SUMMARY:Second');
    expect(ics).toContain('URL:https://app.hypha.earth/join/a');
    expect(ics).toContain('URL:https://app.hypha.earth/join/b');
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });

  it('folds UTF-8 lines on code-point boundaries without replacing emoji', () => {
    const line = `DESCRIPTION:${'a'.repeat(66)}😀`;
    const folded = foldIcsLine(line);
    expect(folded).not.toContain('\uFFFD');
    expect(folded).toContain('😀');
    const utf8 = new TextEncoder();
    for (const part of folded.split('\r\n')) {
      expect(utf8.encode(part).length).toBeLessThanOrEqual(75);
    }
  });
});
