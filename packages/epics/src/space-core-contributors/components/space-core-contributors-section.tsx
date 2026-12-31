'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import {
  CORE_CONTRIBUTOR_LIST_STATUSES,
  countCoreContributorsForList,
  groupCoreContributorsForList,
  parseCoreContributorListStatus,
  spaceCoreContributorDetailHref,
  spaceCoreContributorsHref,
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
  const router = useRouter();
  const { overview, isLoading, error } = useSpaceCoreContributors(spaceSlug);
  // The open tab is chosen here, on the click. The highlighted tab, the cards
  // under it and the tab each card link names are all read from this one
  // value in the same render, so a card can never name another tab than the
  // one shown. The URL follows; it is not waited for (the roles are already
  // loaded, and waiting left the previous tab's cards up, still clickable).
  const [listStatus, setListStatus] = useState<CoreContributorListStatus>(() =>
    parseCoreContributorListStatus(status),
  );
  // The page's own answer still wins when it changes (the URL moved for
  // another reason, or the change above has landed).
  const [pageStatus, setPageStatus] = useState(status);
  if (pageStatus !== status) {
    setPageStatus(status);
    setListStatus(parseCoreContributorListStatus(status));
  }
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
          router.replace(spaceCoreContributorsHref(lang, spaceSlug, next), {
            scroll: false,
          });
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
                // Says which tab the card is shown under, so the person's
                // page can lead back here.
                href={spaceCoreContributorDetailHref(
                  lang,
                  spaceSlug,
                  card.person.slug,
                  listStatus,
                )}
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
                // Says which tab the card is shown under, so the person's
                // page can lead back here.
                href={spaceCoreContributorDetailHref(
                  lang,
                  spaceSlug,
                  card.person.slug,
                  listStatus,
                )}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
