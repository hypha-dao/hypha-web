'use client';

import { useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import type { PublicRsvpEvent } from '@hypha-platform/core/rsvp';

/** The same words for the same clock time, whatever the zone is called. */
const clockTime = (date: Date, timeZone: string) =>
  date.toLocaleString('en', { timeZone });

/**
 * Always says whose time it is. The event's at first, as the server sends it; then the guest's own,
 * with the event's below it when its clocks show another time.
 */
export function EventDate({
  event,
}: {
  event: Pick<PublicRsvpEvent, 'startsAt' | 'timeZone'>;
}) {
  const t = useTranslations('Rsvp.time');
  const format = useFormatter();
  const [ownZone, setOwnZone] = useState<string | null>(null);
  useEffect(() => {
    setOwnZone(Intl.DateTimeFormat().resolvedOptions().timeZone || null);
  }, []);
  const start = new Date(event.startsAt);
  const dateIn = (timeZone: string) =>
    format.dateTime(start, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
      timeZone,
    });
  const eventTime = t('event', { date: dateIn(event.timeZone) });
  const differs =
    ownZone !== null &&
    clockTime(start, ownZone) !== clockTime(start, event.timeZone);
  return (
    <>
      {/* Node and the browser may write the same date in slightly different ways. */}
      <time dateTime={event.startsAt} suppressHydrationWarning>
        {ownZone ? t('yours', { date: dateIn(ownZone) }) : eventTime}
      </time>
      {differs ? <span>{eventTime}</span> : null}
    </>
  );
}
