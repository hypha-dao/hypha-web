'use client';

import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { SlidersHorizontal } from 'lucide-react';
import { useNow, useTranslations } from 'next-intl';
import {
  normalizeHomeLayout,
  resolveHomeColumns,
  type HomeLayout,
  type HomeWidgetKey,
  type HomeWidgetSlot,
} from '@hypha-platform/core/home-layout';
import {
  filterMemberHomeBySpaces,
  memberHomeAdventures,
  memberHomeCallsThisWeek,
  memberHomeSuggestedSpaceSlugs,
  type MemberHomeConnection,
  type MemberHomeFeed,
  type MemberHomeProposal,
} from '@hypha-platform/core/member-home-feed';
import type { HomeMentionsState } from '@hypha-platform/epics/home-mentions';
import { MemberHomeClosestSkeleton } from '@hypha-platform/epics/member-home-closest';
import { MemberHomeMark } from '@hypha-platform/epics/member-home-mark';
import type { Locale } from '@hypha-platform/i18n';
import { Button } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

import { HomeAdventuresWidget, MY_ADVENTURES_ID } from './home-adventures';
import { CALLS_ID, HomeCallsWidget } from './home-calls';
import { HomeCustomizeSheet } from './home-customize-sheet';
import { HomeDraftsWidget } from './home-drafts';
import { HOME_MENTIONS_LOADING, useHomeMentions } from './home-mentions-loader';
import { HomePlatformWidget } from './home-platform';
import { HomeProposalModal } from './home-proposal-modal';
import {
  HomeGateFallback,
  HomeShell,
  useHomeGate,
  useHomeGreetingKey,
  useHomeOpenChat,
} from './home-shell';
import { HomeSignalsWidget, RELEVANT_SIGNALS_ID } from './home-signals';
import { HomeSpaceFilter } from './home-space-filter';
import { HomeSpacesWidget } from './home-spaces';
import { HOME_HEADING_FONT, HomeRowsSkeleton } from './home-ui';
import { HomeWaitingWidget, WAITING_ON_YOU_ID } from './home-waiting';
import { HomeWalletWidget } from './home-wallet';
import { useHomeColumns } from './use-home-columns';
import { useHomeSignalSort } from './use-home-signal-sort';

const MemberHomeClosest = dynamic(
  () =>
    import('@hypha-platform/epics/member-home-closest').then(
      (mod) => mod.MemberHomeClosest,
    ),
  { ssr: false, loading: () => <MemberHomeClosestSkeleton /> },
);

/** Addresses of sections that were renamed or merged, so older links still land. */
const RENAMED_SECTION_IDS: Record<string, string> = {
  'my-quests': MY_ADVENTURES_ID,
  'calls-today': CALLS_ID,
  'calls-this-week': CALLS_ID,
  'new-signals': RELEVANT_SIGNALS_ID,
  proposals: WAITING_ON_YOU_ID,
};

