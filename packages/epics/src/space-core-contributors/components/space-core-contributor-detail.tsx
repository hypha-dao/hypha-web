'use client';

import {
  CORE_CONTRIBUTOR_DETAIL_DEFAULT_ORIGIN,
  coreContributorDisplayName,
  sortCoreContributorRolesForHistory,
  spaceCoreContributorDetailBackHref,
  type CoreContributorDetailOrigin,
  type CoreContributorRecord,
  type CoreContributorUpdateRecord,
} from '@hypha-platform/core/client';
import { Button } from '@hypha-platform/ui';
import { LOCAL_DATE_SHORT_FORMAT_OPTIONS } from '@hypha-platform/ui-utils';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { useSpaceCoreContributorDetail } from '../hooks/use-space-core-contributors';
import { CoreContributorActivityCard } from './core-contributor-activity-card';
import {
  CoreContributorPersonHeader,
  CoreContributorRoleFields,
} from './core-contributor-role-details';

const LABEL_CLASS =
  'text-[11px] font-semibold uppercase tracking-[0.06em] text-neutral-11';

function dayGroupLabel(
  iso: string,
  locale: string,
  labels: { today: string; yesterday: string },
): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return labels.today;
  const today = new Date();
  const startOf = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOf(today) - startOf(date)) / 86_400_000);
  if (diffDays <= 0) return labels.today;
  if (diffDays === 1) return labels.yesterday;
  return date
    .toLocaleDateString(locale, { month: 'short', day: 'numeric' })
    .toUpperCase();
}

