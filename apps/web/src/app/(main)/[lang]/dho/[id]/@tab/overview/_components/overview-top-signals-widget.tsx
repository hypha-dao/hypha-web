'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import {
  stripMarkdownToPlain,
  useFindCoherences,
  useMe,
  type Coherence,
} from '@hypha-platform/core/client';
import {
  getSignalPath,
  SignalCategoryTag,
  SignalUpvoteControl,
  SPACE_SECTION_NAV_ICONS,
} from '@hypha-platform/epics';
import { Button } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import type { Locale } from '@hypha-platform/i18n';
import { useMembers } from '@web/hooks/use-members';

import { selectTopSignalsLast7Days, stampOf } from './overview-ops-helpers';
import {
  OVERVIEW_SECTION_HEADING_ICON,
  OVERVIEW_SECTION_TITLE,
  OverviewEmptyState,
  OverviewQuiet,
  OverviewRowsSkeleton,
  OverviewSeeMoreButton,
} from './overview-ops-chrome';

type OverviewTopSignalsWidgetProps = {
  spaceSlug: string;
  home: string;
  title?: string;
  locale: string;
  placement?: 'main' | 'rail';
};

function SignalOverviewRow({
  signal,
  href,
  refresh,
}: {
  signal: Coherence & { slug: string };
  href: string;
  refresh: () => Promise<unknown>;
}) {
  const t = useTranslations('OverviewOps');
  const format = useFormatter();
  const excerpt = stripMarkdownToPlain(signal.description ?? '');
  const createdMs = stampOf(signal.createdAt);
  const updatedMs = stampOf(signal.updatedAt);
  const comments = signal.messages ?? 0;
  const showUpdated = updatedMs > 0 && updatedMs > createdMs;

  return (
    <Link
      href={href}
      className="flex min-w-0 flex-col gap-3 border border-border bg-background p-5 hover:bg-foreground/[0.02] sm:p-6"
    >
      <SignalCategoryTag type={signal.type} withLabel />
      <p className="text-2 font-medium text-foreground">{signal.title}</p>
      {excerpt ? (
        <p className="line-clamp-2 text-1 text-neutral-11">{excerpt}</p>
      ) : null}
      <div
        className={cn(
          'mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2',
        )}
      >
        <div
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <SignalUpvoteControl
            slug={signal.slug}
            upvotes={signal.upvotes}
            refresh={async () => {
              await refresh();
            }}
          />
        </div>
        {createdMs > 0 ? (
          <span className="text-1 text-neutral-11">
            {t('topSignalsCreated', {
              when: format.relativeTime(new Date(createdMs)),
            })}
          </span>
        ) : null}
        {showUpdated ? (
          <span className="text-1 text-neutral-11">
            {t('topSignalsUpdated', {
              when: format.relativeTime(new Date(updatedMs)),
            })}
          </span>
        ) : null}
        <span className="text-1 text-neutral-11">
          {t('topSignalsComments', { count: comments })}
        </span>
      </div>
    </Link>
  );
}

export function OverviewTopSignalsWidget({
  spaceSlug,
  home,
  title,
  locale,
  placement = 'main',
}: OverviewTopSignalsWidgetProps) {
  const t = useTranslations('OverviewOps');
  const { person } = useMe();
  const { coherences, isLoading, error, refresh } = useFindCoherences({
    spaceSlug,
  });
  const { persons, isLoading: membersLoading } = useMembers({
    spaceSlug,
    paginationDisabled: true,
  });
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setTimeout(() => setNow(new Date()), 60_000);
    return () => window.clearTimeout(id);
  }, [now]);
  const isMember =
    !membersLoading &&
    person?.id != null &&
    (persons.data ?? []).some((member) => member.id === person.id);
  const rows = selectTopSignalsLast7Days(
    coherences ?? [],
    now.getTime(),
    2,
  ).filter((signal): signal is Coherence & { slug: string } =>
    Boolean(signal.slug),
  );
  const createHref = `${home}/coherence/new-signal`;
  const SignalsIcon = SPACE_SECTION_NAV_ICONS.coherence;

  return (
    <section className="flex min-w-0 flex-col gap-5">
      <div className="flex w-full min-w-0 flex-nowrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <SignalsIcon
            className={OVERVIEW_SECTION_HEADING_ICON}
            strokeWidth={1.5}
            aria-hidden
          />
          <h2 className={OVERVIEW_SECTION_TITLE}>
            {title ?? t('topSignalsTitle')}
          </h2>
        </div>
        <OverviewSeeMoreButton
          href={`${home}/coherence`}
          label={t('topSignalsSeeMore')}
        />
      </div>
      {isLoading ? (
        <OverviewRowsSkeleton rows={4} />
      ) : error ? (
        <OverviewQuiet>{t('topSignalsError')}</OverviewQuiet>
      ) : rows.length === 0 ? (
        <OverviewEmptyState
          layout={placement === 'rail' ? 'stack' : 'split'}
          icon={SPACE_SECTION_NAV_ICONS.coherence}
          title={t('topSignalsEmpty')}
          description={t('topSignalsEmptyBody')}
          action={
            isMember ? (
              <Button asChild size="sm" className="h-7 min-h-7 px-2.5">
                <Link href={createHref}>{t('topSignalsPost')}</Link>
              </Button>
            ) : (
              <Button
                asChild
                variant="outline"
                size="sm"
                className="h-7 min-h-7 px-2.5"
              >
                <Link href={`${home}/coherence`}>{t('topSignalsSeeMore')}</Link>
              </Button>
            )
          }
        />
      ) : (
        <ul
          className={cn(
            'flex min-w-0 flex-col gap-3',
            placement === 'rail' && 'gap-3',
          )}
        >
          {rows.map((signal) => (
            <li key={signal.slug} className="min-w-0">
              <SignalOverviewRow
                signal={signal}
                href={getSignalPath(locale as Locale, spaceSlug, signal.slug)}
                refresh={refresh}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
