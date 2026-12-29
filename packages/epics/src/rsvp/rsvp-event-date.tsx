'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { PublicRsvpEvent } from '@hypha-platform/core/rsvp';

/**
 * The event's time, then the guest's own when their clock shows another, with its date only when
 * that is another day. The server does not know the guest's zone, so it sends the event's time alone.
 */
export function EventDate({
  event,
}: {
  event: Pick<PublicRsvpEvent, 'startsAt' | 'timeZone'>;
}) {
  const t = useTranslations('Rsvp.time');
  const locale = useLocale();
  const [ownZone, setOwnZone] = useState<string | null>(null);
  useEffect(() => {
    setOwnZone(Intl.DateTimeFormat().resolvedOptions().timeZone || null);
  }, []);
  const start = new Date(event.startsAt);
  /** For comparing two zones; never shown. */
  const dayIn = (timeZone: string) =>
    start.toLocaleDateString('en', { timeZone });
  const clockIn = (timeZone: string) =>
    start.toLocaleTimeString('en', { timeZone });
  const sameDay = ownZone !== null && dayIn(ownZone) === dayIn(event.timeZone);
  const sameTime = sameDay && clockIn(ownZone) === clockIn(event.timeZone);

  const day = { weekday: 'short', day: 'numeric', month: 'short' } as const;
  // Not next-intl's formatter: its types lack `shortOffset`. An offset, because only some
  // languages have names such as WET, and CST means several.
  const time = {
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'shortOffset',
  } as const;
  return (
    // Node and the browser may write the same date in slightly different ways.
    <time dateTime={event.startsAt} suppressHydrationWarning>
      {t('event', {
        date: start.toLocaleString(locale, {
          ...day,
          year: 'numeric',
          ...time,
          timeZone: event.timeZone,
        }),
      })}
      {ownZone && !sameTime ? (
        <>
          {' ('}
          <i>
            {start.toLocaleString(locale, {
              ...(sameDay ? {} : day),
              ...time,
              timeZone: ownZone,
            })}
          </i>
          )
        </>
      ) : null}
    </time>
  );
}
