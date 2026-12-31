'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { ArrowUp, CalendarDays, Clock, MessageSquare } from 'lucide-react';
import { useFormatter, useNow, useTranslations } from 'next-intl';
import { isSignalDueOverdue } from '@hypha-platform/core/client';
import type { HomeWidgetSlot } from '@hypha-platform/core/home-layout';
import {
  MEMBER_HOME_SIGNAL_SORTS,
  type MemberHomeSignal,
  type MemberHomeSignalSort,
} from '@hypha-platform/core/member-home-feed';
import {
  ActionGate,
  getSignalPath,
  signalDiscussionCount,
  signalOneLiner,
  SignalTypeBadge,
  SignalUpvoteButton,
  SPACE_SECTION_NAV_ICONS,
  useSignalRoomActivity,
  useSignalVotingMode,
  type SignalRoomActivity,
} from '@hypha-platform/epics';
import type { Locale } from '@hypha-platform/i18n';
import { cn } from '@hypha-platform/ui-utils';

import {
  HomeFilterTabs,
  HomeLoadMoreList,
  HomeRow,
  HomeRowMeta,
  HomeRowTitle,
  HomeSectionError,
  HomeSpaceLine,
  HomeTextAction,
  HomeWidget,
  HomeWidgetEmpty,
} from './home-ui';

export const RELEVANT_SIGNALS_ID = 'relevant-signals';

/** Signals rows are taller than the rest, so the widget starts with two. */
const SIGNALS_INITIAL = 2;

/**
 * When the signal was last commented on: what the server recorded, or a later
 * reply this browser's chat already knows of.
 */
export function homeSignalLastCommentAt(
  signal: Pick<MemberHomeSignal, 'lastCommentAt'>,
  activity?: Pick<SignalRoomActivity, 'lastReplyAt'>,
): number | null {
  const recorded = signal.lastCommentAt
    ? Date.parse(signal.lastCommentAt)
    : Number.NaN;
  const times = [recorded, activity?.lastReplyAt ?? Number.NaN].filter(
    (time) => Number.isFinite(time) && time > 0,
  );
  return times.length > 0 ? Math.max(...times) : null;
}

/**
 * The order of Latest signals: by latest activity (a comment) or by newest.
 * The same switch tabs as the other Home filters, on the widget and on the
 * SEE ALL page.
 */
export function HomeSignalSortTabs({
  value,
  onChange,
}: {
  value: MemberHomeSignalSort;
  onChange: (sort: MemberHomeSignalSort) => void;
}) {
  const t = useTranslations('HomeFeed');
  const labels: Record<MemberHomeSignalSort, string> = {
    activity: t('signalsSortActivity'),
    newest: t('signalsSortNewest'),
  };
  return (
    <HomeFilterTabs
      value={value}
      onChange={onChange}
      label={t('signalsSortLabel')}
      testId="home-signals-sort"
      tabs={MEMBER_HOME_SIGNAL_SORTS.map((key) => ({
        key,
        label: labels[key],
      }))}
    />
  );
}

/**
 * The SEE ALL card: space, type, title, excerpt, and the production vote
 * control. The arrows vote in place; the rest of the card opens the signal in
 * a new tab.
 */
