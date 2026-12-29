'use client';

import { useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import type { PublicRsvpEvent } from '@hypha-platform/core/rsvp';

/** The same words for the same clock time, whatever the zone is called. */
const clockTime = (date: Date, timeZone: string) =>
  date.toLocaleString('en', { timeZone });

/**
 * In the event's time zone at first, as the server sends it, then in the guest's own.
 * `withEventZone`: also in the event's, when its clocks show another time.
 */
export function EventDate({
  event,
  withEventZone = false,
}: {
  event: Pick<PublicRsvpEvent, 'startsAt' | 'timeZone'>;
  withEventZone?: boolean;
}) {
  const t = useTranslations('Rsvp');
  const format = useFormatter();
  const [timeZone, setTimeZone] = useState(event.timeZone);
  useEffect(() => {
    setTimeZone(
      Intl.DateTimeFormat().resolvedOptions().timeZone || event.timeZone,
    );
  }, [event.timeZone]);
  const start = new Date(event.startsAt);
  const dateIn = (zone: string) =>
    format.dateTime(start, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
      timeZone: zone,
    });
  const differs =
    withEventZone &&
    clockTime(start, timeZone) !== clockTime(start, event.timeZone);
  return (
    <>
      {/* Node and the browser may write the same date in slightly different ways. */}
      <time dateTime={event.startsAt} suppressHydrationWarning>
        {differs
          ? t('saved.yourTime', { date: dateIn(timeZone) })
          : dateIn(timeZone)}
      </time>
      {differs ? (
        <span>{t('saved.eventTime', { date: dateIn(event.timeZone) })}</span>
      ) : null}
    </>
  );
}
