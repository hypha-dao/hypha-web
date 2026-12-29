'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { eventTimes, type PublicRsvpEvent } from '@hypha-platform/core/rsvp';

/**
 * The event's time, then the guest's own when it differs (see `eventTimes`). The server does not
 * know the guest's zone, so it sends the event's time alone.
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
  const times = eventTimes(
    { startsAt: new Date(event.startsAt), timeZone: event.timeZone },
    ownZone,
    locale,
  );
  return (
    // Node and the browser may write the same date in slightly different ways.
    <time dateTime={event.startsAt} suppressHydrationWarning>
      {t('event', { date: times.event })}
      {times.guest ? (
        <>
          {' ('}
          <i>{times.guest}</i>)
        </>
      ) : null}
    </time>
  );
}
