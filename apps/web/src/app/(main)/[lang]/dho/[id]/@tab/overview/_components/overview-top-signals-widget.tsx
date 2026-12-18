'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import {
  signalListUpvoteSummaryState,
  stripMarkdownToPlain,
  useFindCoherences,
  useMe,
  usePersonById,
  useSpaceBySlug,
  type Coherence,
  type SignalUpvoteSummaryState,
  type SignalVotingMode,
} from '@hypha-platform/core/client';
import {
  ActionGate,
  getSignalPath,
  PersonAvatar,
  SignalCategoryTag,
  SignalUpvoteButton,
  SPACE_SECTION_NAV_ICONS,
  signalVotingSpaceId,
  useSignalCreatorMeta,
  useSignalSpaceMembership,
  useSignalVotingMode,
  type SignalVotingModeStatus,
} from '@hypha-platform/epics';
import { Button } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import type { Locale } from '@hypha-platform/i18n';
import { useMembers } from '@web/hooks/use-members';

import { useOverviewOpeningHold } from './overview-opening-hold';
import { selectTopSignalsLast7Days } from './overview-ops-helpers';
import {
  OVERVIEW_SECTION_HEADING_ICON,
  OVERVIEW_SECTION_TITLE,
  OverviewEmptyState,
  OverviewQuiet,
  OverviewRowsSkeleton,
  OverviewSeeMoreButton,
} from './overview-ops-chrome';

type OverviewTopSignalsWidgetProps = {
  spaceSlug: string;
  home: string;
  title?: string;
  locale: string;
  placement?: 'main' | 'rail';
};

function TopSignalCreator({ signal }: { signal: Coherence }) {
  const t = useTranslations('OverviewOps');
  const { creatorDisplayName } = useSignalCreatorMeta({
    creatorId: signal.creatorId,
    createdAt: signal.createdAt,
    description: signal.description,
    title: signal.title,
    tags: signal.tags,
    origin: signal.origin,
  });
  const { person: creator, isLoading } = usePersonById({
    id: signal.creatorId,
  });
  const name = creatorDisplayName?.trim() || null;

  return (
    <div
      className="flex min-w-0 items-center gap-1.5"
      data-testid="top-signal-creator"
    >
      <PersonAvatar
        size="sm"
        shape="circle"
        showPresence={false}
        isLoading={isLoading}
        avatarSrc={creator?.avatarUrl}
        userName={name ?? undefined}
        personId={signal.creatorId ?? undefined}
        className="!h-5 !w-5 rounded-full"
      />
      <span className="min-w-0 truncate text-1 text-neutral-11">
        {t('topSignalsCreatedBy')}
        {name ? ` ${name}` : ''}
      </span>
    </div>
  );
}

function SignalOverviewRow({
  signal,
  href,
  spaceSlug,
  votingMode,
  votingModeStatus,
  onRetryVotingMode,
  isNonMember,
  isMembershipPending,
  summaryState,
  refresh,
}: {
  signal: Coherence & { slug: string };
  href: string;
  spaceSlug: string;
  votingMode: SignalVotingMode | null;
  votingModeStatus: SignalVotingModeStatus;
  onRetryVotingMode: () => void;
  isNonMember: boolean;
  isMembershipPending: boolean;
  summaryState: SignalUpvoteSummaryState;
  refresh: () => Promise<unknown>;
}) {
  const t = useTranslations('OverviewOps');
  const excerpt = stripMarkdownToPlain(signal.description ?? '');
  const comments = signal.messages ?? 0;

  return (
    <article className="relative flex min-w-0 flex-col gap-3 border border-border bg-background p-5 hover:bg-foreground/[0.02] sm:p-6">
      <SignalCategoryTag type={signal.type} withLabel />
      <p className="text-2 font-medium text-foreground">
        <Link
          href={href}
          className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none"
        >
          {signal.title}
        </Link>
      </p>
      {excerpt ? (
        <p className="line-clamp-2 text-1 text-neutral-11">{excerpt}</p>
      ) : null}
      <TopSignalCreator signal={signal} />
      <div
        className={cn(
          'relative z-10 mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2',
        )}
      >
        <div
          className="relative z-10"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <ActionGate kind="upvote" fullAppPath="" label={null}>
            <SignalUpvoteButton
              slug={signal.slug}
              spaceSlug={spaceSlug}
              upvotes={signal.upvotes}
              votingMode={votingMode}
              votingModeStatus={votingModeStatus}
              onRetryVotingMode={onRetryVotingMode}
              isNonMember={isNonMember}
              isMembershipPending={isMembershipPending}
              refresh={async () => {
                await refresh();
              }}
              archived={signal.archived}
              summaryState={summaryState}
              layout="row"
              className="relative z-10"
            />
          </ActionGate>
        </div>
        <span className="text-1 text-neutral-11">
          {t('topSignalsComments', { count: comments })}
        </span>
      </div>
    </article>
  );
}

