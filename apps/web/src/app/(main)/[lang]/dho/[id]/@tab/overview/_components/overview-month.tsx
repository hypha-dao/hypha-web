'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import {
  toCalendarEventsInRange,
  useScheduledItems,
} from '@hypha-platform/core/client';

const HORIZON_DAYS = 45;
/** Four rows sit level with the signal heat map beside this card. */
const AGENDA_LIMIT = 4;

function startOfDay(date: Date) {
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  return day;
}

export function OverviewMonth({
  spaceSlug,
  title,
  href,
  openLabel,
}: {
  spaceSlug: string;
  title: string;
  href: string;
  openLabel: string;
}) {
  const tCalendar = useTranslations('Calendar');
  const format = useFormatter();
  const range = useMemo(() => {
    const from = startOfDay(new Date());
    const to = new Date(from);
    to.setDate(from.getDate() + HORIZON_DAYS);
    to.setHours(23, 59, 59, 999);
    return { from, to };
  }, []);
  const { scheduledItems, isLoading } = useScheduledItems({
    spaceSlug,
    from: range.from,
    to: range.to,
  });

  const events = useMemo(() => {
    const today = startOfDay(new Date()).getTime();
    const rows: Array<{
      id: string;
      title: string;
      start: Date;
      end: Date;
      allDay: boolean;
    }> = [];
    for (const item of scheduledItems ?? []) {
      for (const event of toCalendarEventsInRange(item, range)) {
        if (event.end.getTime() < today) continue;
        rows.push({
          id: event.id,
          title: event.title,
          start: event.start,
          end: event.end,
          allDay: event.allDay,
        });
      }
    }
    rows.sort((left, right) => left.start.getTime() - right.start.getTime());
    return rows.slice(0, AGENDA_LIMIT);
  }, [range, scheduledItems]);

  const time = { hour: '2-digit' as const, minute: '2-digit' as const };

  return (
    <section className="flex h-full flex-col gap-4">
      <div className="flex w-full flex-wrap items-end justify-between gap-3">
        <h2 className="m-0 min-w-0 text-balance text-[28px] font-medium leading-[1.1] tracking-[-0.02em] text-foreground [font-family:var(--font-family-heading)] sm:text-[32px]">
          {title}
        </h2>
        <Link
          href={href}
          className="shrink-0 text-1 text-neutral-11 underline-offset-4 hover:text-foreground hover:underline"
        >
          {openLabel}
        </Link>
      </div>
      {isLoading ? (
        <div className="mt-4 grid gap-3">
          <div className="h-10 bg-neutral-3" />
          <div className="h-10 bg-neutral-3" />
        </div>
      ) : events.length === 0 ? (
        <p className="mt-3 text-2 text-neutral-11">{tCalendar('noUpcoming')}</p>
      ) : (
        <ol className="mt-3 flex flex-col gap-3">
          {events.map((event) => (
            <li
              key={event.id}
              className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-3"
            >
              <div>
                <span className="block text-1 text-neutral-11">
                  {format.dateTime(event.start, { weekday: 'short' })}
                </span>
                <span
                  className="block text-4 tabular-nums text-foreground"
                  style={{ fontFamily: 'var(--font-family-heading)' }}
                >
                  {format.dateTime(event.start, { day: 'numeric' })}
                </span>
                <span className="block text-1 text-neutral-11">
                  {format.dateTime(event.start, { month: 'short' })}
                </span>
              </div>
              <div className="min-w-0 self-center">
                <p className="truncate text-2 text-foreground">{event.title}</p>
                <p className="mt-1 text-1 text-neutral-11">
                  {event.allDay
                    ? tCalendar('fieldAllDay')
                    : `${format.dateTime(event.start, time)}-${format.dateTime(
                        event.end,
                        time,
                      )}`}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
