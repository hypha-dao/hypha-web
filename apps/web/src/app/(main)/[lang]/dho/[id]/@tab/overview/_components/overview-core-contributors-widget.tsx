'use client';

import Link from 'next/link';
import { UsersRound } from 'lucide-react';
import { useFormatter, useNow, useTranslations } from 'next-intl';
import {
  countCoreContributorsForList,
  selectRecentlyActiveCoreContributors,
  spaceCoreContributorCreateHref,
  spaceCoreContributorDetailHref,
  spaceCoreContributorsHref,
} from '@hypha-platform/core/client';
import {
  CoreContributorOverviewCard,
  useSpaceCoreContributors,
} from '@hypha-platform/epics';
import { Button } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { useMembers } from '@web/hooks/use-members';
import { useMe } from '@hypha-platform/core/client';
import { useOverviewOpeningHold } from './overview-opening-hold';
import {
  OverviewEmptyState,
  OverviewQuiet,
  OverviewRowsSkeleton,
  OverviewSeeMoreButton,
  OverviewSectionHeader,
} from './overview-ops-chrome';

/** The widget is a teaser: the full list sits behind See more. */
const OVERVIEW_CARD_LIMIT = 2;

type OverviewCoreContributorsWidgetProps = {
  spaceSlug: string;
  home: string;
  lang: string;
  title?: string;
  placement?: 'main' | 'rail';
};

export function OverviewCoreContributorsWidget({
  spaceSlug,
  home,
  lang,
  title,
  placement = 'main',
}: OverviewCoreContributorsWidgetProps) {
  const t = useTranslations('OverviewOps');
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const { person } = useMe();
  const { overview, isLoading, error } = useSpaceCoreContributors(spaceSlug);
  const { persons, isLoading: membersLoading } = useMembers({
    spaceSlug,
    paginationDisabled: true,
  });
  const isMember =
    !membersLoading &&
    person?.id != null &&
    (persons.data ?? []).some((member) => member.id === person.id);
  const cards = selectRecentlyActiveCoreContributors(
    overview?.contributors ?? [],
    overview?.latestUpdateAtByPersonId,
    OVERVIEW_CARD_LIMIT,
  );
  useOverviewOpeningHold('overview-core-contributors', isLoading);
  const createHref = spaceCoreContributorCreateHref(lang, spaceSlug);
  // See more opens the list on Active, its default. Only when nobody holds a
  // role now and someone did before does it open Past, so the list is not
  // empty. With no roles at all, or none loaded yet, it stays on Active.
  const listCounts = countCoreContributorsForList(overview?.contributors ?? []);
  const seeMoreHref = spaceCoreContributorsHref(
    lang,
    spaceSlug,
    listCounts.active === 0 && listCounts.past > 0 ? 'past' : 'active',
  );

  return (
    <section className="flex min-w-0 flex-col gap-5">
      <OverviewSectionHeader
        icon={UsersRound}
        title={title ?? t('coreContributorsTitle')}
        actions={
          <OverviewSeeMoreButton
            href={seeMoreHref}
            label={t('coreContributorsSeeMore')}
          />
        }
      />
      {isLoading ? (
        <OverviewRowsSkeleton rows={4} />
      ) : error ? (
        <OverviewQuiet>{t('coreContributorsError')}</OverviewQuiet>
      ) : cards.length === 0 ? (
        <OverviewEmptyState
          layout={placement === 'rail' ? 'stack' : 'split'}
          icon={UsersRound}
          title={t('coreContributorsEmpty')}
          description={t('coreContributorsEmptyBody')}
          action={
            isMember ? (
              <Button asChild size="sm" className="h-7 min-h-7 px-2.5">
                <Link href={createHref}>{t('coreContributorsCreate')}</Link>
              </Button>
            ) : (
              <Button
                asChild
                variant="outline"
                size="sm"
                className="h-7 min-h-7 px-2.5"
              >
                <Link href={`${home}/agreements`}>
                  {t('coreContributorsSeeAgreements')}
                </Link>
              </Button>
            )
          }
        />
      ) : (
        <div
          className={cn(
            'grid min-w-0 gap-4',
            placement === 'rail'
              ? 'grid-cols-1'
              : cards.length === 1
              ? 'grid-cols-1'
              : 'grid-cols-1 md:grid-cols-2',
          )}
        >
          {cards.map((card) => {
            // A clock a little behind the server never reads as "in 5 seconds".
            const updatedMs = card.latestUpdateAt
              ? Math.min(Date.parse(card.latestUpdateAt), now.getTime())
              : null;
            return (
              <div
                key={card.person.id}
                className="flex h-full min-w-0 flex-col"
              >
                <CoreContributorOverviewCard
                  card={card}
                  href={spaceCoreContributorDetailHref(
                    lang,
                    spaceSlug,
                    card.person.slug,
                  )}
                  lastUpdateLabel={
                    updatedMs == null
                      ? null
                      : t('coreContributorsLastUpdate', {
                          when: format.relativeTime(new Date(updatedMs), now),
                        })
                  }
                />
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
