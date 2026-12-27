'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { CalendarDays, Clock, MessageSquare } from 'lucide-react';
import { useFormatter, useNow, useTranslations } from 'next-intl';
import { isSignalDueOverdue } from '@hypha-platform/core/client';
import type { MemberHomeSignal } from '@hypha-platform/core/member-home-feed';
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
  HomeRowsSkeleton,
  HomeScrollList,
  HomeSectionError,
  HomeSectionHeader,
  HomeSpaceLine,
} from './home-ui';

export const NEW_SIGNALS_ID = 'new-signals';

/** Three 159px cards, their 8px gaps and a 48px peek, until the rows are measured. */
const SIGNALS_VIEWPORT_FALLBACK = 3 * 159 + 2 * 8 + 48;

/**
 * Space, type, title, excerpt, and the production vote control. The arrows
 * vote in place; the rest of the card opens the signal in a new tab.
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
          {activity?.lastReplyAt != null ? (
            <span className="inline-flex items-center gap-1.5">
              <MessageSquare className="size-3" strokeWidth={1.5} aria-hidden />
              {tCoherence('signalLastReply', {
                time: format.relativeTime(new Date(activity.lastReplyAt), {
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
 * Signals from the last 7 days in member spaces: the closest deadline first,
 * then signals without one, newest first. No sort control.
 */
export function HomeSignalsSection({
  lang,
  signals,
  total,
  loading,
  failed,
  onRetry,
  onVoted,
}: {
  lang: Locale;
  signals: MemberHomeSignal[];
  total: number;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  onVoted: () => Promise<unknown>;
}) {
  const t = useTranslations('HomeFeed');
  return (
    <section
      className="flex min-w-0 flex-col gap-3"
      aria-labelledby={NEW_SIGNALS_ID}
    >
      <HomeSectionHeader
        id={NEW_SIGNALS_ID}
        title={t('signalsThisWeekTitle', { count: total })}
        icon={SPACE_SECTION_NAV_ICONS.coherence}
        seeAllHref={`/${lang}/home/signals`}
      />
      {loading ? (
        <HomeRowsSkeleton rowHeight={159} />
      ) : failed ? (
        <HomeSectionError section={t('sectionSignals')} onRetry={onRetry} />
      ) : signals.length === 0 ? (
        <p className="border border-border bg-card px-5 py-7 text-center text-[13px] text-muted-foreground">
          {t('signalsEmpty')}
        </p>
      ) : (
        <HomeScrollList
          maxHeight={SIGNALS_VIEWPORT_FALLBACK}
          visibleItems={3}
          label={t('signalsList')}
        >
          <HomeSignalList signals={signals} lang={lang} onVoted={onVoted} />
        </HomeScrollList>
      )}
    </section>
  );
}
