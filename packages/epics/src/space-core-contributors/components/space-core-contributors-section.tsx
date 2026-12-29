'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  CORE_CONTRIBUTOR_LIST_STATUSES,
  groupCoreContributorsForList,
  parseCoreContributorListStatus,
  spaceCoreContributorDetailHref,
  spaceCoreContributorsHref,
  type CoreContributorListStatus,
} from '@hypha-platform/core/client';
import { Tabs, TabsList, TabsTrigger } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { Empty } from '../../common/empty';
import {
  segmentedListClass,
  segmentedTriggerClass,
} from '../../network-map/lib/segmented-control-styles';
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
  const router = useRouter();
  const { overview, isLoading, error } = useSpaceCoreContributors(spaceSlug);
  const listStatus = parseCoreContributorListStatus(status);
  const { active, past } = groupCoreContributorsForList(
    overview?.contributors ?? [],
    listStatus,
  );
  const isEmpty =
    !isLoading && !error && active.length === 0 && past.length === 0;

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
        className="w-fit max-w-full"
      >
        <TabsList
          className={segmentedListClass}
          triggerVariant="switch"
          aria-label={t('filterLabel')}
          data-testid="core-contributors-status-tabs"
        >
          {CORE_CONTRIBUTOR_LIST_STATUSES.map((value) => (
            <TabsTrigger
              key={value}
              value={value}
              variant="switch"
              className={segmentedTriggerClass}
            >
              {t(FILTER_LABEL[value])}
            </TabsTrigger>
          ))}
        </TabsList>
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
                href={spaceCoreContributorDetailHref(
                  lang,
                  spaceSlug,
                  card.person.slug,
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
                href={spaceCoreContributorDetailHref(
                  lang,
                  spaceSlug,
                  card.person.slug,
                )}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
