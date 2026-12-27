'use client';

import Link from 'next/link';
import { ArrowRight, UsersRound } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  coreContributorDisplayName,
  groupActiveCoreContributorsByPerson,
  spaceCoreContributorCreateHref,
  spaceCoreContributorDetailHref,
  type CoreContributorPersonCard,
} from '@hypha-platform/core/client';
import { PersonAvatar, useSpaceCoreContributors } from '@hypha-platform/epics';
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

export function CoreContributorOverviewCard({
  card,
  href,
}: {
  card: CoreContributorPersonCard;
  href: string;
}) {
  const t = useTranslations('OverviewOps');
  const name = coreContributorDisplayName(card.person);
  const roleTitles = card.roles.map((role) => role.roleTitle).join(', ');

  return (
    <Link
      href={href}
      className="flex h-full min-w-0 flex-col gap-4 border border-border bg-background p-5 sm:p-6 hover:border-foreground/30"
    >
      <div className="flex min-w-0 items-center gap-3">
        <PersonAvatar
          size="md"
          shape="circle"
          showPresence={false}
          avatarSrc={card.person.avatarUrl ?? undefined}
          userName={name}
          personId={card.person.id}
        />
        <div className="min-w-0">
          <h3
            className="truncate text-[17px] font-medium leading-snug text-foreground"
            style={{ fontFamily: 'var(--font-family-heading)' }}
          >
            {name}
          </h3>
          <p className="line-clamp-2 text-[13px] text-neutral-11">
            {roleTitles}
          </p>
        </div>
      </div>
      <div className="mt-auto flex min-w-0 items-center justify-end gap-2 border-t border-border pt-4">
        <span className="inline-flex shrink-0 items-center gap-1 text-1 text-neutral-11">
          {t('coreContributorsOpen')}
          <ArrowRight className="size-3.5" strokeWidth={1.5} aria-hidden />
        </span>
      </div>
    </Link>
  );
}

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
  const cards = groupActiveCoreContributorsByPerson(
    overview?.contributors ?? [],
  );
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
    </section>
  );
}