export function HomeSignalCard({
  signal,
  lang,
  activity,
  onVoted,
}: {
  signal: MemberHomeSignal;
  lang: Locale;
  activity?: SignalRoomActivity;
  onVoted: () => Promise<unknown>;
}) {
  const t = useTranslations('HomeFeed');
  const tCoherence = useTranslations('CoherenceTab');
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const {
    votingMode,
    status: votingModeStatus,
    retry,
  } = useSignalVotingMode(signal.web3SpaceId);
  const excerpt = useMemo(
    () => signalOneLiner(signal.description),
    [signal.description],
  );
  const comments = signalDiscussionCount(signal.messages, activity);
  const created = Date.parse(signal.createdAt);
  const lastCommentAt = homeSignalLastCommentAt(signal, activity);
  const due = signal.dueAt ? new Date(signal.dueAt) : null;
  const dueValid = due != null && !Number.isNaN(due.getTime());
  return (
    <article
      className="relative flex min-w-0 flex-col gap-2 border border-border bg-card p-4 transition-colors hover:border-foreground/30"
      data-testid="home-signal-card"
    >
      <div className="flex min-w-0 items-center gap-2">
        <HomeSpaceLine
          logo={signal.spaceLogo}
          title={signal.spaceTitle}
          size={20}
          className="flex-1"
          textClassName="text-[13px] font-medium text-foreground"
        />
        <SignalTypeBadge type={signal.type} />
      </div>
      <h3 className="text-[16px] font-semibold leading-snug text-foreground">
        <Link
          href={getSignalPath(lang, signal.spaceSlug, signal.slug)}
          target="_blank"
          rel="noopener noreferrer"
          className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:ring-1 focus-visible:after:ring-ring"
        >
          {signal.title}
        </Link>
      </h3>
      {excerpt ? (
        <p className="line-clamp-2 text-[13px] text-muted-foreground">
          {excerpt}
        </p>
      ) : null}
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
        <div
          className="relative z-10"
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <ActionGate kind="upvote" fullAppPath="" label={null}>
            <SignalUpvoteButton
              slug={signal.slug}
              spaceSlug={signal.spaceSlug}
              upvotes={signal.upvotes}
              votingMode={votingMode}
              votingModeStatus={votingModeStatus}
              onRetryVotingMode={retry}
              isNonMember={false}
              isMembershipPending={false}
              refresh={onVoted}
              archived={signal.archived}
              summaryState="ready"
              layout="row"
            />
          </ActionGate>
        </div>
        <span className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted-foreground">
          {dueValid ? (
            <span
              className={cn(
                'inline-flex items-center gap-1.5',
                isSignalDueOverdue(due, now.getTime()) && 'text-error-11',
              )}
              data-testid="home-signal-due"
            >
              <CalendarDays className="size-3" strokeWidth={1.5} aria-hidden />
              {t('questDue', {
                date: format.dateTime(due, { day: 'numeric', month: 'short' }),
              })}
            </span>
          ) : null}
          {Number.isFinite(created) ? (
            <span className="inline-flex items-center gap-1.5">
              <Clock className="size-3" strokeWidth={1.5} aria-hidden />
              {t('signalCreated', {
                time: format.relativeTime(new Date(created), {
                  now,
                  style: 'narrow',
                }),
              })}
            </span>
          ) : null}
          {lastCommentAt != null ? (
            <span
              className="inline-flex items-center gap-1.5"
              data-testid="home-signal-last-comment"
            >
              <MessageSquare className="size-3" strokeWidth={1.5} aria-hidden />
              {tCoherence('signalLastReply', {
                time: format.relativeTime(new Date(lastCommentAt), {
                  now,
                  style: 'narrow',
                }),
              })}
            </span>
          ) : null}
          <span className="tabular-nums">
            {tCoherence('signalCommentsCount', { count: comments })}
          </span>
        </span>
      </div>
    </article>
  );
}

export function HomeSignalList({
  signals,
  lang,
  onVoted,
}: {
  signals: MemberHomeSignal[];
  lang: Locale;
  onVoted: () => Promise<unknown>;
}) {
  const rooms = useMemo(
    () => signals.map((signal) => ({ roomId: signal.roomId })),
    [signals],
  );
  const activity = useSignalRoomActivity(rooms);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {signals.map((signal) => (
        <HomeSignalCard
          key={signal.id}
          signal={signal}
          lang={lang}
          activity={signal.roomId ? activity[signal.roomId] : undefined}
          onVoted={onVoted}
        />
      ))}
    </div>
  );
}

/**
 * A signal on Home: space, type, a time, score and comments above the title,
 * and one line of the text in the main column. The time is the one the list is
 * ordered by: the latest comment under "latest activity" (when it was raised
 * if nobody commented), when it was raised under "newest". The whole row opens
 * the signal in a new tab. Voting stays on the signal and on the SEE ALL page.
 */
