'use client';

import {
  coreContributorDisplayName,
  type CoreContributorUpdateRecord,
} from '@hypha-platform/core/client';
import { Button } from '@hypha-platform/ui';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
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
}: {
  spaceSlug: string;
  personSlug: string;
}) {
  const t = useTranslations('CoreContributor');
  const locale = useLocale();
  const { detail, isLoading, error, refresh } = useSpaceCoreContributorDetail({
    spaceSlug,
    personSlug,
  });
  const home = `/${locale}/dho/${spaceSlug}`;
  const activeRoles = (detail?.roles ?? []).filter(
    (role) => role.status === 'active',
  );
  const otherRoles = (detail?.roles ?? []).filter(
    (role) => role.status !== 'active',
  );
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
          <Link href={home}>{t('backToOverview')}</Link>
        </Button>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="flex flex-col gap-4 py-4">
        <p className="text-2 text-neutral-11">{t('notFound')}</p>
        <Button asChild variant="outline" className="w-fit">
          <Link href={home}>{t('backToOverview')}</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex w-full min-w-0 flex-col gap-6 py-4">
      <Button asChild variant="ghost" className="w-fit px-0">
        <Link href={home} className="inline-flex items-center gap-2">
          <ArrowLeft className="size-4" strokeWidth={1.5} />
          {t('backToOverview')}
        </Link>
      </Button>
      <CoreContributorPersonHeader person={detail.person} />
      <p className="text-2 text-neutral-11">
        {t('detailIntro', {
          name: coreContributorDisplayName(detail.person),
        })}
      </p>
      {activeRoles.length === 0 && otherRoles.length === 0 ? (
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
      {otherRoles.map((role) => (
        <section
          key={role.id}
          className="flex flex-col gap-5 border border-border bg-background p-5 sm:p-6"
        >
          <p className="text-1 font-medium text-neutral-11">
            {t(`statuses.${role.status}`)}
          </p>
          <CoreContributorRoleFields role={role} />
        </section>
      ))}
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
