/**
 * The event's time and, when the guest's clock shows another, the guest's own, with its date only
 * when that is another day. The page and the emails both use this, so they always agree.
 */
export function eventTimes(
  { startsAt, timeZone }: { startsAt: Date; timeZone: string },
  guestZone: string | null,
  locale: string,
): { event: string; guest: string | null } {
  /** For comparing two zones; never shown. */
  const dayIn = (zone: string) =>
    startsAt.toLocaleDateString('en', { timeZone: zone });
  const clockIn = (zone: string) =>
    startsAt.toLocaleTimeString('en', { timeZone: zone });

  const day = { weekday: 'short', day: 'numeric', month: 'short' } as const;
  // An offset, not a name: only some languages have names such as WET, and CST means several.
  const time = {
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'shortOffset',
  } as const;
  const event = startsAt.toLocaleString(locale, {
    ...day,
    year: 'numeric',
    ...time,
    timeZone,
  });
  if (!guestZone) return { event, guest: null };
  const sameDay = dayIn(guestZone) === dayIn(timeZone);
  if (sameDay && clockIn(guestZone) === clockIn(timeZone))
    return { event, guest: null };
  return {
    event,
    guest: startsAt.toLocaleString(locale, {
      ...(sameDay ? {} : day),
      ...time,
      timeZone: guestZone,
    }),
  };
}
