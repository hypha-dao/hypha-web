'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import {
  canonicalSignalType,
  COHERENCE_OVERVIEW_TYPES,
  DEFAULT_SIGNAL_SORT,
  DEFAULT_SIGNAL_TIME_FRAME,
  DEFAULT_SIGNAL_WORKFLOW,
  filterSignalsByTitle,
  parseSignalSort,
  parseSignalTimeFrame,
  rankSignals,
  signalListUpvoteSummaryState,
  useFindCoherences,
  useMe,
  useSignalWorkflow,
  useSpaceBySlug,
  type CoherenceOverviewType,
  type SignalSort,
  type SignalTimeFrame,
} from '@hypha-platform/core/client';
import { Locale } from '@hypha-platform/i18n';
import { Button, ErrorAlert, Skeleton } from '@hypha-platform/ui';
import { CoherenceOrder } from '../types';
import { useCanMutateInSpace } from '../../spaces/hooks/use-can-mutate-in-space.web3.rpc';
import { useCanUpdateSignalTasks } from '../hooks/use-can-update-signal-tasks';
import { getSignalPath } from '../../common/get-path-function';
import { ActionGate } from '../../common/action-capabilities';
import { signalSpaceMembership } from '../hooks/use-is-signal-space-non-member';
import { useSignalProvisioningNotice } from '../hooks/use-signal-provisioning-notice';
import { useSignalRoomActivity } from '../hooks/use-signal-room-activity';
import {
  signalVotingSpaceId,
  useSignalVotingMode,
} from '../hooks/use-signal-voting-mode';
import { domainBoardChoices, selectedDomainSlug } from './signal-domain';
import {
  SignalFeedFilters,
  type SignalFeedPerson,
} from './signal-feed-filters';
import { SignalEmpty, SignalEmptyCreateButton } from './signal-empty';
import { SignalFeedCard } from './signal-feed-card';
import { SignalFeedLayoutToggle } from './signal-feed-layout-toggle';
import { SignalFeedRow } from './signal-feed-row';
import { useDebouncedFeedTitle } from '../lib/use-debounced-feed-title';
import {
  readStoredSignalFeedLayout,
  writeStoredSignalFeedLayout,
  type SignalFeedLayout,
} from '../lib/signal-feed-layout';
import {
  readStoredSignalFeedSort,
  readStoredSignalFeedTimeFrame,
  writeStoredSignalFeedSort,
  writeStoredSignalFeedTimeFrame,
} from '../lib/signal-feed-sort';
import {
  clearStoredSignalFeedFilters,
  readStoredSignalFeedFilters,
  writeStoredSignalFeedFilters,
  type StoredSignalFeedFilters,
} from '../lib/signal-feed-filters-storage';
import {
  DEFAULT_SIGNAL_FEED_STAGE,
  parseSignalFeedStage,
  readStoredSignalFeedStage,
  signalFeedStage,
  writeStoredSignalFeedStage,
  type SignalFeedStage,
} from '../lib/signal-feed-stage';
import { personRosterDisplayLabel } from '../../common/human-chat-panel/build-space-roster-mention-candidates';
import type { UseMembers } from '../../spaces/hooks/types';

export const SIGNAL_SORT_QUERY_KEY = 'sort';
export const SIGNAL_TIME_FRAME_QUERY_KEY = 't';
export const SIGNAL_STAGE_QUERY_KEY = 'stage';
/** Title-only feed search. Distinct from the board's `title` query. */
export const SIGNAL_TITLE_QUERY_KEY = 'q';
export const SIGNAL_PERSON_QUERY_KEY = 'person';
export const SIGNAL_TYPE_QUERY_KEY = 'type';
export const SIGNAL_DOMAIN_QUERY_KEY = 'domain';
/** Earlier `?top=7d|30d|all` links still open on the matching time frame. */
const LEGACY_TOP_WINDOW_QUERY_KEY = 'top';
const ARCHIVED_QUERY_KEY = 'archived';

