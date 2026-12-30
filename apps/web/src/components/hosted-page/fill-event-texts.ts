import type { PublicRsvpEvent } from '@hypha-platform/core/rsvp';

type EventTexts = Pick<
  PublicRsvpEvent,
  'title' | 'startsAt' | 'endsAt' | 'timeZone'
>;

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (character) => `&#${character.codePointAt(0)};`);

/** `America/Los_Angeles=Cali, …` as days, each with the places where the event starts that day. */
function schedule(list: string, startsAt: Date, lang: string): string {
  const days = new Map<string, string[]>();
  for (const entry of list.split(',')) {
    const [timeZone = '', place = ''] = entry.split('=').map((s) => s.trim());
    const day = shortDate(startsAt, timeZone, lang);
    // English on the hour is `6 AM`, not `6:00 AM`.
    const time = new Intl.DateTimeFormat(lang, {
      hour: 'numeric',
      minute: '2-digit',
      timeZone,
    })
      .format(startsAt)
      .replace(/:00(?=\s[AP]M)/, '');
    days.set(day, [
      ...(days.get(day) ?? []),
      `<span><b>${escapeHtml(time)}</b> ${place}</span>`,
    ]);
  }
  return [...days]
    .map(
      ([day, places]) =>
        `<div class="day"><b class="dl">${escapeHtml(day)}</b>${places.join(
          '',
        )}</div>`,
    )
    .join('');
}

function shortDate(date: Date, timeZone: string, lang: string): string {
  return new Intl.DateTimeFormat(lang, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone,
  }).format(date);
}

/**
 * Puts the event's own title and dates in a page, so they are never typed in its HTML:
 *
 *   {{event.title}}
 *   {{event.date}}        `Wed, Dec 16`, in the event's time zone
 *   {{event.minutes}}     how long it lasts
 *   {{event.schedule America/Los_Angeles=Cali, Europe/London=London}}
 *                         the start in each place, grouped by day as
 *                         `<div class="day"><b class="dl">day</b><span><b>time</b> place</span></div>`
 */
export function fillEventTexts(
  html: string,
  event: EventTexts,
  lang: string,
): string {
  const startsAt = new Date(event.startsAt);
  const minutes = Math.round(
    (new Date(event.endsAt).getTime() - startsAt.getTime()) / 60_000,
  );
  return html.replace(
    /\{\{\s*event\.(\w+)\s*([^}]*)\}\}/g,
    (token, name: string, list: string) => {
      switch (name) {
        case 'title':
          return escapeHtml(event.title);
        case 'date':
          return escapeHtml(shortDate(startsAt, event.timeZone, lang));
        case 'minutes':
          return String(minutes);
        case 'schedule':
          return schedule(list, startsAt, lang);
        default:
          throw new Error(`Unknown event text ${token}`);
      }
    },
  );
}
