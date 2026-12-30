'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import {
  coreContributorDisplayName,
  type CoreContributorPersonCard as CoreContributorPersonCardModel,
  type CoreContributorRecord,
} from '@hypha-platform/core/client';
import { LOCAL_DATE_SHORT_FORMAT_OPTIONS } from '@hypha-platform/ui-utils';
import { PersonAvatar } from '../../people/components/person-avatar';

const ENDED_TAG_CLASS =
  'shrink-0 text-[11px] font-semibold uppercase tracking-[0.06em] text-neutral-11';

function formatRoleTerm(
  role: CoreContributorRecord,
  format: ReturnType<typeof useFormatter>,
  pending: string,
  range: (values: { start: string; end: string }) => string,
): string {
  const startsAt = role.startsAt ? new Date(role.startsAt) : null;
  const endsAt = role.endsAt ? new Date(role.endsAt) : null;
  if (
    startsAt &&
    endsAt &&
    !Number.isNaN(startsAt.getTime()) &&
    !Number.isNaN(endsAt.getTime())
  ) {
    return range({
      start: format.dateTime(startsAt, LOCAL_DATE_SHORT_FORMAT_OPTIONS),
      end: format.dateTime(endsAt, LOCAL_DATE_SHORT_FORMAT_OPTIONS),
    });
  }
  return pending;
}

export function CoreContributorOverviewCard({
  card,
  href,
  lastUpdateLabel,
}: {
  card: CoreContributorPersonCardModel;
  href: string;
  /** Overview widget only, e.g. "Last update 2 hours ago". Left out when empty. */
  lastUpdateLabel?: string | null;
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
      <div className="mt-auto flex min-w-0 items-center gap-2 border-t border-border pt-4">
        {lastUpdateLabel ? (
          <span
            className="min-w-0 truncate text-1 text-neutral-11"
            data-testid="core-contributor-last-update"
          >
            {lastUpdateLabel}
          </span>
        ) : null}
        <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-1 text-neutral-11">
          {t('coreContributorsOpen')}
          <ArrowRight className="size-3.5" strokeWidth={1.5} aria-hidden />
        </span>
      </div>
    </Link>
  );
}

export function CoreContributorPastCard({
  card,
  href,
}: {
  card: CoreContributorPersonCardModel;
  href: string;
}) {
  const t = useTranslations('CoreContributor');
  const format = useFormatter();
  const name = coreContributorDisplayName(card.person);

  return (
    <Link
      href={href}
      className="flex h-full min-w-0 flex-col gap-4 border border-border bg-background p-5 sm:p-6 hover:border-foreground/30"
      data-testid="core-contributor-past-card"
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
        <h3
          className="min-w-0 truncate text-[17px] font-medium leading-snug text-foreground"
          style={{ fontFamily: 'var(--font-family-heading)' }}
        >
          {name}
        </h3>
      </div>
      <ul className="flex flex-col gap-3">
        {card.roles.map((role) => (
          <li
            key={role.id}
            className="flex min-w-0 flex-col gap-1 border-t border-border pt-3 first:border-t-0 first:pt-0"
          >
            <div className="flex min-w-0 items-start justify-between gap-2">
              <p className="min-w-0 text-[13px] text-foreground">
                {role.roleTitle}
              </p>
              <span
                className={ENDED_TAG_CLASS}
                data-testid="core-contributor-ended-tag"
              >
                {t('statuses.expired')}
              </span>
            </div>
            <p className="text-1 text-neutral-11">
              {formatRoleTerm(role, format, t('termPending'), (values) =>
                t('termRange', values),
              )}
            </p>
          </li>
        ))}
      </ul>
    </Link>
  );
}
