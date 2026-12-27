'use client';

import Link from 'next/link';
import { CalendarPlus, Video } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import {
  buildScheduledItemJoinPath,
  resolveScheduledItemJoinUrl,
} from '@hypha-platform/core/scheduled-item-join';
import {
  buildMemberHomeCallIcs,
  memberHomeCallAction,
  memberHomeCallIcsFileName,
  memberHomeCallPhase,
  type MemberHomeCall,
} from '@hypha-platform/core/member-home-feed';
import { SPACE_SECTION_NAV_ICONS } from '@hypha-platform/epics';
import type { Locale } from '@hypha-platform/i18n';
import { cn } from '@hypha-platform/ui-utils';

import {
  HOME_ACTION_TEXT,
  HOME_HEADING_FONT,
  HomeRowsSkeleton,
  HomeScrollList,
  HomeSectionError,
  HomeSectionHeader,
  HomeSpaceLine,
} from './home-ui';

export const CALLS_THIS_WEEK_ID = 'calls-this-week';

const TIME = { hour: 'numeric', minute: '2-digit' } as const;

/** Builds the calendar file in the browser and saves it. */
export function downloadCallIcs(call: MemberHomeCall, lang: string) {
  const joinUrl = resolveScheduledItemJoinUrl(
    call,
    lang,
    call.spaceSlug,
    window.location.origin,
  );
  const ics = buildMemberHomeCallIcs({ call, joinUrl, now: new Date() });
  const url = URL.createObjectURL(
    new Blob([ics], { type: 'text/calendar;charset=utf-8' }),
  );
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = memberHomeCallIcsFileName(call.title);
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * Live calls show LIVE NOW and JOIN. Upcoming calls show only ADD TO
 * CALENDAR. A call that has ended shows neither.
 */
export function HomeCallRow({
  call,
  lang,
  now,
  showWeekday = false,
}: {
  call: MemberHomeCall;
  lang: Locale;
  now: Date;
  showWeekday?: boolean;
}) {
  const t = useTranslations('HomeFeed');
  const format = useFormatter();
  const start = new Date(call.startsAt);
  const end = new Date(call.endsAt);
  const live = memberHomeCallPhase(call, now) === 'live';
  const action = memberHomeCallAction(call, now);
  const joinPath =
    action === 'join'
      ? buildScheduledItemJoinPath(call, lang, call.spaceSlug)
      : null;
  const context = [
    showWeekday ? format.dateTime(start, { weekday: 'long' }) : null,
    call.description?.replace(/\s+/g, ' ').trim() || null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <div
      className="flex min-w-0 items-center gap-4 border-b border-border bg-card py-3 pl-5 pr-4 last:border-b-0"
      data-testid="home-call-row"
      data-call-phase={live ? 'live' : 'upcoming'}
    >
      <div className="flex w-[88px] shrink-0 flex-col items-center gap-1 text-center">
        {live ? (
          <>
            <span className="bg-primary px-1.5 py-0.5 text-[10px] font-semibold uppercase leading-none text-primary-foreground">
              {t('liveNow')}
            </span>
            <span className="whitespace-nowrap text-[10px] text-muted-foreground">
              {format.dateTimeRange(start, end, TIME)}
            </span>
          </>
        ) : (
          <>
            <span
              className="whitespace-nowrap text-[14px] text-foreground"
              style={HOME_HEADING_FONT}
            >
              {format.dateTime(start, TIME)}
            </span>
            <span className="whitespace-nowrap text-[10px] text-muted-foreground">
              {t('callUntil', { time: format.dateTime(end, TIME) })}
            </span>
          </>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="truncate text-[13px] font-semibold text-foreground">
          {call.title}
        </p>
        <HomeSpaceLine
          logo={call.spaceLogo}
          title={call.spaceTitle}
          size={16}
        />
        {context ? (
          <p className="truncate text-[11px] text-muted-foreground">
            {context}
          </p>
        ) : null}
      </div>
      {action === 'join' && joinPath ? (
        joinPath.startsWith('/') ? (
          <Link
            href={joinPath}
            className={cn(
              HOME_ACTION_TEXT,
              'inline-flex h-8 shrink-0 items-center gap-2 bg-primary px-3 text-primary-foreground hover:opacity-90',
            )}
          >
            <Video className="size-3.5" strokeWidth={1.5} aria-hidden />
            {t('join')}
          </Link>
        ) : (
          <a
            href={joinPath}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              HOME_ACTION_TEXT,
              'inline-flex h-8 shrink-0 items-center gap-2 bg-primary px-3 text-primary-foreground hover:opacity-90',
            )}
          >
            <Video className="size-3.5" strokeWidth={1.5} aria-hidden />
            {t('join')}
          </a>
        )
      ) : action === 'add-to-calendar' ? (
        <button
          type="button"
          aria-label={t('addToCalendar')}
          onClick={() => downloadCallIcs(call, lang)}
          className={cn(
            HOME_ACTION_TEXT,
            'inline-flex h-8 shrink-0 items-center gap-1.5 px-2 text-foreground hover:underline',
          )}
        >
          <CalendarPlus className="size-3.5" strokeWidth={1.5} aria-hidden />
          <span className="hidden sm:inline">{t('addToCalendar')}</span>
        </button>
      ) : null}
    </div>
  );
}

export function HomeCallList({
  calls,
  lang,
  now,
  showWeekday,
}: {
  calls: MemberHomeCall[];
  lang: Locale;
  now: Date;
  /** Name the weekday on every row, or on the rows this returns true for. */
  showWeekday?: boolean | ((call: MemberHomeCall) => boolean);
}) {
  return (
    <div className="flex min-w-0 flex-col border border-border">
      {calls.map((call) => (
        <HomeCallRow
          key={call.id}
          call={call}
          lang={lang}
          now={now}
          showWeekday={
            typeof showWeekday === 'function' ? showWeekday(call) : showWeekday
          }
        />
      ))}
    </div>
  );
}

/**
 * This week's calls from member spaces (today and the six days after it):
 * live first, then by start time. Rows after today name their weekday.
 */
export function HomeCallsSection({
  lang,
  calls,
  today,
  now,
  loading,
  failed,
  onRetry,
}: {
  lang: Locale;
  calls: MemberHomeCall[];
  /** Ids of the calls on the viewer's current day. */
  today: ReadonlySet<string>;
  now: Date;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
}) {
  const t = useTranslations('HomeFeed');
  return (
    <section
      className="flex min-w-0 flex-col gap-3"
      aria-labelledby={CALLS_THIS_WEEK_ID}
    >
      <HomeSectionHeader
        id={CALLS_THIS_WEEK_ID}
        icon={SPACE_SECTION_NAV_ICONS.calendar}
        title={t('callsThisWeekTitle', { count: calls.length })}
        seeAllHref={`/${lang}/home/calls`}
      />
      <p className="text-[12px] text-muted-foreground">{t('callsSubtitle')}</p>
      {loading ? (
        <HomeRowsSkeleton rowHeight={82} />
      ) : failed ? (
        <HomeSectionError section={t('sectionCalls')} onRetry={onRetry} />
      ) : calls.length === 0 ? (
        <p className="border border-border bg-card px-5 py-7 text-center text-[13px] text-muted-foreground">
          {t('callsThisWeekEmpty')}
        </p>
      ) : (
        <HomeScrollList maxHeight={292} label={t('callsList')}>
          <HomeCallList
            calls={calls}
            lang={lang}
            now={now}
            showWeekday={(call) => !today.has(call.id)}
          />
        </HomeScrollList>
      )}
    </section>
  );
}
