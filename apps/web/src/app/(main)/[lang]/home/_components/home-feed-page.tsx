'use client';

import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { CircleCheck } from 'lucide-react';
import { useNow, useTranslations } from 'next-intl';
import {
  memberHomeAdventures,
  memberHomeCallsThisWeek,
  sortMemberHomeSignals,
  type MemberHomeConnection,
  type MemberHomeFeed,
  type MemberHomeProposal,
} from '@hypha-platform/core/member-home-feed';
import { MemberHomeClosestSkeleton } from '@hypha-platform/epics/member-home-closest';
import { MemberHomeMark } from '@hypha-platform/epics/member-home-mark';
import type { Locale } from '@hypha-platform/i18n';

import { HomeAdventuresSection, MY_ADVENTURES_ID } from './home-adventures';
import { CALLS_THIS_WEEK_ID, HomeCallsSection } from './home-calls';
import { HomeNewUser } from './home-new-user';
import { HomeProposalModal } from './home-proposal-modal';
import { HomeProposalsSection } from './home-proposals';
import {
  HomeGateFallback,
  HomeShell,
  useHomeGate,
  useHomeGreetingKey,
  useHomeOpenChat,
} from './home-shell';
import { HomeSignalsSection } from './home-signals';
import { HOME_HEADING_FONT, HomeRowsSkeleton } from './home-ui';
import { HomeYourSpaces } from './home-your-spaces';

const MemberHomeClosest = dynamic(
  () =>
    import('@hypha-platform/epics/member-home-closest').then(
      (mod) => mod.MemberHomeClosest,
    ),
  { ssr: false, loading: () => <MemberHomeClosestSkeleton /> },
);

export const WAITING_ON_YOU_ID = 'waiting-on-you';

/**
 * The parts of Home that need the viewer, and whether all three (proposals,
 * signals and My adventures) are empty with none of them failing to load.
 */
export function homeWaitingState(
  feed: Pick<
    MemberHomeFeed,
    'proposals' | 'signals' | 'quests' | 'milestones' | 'tasks' | 'failed'
  >,
) {
  const adventures = memberHomeAdventures(feed);
  const allEmpty =
    feed.proposals.length === 0 &&
    feed.signals.total === 0 &&
    adventures.total === 0 &&
    !feed.failed.some(
      (section) =>
        section === 'proposals' ||
        section === 'signals' ||
        section === 'quests' ||
        section === 'milestones' ||
        section === 'tasks',
    );
  return { adventures, allEmpty };
}

/** Addresses of sections that were renamed, so older links still land. */
const RENAMED_SECTION_IDS: Record<string, string> = {
  'my-quests': MY_ADVENTURES_ID,
  'calls-today': CALLS_THIS_WEEK_ID,
};

function HomeGreeting({
  lang,
  title,
  subtitle,
  connections,
  connectionsReady,
}: {
  lang: Locale;
  title: string | null;
  subtitle: string | null;
  connections: MemberHomeConnection[];
  /** False while the feed is still loading, so sensing shows its pulse. */
  connectionsReady: boolean;
}) {
  const tMember = useTranslations('MemberHome');
  const openChat = useHomeOpenChat();
  return (
    <header className="flex min-w-0 flex-col gap-2.5 pr-12 lg:pr-0">
      <div className="flex min-w-0 items-center gap-3">
        <span
          className="inline-flex shrink-0 text-foreground"
          style={{ width: 24, height: 24 }}
          data-testid="home-greeting-mark"
        >
          <MemberHomeMark className="h-full w-full" />
        </span>
        {title ? (
          <h1
            className="min-w-0 flex-1 truncate text-[28px] font-normal leading-tight text-foreground md:text-[32px]"
            style={HOME_HEADING_FONT}
          >
            {title}
          </h1>
        ) : (
          <div
            className="h-10 w-72 max-w-full animate-pulse bg-muted"
            aria-hidden
          />
        )}
      </div>
      <div className="min-w-0 pl-[calc(24px+var(--spacing-3))]">
        {!connectionsReady ? (
          <MemberHomeClosestSkeleton />
        ) : (
          <MemberHomeClosest
            lang={lang}
            people={connections}
            fallbackName={tMember('fallbackMember')}
            onOpenChat={openChat}
          />
        )}
      </div>
      {subtitle ? (
        <p className="pl-[calc(24px+var(--spacing-3))] text-[14px] text-muted-foreground">
          {subtitle}
        </p>
      ) : (
        <div
          className="h-4 w-96 max-w-full animate-pulse bg-muted pl-[calc(24px+var(--spacing-3))]"
          aria-hidden
        />
      )}
    </header>
  );
}

