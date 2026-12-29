'use client';

import Link from 'next/link';
import { UsersRound } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  countPastCoreContributorRoles,
  groupActiveCoreContributorsByPerson,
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
  OverviewSectionHeader,
} from './overview-ops-chrome';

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
  const contributors = overview?.contributors ?? [];
  const cards = groupActiveCoreContributorsByPerson(contributors);
  const pastCount = countPastCoreContributorRoles(contributors);
  useOverviewOpeningHold('overview-core-contributors', isLoading);
  const createHref = spaceCoreContributorCreateHref(lang, spaceSlug);

  return (
    <section className="flex min-w-0 flex-col gap-5">
      <OverviewSectionHeader
        icon={UsersRound}
        title={title ?? t('coreContributorsTitle')}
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
          {cards.map((card) => (
            <div key={card.person.id} className="flex h-full min-w-0 flex-col">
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
        </div>
      )}
      {!isLoading && !error && pastCount > 0 ? (
        <Link
          href={spaceCoreContributorsHref(lang, spaceSlug, 'past')}
          className="w-fit text-1 text-neutral-11 hover:text-foreground"
          data-testid="core-contributors-past-link"
        >
          {t('coreContributorsPastRoles', { count: pastCount })}
        </Link>
      ) : null}
    </section>
  );
}