function HomeGreeting({
  lang,
  title,
  connections,
  connectionsReady,
  actions,
}: {
  lang: Locale;
  title: string | null;
  connections: MemberHomeConnection[];
  /** False while the feed is still loading, so sensing shows its pulse. */
  connectionsReady: boolean;
  /** Buttons at the right of the greeting (CUSTOMIZE HOME). */
  actions?: ReactNode;
}) {
  const tMember = useTranslations('MemberHome');
  const openChat = useHomeOpenChat();
  return (
    <header className="home-greeting flex min-w-0 flex-col gap-2.5">
      {/* On a phone the greeting wraps: everything keeps to its first line. */}
      <div className="flex min-w-0 items-start gap-3 sm:items-center">
        <span
          className="mt-[5px] inline-flex shrink-0 text-foreground sm:mt-0"
          style={{ width: 24, height: 24 }}
          data-testid="home-greeting-mark"
        >
          <MemberHomeMark className="h-full w-full" />
        </span>
        {title ? (
          <h1
            className="min-w-0 flex-1 text-[28px] font-normal leading-tight text-foreground [overflow-wrap:anywhere] sm:truncate md:text-[32px]"
            style={HOME_HEADING_FONT}
          >
            {title}
          </h1>
        ) : (
          <div className="min-w-0 flex-1">
            <div
              className="h-10 w-72 max-w-full animate-pulse bg-muted"
              aria-hidden
            />
          </div>
        )}
        {actions ? <div className="shrink-0">{actions}</div> : null}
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

/**
 * Home below the greeting: the space filter, then the widgets the member
 * turned on, in their order, in the main column and the right rail. A phone,
 * and a desktop column too narrow for two, stack them in one column.
 *
 * A person in no space gets the same widgets, each with its own empty state,
 * and no space filter: there is nothing to filter by.
 */
export function HomeMemberSections({
  lang,
  feed,
  layout,
  mentions = HOME_MENTIONS_LOADING,
  onRetry,
  onProposalVoted,
}: {
  lang: Locale;
  feed: MemberHomeFeed;
  /** The saved layout, normalized. */
  layout: HomeLayout;
  /** Unanswered mentions from the chat session. Never blocks the rest. */
  mentions?: HomeMentionsState;
  onRetry: () => void;
  onProposalVoted: (proposalId: number) => void;
}) {
  const t = useTranslations('HomeFeed');
  const now = useNow({ updateInterval: 30_000 });
  const [open, setOpen] = useState<MemberHomeProposal | null>(null);
  const [spaces, setSpaces] = useState<ReadonlySet<string>>(() => new Set());
  const [signalSort, setSignalSort] = useHomeSignalSort();
  const grid = useRef<HTMLDivElement>(null);
  const placed = resolveHomeColumns(layout, useHomeColumns(grid));
  // Featured spaces is for a person who is in no space yet. Once they joined
  // one, there is no such widget: it takes no place in a column.
  const suggestedSpaces = useMemo(
    () => memberHomeSuggestedSpaceSlugs(feed.spaces.map((space) => space.slug)),
    [feed.spaces],
  );
  const onHome = (key: HomeWidgetKey) =>
    key !== 'spaces-for-you' || suggestedSpaces.length > 0;
  const columns = {
    main: placed.main.filter(onHome),
    rail: placed.rail.filter(onHome),
  };
  const failed = new Set(feed.failed);
  // A space the member left is no longer a filter.
  const chosen = useMemo(() => {
    const known = new Set(feed.spaces.map((space) => space.slug));
    return new Set([...spaces].filter((slug) => known.has(slug)));
  }, [feed.spaces, spaces]);
  const spaceFiltered = chosen.size > 0;
  const clearSpaces = () => setSpaces(new Set());

  const proposals = useMemo(
    () => filterMemberHomeBySpaces(feed.proposals, chosen),
    [feed.proposals, chosen],
  );
  const waitingMentions = useMemo(
    () =>
      spaceFiltered
        ? mentions.mentions.filter(
            (mention) =>
              mention.spaceSlug != null && chosen.has(mention.spaceSlug),
          )
        : mentions.mentions,
    [mentions.mentions, chosen, spaceFiltered],
  );
  const adventures = useMemo(
    () =>
      memberHomeAdventures({
        quests: filterMemberHomeBySpaces(feed.quests, chosen),
        milestones: filterMemberHomeBySpaces(feed.milestones, chosen),
        tasks: filterMemberHomeBySpaces(feed.tasks, chosen),
      }),
    [feed.quests, feed.milestones, feed.tasks, chosen],
  );
  // Latest signals reads its own pages; the space filter goes with the request.
  const signalSpaces = useMemo(() => [...chosen].sort(), [chosen]);
  const callsThisWeek = useMemo(
    () =>
      memberHomeCallsThisWeek(
        filterMemberHomeBySpaces(feed.calls, chosen),
        now,
      ),
    [feed.calls, chosen, now],
  );

  const renderWidget = (key: HomeWidgetKey, slot: HomeWidgetSlot) => {
    switch (key) {
      case 'waiting-on-you':
        return (
          <HomeWaitingWidget
            key={key}
            lang={lang}
            slot={slot}
            proposals={proposals}
            proposalsFailed={failed.has('proposals')}
            mentions={waitingMentions}
            mentionsStatus={mentions.status}
            spaceFiltered={spaceFiltered}
            onClearSpaces={clearSpaces}
            onRetry={onRetry}
            onOpenProposal={setOpen}
            onOpenMention={mentions.open}
          />
        );
      case 'my-adventures':
        return (
          <HomeAdventuresWidget
            key={key}
            lang={lang}
            slot={slot}
            adventures={adventures}
            failed={{
              quests: failed.has('quests'),
              milestones: failed.has('milestones'),
              tasks: failed.has('tasks'),
            }}
            spaceFiltered={spaceFiltered}
            onClearSpaces={clearSpaces}
            onRetry={onRetry}
          />
        );
      case 'my-drafts':
        return (
          <HomeDraftsWidget
            key={key}
            lang={lang}
            slot={slot}
            spaces={feed.spaces}
            chosenSpaces={chosen}
            onClearSpaces={clearSpaces}
          />
        );
      case 'relevant-signals':
        return (
          <HomeSignalsWidget
            key={key}
            lang={lang}
            slot={slot}
            sort={signalSort}
            onSortChange={setSignalSort}
            spaces={signalSpaces}
            onClearSpaces={clearSpaces}
          />
        );
      case 'spaces-for-you':
        return (
          <HomeSpacesWidget
            key={key}
            lang={lang}
            slot={slot}
            suggested={suggestedSpaces}
          />
        );
      case 'my-wallet':
        return (
          <HomeWalletWidget
            key={key}
            lang={lang}
            slot={slot}
            personSlug={feed.person.slug}
          />
        );
      case 'calls':
        return (
          <HomeCallsWidget
            key={key}
            lang={lang}
            slot={slot}
            calls={callsThisWeek.calls}
            today={callsThisWeek.today}
            now={now}
            failed={failed.has('calls')}
            spaceFiltered={spaceFiltered}
            onClearSpaces={clearSpaces}
            onRetry={onRetry}
          />
        );
      case 'across-the-platform':
        return (
          <HomePlatformWidget
            key={key}
            lang={lang}
            slot={slot}
            items={feed.acrossPlatform ?? []}
            failed={failed.has('platform')}
            onRetry={onRetry}
          />
        );
    }
  };

  const showRail = columns.rail.length > 0;
  return (
    <>
      {feed.spaces.length > 0 ? (
        <HomeSpaceFilter
          lang={lang}
          spaces={feed.spaces}
          selected={chosen}
          onChange={setSpaces}
        />
      ) : null}
      <div
        ref={grid}
        className={cn(
          'flex min-w-0 flex-col gap-10',
          showRail && 'lg:flex-row lg:items-start lg:gap-6',
        )}
        data-testid="home-widgets"
        data-home-columns={showRail ? 'two' : 'one'}
      >
        {columns.main.length === 0 && !showRail ? (
          <p
            className="border border-border bg-card px-5 py-7 text-center text-[13px] text-muted-foreground"
            data-testid="home-all-hidden"
          >
            {t('allWidgetsHidden')}
          </p>
        ) : null}
        {columns.main.length > 0 || showRail ? (
          <div
            className="flex min-w-0 flex-1 flex-col gap-10"
            data-testid="home-main-column"
          >
            {columns.main.map((key) => renderWidget(key, 'main'))}
          </div>
        ) : null}
        {showRail ? (
          <aside
            className="flex w-full min-w-0 flex-col gap-10 lg:w-[min(22rem,36%)] lg:shrink-0"
            aria-label={t('railWidgetsLabel')}
            data-testid="home-rail-column"
          >
            {columns.rail.map((key) => renderWidget(key, 'rail'))}
          </aside>
        ) : null}
      </div>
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
      <div className="flex gap-2 overflow-hidden" aria-hidden>
        <div className="h-[38px] w-32 shrink-0 animate-pulse border border-border bg-muted" />
        {[0, 1, 2, 3, 4].map((index) => (
          <div
            key={index}
            className="size-[38px] shrink-0 animate-pulse border border-border bg-muted"
          />
        ))}
      </div>
      <div className="flex min-w-0 flex-col gap-10 lg:flex-row lg:items-start lg:gap-6">
        <div className="flex min-w-0 flex-1 flex-col gap-10">
          <HomeRowsSkeleton rowHeight={84} />
          <HomeRowsSkeleton rowHeight={96} />
          <HomeRowsSkeleton rows={2} rowHeight={104} />
        </div>
        <div className="flex w-full min-w-0 flex-col gap-10 lg:w-[min(22rem,36%)] lg:shrink-0">
          <HomeRowsSkeleton rows={4} rowHeight={64} />
          <HomeRowsSkeleton rowHeight={88} />
          <HomeRowsSkeleton rows={2} rowHeight={96} />
        </div>
      </div>
    </div>
  );
}

/**
 * Signed-in Home: the greeting, the space filter, and the widgets the member
 * arranged (Waiting on you, My adventures, My drafts, Latest signals, Spaces
 * for you, My wallet, Calls, Across the platform). CUSTOMIZE HOME opens the
 * layout sheet. A person in no space gets this same Home, from the start.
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
    saveLayout,
    greetingName,
  } = useHomeGate(lang);
  const greetingKey = useHomeGreetingKey();
  const name = greetingName || tMember('fallbackName');
  const [customizing, setCustomizing] = useState(false);
  const layout = useMemo(
    () => normalizeHomeLayout(feed?.homeLayout),
    [feed?.homeLayout],
  );
  const { mentions, node: mentionsNode } = useHomeMentions(lang, Boolean(feed));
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
      <div className="flex min-w-0 flex-col gap-8">
        <HomeGreeting
          lang={lang}
          title={greeting}
          connections={connections}
          connectionsReady={Boolean(feed)}
          actions={
            feed ? (
              <Button
                type="button"
                variant="outline"
                aria-haspopup="dialog"
                aria-label={t('customizeHome')}
                onClick={() => setCustomizing(true)}
                className="px-3 sm:px-4"
                data-testid="home-customize-open"
              >
                <SlidersHorizontal
                  className="size-3.5"
                  strokeWidth={1.5}
                  aria-hidden
                />
                <span className="hidden sm:inline">{t('customizeHome')}</span>
              </Button>
            ) : undefined
          }
        />
        {!feed ? (
          <HomeSkeleton />
        ) : (
          <HomeMemberSections
            lang={lang}
            feed={feed}
            layout={layout}
            mentions={mentions}
            onRetry={refreshFeed}
            onProposalVoted={markVoted}
          />
        )}
      </div>
      {mentionsNode}
      {feed ? (
        <HomeCustomizeSheet
          open={customizing}
          onOpenChange={setCustomizing}
          layout={layout}
          onSave={saveLayout}
        />
      ) : null}
    </HomeShell>
  );
}
