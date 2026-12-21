'use client';

import { type ReactNode, useMemo, useState } from 'react';
import { useNow, useTranslations } from 'next-intl';
import {
  filterMemberHomeBySpace,
  groupMemberHomeQuests,
  matchesMemberHomeQuery,
  memberHomeSpaceFilterOptions,
  splitMemberHomeCalls,
  type MemberHomeFeed,
  type MemberHomeFeedSection,
  type MemberHomeProposal,
} from '@hypha-platform/core/member-home-feed';
import type { MemberSpaceLogo } from '@hypha-platform/core/member-intelligence';
import type { Locale } from '@hypha-platform/i18n';

import { HomeCallList } from './home-calls';
import { HomeProposalModal } from './home-proposal-modal';
import { HomeProposalList } from './home-proposals';
import { HomeQuestList } from './home-quests';
import {
  HomeGateFallback,
  HomeShell,
  useHomeGate,
  useHomeGreetingKey,
} from './home-shell';
import { HomeSignalList } from './home-signals';
import {
  HomeGroupTitle,
  HomeRowsSkeleton,
  HomeSectionError,
  HomeSeeAllFilters,
  HomeSeeAllHeader,
} from './home-ui';

type SeeAllRow = {
  /** Proposals, calls and signals have a title; quests a name. */
  title?: string;
  name?: string;
  spaceSlug: string;
  spaceTitle: string;
  spaceLogo: MemberSpaceLogo;
};

type SeeAllFilter = {
  /** True while a space is chosen or the search has text. */
  active: boolean;
  /** Rows in the chosen space whose title or space name match the search. */
  apply: <T extends SeeAllRow>(rows: readonly T[]) => T[];
  /** Search and space picker; counts are of the rows that match the search. */
  toolbar: (rows: readonly SeeAllRow[], searchPlaceholder: string) => ReactNode;
};

type SeeAllBody = (input: {
  feed: MemberHomeFeed;
  filter: SeeAllFilter;
  refresh: () => void;
  markVoted: (proposalId: number) => void;
}) => ReactNode;

function matchesSearch(row: SeeAllRow, query: string): boolean {
  return matchesMemberHomeQuery([row.title, row.name, row.spaceTitle], query);
}

function useSeeAllFilter(feed: MemberHomeFeed | null): SeeAllFilter {
  const [space, setSpace] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  return {
    active: space !== null || query.trim().length > 0,
    apply: (rows) =>
      filterMemberHomeBySpace(rows, space).filter((row) =>
        matchesSearch(row, query),
      ),
    toolbar: (rows, searchPlaceholder) => {
      const matched = rows.filter((row) => matchesSearch(row, query));
      const known = rows.map((row) => ({
        slug: row.spaceSlug,
        title: row.spaceTitle,
        logo: row.spaceLogo,
      }));
      return (
        <HomeSeeAllFilters
          query={query}
          onQueryChange={setQuery}
          searchPlaceholder={searchPlaceholder}
          spaces={memberHomeSpaceFilterOptions(
            [...(feed?.spaces ?? []), ...known],
            matched,
          )}
          total={matched.length}
          selected={space}
          onSelect={setSpace}
        />
      );
    },
  };
}

/** Shared frame for 04a–04d: Home chrome, the gate, then the page body. */
function HomeSeeAllPage({
  lang,
  section,
  sectionLabel,
  rowHeight,
  children,
}: {
  lang: Locale;
  section: MemberHomeFeedSection;
  sectionLabel: string;
  rowHeight: number;
  children: SeeAllBody;
}) {
  const tMember = useTranslations('MemberHome');
  const { phase, feed, retry, refreshFeed, markVoted, greetingName } =
    useHomeGate(lang);
  const greetingKey = useHomeGreetingKey();
  const filter = useSeeAllFilter(feed);
  if (
    phase === 'signed-out' ||
    phase === 'signup' ||
    phase === 'profile-unavailable' ||
    phase === 'home-unavailable'
  ) {
    return <HomeGateFallback phase={phase} onRetry={retry} />;
  }
  const name = greetingName || tMember('fallbackName');
  return (
    <HomeShell
      lang={lang}
      chatGreeting={greetingKey ? tMember(greetingKey, { name }) : ''}
    >
      {!feed ? (
        <div className="flex min-w-0 flex-col gap-8" aria-busy="true">
          <div className="h-24 w-full max-w-md animate-pulse bg-muted" />
          <HomeRowsSkeleton rowHeight={rowHeight} />
        </div>
      ) : feed.failed.includes(section) ? (
        <div className="flex min-w-0 flex-col gap-8">
          {children({ feed, filter, refresh: refreshFeed, markVoted })}
          <HomeSectionError section={sectionLabel} onRetry={refreshFeed} />
        </div>
      ) : (
        children({ feed, filter, refresh: refreshFeed, markVoted })
      )}
    </HomeShell>
  );
}

