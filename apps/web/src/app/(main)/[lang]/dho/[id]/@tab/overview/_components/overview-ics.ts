const ICS_CRLF = '\r\n';

export type IcsEventInput = {
  uid: string;
  title: string;
  description?: string | null;
  startsAt: Date;
  endsAt: Date;
  url?: string | null;
};

/** Escape TEXT values per RFC 5545. */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\n|\r/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

/** UTC timestamp `YYYYMMDDTHHMMSSZ`. */
export function formatIcsUtc(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  const hours = String(date.getUTCHours()).padStart(2, '0');
  const minutes = String(date.getUTCMinutes()).padStart(2, '0');
  const seconds = String(date.getUTCSeconds()).padStart(2, '0');
  return `${year}${month}${day}T${hours}${minutes}${seconds}Z`;
}

const utf8 = new TextEncoder();

function utf8Octets(value: string): number {
  return utf8.encode(value).length;
}

/** RFC 5545 §4.1: fold at 75 UTF-8 octets, on code-point boundaries. */
export function foldIcsLine(line: string): string {
  if (utf8Octets(line) <= 75) return line;
  const parts: string[] = [];
  let first = true;
  let current = '';
  let currentOctets = 0;
  for (const ch of line) {
    const size = utf8Octets(ch);
    const max = first ? 75 : 74;
    if (currentOctets + size > max && current.length > 0) {
      parts.push(first ? current : ` ${current}`);
      first = false;
      current = ch;
      currentOctets = size;
    } else {
      current += ch;
      currentOctets += size;
    }
  }
  if (current.length > 0) {
    parts.push(first ? current : ` ${current}`);
  }
  return parts.join(ICS_CRLF);
}

/**
 * One or more VEVENTs in a VCALENDAR. Times are UTC. The call-room URL is
 * written into DESCRIPTION (and URL when present).
 */
export function buildIcsCalendar(
  events: readonly IcsEventInput[],
  now: Date = new Date(),
): string {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Hypha//Overview Calls//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];
  for (const event of events) {
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${escapeIcsText(event.uid)}`);
    lines.push(`DTSTAMP:${formatIcsUtc(now)}`);
    lines.push(`DTSTART:${formatIcsUtc(event.startsAt)}`);
    lines.push(`DTEND:${formatIcsUtc(event.endsAt)}`);
    lines.push(`SUMMARY:${escapeIcsText(event.title)}`);
    const description = event.description?.trim();
    const url = event.url?.trim();
    const descriptionParts: string[] = [];
    if (description) descriptionParts.push(description);
    if (url && !description?.includes(url)) descriptionParts.push(url);
    if (descriptionParts.length > 0) {
      lines.push(`DESCRIPTION:${escapeIcsText(descriptionParts.join('\n'))}`);
    }
    if (url) {
      lines.push(`URL:${url}`);
    }
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldIcsLine).join(ICS_CRLF) + ICS_CRLF;
}

export function downloadIcsFile(filename: string, contents: string): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([contents], {
    type: 'text/calendar;charset=utf-8',
  });
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(href);
}