/** Scroll to a section from the URL hash once the lists are on the page. */
function useHashTarget(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    let hash: string;
    try {
      hash = decodeURIComponent(window.location.hash.slice(1));
    } catch {
      return;
    }
    if (!hash) return;
    const id = RENAMED_SECTION_IDS[hash] ?? hash;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(id)?.scrollIntoView({
        block: 'start',
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [ready]);
}

/** The member Home lists, below the greeting. */
export function HomeMemberSections({
  lang,
  feed,
  onRetry,
  onProposalVoted,
}: {
  lang: Locale;
  feed: MemberHomeFeed;
  onRetry: () => void;
  onProposalVoted: (proposalId: number) => void;
}) {
  const t = useTranslations('HomeFeed');
  const now = useNow({ updateInterval: 30_000 });
  const [open, setOpen] = useState<MemberHomeProposal | null>(null);
  const callsThisWeek = useMemo(
    () => memberHomeCallsThisWeek(feed.calls, now),
    [feed.calls, now],
  );
  const { adventures, allEmpty } = homeWaitingState(feed);
  const signals = useMemo(
    () => sortMemberHomeSignals(feed.signals.items),
    [feed.signals.items],
  );
  const failed = new Set(feed.failed);
  return (
    <>
      <HomeYourSpaces lang={lang} spaces={feed.spaces} />
      <section
        className="flex min-w-0 flex-col gap-6"
        aria-labelledby={WAITING_ON_YOU_ID}
      >
        <h2
          id={WAITING_ON_YOU_ID}
          className="text-[28px] font-normal leading-tight text-foreground"
          style={HOME_HEADING_FONT}
        >
          {t('waitingOnYou')}
        </h2>
        {allEmpty ? (
          <p
            className="flex items-center gap-2 text-[13px] text-muted-foreground"
            data-testid="home-nothing-waiting"
          >
            <CircleCheck className="size-4" strokeWidth={1.5} aria-hidden />
            {t('nothingWaiting')}
          </p>
        ) : (
          <HomeProposalsSection
            lang={lang}
            proposals={feed.proposals}
            loading={false}
            failed={failed.has('proposals')}
            onRetry={onRetry}
            onOpen={setOpen}
          />
        )}
      </section>
      {allEmpty ? null : (
        <HomeAdventuresSection
          lang={lang}
          adventures={adventures}
          failed={{
            quests: failed.has('quests'),
            milestones: failed.has('milestones'),
            tasks: failed.has('tasks'),
          }}
          loading={false}
          onRetry={onRetry}
        />
      )}
      <HomeCallsSection
        lang={lang}
        calls={callsThisWeek.calls}
        today={callsThisWeek.today}
        now={now}
        loading={false}
        failed={failed.has('calls')}
        onRetry={onRetry}
      />
      {allEmpty ? null : (
        <HomeSignalsSection
          lang={lang}
          signals={signals}
          total={feed.signals.total}
          loading={false}
          failed={failed.has('signals')}
          onRetry={onRetry}
          onVoted={async () => onRetry()}
        />
      )}
      {open ? (
        <HomeProposalModal
          lang={lang}
          spaceSlug={open.spaceSlug}
          documentSlug={open.slug}
          onClose={() => setOpen(null)}
          onVoted={() => {
            onProposalVoted(open.id);
            setOpen(null);
            onRetry();
          }}
        />
      ) : null}
    </>
  );
}

function HomeSkeleton() {
  return (
    <div className="flex min-w-0 flex-col gap-10" aria-busy="true">
      <div className="flex gap-4 overflow-hidden" aria-hidden>
        {[0, 1, 2, 3].map((index) => (
          <div
            key={index}
            className="h-[67px] w-[292px] shrink-0 animate-pulse border border-border bg-muted"
          />
        ))}
      </div>
      <HomeRowsSkeleton rowHeight={111} />
      <HomeRowsSkeleton rowHeight={113} />
      <HomeRowsSkeleton rowHeight={82} />
      <HomeRowsSkeleton rowHeight={159} />
    </div>
  );
}

/**
 * Signed-in Home (01d): greeting, your spaces, what is waiting on you, My
 * adventures, calls this week and signals this week, all from spaces you
 * belong to. A person in no space gets the new-user Home (03).
 */
export function HomeFeedPage({ lang }: { lang: Locale }) {
  const tMember = useTranslations('MemberHome');
  const t = useTranslations('HomeFeed');
  const {
    phase,
    feed,
    retry,
    refreshFeed,
    markVoted,
    greetingName,
    personSlug,
  } = useHomeGate(lang);
  const greetingKey = useHomeGreetingKey();
  const name = greetingName || tMember('fallbackName');
  const isNewUser = Boolean(feed && feed.spaces.length === 0);
  useHashTarget(Boolean(feed));

  if (
    phase === 'signed-out' ||
    phase === 'signup' ||
    phase === 'profile-unavailable' ||
    phase === 'home-unavailable'
  ) {
    return <HomeGateFallback phase={phase} onRetry={retry} />;
  }

  const greeting = greetingKey ? tMember(greetingKey, { name }) : null;
  const connections = feed?.connections ?? [];
  return (
    <HomeShell
      lang={lang}
      chatGreeting={greeting ?? ''}
      connections={connections}
      chatSpaceSlug={feed?.chatSpaceSlug ?? null}
    >
      <div className="flex min-w-0 flex-col gap-10">
        <HomeGreeting
          lang={lang}
          title={isNewUser ? t('newUserGreeting', { name }) : greeting}
          subtitle={
            !feed
              ? null
              : isNewUser
              ? t('newUserSubtitle')
              : t('greetingSubtitle')
          }
          connections={connections}
          connectionsReady={Boolean(feed)}
        />
        {!feed ? (
          <HomeSkeleton />
        ) : isNewUser ? (
          <HomeNewUser
            lang={lang}
            personSlug={personSlug ?? feed.person.slug}
          />
        ) : (
          <HomeMemberSections
            lang={lang}
            feed={feed}
            onRetry={refreshFeed}
            onProposalVoted={markVoted}
          />
        )}
      </div>
    </HomeShell>
  );
}
