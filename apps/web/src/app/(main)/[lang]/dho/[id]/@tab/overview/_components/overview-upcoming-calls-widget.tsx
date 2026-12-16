'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { CalendarPlus, Clock, Video } from 'lucide-react';
import {
  useFormatter,
  useLocale,
  useTimeZone,
  useTranslations,
} from 'next-intl';
import {
  buildScheduledItemJoinPath,
  resolveScheduledItemJoinUrl,
  useScheduledItems,
} from '@hypha-platform/core/client';
import { SPACE_SECTION_NAV_ICONS } from '@hypha-platform/epics';
import { Button } from '@hypha-platform/ui';

import { buildIcsCalendar, downloadIcsFile } from './overview-ics';
import {
  isLocalCalendarDay,
  isUpcomingCallJoinable,
  nextNowRefreshDelayMs,
  selectUpcomingCalls,
  type UpcomingCallRow,
} from './overview-ops-helpers';
import {
  OVERVIEW_CARD_TITLE,
  OVERVIEW_HEADER_ICON,
  OverviewEmptyState,
  OverviewQuiet,
  OverviewRowsSkeleton,
  OverviewSeeMoreButton,
  OverviewWidgetShell,
} from './overview-ops-chrome';

type OverviewUpcomingCallsWidgetProps = {
  spaceSlug: string;
  home: string;
  title?: string;
};

function callIcsEvent(
  row: UpcomingCallRow,
  spaceSlug: string,
  locale: string,
  origin: string | undefined,
  description: string,
) {
  const url = resolveScheduledItemJoinUrl(row.item, locale, spaceSlug, origin);
  return {
    uid: `hypha-call-${row.id}@hypha.earth`,
    title: row.title,
    description,
    startsAt: row.start,
    endsAt: row.end,
    url,
  };
}

