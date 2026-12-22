'use client';

import { useEffect, useState } from 'react';
import { useFormatter } from 'next-intl';
import type { PublicRsvpEvent } from '@hypha-platform/core/rsvp';

/** In the event's time zone at first, as the server sends it, then in the guest's own. */
export function EventDate({
  event,
}: {
  event: Pick<PublicRsvpEvent, 'startsAt' | 'timeZone'>;
}) {
  const format = useFormatter();
  const [timeZone, setTimeZone] = useState(event.timeZone);
  useEffect(() => {
    setTimeZone(
      Intl.DateTimeFormat().resolvedOptions().timeZone || event.timeZone,
    );
  }, [event.timeZone]);
  return (
    // Node and the browser may write the same date in slightly different ways.
    <time dateTime={event.startsAt} suppressHydrationWarning>
      {format.dateTime(new Date(event.startsAt), {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZoneName: 'short',
        timeZone,
      })}
    </time>
  );
}