export function HomeSignalRow({
  signal,
  lang,
  slot,
  activity,
  sort = 'newest',
}: {
  signal: MemberHomeSignal;
  lang: Locale;
  slot: HomeWidgetSlot;
  activity?: SignalRoomActivity;
  sort?: MemberHomeSignalSort;
}) {
  const t = useTranslations('HomeFeed');
  const tCoherence = useTranslations('CoherenceTab');
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const excerpt = useMemo(
    () => (slot === 'main' ? signalOneLiner(signal.description) : ''),
    [signal.description, slot],
  );
  const comments = signalDiscussionCount(signal.messages, activity);
  const created = Date.parse(signal.createdAt);
  // The time the server ordered the list by, so a row never shows a later
  // time than the row above it.
  const lastCommentAt =
    sort === 'activity' ? homeSignalLastCommentAt(signal) : null;
  const due = signal.dueAt ? new Date(signal.dueAt) : null;
  const dueValid = due != null && !Number.isNaN(due.getTime());
  const score = signal.upvotes.netVoteCount;
  return (
    <HomeRow
      slot={slot}
      href={getSignalPath(lang, signal.spaceSlug, signal.slug)}
      newTab
      testId="home-signal-row"
    >
      <HomeRowMeta>
        <HomeSpaceLine
          logo={signal.spaceLogo}
          title={signal.spaceTitle}
          size={20}
          textClassName="font-medium text-foreground"
        />
        <SignalTypeBadge type={signal.type} />
        {signal.assignedToViewer ? (
          <span className="font-medium text-foreground">
            {t('signalAssignedToYou')}
          </span>
        ) : null}
        {dueValid ? (
          <span
            className={cn(
              'inline-flex items-center gap-1',
              isSignalDueOverdue(due, now.getTime()) && 'text-error-11',
            )}
            data-testid="home-signal-due"
          >
            <CalendarDays className="size-3" strokeWidth={1.5} aria-hidden />
            {t('questDue', {
              date: format.dateTime(due, { day: 'numeric', month: 'short' }),
            })}
          </span>
        ) : null}
        {lastCommentAt != null ? (
          <span
            className="inline-flex items-center gap-1"
            data-testid="home-signal-last-comment"
          >
            <MessageSquare className="size-3" strokeWidth={1.5} aria-hidden />
            {tCoherence('signalLastReply', {
              time: format.relativeTime(new Date(lastCommentAt), {
                now,
                style: 'narrow',
              }),
            })}
          </span>
        ) : Number.isFinite(created) ? (
          <span data-testid="home-signal-created">
            {format.relativeTime(new Date(created), { now, style: 'narrow' })}
          </span>
        ) : null}
        <span
          className="inline-flex items-center gap-0.5 tabular-nums"
          data-testid="home-signal-score"
        >
          <ArrowUp className="size-3" strokeWidth={1.5} aria-hidden />
          <span className="sr-only">{t('signalScore')}</span>
          {format.number(score, { notation: 'compact' })}
        </span>
        <span className="tabular-nums">
          {tCoherence('signalCommentsCount', { count: comments })}
        </span>
      </HomeRowMeta>
      <HomeRowTitle slot={slot}>{signal.title}</HomeRowTitle>
      {excerpt ? (
        <span className="line-clamp-1 text-[13px] text-muted-foreground">
          {excerpt}
        </span>
      ) : null}
    </HomeRow>
  );
}

/**
 * Latest signals: open signals from member spaces that moved in the last
 * months, not only this week. A switch orders them by latest activity (a
 * comment; the default) or by newest. The widget keeps its stored key,
 * `relevant-signals`, so saved layouts still name it.
 */
export function HomeSignalsWidget({
  lang,
  slot,
  signals,
  total,
  sort,
  onSortChange,
  failed,
  spaceFiltered,
  onClearSpaces,
  onRetry,
}: {
  lang: Locale;
  slot: HomeWidgetSlot;
  /** In the chosen order, in the chosen spaces. */
  signals: MemberHomeSignal[];
  /** The count in the title: the signals this list can show, as its footer counts. */
  total: number;
  sort: MemberHomeSignalSort;
  onSortChange: (sort: MemberHomeSignalSort) => void;
  failed: boolean;
  spaceFiltered: boolean;
  onClearSpaces: () => void;
  onRetry: () => void;
}) {
  const t = useTranslations('HomeFeed');
  const rooms = useMemo(
    () => signals.map((signal) => ({ roomId: signal.roomId })),
    [signals],
  );
  const activity = useSignalRoomActivity(rooms);
  return (
    <HomeWidget
      id={RELEVANT_SIGNALS_ID}
      widget="relevant-signals"
      slot={slot}
      title={t('relevantSignalsTitle', { count: total })}
      icon={SPACE_SECTION_NAV_ICONS.coherence}
      subtitle={t('relevantSignalsSubtitle')}
      seeAllHref={`/${lang}/home/signals`}
    >
      {failed ? null : (
        <HomeSignalSortTabs value={sort} onChange={onSortChange} />
      )}
      {failed ? (
        <HomeSectionError section={t('sectionSignals')} onRetry={onRetry} />
      ) : signals.length === 0 ? (
        <HomeWidgetEmpty
          testId="home-signals-empty"
          action={
            spaceFiltered ? (
              <HomeTextAction onClick={onClearSpaces}>
                {t('clearFilter')}
              </HomeTextAction>
            ) : undefined
          }
        >
          {spaceFiltered ? t('signalsEmptyFiltered') : t('signalsEmpty')}
        </HomeWidgetEmpty>
      ) : (
        <HomeLoadMoreList
          items={signals}
          itemKey={(signal) => String(signal.id)}
          label={t('signalsList')}
          initial={SIGNALS_INITIAL}
          renderItem={(signal) => (
            <HomeSignalRow
              signal={signal}
              lang={lang}
              slot={slot}
              activity={signal.roomId ? activity[signal.roomId] : undefined}
              sort={sort}
            />
          )}
        />
      )}
    </HomeWidget>
  );
}