function EmptyLine({ children }: { children: ReactNode }) {
  return (
    <p className="border border-border bg-card px-5 py-7 text-center text-[13px] text-muted-foreground">
      {children}
    </p>
  );
}

/** 04a: unvoted proposals from member spaces, soonest closing first. */
export function HomeProposalsAll({ lang }: { lang: Locale }) {
  const t = useTranslations('HomeFeed');
  const [open, setOpen] = useState<MemberHomeProposal | null>(null);
  return (
    <HomeSeeAllPage
      lang={lang}
      section="proposals"
      sectionLabel={t('sectionProposals')}
      rowHeight={111}
    >
      {({ feed, filter, refresh, markVoted }) => {
        const rows = filter.apply(feed.proposals);
        return (
          <div className="flex min-w-0 flex-col gap-8">
            <HomeSeeAllHeader
              lang={lang}
              title={t('proposalsPageTitle', { count: feed.proposals.length })}
              subtitle={t('proposalsPageSubtitle')}
              toolbar={filter.toolbar(feed.proposals, t('searchProposals'))}
            />
            {feed.failed.includes('proposals') ? null : rows.length === 0 ? (
              <EmptyLine>
                {filter.active
                  ? t('listEmptyFiltered')
                  : t('proposalsEmptyBody')}
              </EmptyLine>
            ) : (
              <HomeProposalList proposals={rows} onOpen={setOpen} />
            )}
            {open ? (
              <HomeProposalModal
                lang={lang}
                spaceSlug={open.spaceSlug}
                documentSlug={open.slug}
                onClose={() => setOpen(null)}
                onVoted={() => {
                  markVoted(open.id);
                  setOpen(null);
                  refresh();
                }}
              />
            ) : null}
          </div>
        );
      }}
    </HomeSeeAllPage>
  );
}

function CallsBody({
  lang,
  feed,
  filter,
}: {
  lang: Locale;
  feed: MemberHomeFeed;
  filter: SeeAllFilter;
}) {
  const t = useTranslations('HomeFeed');
  const now = useNow({ updateInterval: 30_000 });
  const all = useMemo(
    () => splitMemberHomeCalls(feed.calls, now),
    [feed.calls, now],
  );
  const visible = [...all.today, ...all.thisWeek];
  const today = filter.apply(all.today);
  const thisWeek = filter.apply(all.thisWeek);
  return (
    <div className="flex min-w-0 flex-col gap-8">
      <HomeSeeAllHeader
        lang={lang}
        title={t('callsPageTitle', { count: visible.length })}
        subtitle={t('callsPageSubtitle')}
        toolbar={filter.toolbar(visible, t('searchCalls'))}
      />
      {feed.failed.includes('calls') ? null : (
        <>
          <section className="flex min-w-0 flex-col gap-3">
            <HomeGroupTitle title={t('today')} count={today.length} />
            {today.length === 0 ? (
              <EmptyLine>
                {filter.active ? t('listEmptyFiltered') : t('callsEmpty')}
              </EmptyLine>
            ) : (
              <HomeCallList calls={today} lang={lang} now={now} />
            )}
          </section>
          <section className="flex min-w-0 flex-col gap-3">
            <HomeGroupTitle title={t('thisWeek')} count={thisWeek.length} />
            {thisWeek.length === 0 ? (
              <EmptyLine>
                {filter.active ? t('listEmptyFiltered') : t('callsWeekEmpty')}
              </EmptyLine>
            ) : (
              <HomeCallList
                calls={thisWeek}
                lang={lang}
                now={now}
                showWeekday
              />
            )}
          </section>
        </>
      )}
    </div>
  );
}

