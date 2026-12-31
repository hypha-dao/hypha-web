'use client';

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
  const listStatus = parseCoreContributorListStatus(status);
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
          router.replace(
            spaceCoreContributorsHref(
              lang,
              spaceSlug,
              parseCoreContributorListStatus(value),
            ),
            { scroll: false },
          );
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
                // Says which tab the card was opened from, so the person's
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
                // Says which tab the card was opened from, so the person's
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