function formatHistoryTerm(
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

function groupUpdatesByDay(
  updates: readonly CoreContributorUpdateRecord[],
  locale: string,
  labels: { today: string; yesterday: string },
): Array<{ label: string; items: CoreContributorUpdateRecord[] }> {
  const sorted = [...updates].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
  const out: Array<{ label: string; items: CoreContributorUpdateRecord[] }> =
    [];
  for (const item of sorted) {
    const label = dayGroupLabel(item.createdAt, locale, labels);
    const last = out[out.length - 1];
    if (last && last.label === label) {
      last.items.push(item);
    } else {
      out.push({ label, items: [item] });
    }
  }
  return out;
}

export function SpaceCoreContributorDetail({
  spaceSlug,
  personSlug,
  origin = CORE_CONTRIBUTOR_DETAIL_DEFAULT_ORIGIN,
}: {
  spaceSlug: string;
  personSlug: string;
  /** Where the page was opened from. Left out, it is the space overview. */
  origin?: CoreContributorDetailOrigin;
}) {
  const t = useTranslations('CoreContributor');
  const locale = useLocale();
  const format = useFormatter();
  const { detail, isLoading, error, refresh } = useSpaceCoreContributorDetail({
    spaceSlug,
    personSlug,
  });
  const home = `/${locale}/dho/${spaceSlug}`;
  // Back leads where the visit began: the full list on the tab that was
  // open, or the space overview for the widget and for any other way in.
  const backHref = spaceCoreContributorDetailBackHref(
    locale,
    spaceSlug,
    origin,
  );
  const backLabel =
    origin.from === 'list' ? t('backToList') : t('backToOverview');
  const activeRoles = (detail?.roles ?? []).filter(
    (role) => role.status === 'active',
  );
  const roleHistory = sortCoreContributorRolesForHistory(detail?.roles ?? []);
  const activityGroups = useMemo(
    () =>
      groupUpdatesByDay(detail?.updates ?? [], locale, {
        today: t('activity.today'),
        yesterday: t('activity.yesterday'),
      }),
    [detail?.updates, locale, t],
  );

  if (isLoading) {
    return (
      <div className="flex flex-col gap-4 py-4">
        <div className="h-8 w-48 bg-muted" />
        <div className="h-24 w-full bg-muted" />
      </div>
    );
  }

  if (error && !detail) {
    return (
      <div className="flex flex-col gap-4 py-4" role="alert">
        <p className="text-2 text-neutral-11">{t('loadError')}</p>
        <Button
          type="button"
          variant="outline"
          className="w-fit"
          onClick={() => void refresh()}
        >
          {t('retry')}
        </Button>
        <Button asChild variant="outline" className="w-fit">
          <Link href={backHref}>{backLabel}</Link>
        </Button>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="flex flex-col gap-4 py-4">
        <p className="text-2 text-neutral-11">{t('notFound')}</p>
        <Button asChild variant="outline" className="w-fit">
          <Link href={backHref}>{backLabel}</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex w-full min-w-0 flex-col gap-6 py-4">
      <Button asChild variant="ghost" className="w-fit px-0">
        <Link href={backHref} className="inline-flex items-center gap-2">
          <ArrowLeft className="size-4" strokeWidth={1.5} />
          {backLabel}
        </Link>
      </Button>
      <CoreContributorPersonHeader person={detail.person} />
      {activeRoles.length > 0 ? (
        <p className="text-2 text-neutral-11">
          {t('detailIntro', {
            name: coreContributorDisplayName(detail.person),
          })}
        </p>
      ) : null}
      {activeRoles.length === 0 && roleHistory.length === 0 ? (
        <p className="text-2 text-neutral-11">{t('noRoles')}</p>
      ) : null}
      {activeRoles.map((role) => (
        <section
          key={role.id}
          className="flex flex-col gap-5 border border-border bg-background p-5 sm:p-6"
        >
          <CoreContributorRoleFields role={role} />
          {role.documentSlug ? (
            <Link
              href={`${home}/agreements/proposal/${encodeURIComponent(
                role.documentSlug,
              )}`}
              className="text-1 text-neutral-11 hover:text-foreground"
            >
              {t('viewProposal')}
            </Link>
          ) : null}
        </section>
      ))}
      {roleHistory.length > 0 ? (
        <section
          className="flex flex-col gap-3"
          data-testid="core-contributor-role-history"
        >
          <h2 className={LABEL_CLASS}>{t('roleHistory')}</h2>
          <ol className="flex flex-col border-l border-border">
            {roleHistory.map((role) => (
              <li
                key={role.id}
                className="relative flex flex-col gap-1 py-3 pl-4 first:pt-0 last:pb-0"
              >
                <span
                  className="absolute top-4 left-[-4px] size-2 bg-neutral-8"
                  aria-hidden
                />
                <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <p className="text-2 font-medium text-foreground">
                    {role.roleTitle}
                  </p>
                  <span className={LABEL_CLASS}>
                    {t(`statuses.${role.status}`)}
                  </span>
                </div>
                <p className="text-1 text-neutral-11">
                  {formatHistoryTerm(role, format, t('termPending'), (values) =>
                    t('termRange', values),
                  )}
                </p>
                {role.status !== 'active' ? (
                  <details
                    className="group"
                    data-testid="core-contributor-role-details"
                  >
                    <summary className="flex w-fit cursor-pointer list-none items-center gap-1 py-1 pr-1 text-1 text-neutral-11 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                      <ChevronRight
                        className="size-3.5 shrink-0 transition-transform duration-150 group-open:rotate-90"
                        strokeWidth={1.5}
                        aria-hidden
                      />
                      <span className="group-open:hidden">
                        {t('showDetails')}
                      </span>
                      <span className="hidden group-open:inline">
                        {t('hideDetails')}
                      </span>
                    </summary>
                    <div className="mt-2 flex flex-col gap-5 border border-border bg-background p-5 sm:p-6">
                      <CoreContributorRoleFields role={role} />
                      {role.documentSlug ? (
                        <Link
                          href={`${home}/agreements/proposal/${encodeURIComponent(
                            role.documentSlug,
                          )}`}
                          className="text-1 text-neutral-11 hover:text-foreground"
                        >
                          {t('viewProposal')}
                        </Link>
                      ) : null}
                    </div>
                  </details>
                ) : null}
              </li>
            ))}
          </ol>
        </section>
      ) : null}
      <section
        className="flex flex-col gap-3"
        data-testid="core-contributor-activity"
      >
        <h2 className={LABEL_CLASS}>{t('activity.title')}</h2>
        {activityGroups.length === 0 ? (
          <div className="border border-dashed border-border bg-background-2 px-6 py-10 text-center text-sm text-neutral-11">
            {t('activity.empty')}
          </div>
        ) : (
          activityGroups.map((group) => (
            <section key={group.label} className="space-y-2">
              <p className={LABEL_CLASS}>{group.label}</p>
              <div className="divide-y divide-border border border-border bg-background">
                {group.items.map((item) => (
                  <CoreContributorActivityCard key={item.id} update={item} />
                ))}
              </div>
            </section>
          ))
        )}
      </section>
    </div>
  );
}
