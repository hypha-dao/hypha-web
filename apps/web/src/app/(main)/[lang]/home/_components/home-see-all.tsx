'use client';

import { type ReactNode, useMemo, useState } from 'react';
import { useNow, useTranslations } from 'next-intl';
import {
  MEMBER_HOME_ADVENTURE_KINDS,
  MEMBER_HOME_SIGNAL_TIME_FILTERS,
  filterMemberHomeBySpace,
  filterMemberHomeSignalsByTime,
  matchesMemberHomeQuery,
  memberHomeSignalTypeOptions,
  memberHomeSpaceFilterOptions,
  orderMemberHomeQuests,
  sortMemberHomeSignals,
  sortMemberHomeMilestones,
  sortMemberHomeTasks,
  splitMemberHomeCalls,
  type MemberHomeAdventureKind,
  type MemberHomeFeed,
  type MemberHomeFeedSection,
  type MemberHomeProposal,
  type MemberHomeSignalTimeFilter,
} from '@hypha-platform/core/member-home-feed';
import {
  canonicalSignalType,
  COHERENCE_TYPE_OPTIONS,
} from '@hypha-platform/core/client';
import type { MemberSpaceLogo } from '@hypha-platform/core/member-intelligence';
import type { Locale } from '@hypha-platform/i18n';
import { ScrollableTabsList, Tabs, TabsTrigger } from '@hypha-platform/ui';

import {
  HomeAdventureGroup,
  HomeMilestoneList,
  HomeQuestList,
  HomeTaskList,
} from './home-adventures';
import { HomeCallList } from './home-calls';
import { HomeProposalModal } from './home-proposal-modal';
import { HomeProposalList } from './home-proposals';
import {
  HomeGateFallback,
  HomeShell,
  useHomeGate,
  useHomeGreetingKey,
} from './home-shell';
import { HomeSignalList, HomeSignalSortTabs } from './home-signals';
import {
  HomeFilterTabs,
  HomeGroupTitle,
  HomeRowsSkeleton,
  HomeSectionError,
  HomeSeeAllFilters,
  HomeSeeAllHeader,
} from './home-ui';
import { useHomeSignalSort } from './use-home-signal-sort';