function parsePersonIds(raw: string | null): number[] {
  if (!raw) return [];
  const seen = new Set<number>();
  const ids: number[] = [];
  for (const part of raw.split(',')) {
    const id = Number(part.trim());
    if (!Number.isInteger(id) || id <= 0 || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

function parseOverviewTypes(raw: string | null): CoherenceOverviewType[] {
  if (!raw) return [];
  const allowed = new Set<string>(COHERENCE_OVERVIEW_TYPES);
  const seen = new Set<string>();
  const types: CoherenceOverviewType[] = [];
  for (const part of raw.split(',')) {
    const value = part.trim();
    if (!allowed.has(value) || seen.has(value)) continue;
    seen.add(value);
    types.push(value as CoherenceOverviewType);
  }
  return types;
}

function parseDomainSlugs(raw: string | null): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const slugs: string[] = [];
  for (const part of raw.split(',')) {
    const slug = part.trim();
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    slugs.push(slug);
  }
  return slugs;
}

function FeedPeopleLoader({
  spaceSlug,
  useMembers,
  onPeople,
}: {
  spaceSlug: string;
  useMembers: UseMembers;
  onPeople: (people: SignalFeedPerson[]) => void;
}) {
  const t = useTranslations('CoherenceTab');
  const { persons } = useMembers({
    spaceSlug,
    pageSize: 200,
    paginationDisabled: true,
  });
  const people = React.useMemo(() => {
    return [...(persons?.data ?? [])]
      .map((person) => ({
        id: person.id,
        label: personRosterDisplayLabel(person, t('unknownMember')),
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [persons?.data, t]);
  React.useEffect(() => {
    onPeople(people);
  }, [onPeople, people]);
  return null;
}

export type CoherenceBlockProps = {
  lang: Locale;
  spaceSlug: string;
  /** Kept for route compatibility; the feed always ranks by upvotes. */
  order?: CoherenceOrder;
  humanChatEnabled?: boolean;
  useMembers?: UseMembers;
};

export function CoherenceBlock({
  lang,
  spaceSlug,
  useMembers,
}: CoherenceBlockProps) {
  const t = useTranslations('CoherenceTab');
  const format = useFormatter();
  const { person } = useMe();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const { space, isLoading: isSpaceLoading } = useSpaceBySlug(spaceSlug);
  const {
    canMutate,
    isLoading: isMembershipLoading,
    userState,
  } = useCanMutateInSpace({
    spaceSlug,
    spaceId: space?.web3SpaceId ?? undefined,
  });
  const { canUpdateTasks } = useCanUpdateSignalTasks({
    spaceSlug,
    web3SpaceId: space?.web3SpaceId ?? undefined,
  });
  const { isNonMember, isMembershipPending } = signalSpaceMembership({
    space,
    isLoading: isMembershipLoading,
    userState,
  });
  const {
    votingMode,
    status: votingModeStatus,
    retry: retryVotingMode,
  } = useSignalVotingMode(signalVotingSpaceId(space));
  const provisioningNoticeLines = useSignalProvisioningNotice();

  const [layout, setLayout] = React.useState<SignalFeedLayout>('list');
  React.useLayoutEffect(() => {
    setLayout(readStoredSignalFeedLayout());
  }, []);
  const handleLayoutChange = React.useCallback((next: SignalFeedLayout) => {
    setLayout(next);
    writeStoredSignalFeedLayout(next);
  }, []);

  const sortParam = searchParams.get(SIGNAL_SORT_QUERY_KEY);
  const timeFrameParam = searchParams.get(SIGNAL_TIME_FRAME_QUERY_KEY);
  const legacyTopParam = searchParams.get(LEGACY_TOP_WINDOW_QUERY_KEY);
  const [storedSort, setStoredSort] =
    React.useState<SignalSort>(DEFAULT_SIGNAL_SORT);
  const [storedTimeFrame, setStoredTimeFrame] = React.useState<SignalTimeFrame>(
    DEFAULT_SIGNAL_TIME_FRAME,
  );
  React.useLayoutEffect(() => {
    setStoredSort(readStoredSignalFeedSort());
    setStoredTimeFrame(readStoredSignalFeedTimeFrame());
  }, []);
  // A shared link wins. With no sort in the URL, use this browser's last
  // choice, which defaults to top by voting power.
  const sort = sortParam === null ? storedSort : parseSignalSort(sortParam);
  // Same for the window: `t`, then the older `top` param, then this browser.
  const timeFrame =
    timeFrameParam !== null
      ? parseSignalTimeFrame(timeFrameParam)
      : legacyTopParam !== null
      ? parseSignalTimeFrame(legacyTopParam)
      : storedTimeFrame;
  const personQuery = searchParams.get(SIGNAL_PERSON_QUERY_KEY);
  const typeQuery = searchParams.get(SIGNAL_TYPE_QUERY_KEY);
  const domainQuery = searchParams.get(SIGNAL_DOMAIN_QUERY_KEY);
  const [storedFilters, setStoredFilters] =
    React.useState<StoredSignalFeedFilters>({
      personIds: [],
      types: [],
      domains: [],
    });
  React.useLayoutEffect(() => {
    setStoredFilters(readStoredSignalFeedFilters(spaceSlug));
  }, [spaceSlug]);
  // Shared links keep URL filters. Otherwise restore this space's last choice.
  const personIds = React.useMemo(
    () =>
      personQuery === null
        ? storedFilters.personIds
        : parsePersonIds(personQuery),
    [personQuery, storedFilters.personIds],
  );
  const signalTypes = React.useMemo(
    () =>
      typeQuery === null ? storedFilters.types : parseOverviewTypes(typeQuery),
    [storedFilters.types, typeQuery],
  );
  const domainSlugs = React.useMemo(
    () =>
      domainQuery === null
        ? storedFilters.domains
        : parseDomainSlugs(domainQuery),
    [domainQuery, storedFilters.domains],
  );
  const { workflow } = useSignalWorkflow(spaceSlug);
  const workflowConfig = workflow ?? DEFAULT_SIGNAL_WORKFLOW;
  const domains = React.useMemo(() => {
    const choices = domainBoardChoices(workflowConfig, null);
    const bySlug = new Map(
      choices.map((board) => [board.slug, board] as const),
    );
    for (const slug of domainSlugs) {
      if (bySlug.has(slug)) continue;
      const archived = workflowConfig.boards.find(
        (board) => board.slug === slug,
      );
      if (archived) bySlug.set(slug, archived);
    }
    return [...bySlug.values()].map((board) => ({
      slug: board.slug,
      name: board.name,
    }));
  }, [domainSlugs, workflowConfig]);
  const [people, setPeople] = React.useState<SignalFeedPerson[]>([]);
  React.useEffect(() => {
    if (!searchParams.has(ARCHIVED_QUERY_KEY)) return;
    const params = new URLSearchParams(searchParams.toString());
    params.delete(ARCHIVED_QUERY_KEY);
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, {
      scroll: false,
    });
  }, [pathname, router, searchParams]);

  const replaceQuery = React.useCallback(
    (key: string, value: string, defaultValue: string) => {
      const params = new URLSearchParams(searchParams.toString());
      const legacyTop = params.get(LEGACY_TOP_WINDOW_QUERY_KEY);
      if (legacyTop != null) {
        params.delete(LEGACY_TOP_WINDOW_QUERY_KEY);
        const legacyTimeFrame = parseSignalTimeFrame(legacyTop);
        if (
          !params.has(SIGNAL_TIME_FRAME_QUERY_KEY) &&
          legacyTimeFrame !== DEFAULT_SIGNAL_TIME_FRAME
        ) {
          params.set(SIGNAL_TIME_FRAME_QUERY_KEY, legacyTimeFrame);
        }
      }
      if (value === defaultValue) params.delete(key);
      else params.set(key, value);
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      });
    },
    [pathname, router, searchParams],
  );
  const handleSortChange = React.useCallback(
    (next: SignalSort) => {
      setStoredSort(next);
      writeStoredSignalFeedSort(next);
      replaceQuery(SIGNAL_SORT_QUERY_KEY, next, DEFAULT_SIGNAL_SORT);
    },
    [replaceQuery],
  );
  const handleTimeFrameChange = React.useCallback(
    (next: SignalTimeFrame) => {
      setStoredTimeFrame(next);
      writeStoredSignalFeedTimeFrame(next);
      replaceQuery(
        SIGNAL_TIME_FRAME_QUERY_KEY,
        next,
        DEFAULT_SIGNAL_TIME_FRAME,
      );
    },
    [replaceQuery],
  );
  const stageParam = searchParams.get(SIGNAL_STAGE_QUERY_KEY);
  const [storedStage, setStoredStage] = React.useState<SignalFeedStage>(
    DEFAULT_SIGNAL_FEED_STAGE,
  );
  React.useLayoutEffect(() => {
    setStoredStage(readStoredSignalFeedStage());
  }, []);
  const stage =
    stageParam === null
      ? storedStage
      : parseSignalFeedStage(stageParam) ?? DEFAULT_SIGNAL_FEED_STAGE;
  const handleStageChange = React.useCallback(
    (next: SignalFeedStage) => {
      setStoredStage(next);
      writeStoredSignalFeedStage(next);
      replaceQuery(SIGNAL_STAGE_QUERY_KEY, next, DEFAULT_SIGNAL_FEED_STAGE);
    },
    [replaceQuery],
  );
  const persistFilters = React.useCallback(
    (next: StoredSignalFeedFilters) => {
      setStoredFilters(next);
      writeStoredSignalFeedFilters(spaceSlug, next);
    },
    [spaceSlug],
  );
  const handlePersonChange = React.useCallback(
    (next: readonly number[]) => {
      const personIdsNext = [...next];
      persistFilters({
        personIds: personIdsNext,
        types: signalTypes,
        domains: domainSlugs,
      });
      replaceQuery(SIGNAL_PERSON_QUERY_KEY, personIdsNext.join(','), '');
    },
    [domainSlugs, persistFilters, replaceQuery, signalTypes],
  );
  const handleTypeChange = React.useCallback(
    (next: readonly CoherenceOverviewType[]) => {
      const typesNext = [...next];
      persistFilters({
        personIds,
        types: typesNext,
        domains: domainSlugs,
      });
      replaceQuery(SIGNAL_TYPE_QUERY_KEY, typesNext.join(','), '');
    },
    [domainSlugs, persistFilters, personIds, replaceQuery],
  );
  const handleDomainChange = React.useCallback(
    (next: readonly string[]) => {
      const domainsNext = [...next];
      persistFilters({
        personIds,
        types: signalTypes,
        domains: domainsNext,
      });
      replaceQuery(SIGNAL_DOMAIN_QUERY_KEY, domainsNext.join(','), '');
    },
    [persistFilters, personIds, replaceQuery, signalTypes],
  );
  const handleClearFilters = React.useCallback(() => {
    clearStoredSignalFeedFilters(spaceSlug);
    setStoredFilters({ personIds: [], types: [], domains: [] });
    const params = new URLSearchParams(searchParams.toString());
    params.delete(SIGNAL_PERSON_QUERY_KEY);
    params.delete(SIGNAL_TYPE_QUERY_KEY);
    params.delete(SIGNAL_DOMAIN_QUERY_KEY);
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, {
      scroll: false,
    });
  }, [pathname, router, searchParams, spaceSlug]);
  const titleQuery = searchParams.get(SIGNAL_TITLE_QUERY_KEY) ?? '';
  const handleTitleCommit = React.useCallback(
    (next: string) => replaceQuery(SIGNAL_TITLE_QUERY_KEY, next, ''),
    [replaceQuery],
  );
  const { titleInput, onTitleChange } = useDebouncedFeedTitle({
    committed: titleQuery,
    onCommit: handleTitleCommit,
  });
  const {
    coherences: signals,
    isLoading: isSignalsLoading,
    isPreviousData: isPreviousSignals,
    error: signalsError,
    refresh,
  } = useFindCoherences({
    spaceSlug,
    orderBy: 'mostupvoted',
    includeArchived: true,
  });

  const [isRetrying, setIsRetrying] = React.useState(false);
  const retryLoad = React.useCallback(async () => {
    setIsRetrying(true);
    try {
      await refresh();
    } catch {
      // The SWR error state already drives the retry notice.
    } finally {
      setIsRetrying(false);
    }
  }, [refresh]);

  const stageCounts = React.useMemo(() => {
    const counts: Record<SignalFeedStage, number> = {
      live: 0,
      archived: 0,
    };
    for (const signal of signals ?? []) {
      counts[signalFeedStage(signal)] += 1;
    }
    return counts;
  }, [signals]);

  const ranked = React.useMemo(() => {
    // `useFindCoherences` already concatenates every page. Filter that full
    // list, then rank inside the selected window, so a match past page one is kept.
    const matched = filterSignalsByTitle(signals ?? [], titleQuery).filter(
      (signal) => {
        if (
          personIds.length > 0 &&
          (signal.creatorId == null || !personIds.includes(signal.creatorId))
        ) {
          return false;
        }
        if (
          signalTypes.length > 0 &&
          !signalTypes.includes(
            canonicalSignalType(signal.type) as CoherenceOverviewType,
          )
        ) {
          return false;
        }
        if (
          domainSlugs.length > 0 &&
          !domainSlugs.includes(
            selectedDomainSlug(signal.board, workflowConfig),
          )
        ) {
          return false;
        }
        if (signalFeedStage(signal) !== stage) return false;
        return true;
      },
    );
    return rankSignals(matched, { sort, timeFrame });
  }, [
    domainSlugs,
    personIds,
    signalTypes,
    signals,
    sort,
    stage,
    timeFrame,
    titleQuery,
    workflowConfig,
  ]);
  const activity = useSignalRoomActivity(ranked);
  const upvoteSummaryState = signalListUpvoteSummaryState({
    hasSettledList: Boolean(signals),
    isLoading: isSignalsLoading,
    hasError: signalsError != null,
  });
  const hasSignals = Boolean(signals?.length);
  const hasCurrentQuerySignals = hasSignals && !isPreviousSignals;
  const isLoading = isSpaceLoading || (isSignalsLoading && !hasSignals);
  // Same-query refresh errors keep the list; a failed new query must not hide behind the old one.
  const loadFailed =
    signalsError != null && !hasCurrentQuerySignals && !isSignalsLoading;

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="craft-page-title text-6 font-medium">
          {t('signals')}
          {typeof signals?.length === 'number' && !loadFailed && !isLoading ? (
            <span className="ml-2 text-4 font-normal text-muted-foreground">
              | {format.number(ranked.length)}
            </span>
          ) : null}
        </h1>
      </header>

      <ErrorAlert lines={provisioningNoticeLines} bgColor="bg-yellow-600" />

      {useMembers ? (
        <FeedPeopleLoader
          spaceSlug={spaceSlug}
          useMembers={useMembers}
          onPeople={setPeople}
        />
      ) : null}
      <SignalFeedFilters
        stage={stage}
        onStageChange={handleStageChange}
        sort={sort}
        onSortChange={handleSortChange}
        timeFrame={timeFrame}
        onTimeFrameChange={handleTimeFrameChange}
        personIds={personIds}
        people={people}
        currentPersonId={person?.id ?? null}
        onPersonChange={handlePersonChange}
        signalTypes={signalTypes}
        onTypeChange={handleTypeChange}
        domainSlugs={domainSlugs}
        domains={domains}
        onDomainChange={handleDomainChange}
        onClearFilters={handleClearFilters}
        titleQuery={titleInput}
        onTitleQueryChange={onTitleChange}
        stageCounts={signals ? stageCounts : undefined}
        action={
          <>
            <SignalFeedLayoutToggle
              layout={layout}
              onChange={handleLayoutChange}
            />
            {canMutate ? (
              <div className="shrink-0">
                <ActionGate
                  kind="create-signal"
                  fullAppPath={`/${lang}/dho/${spaceSlug}/coherence/new-signal`}
                  label={t('newSignal')}
                >
                  <Button asChild variant="default" colorVariant="accent">
                    <Link
                      href={`/${lang}/dho/${spaceSlug}/coherence/new-signal`}
                      scroll={false}
                    >
                      {t('newSignal')}
                    </Link>
                  </Button>
                </ActionGate>
              </div>
            ) : null}
          </>
        }
      />

      {isLoading ? (
        <div
          className={
            layout === 'cards'
              ? 'grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-3'
              : 'flex flex-col gap-2'
          }
        >
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton
              key={index}
              loading
              className={
                layout === 'cards'
                  ? 'h-[280px] w-full rounded-none'
                  : 'h-[104px] w-full rounded-none'
              }
            />
          ))}
        </div>
      ) : loadFailed ? (
        <div
          role="alert"
          className="craft-card flex flex-col items-center gap-3 px-4 py-8 text-center"
        >
          <p className="m-0 text-1 text-muted-foreground">
            {t('signalLoadFailed')}
          </p>
          <Button
            type="button"
            variant="outline"
            colorVariant="neutral"
            size="sm"
            disabled={isRetrying}
            onClick={() => void retryLoad()}
          >
            {t('signalLoadRetry')}
          </Button>
        </div>
      ) : ranked.length === 0 ? (
        hasSignals ? (
          <p className="craft-card px-4 py-8 text-center text-1 text-muted-foreground">
            {titleQuery.trim()
              ? t('signalTitleNoResults')
              : t('empty.filtered')}
          </p>
        ) : (
          <SignalEmpty
            action={
              canMutate ? (
                <ActionGate
                  kind="create-signal"
                  fullAppPath={`/${lang}/dho/${spaceSlug}/coherence/new-signal`}
                  label={t('newSignal')}
                >
                  <SignalEmptyCreateButton
                    href={`/${lang}/dho/${spaceSlug}/coherence/new-signal`}
                  />
                </ActionGate>
              ) : null
            }
          />
        )
      ) : (
        <div
          className={
            layout === 'cards'
              ? 'grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-3'
              : 'flex flex-col gap-2'
          }
        >
          {ranked.map((signal) => {
            if (!signal.slug) return null;
            const itemProps = {
              signal,
              spaceSlug,
              href: getSignalPath(lang, spaceSlug, signal.slug),
              votingMode,
              votingModeStatus,
              onRetryVotingMode: retryVotingMode,
              isNonMember,
              isMembershipPending,
              activity: signal.roomId ? activity[signal.roomId] : undefined,
              refresh,
              sort,
              summaryState: upvoteSummaryState,
              canEditDomain: canUpdateTasks,
              spaceBanner: space?.leadImage,
            };
            return layout === 'cards' ? (
              <SignalFeedCard key={signal.id} {...itemProps} />
            ) : (
              <SignalFeedRow key={signal.id} {...itemProps} />
            );
          })}
        </div>
      )}
    </div>
  );
}
