'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import {
  CORE_CONTRIBUTOR_LIST_STATUSES,
  countCoreContributorsForList,
  groupCoreContributorsForList,
  parseCoreContributorListStatus,
  spaceCoreContributorDetailHref,
  type CoreContributorListStatus,
} from '@hypha-platform/core/client';
import { ScrollableTabsList, Tabs, TabsTrigger } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { Empty } from '../../common/empty';
import { useSpaceCoreContributors } from '../hooks/use-space-core-contributors';
import {
  CoreContributorOverviewCard,
  CoreContributorPastCard,
} from './core-contributor-person-card';

const FILTER_LABEL: Record<
  CoreContributorListStatus,
  'filterActive' | 'filterPast' | 'filterAll'
> = {
  active: 'filterActive',
  past: 'filterPast',
  all: 'filterAll',
};

/**
 * Puts the open tab in the address without a navigation. Active is the
 * default, so it carries no `status`. Other query values stay as they are.
 */
function writeListStatusToAddress(status: CoreContributorListStatus) {
  const params = new URLSearchParams(window.location.search);
  if (status === 'active') params.delete('status');
  else params.set('status', status);
  const query = params.toString();
  // Null, not `history.state`: Next then keeps its own markers and brings
  // `useSearchParams` up to date (see ApplyAppLayoutFromQuery).
  window.history.replaceState(
    null,
    '',
    `${window.location.pathname}${query ? `?${query}` : ''}${
      window.location.hash
    }`,
  );
}

const EMPTY_KEY: Record<
  CoreContributorListStatus,
  'emptyActive' | 'emptyPast' | 'emptyAll'
> = {
  active: 'emptyActive',
  past: 'emptyPast',
  all: 'emptyAll',
};

export function SpaceCoreContributorsSection({
  spaceSlug,
  lang,
  status,
}: {
  spaceSlug: string;
  lang: string;
  status: CoreContributorListStatus;
}) {
  const t = useTranslations('CoreContributor');
  const format = useFormatter();
  const searchParams = useSearchParams();
  const { overview, isLoading, error } = useSpaceCoreContributors(spaceSlug);
  // What the address says. The page's `status` is the same value read on the
  // server; it only stands in where the search params are not available.
  const addressStatus = parseCoreContributorListStatus(
    searchParams ? searchParams.get('status') : status,
  );
  // The open tab is chosen here, on the click. The highlighted tab, the cards
  // under it and the tab each card link names are all read from this one
  // value in the same render, so a card can never name another tab than the
  // one shown.
  const [listStatus, setListStatus] =
    useState<CoreContributorListStatus>(addressStatus);
  // The address still wins when it changes by itself (a link to another tab,
  // the browser's back and forward).
  const [seenAddressStatus, setSeenAddressStatus] = useState(addressStatus);
  if (seenAddressStatus !== addressStatus) {
    setSeenAddressStatus(addressStatus);
    setListStatus(addressStatus);
  }
  // One place builds a card's link, for both kinds of card: it always says
  // the card is on this list, and under which tab.
  const cardHref = (personSlug: string) =>
    spaceCoreContributorDetailHref(lang, spaceSlug, personSlug, listStatus);
  const { active, past } = groupCoreContributorsForList(
    overview?.contributors ?? [],
    listStatus,
  );
  const isEmpty =
    !isLoading && !error && active.length === 0 && past.length === 0;
  // No number until the roles are known: a 0 would read as "none".
  const counts = overview
    ? countCoreContributorsForList(overview.contributors)
    : null;

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Tabs
        value={listStatus}
        onValueChange={(value) => {
          const next = parseCoreContributorListStatus(value);
          setListStatus(next);
          // Not a navigation. `router.replace` asked the server for the same
          // list again and stayed pending until it answered; a card opened in
          // that time was a second navigation on top of an unfinished one.
          // The roles are already loaded, so only the address has to change.
          writeListStatusToAddress(next);
        }}
        className="w-full"
      >
        {/* The same filter row as Agreements, Quests and Members. */}
        <ScrollableTabsList
          triggerVariant="switch"
          aria-label={t('filterLabel')}
          data-testid="core-contributors-status-tabs"
        >
          {CORE_CONTRIBUTOR_LIST_STATUSES.map((value) => (
            <TabsTrigger
              key={value}
              value={value}
              variant="switch"
              data-testid={`core-contributors-status-${value}`}
            >
              <span className="inline-flex items-center gap-1">
                <span>{t(FILTER_LABEL[value])}</span>
                {counts ? (
                  <span className="text-xs text-muted-foreground">
                    ({format.number(counts[value])})
                  </span>
                ) : null}
              </span>
            </TabsTrigger>
          ))}
        </ScrollableTabsList>
      </Tabs>
      {isLoading ? (
        <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="h-36 w-full bg-muted" />
          ))}
        </div>
      ) : error ? (
        <p className="text-2 text-neutral-11">{t('listLoadError')}</p>
      ) : isEmpty ? (
        <Empty>{t(EMPTY_KEY[listStatus])}</Empty>
      ) : (
        <div
          className={cn(
            'grid min-w-0 gap-4',
            active.length + past.length === 1
              ? 'grid-cols-1'
              : 'grid-cols-1 md:grid-cols-2',
          )}
        >
          {active.map((card) => (
            <div
              key={`active-${card.person.id}`}
              className="flex h-full min-w-0 flex-col"
            >
              <CoreContributorOverviewCard
                card={card}
                href={cardHref(card.person.slug)}
              />
            </div>
          ))}
          {past.map((card) => (
            <div
              key={`past-${card.person.id}`}
              className="flex h-full min-w-0 flex-col"
            >
              <CoreContributorPastCard
                card={card}
                href={cardHref(card.person.slug)}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
