'use client';

import { type ReactNode, useMemo, useState } from 'react';
import { useNow, useTranslations } from 'next-intl';
import {
  filterMemberHomeBySpace,
  groupMemberHomeQuests,
  memberHomeSpaceChips,
  splitMemberHomeCalls,
  type MemberHomeFeed,
  type MemberHomeFeedSection,
  type MemberHomeProposal,
} from '@hypha-platform/core/member-home-feed';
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
  HomeSeeAllHeader,
} from './home-ui';

type SeeAllBody = (input: {
  feed: MemberHomeFeed;
  space: string | null;
  setSpace: (slug: string | null) => void;
  refresh: () => void;
  markVoted: (proposalId: number) => void;
}) => ReactNode;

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
  const [space, setSpace] = useState<string | null>(null);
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
          {children({
            feed,
            space,
            setSpace,
            refresh: refreshFeed,
            markVoted,
          })}
          <HomeSectionError section={sectionLabel} onRetry={refreshFeed} />
        </div>
      ) : (
        children({
          feed,
          space,
          setSpace,
          refresh: refreshFeed,
          markVoted,
        })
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
      {({ feed, space, setSpace, refresh, markVoted }) => {
        const rows = filterMemberHomeBySpace(feed.proposals, space);
        return (
          <div className="flex min-w-0 flex-col gap-8">
            <HomeSeeAllHeader
              lang={lang}
              title={t('proposalsPageTitle', { count: feed.proposals.length })}
              subtitle={t('proposalsPageSubtitle')}
              chips={memberHomeSpaceChips(feed.proposals)}
              selected={space}
              onSelect={setSpace}
            />
            {feed.failed.includes('proposals') ? null : rows.length === 0 ? (
              <EmptyLine>
                {space ? t('listEmptyFiltered') : t('proposalsEmptyBody')}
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
  space,
  setSpace,
}: {
  lang: Locale;
  feed: MemberHomeFeed;
  space: string | null;
  setSpace: (slug: string | null) => void;
}) {
  const t = useTranslations('HomeFeed');
  const now = useNow({ updateInterval: 30_000 });
  const all = useMemo(
    () => splitMemberHomeCalls(feed.calls, now),
    [feed.calls, now],
  );
  const visible = [...all.today, ...all.thisWeek];
  const today = filterMemberHomeBySpace(all.today, space);
  const thisWeek = filterMemberHomeBySpace(all.thisWeek, space);
  return (
    <div className="flex min-w-0 flex-col gap-8">
      <HomeSeeAllHeader
        lang={lang}
        title={t('callsPageTitle', { count: visible.length })}
        subtitle={t('callsPageSubtitle')}
        chips={memberHomeSpaceChips(visible)}
        selected={space}
        onSelect={setSpace}
      />
      {feed.failed.includes('calls') ? null : (
        <>
          <section className="flex min-w-0 flex-col gap-3">
            <HomeGroupTitle title={t('today')} count={today.length} />
            {today.length === 0 ? (
              <EmptyLine>{t('callsEmpty')}</EmptyLine>
            ) : (
              <HomeCallList calls={today} lang={lang} now={now} />
            )}
          </section>
          <section className="flex min-w-0 flex-col gap-3">
            <HomeGroupTitle title={t('thisWeek')} count={thisWeek.length} />
            {thisWeek.length === 0 ? (
              <EmptyLine>{t('callsWeekEmpty')}</EmptyLine>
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
      {({ feed, space, setSpace }) => (
        <CallsBody lang={lang} feed={feed} space={space} setSpace={setSpace} />
      )}
    </HomeSeeAllPage>
  );
}

/** 04c: every signal from member spaces, newest first. */
export function HomeSignalsAll({ lang }: { lang: Locale }) {
  const t = useTranslations('HomeFeed');
  return (
    <HomeSeeAllPage
      lang={lang}
      section="signals"
      sectionLabel={t('sectionSignals')}
      rowHeight={159}
    >
      {({ feed, space, setSpace, refresh }) => {
        const rows = filterMemberHomeBySpace(feed.signals.items, space);
        return (
          <div className="flex min-w-0 flex-col gap-8">
            <HomeSeeAllHeader
              lang={lang}
              title={t('signalsPageTitle', { count: feed.signals.total })}
              subtitle={t('signalsPageSubtitle')}
              chips={memberHomeSpaceChips(feed.signals.items)}
              selected={space}
              onSelect={setSpace}
            />
            {feed.failed.includes('signals') ? null : rows.length === 0 ? (
              <EmptyLine>
                {space ? t('listEmptyFiltered') : t('signalsEmpty')}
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
      {({ feed, space, setSpace }) => {
        const all = groupMemberHomeQuests(feed.quests);
        const listed = [...all.active, ...all.proposed, ...all.completed];
        const groups = groupMemberHomeQuests(
          filterMemberHomeBySpace(listed, space),
        );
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
              chips={memberHomeSpaceChips(listed)}
              selected={space}
              onSelect={setSpace}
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
                      <EmptyLine>{t('groupEmpty')}</EmptyLine>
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