type SeeAllRow = {
  /** Proposals, calls, signals and tasks have a title; quests and milestones a name. */
  title?: string;
  name?: string;
  /** The quest a milestone or task belongs to. */
  questName?: string;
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
  return matchesMemberHomeQuery(
    [row.title, row.name, row.questName, row.spaceTitle],
    query,
  );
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
  /** The feed section the page lists; a page that shows its own retries omits it. */
  section?: MemberHomeFeedSection;
  sectionLabel?: string;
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
      ) : section && feed.failed.includes(section) ? (
        <div className="flex min-w-0 flex-col gap-8">
          {children({ feed, filter, refresh: refreshFeed, markVoted })}
          <HomeSectionError
            section={sectionLabel ?? section}
            onRetry={refreshFeed}
          />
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
              <HomeCallList calls={today} lang={lang} now={now} today />
            )}
          </section>
          <section className="flex min-w-0 flex-col gap-3">
            <HomeGroupTitle
              title={t('laterThisWeek')}
              count={thisWeek.length}
            />
            {thisWeek.length === 0 ? (
              <EmptyLine>
                {filter.active ? t('listEmptyFiltered') : t('callsWeekEmpty')}
              </EmptyLine>
            ) : (
              <HomeCallList calls={thisWeek} lang={lang} now={now} />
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

const ALL_TYPES = '__all-types__';

/** A signal type in the reader's language, as the type badge names it. */
function useSignalTypeLabel() {
  const tCoherence = useTranslations('CoherenceTab');
  return (type: string): string => {
    const value = canonicalSignalType(type);
    const key = `types.${value}`;
    if (value && tCoherence.has(key as never)) return tCoherence(key as never);
    return (
      COHERENCE_TYPE_OPTIONS.find((option) => option.type === value)?.title ??
      type
    );
  };
}

function SignalsBody({
  lang,
  feed,
  filter,
  refresh,
}: {
  lang: Locale;
  feed: MemberHomeFeed;
  filter: SeeAllFilter;
  refresh: () => void;
}) {
  const t = useTranslations('HomeFeed');
  const now = useNow({ updateInterval: 60_000 });
  const typeLabel = useSignalTypeLabel();
  const [time, setTime] = useState<MemberHomeSignalTimeFilter>('all');
  const [type, setType] = useState<string>(ALL_TYPES);
  const [sort, setSort] = useHomeSignalSort();
  // The first signals of the chosen order: the search and the filters below
  // all work on this list, so every count on the page is a count of it.
  const loaded = useMemo(
    () => sortMemberHomeSignals(feed.signals.items, sort),
    [feed.signals.items, sort],
  );
  // Each filter counts the rows the other filters leave, so no choice lies.
  const inSpace = filter.apply(loaded);
  const inTime = filterMemberHomeSignalsByTime(inSpace, time, now);
  const types = memberHomeSignalTypeOptions(
    inTime.map((signal) => ({ type: canonicalSignalType(signal.type) })),
  );
  const chosenType = types.some((option) => option.type === type)
    ? type
    : ALL_TYPES;
  const rows =
    chosenType === ALL_TYPES
      ? inTime
      : inTime.filter(
          (signal) => canonicalSignalType(signal.type) === chosenType,
        );
  const ofType = (list: typeof inSpace) =>
    chosenType === ALL_TYPES
      ? list
      : list.filter(
          (signal) => canonicalSignalType(signal.type) === chosenType,
        );
  const filtered = filter.active || time !== 'all' || chosenType !== ALL_TYPES;
  const subtitle =
    feed.signals.total > loaded.length
      ? `${t('signalsPageSubtitle')} ${t(
          sort === 'newest' ? 'signalsTruncatedNewest' : 'signalsTruncated',
          { shown: loaded.length, total: feed.signals.total },
        )}`
      : t('signalsPageSubtitle');
  const timeLabels: Record<MemberHomeSignalTimeFilter, string> = {
    all: t('signalsTimeAll'),
    week: t('signalsTimeWeek'),
    month: t('signalsTimeMonth'),
  };
  return (
    <div className="flex min-w-0 flex-col gap-8">
      <HomeSeeAllHeader
        lang={lang}
        title={t('signalsPageTitle', { count: rows.length })}
        subtitle={subtitle}
        toolbar={
          <div className="flex min-w-0 flex-col gap-3">
            {filter.toolbar(loaded, t('searchSignals'))}
            <HomeSignalSortTabs value={sort} onChange={setSort} />
            <HomeFilterTabs
              value={time}
              onChange={setTime}
              label={t('signalsTimeLabel')}
              testId="home-signals-time"
              tabs={MEMBER_HOME_SIGNAL_TIME_FILTERS.map((key) => ({
                key,
                label: timeLabels[key],
                count: ofType(filterMemberHomeSignalsByTime(inSpace, key, now))
                  .length,
              }))}
            />
            {types.length > 1 ? (
              <HomeFilterTabs
                value={chosenType}
                onChange={setType}
                label={t('signalsTypeLabel')}
                testId="home-signals-type"
                tabs={[
                  {
                    key: ALL_TYPES,
                    label: t('signalsTypeAll'),
                    count: inTime.length,
                  },
                  ...types.map((option) => ({
                    key: option.type,
                    label: typeLabel(option.type),
                    count: option.count,
                  })),
                ]}
              />
            ) : null}
          </div>
        }
      />
      {feed.failed.includes('signals') ? null : rows.length === 0 ? (
        <EmptyLine>
          {filtered ? t('listEmptyFiltered') : t('signalsEmpty')}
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
}

/**
 * 04c: Latest signals, open signals from member spaces in the order chosen on
 * the switch (latest activity or newest; the Home widget shares the choice),
 * with search and filters for space, time and type. The heading counts the
 * rows the search and the filters leave, so it is the number of signals
 * listed under it.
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
      {({ feed, filter, refresh }) => (
        <SignalsBody
          lang={lang}
          feed={feed}
          filter={filter}
          refresh={refresh}
        />
      )}
    </HomeSeeAllPage>
  );
}

type AdventureFilter = 'all' | MemberHomeAdventureKind;

function AdventuresBody({
  lang,
  feed,
  filter,
  refresh,
}: {
  lang: Locale;
  feed: MemberHomeFeed;
  filter: SeeAllFilter;
  refresh: () => void;
}) {
  const t = useTranslations('HomeFeed');
  const [kind, setKind] = useState<AdventureFilter>('all');
  const listed = {
    quests: orderMemberHomeQuests(feed.quests),
    milestones: sortMemberHomeMilestones(feed.milestones),
    tasks: sortMemberHomeTasks(feed.tasks),
  };
  const shown = {
    quests: filter.apply(listed.quests),
    milestones: filter.apply(listed.milestones),
    tasks: filter.apply(listed.tasks),
  };
  const total =
    listed.quests.length + listed.milestones.length + listed.tasks.length;
  const tabs: Array<{ key: AdventureFilter; label: string; count: number }> = [
    {
      key: 'all',
      label: t('filterAll'),
      count: shown.quests.length + shown.milestones.length + shown.tasks.length,
    },
    { key: 'quests', label: t('filterQuests'), count: shown.quests.length },
    {
      key: 'milestones',
      label: t('filterMilestones'),
      count: shown.milestones.length,
    },
    { key: 'tasks', label: t('filterTasks'), count: shown.tasks.length },
  ];
  const groups = {
    quests: {
      title: t('groupQuestsPartOf'),
      section: t('sectionQuests'),
      empty: t('questsPartOfEmpty'),
      list: <HomeQuestList quests={shown.quests} lang={lang} />,
    },
    milestones: {
      title: t('groupMilestonesResponsible'),
      section: t('sectionMilestones'),
      empty: t('milestonesResponsibleEmpty'),
      list: <HomeMilestoneList milestones={shown.milestones} lang={lang} />,
    },
    tasks: {
      title: t('groupTasksAssigned'),
      section: t('sectionTasks'),
      empty: t('tasksAssignedEmpty'),
      list: <HomeTaskList tasks={shown.tasks} lang={lang} />,
    },
  } as const;
  return (
    <div className="flex min-w-0 flex-col gap-8">
      <HomeSeeAllHeader
        lang={lang}
        title={t('adventuresPageTitle', { count: total })}
        subtitle={t('adventuresPageSubtitle')}
        toolbar={
          <div className="flex min-w-0 flex-col gap-3">
            {filter.toolbar(
              [...listed.quests, ...listed.milestones, ...listed.tasks],
              t('searchAdventures'),
            )}
            <Tabs
              value={kind}
              onValueChange={(value) => {
                if (
                  value === 'all' ||
                  (MEMBER_HOME_ADVENTURE_KINDS as readonly string[]).includes(
                    value,
                  )
                ) {
                  setKind(value as AdventureFilter);
                }
              }}
              className="w-full"
            >
              <ScrollableTabsList
                triggerVariant="switch"
                aria-label={t('adventuresFilterLabel')}
                data-testid="home-adventures-kind-tabs"
              >
                {tabs.map((tab) => (
                  <TabsTrigger
                    key={tab.key}
                    value={tab.key}
                    variant="switch"
                    data-testid={`home-adventures-kind-${tab.key}`}
                  >
                    <span className="inline-flex items-center gap-1">
                      <span>{tab.label}</span>
                      <span className="text-xs tabular-nums text-muted-foreground">
                        ({tab.count})
                      </span>
                    </span>
                  </TabsTrigger>
                ))}
              </ScrollableTabsList>
            </Tabs>
          </div>
        }
      />
      {MEMBER_HOME_ADVENTURE_KINDS.filter(
        (group) => kind === 'all' || kind === group,
      ).map((group) => (
        <HomeAdventureGroup
          key={group}
          id={`adventures-${group}`}
          level={2}
          title={groups[group].title}
          count={shown[group].length}
          failed={feed.failed.includes(group)}
          sectionLabel={groups[group].section}
          onRetry={refresh}
          empty={
            filter.active && listed[group].length > 0
              ? t('listEmptyFiltered')
              : groups[group].empty
          }
        >
          {groups[group].list}
        </HomeAdventureGroup>
      ))}
    </div>
  );
}

/**
 * 04d: My adventures in full. Quests the viewer is part of (any status but
 * archived, leads first), open milestones they are responsible for and open
 * tasks assigned to them, with search, the space picker and a type filter.
 */
export function HomeAdventuresAll({ lang }: { lang: Locale }) {
  return (
    <HomeSeeAllPage lang={lang} rowHeight={113}>
      {({ feed, filter, refresh }) => (
        <AdventuresBody
          lang={lang}
          feed={feed}
          filter={filter}
          refresh={refresh}
        />
      )}
    </HomeSeeAllPage>
  );
}