export function OverviewUpcomingCallsWidget({
  spaceSlug,
  home,
  title,
}: OverviewUpcomingCallsWidgetProps) {
  const t = useTranslations('OverviewOps');
  const locale = useLocale();
  const timeZone = useTimeZone();
  const format = useFormatter();
  const [now, setNow] = useState(() => new Date());
  const localDayKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  const range = useMemo(() => {
    const from = new Date(now);
    from.setHours(0, 0, 0, 0);
    const to = new Date(from);
    to.setDate(from.getDate() + 90);
    to.setHours(23, 59, 59, 999);
    return { from, to };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch window follows the local day
  }, [localDayKey]);
  const { scheduledItems, isLoading, error } = useScheduledItems({
    spaceSlug,
    from: range.from,
    to: range.to,
  });
  const calls = useMemo(
    () => selectUpcomingCalls(scheduledItems ?? [], now, 3),
    [scheduledItems, now],
  );

  useEffect(() => {
    const delay = nextNowRefreshDelayMs(
      now.getTime(),
      calls.map((row) => row.end.getTime()),
    );
    const id = window.setTimeout(() => setNow(new Date()), delay);
    return () => window.clearTimeout(id);
  }, [now, calls]);

  const CalendarIcon = SPACE_SECTION_NAV_ICONS.calendar;
  const timeFormat = {
    hour: '2-digit' as const,
    minute: '2-digit' as const,
  };

  const icsDescription = (row: UpcomingCallRow, origin?: string) => {
    const url = resolveScheduledItemJoinUrl(
      row.item,
      locale,
      spaceSlug,
      origin,
    );
    return url
      ? t('upcomingCallsIcsDescriptionWithUrl', { url })
      : t('upcomingCallsIcsDescriptionOpen');
  };

  const downloadOne = (row: UpcomingCallRow) => {
    const origin =
      typeof window !== 'undefined' ? window.location.origin : undefined;
    downloadIcsFile(
      `${row.title.replace(/[^\w-]+/g, '-').slice(0, 40) || 'call'}.ics`,
      buildIcsCalendar([
        callIcsEvent(
          row,
          spaceSlug,
          locale,
          origin,
          icsDescription(row, origin),
        ),
      ]),
    );
  };

  const downloadAll = () => {
    if (calls.length === 0) return;
    const origin =
      typeof window !== 'undefined' ? window.location.origin : undefined;
    downloadIcsFile(
      'upcoming-calls.ics',
      buildIcsCalendar(
        calls.map((row) =>
          callIcsEvent(
            row,
            spaceSlug,
            locale,
            origin,
            icsDescription(row, origin),
          ),
        ),
      ),
    );
  };

  return (
    <OverviewWidgetShell className="flex flex-col gap-4">
      <div className="flex min-w-0 items-center gap-2">
        <CalendarIcon
          className={OVERVIEW_HEADER_ICON}
          strokeWidth={1.5}
          aria-hidden
        />
        <h2 className={`${OVERVIEW_CARD_TITLE} flex-1`}>
          {title ?? t('upcomingCallsTitle')}
        </h2>
      </div>
      {isLoading ? (
        <OverviewRowsSkeleton rows={3} />
      ) : error ? (
        <OverviewQuiet>{t('upcomingCallsError')}</OverviewQuiet>
      ) : calls.length === 0 ? (
        <OverviewEmptyState
          framed={false}
          layout="stack"
          showIcon={false}
          title={t('upcomingCallsEmpty')}
          description={t('upcomingCallsEmptyBody')}
          action={
            <OverviewSeeMoreButton
              href={`${home}/calendar`}
              label={t('upcomingCallsEmptyCta')}
              className="w-full"
            />
          }
        />
      ) : (
        <div className="flex min-w-0 flex-col gap-2">
          <p className="text-xs text-muted-foreground">
            {t('upcomingCallsSubtitle')}
          </p>
          <ul className="flex min-w-0 flex-col">
            {calls.map((row) => {
              const today = isLocalCalendarDay(row.start, now, timeZone);
              const joinable = isUpcomingCallJoinable(
                row.start,
                row.end,
                row.item,
                now,
                timeZone,
              );
              const joinPath = joinable
                ? buildScheduledItemJoinPath(row.item, locale, spaceSlug)
                : null;
              return (
                <li
                  key={row.id}
                  className="flex min-w-0 items-center gap-3.5 border-b border-border py-4 last:border-b-0 sm:py-5"
                >
                  <div className="w-10 shrink-0 text-center">
                    <span className="block text-1 text-neutral-11">
                      {format.dateTime(row.start, { weekday: 'short' })}
                    </span>
                    <span
                      className="block text-4 tabular-nums text-foreground"
                      style={{ fontFamily: 'var(--font-family-heading)' }}
                    >
                      {format.dateTime(row.start, { day: 'numeric' })}
                    </span>
                    <span className="block text-1 text-neutral-11">
                      {format.dateTime(row.start, { month: 'short' })}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <p className="truncate text-2 font-medium text-foreground">
                        {row.title}
                      </p>
                      {today ? (
                        <span className="shrink-0 border border-border px-1.5 py-px text-[11px] text-neutral-11">
                          {t('upcomingCallsToday')}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 flex items-center gap-1.5 whitespace-nowrap text-1 text-neutral-11">
                      <Clock
                        className="size-3 shrink-0"
                        strokeWidth={1.5}
                        aria-hidden
                      />
                      {`${format.dateTime(
                        row.start,
                        timeFormat,
                      )} – ${format.dateTime(row.end, timeFormat)}`}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1.5 text-1 text-neutral-11">
                      <Video className="size-3" strokeWidth={1.5} aria-hidden />
                      {t('upcomingCallsRoom')}
                    </p>
                  </div>
                  {joinPath ? (
                    <Button
                      asChild
                      size="sm"
                      className="h-7 min-h-7 shrink-0 px-2.5"
                    >
                      {joinPath.startsWith('/') ? (
                        <Link href={joinPath}>
                          <Video
                            className="size-3.5"
                            strokeWidth={1.5}
                            aria-hidden
                          />
                          {t('upcomingCallsJoin')}
                        </Link>
                      ) : (
                        <a href={joinPath} rel="noopener noreferrer">
                          <Video
                            className="size-3.5"
                            strokeWidth={1.5}
                            aria-hidden
                          />
                          {t('upcomingCallsJoin')}
                        </a>
                      )}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="size-8 shrink-0"
                      aria-label={t('upcomingCallsAddOne')}
                      onClick={() => downloadOne(row)}
                    >
                      <CalendarPlus
                        className="size-3.5"
                        strokeWidth={1.5}
                        aria-hidden
                      />
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {calls.length > 0 ? (
        <Button
          type="button"
          variant="outline"
          className="h-7 min-h-7 w-full px-2.5"
          onClick={downloadAll}
        >
          <CalendarPlus className="size-3.5" strokeWidth={1.5} aria-hidden />
          {t('upcomingCallsAddAll')}
        </Button>
      ) : null}
    </OverviewWidgetShell>
  );
}
