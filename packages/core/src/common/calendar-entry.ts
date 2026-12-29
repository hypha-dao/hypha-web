/** One event for people's own calendars: a Google Calendar link and an iCalendar file (RFC 5545). */
export type CalendarEntry = {
  /** Stays the same for the same event, so adding it again updates it. */
  uid: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  /** Where to go: an address or a link. */
  location?: string | null;
  description?: string | null;
  url?: string | null;
};

/** `20260120T140000Z`. In UTC, so every calendar converts it to its owner's time zone. */
const utcStamp = (date: Date) =>
  date
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z')
    .replace(/[-:]/g, '');

export function googleCalendarUrl(entry: CalendarEntry): string {
  const url = new URL('https://calendar.google.com/calendar/render');
  url.search = new URLSearchParams({
    action: 'TEMPLATE',
    text: entry.title,
    dates: `${utcStamp(entry.startsAt)}/${utcStamp(entry.endsAt)}`,
    ...(entry.location ? { location: entry.location } : {}),
    ...(entry.description ? { details: entry.description } : {}),
  }).toString();
  return url.href;
}

/** A text value: no control characters, and nothing that could start another property. */
const escapeText = (value: string) =>
  value
    .replace(/\r\n?/g, '\n')
    .replace(/[^\P{Cc}\n]/gu, ' ')
    .replace(/[\\;,]/g, (found) => `\\${found}`)
    .replace(/\n/g, '\\n');

const MAX_LINE_BYTES = 75;

/** Lines hold up to 75 bytes; the next one starts with a space. Never cuts a character in two. */
function fold(line: string): string {
  const lines: string[] = [];
  let current = '';
  let bytes = 0;
  for (const character of line) {
    const size = new TextEncoder().encode(character).length;
    if (bytes + size > MAX_LINE_BYTES) {
      lines.push(current);
      current = ' ';
      bytes = 1;
    }
    current += character;
    bytes += size;
  }
  return [...lines, current].join('\r\n');
}

/** `now` is when the file is made. */
export function icsFile(entry: CalendarEntry, now: Date): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Hypha//Calendar//EN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${escapeText(entry.uid)}`,
    `DTSTAMP:${utcStamp(now)}`,
    `DTSTART:${utcStamp(entry.startsAt)}`,
    `DTEND:${utcStamp(entry.endsAt)}`,
    `SUMMARY:${escapeText(entry.title)}`,
    ...(entry.location ? [`LOCATION:${escapeText(entry.location)}`] : []),
    ...(entry.description
      ? [`DESCRIPTION:${escapeText(entry.description)}`]
      : []),
    // Read back by the URL parser, so it holds no line breaks.
    ...(entry.url ? [`URL:${new URL(entry.url).href}`] : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map((line) => `${fold(line)}\r\n`).join('');
}