/** 04b: today's and this week's calls from member spaces. */
export function HomeCallsAll({ lang }: { lang: Locale }) {
  const t = useTranslations('HomeFeed');
  return (
    <HomeSeeAllPage
      lang={lang}
      section="calls"
      sectionLabel={t('sectionCalls')}
      rowHeight={82}
    >
      {({ feed, filter }) => (
        <CallsBody lang={lang} feed={feed} filter={filter} />
      )}
    </HomeSeeAllPage>
  );
}

/**
 * 04c: signals from the last 7 days in member spaces, newest first. The count
 * is of the loaded rows, the same rows the space picker counts.
 */
export function HomeSignalsAll({ lang }: { lang: Locale }) {
  const t = useTranslations('HomeFeed');
  return (
    <HomeSeeAllPage
      lang={lang}
      section="signals"
      sectionLabel={t('sectionSignals')}
      rowHeight={159}
    >
      {({ feed, filter, refresh }) => {
        const loaded = feed.signals.items;
        const rows = filter.apply(loaded);
        const subtitle =
          feed.signals.total > loaded.length
            ? `${t('signalsPageSubtitle')} ${t('signalsTruncated', {
                shown: loaded.length,
                total: feed.signals.total,
              })}`
            : t('signalsPageSubtitle');
        return (
          <div className="flex min-w-0 flex-col gap-8">
            <HomeSeeAllHeader
              lang={lang}
              title={t('signalsPageTitle', { count: loaded.length })}
              subtitle={subtitle}
              toolbar={filter.toolbar(loaded, t('searchSignals'))}
            />
            {feed.failed.includes('signals') ? null : rows.length === 0 ? (
              <EmptyLine>
                {filter.active ? t('listEmptyFiltered') : t('signalsEmpty')}
              </EmptyLine>
            ) : (
              <HomeSignalList
                signals={rows}
                lang={lang}
                onVoted={async () => refresh()}
              />
            )}
          </div>
        );
      }}
    </HomeSeeAllPage>
  );
}

/** 04d: the viewer's quests, grouped Active, Proposed, Completed. */
export function HomeQuestsAll({ lang }: { lang: Locale }) {
  const t = useTranslations('HomeFeed');
  return (
    <HomeSeeAllPage
      lang={lang}
      section="quests"
      sectionLabel={t('sectionQuests')}
      rowHeight={113}
    >
      {({ feed, filter }) => {
        const all = groupMemberHomeQuests(feed.quests);
        const listed = [...all.active, ...all.proposed, ...all.completed];
        const groups = groupMemberHomeQuests(filter.apply(listed));
        const sections = [
          { key: 'active', title: t('groupActive'), quests: groups.active },
          {
            key: 'proposed',
            title: t('groupProposed'),
            quests: groups.proposed,
          },
          {
            key: 'completed',
            title: t('groupCompleted'),
            quests: groups.completed,
          },
        ] as const;
        return (
          <div className="flex min-w-0 flex-col gap-8">
            <HomeSeeAllHeader
              lang={lang}
              title={t('questsPageTitle', { count: listed.length })}
              subtitle={t('questsPageSubtitle')}
              toolbar={filter.toolbar(listed, t('searchQuests'))}
            />
            {feed.failed.includes('quests')
              ? null
              : sections.map((group) => (
                  <section
                    key={group.key}
                    className="flex min-w-0 flex-col gap-3"
                  >
                    <HomeGroupTitle
                      title={group.title}
                      count={group.quests.length}
                    />
                    {group.quests.length === 0 ? (
                      <EmptyLine>
                        {filter.active
                          ? t('listEmptyFiltered')
                          : t('groupEmpty')}
                      </EmptyLine>
                    ) : (
                      <HomeQuestList quests={group.quests} lang={lang} />
                    )}
                  </section>
                ))}
          </div>
        );
      }}
    </HomeSeeAllPage>
  );
}
