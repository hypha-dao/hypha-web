'use client';

import Link from 'next/link';
import { CalendarPlus, Clock, Video } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import type { HomeWidgetSlot } from '@hypha-platform/core/home-layout';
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
import { Button } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

import {
  HOME_ACTION_TEXT,
  HOME_HEADING_FONT,
  HomeLoadMoreList,
  HomeSectionError,
  HomeSpaceLine,
  HomeTextAction,
  HomeWidget,
  HomeWidgetEmpty,
} from './home-ui';

export const CALLS_ID = 'calls';

const TIME = { hour: '2-digit', minute: '2-digit' } as const;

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
 * One call, laid out like a row of the Space Overview calls widget: the date
 * block, the title with a Today or LIVE NOW mark, the clock and time range,
 * and the same small Join button. Home adds the space, since its calls come
 * from several. JOIN shows only while the call is live; an upcoming call
 * shows ADD TO CALENDAR; a call that has ended shows neither.
 */
export function HomeCallRow({
  call,
  lang,
  now,
  today = false,
  slot = 'main',
}: {
  call: MemberHomeCall;
  lang: Locale;
  now: Date;
  /** True when the call is on the viewer's current day. */
  today?: boolean;
  slot?: HomeWidgetSlot;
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
  const join = (
    <>
      <Video className="size-3" strokeWidth={1.5} aria-hidden />
      {t('join')}
    </>
  );
  return (
    <div
      className="flex min-w-0 items-center gap-3.5 border-b border-border py-4 last:border-b-0"
      data-testid="home-call-row"
      data-call-phase={live ? 'live' : 'upcoming'}
    >
      <div className="w-10 shrink-0 text-center">
        <span className="block text-1 text-neutral-11">
          {format.dateTime(start, { weekday: 'short' })}
        </span>
        <span
          className="block text-4 tabular-nums text-foreground"
          style={HOME_HEADING_FONT}
        >
          {format.dateTime(start, { day: 'numeric' })}
        </span>
        <span className="block text-1 text-neutral-11">
          {format.dateTime(start, { month: 'short' })}
        </span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <p className="truncate text-2 font-medium text-foreground">
            {call.title}
          </p>
          {live ? (
            <span className="shrink-0 bg-primary px-1.5 py-0.5 text-[10px] font-semibold uppercase leading-none text-primary-foreground">
              {t('liveNow')}
            </span>
          ) : today ? (
            <span className="shrink-0 border border-border px-1.5 py-px text-[11px] text-neutral-11">
              {t('today')}
            </span>
          ) : null}
        </div>
        <p className="flex items-center gap-1.5 whitespace-nowrap text-1 text-neutral-11">
          <Clock className="size-3 shrink-0" strokeWidth={1.5} aria-hidden />
          {`${format.dateTime(start, TIME)} – ${format.dateTime(end, TIME)}`}
        </p>
        <HomeSpaceLine
          logo={call.spaceLogo}
          title={call.spaceTitle}
          size={16}
        />
      </div>
      {action === 'join' && joinPath ? (
        <Button
          asChild
          size="sm"
          className="h-6 min-h-6 shrink-0 px-2 text-[10px]"
        >
          {joinPath.startsWith('/') ? (
            <Link href={joinPath}>{join}</Link>
          ) : (
            <a href={joinPath} target="_blank" rel="noopener noreferrer">
              {join}
            </a>
          )}
        </Button>
      ) : action === 'add-to-calendar' ? (
        <button
          type="button"
          aria-label={t('addToCalendar')}
          title={t('addToCalendar')}
          onClick={() => downloadCallIcs(call, lang)}
          className={cn(
            HOME_ACTION_TEXT,
            'inline-flex h-8 shrink-0 items-center gap-1.5 px-1 text-foreground hover:underline',
          )}
        >
          <CalendarPlus className="size-3.5" strokeWidth={1.5} aria-hidden />
          {slot === 'main' ? (
            <span className="hidden sm:inline">{t('addToCalendar')}</span>
          ) : null}
        </button>
      ) : null}
    </div>
  );
}

/** Every call as a row inside one frame, for the SEE ALL page. */
export function HomeCallList({
  calls,
  lang,
  now,
  today,
}: {
  calls: MemberHomeCall[];
  lang: Locale;
  now: Date;
  /** True for every row, or the ids of the calls on the viewer's current day. */
  today?: boolean | ReadonlySet<string>;
}) {
  return (
    <div className="flex min-w-0 flex-col border border-border bg-card px-4 sm:px-5">
      {calls.map((call) => (
        <HomeCallRow
          key={call.id}
          call={call}
          lang={lang}
          now={now}
          today={typeof today === 'boolean' ? today : today?.has(call.id)}
        />
      ))}
    </div>
  );
}

/**
 * Calls from member spaces, today and the six days after it: live first,
 * then by start time. Times are in the viewer's time zone.
 */
export function HomeCallsWidget({
  lang,
  slot,
  calls,
  today,
  now,
  failed,
  spaceFiltered,
  onClearSpaces,
  onRetry,
}: {
  lang: Locale;
  slot: HomeWidgetSlot;
  calls: MemberHomeCall[];
  /** Ids of the calls on the viewer's current day. */
  today: ReadonlySet<string>;
  now: Date;
  failed: boolean;
  spaceFiltered: boolean;
  onClearSpaces: () => void;
  onRetry: () => void;
}) {
  const t = useTranslations('HomeFeed');
  return (
    <HomeWidget
      id={CALLS_ID}
      widget="calls"
      slot={slot}
      icon={SPACE_SECTION_NAV_ICONS.calendar}
      title={t('callsTitle', { count: calls.length })}
      subtitle={t('callsSubtitle')}
      seeAllHref={`/${lang}/home/calls`}
    >
      {failed ? (
        <HomeSectionError section={t('sectionCalls')} onRetry={onRetry} />
      ) : calls.length === 0 ? (
        <HomeWidgetEmpty
          testId="home-calls-empty"
          action={
            spaceFiltered ? (
              <HomeTextAction onClick={onClearSpaces}>
                {t('clearFilter')}
              </HomeTextAction>
            ) : undefined
          }
        >
          {spaceFiltered ? t('callsEmptyFiltered') : t('callsWidgetEmpty')}
        </HomeWidgetEmpty>
      ) : (
        <HomeLoadMoreList
          framed
          items={calls}
          itemKey={(call) => call.id}
          label={t('callsList')}
          renderItem={(call) => (
            <HomeCallRow
              call={call}
              lang={lang}
              now={now}
              today={today.has(call.id)}
              slot={slot}
            />
          )}
        />
      )}
    </HomeWidget>
  );
}