export function OverviewTopSignalsWidget({
  spaceSlug,
  home,
  title,
  locale,
  placement = 'main',
}: OverviewTopSignalsWidgetProps) {
  const t = useTranslations('OverviewOps');
  const { person } = useMe();
  const { space } = useSpaceBySlug(spaceSlug);
  const {
    votingMode,
    status: votingModeStatus,
    retry: retryVotingMode,
  } = useSignalVotingMode(signalVotingSpaceId(space));
  const { isNonMember, isMembershipPending } = useSignalSpaceMembership(space);
  const { coherences, isLoading, error, refresh } = useFindCoherences({
    spaceSlug,
  });
  const { persons, isLoading: membersLoading } = useMembers({
    spaceSlug,
    paginationDisabled: true,
  });
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setTimeout(() => setNow(new Date()), 60_000);
    return () => window.clearTimeout(id);
  }, [now]);
  const isMember =
    !membersLoading &&
    person?.id != null &&
    (persons.data ?? []).some((member) => member.id === person.id);
  useOverviewOpeningHold('overview-top-signals', isLoading);
  const rows = selectTopSignalsLast7Days(
    coherences ?? [],
    now.getTime(),
    2,
  ).filter((signal): signal is Coherence & { slug: string } =>
    Boolean(signal.slug),
  );
  const createHref = `${home}/coherence/new-signal`;
  const SignalsIcon = SPACE_SECTION_NAV_ICONS.coherence;
  const upvoteSummaryState = signalListUpvoteSummaryState({
    hasSettledList: Boolean(coherences),
    isLoading,
    hasError: error != null,
  });

  return (
    <section className="flex min-w-0 flex-col gap-5">
      <div className="flex w-full min-w-0 flex-nowrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <SignalsIcon
            className={OVERVIEW_SECTION_HEADING_ICON}
            strokeWidth={1.5}
            aria-hidden
          />
          <h2 className={OVERVIEW_SECTION_TITLE}>
            {title ?? t('topSignalsTitle')}
          </h2>
        </div>
        <OverviewSeeMoreButton
          href={`${home}/coherence`}
          label={t('topSignalsSeeMore')}
        />
      </div>
      {isLoading ? (
        <OverviewRowsSkeleton rows={4} />
      ) : error ? (
        <OverviewQuiet>{t('topSignalsError')}</OverviewQuiet>
      ) : rows.length === 0 ? (
        <OverviewEmptyState
          layout={placement === 'rail' ? 'stack' : 'split'}
          icon={SPACE_SECTION_NAV_ICONS.coherence}
          title={t('topSignalsEmpty')}
          description={t('topSignalsEmptyBody')}
          action={
            isMember ? (
              <Button asChild size="sm" className="h-7 min-h-7 px-2.5">
                <Link href={createHref}>{t('topSignalsPost')}</Link>
              </Button>
            ) : (
              <Button
                asChild
                variant="outline"
                size="sm"
                className="h-7 min-h-7 px-2.5"
              >
                <Link href={`${home}/coherence`}>{t('topSignalsSeeMore')}</Link>
              </Button>
            )
          }
        />
      ) : (
        <ul
          className={cn(
            'flex min-w-0 flex-col gap-3',
            placement === 'rail' && 'gap-3',
          )}
        >
          {rows.map((signal) => (
            <li key={signal.slug} className="min-w-0">
              <SignalOverviewRow
                signal={signal}
                href={getSignalPath(locale as Locale, spaceSlug, signal.slug)}
                spaceSlug={spaceSlug}
                votingMode={votingMode}
                votingModeStatus={votingModeStatus}
                onRetryVotingMode={retryVotingMode}
                isNonMember={isNonMember}
                isMembershipPending={isMembershipPending}
                summaryState={upvoteSummaryState}
                refresh={refresh}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
