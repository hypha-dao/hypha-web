'use client';

import { coreContributorDisplayName } from '@hypha-platform/core/client';
import { Button } from '@hypha-platform/ui';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useSpaceCoreContributorDetail } from '../hooks/use-space-core-contributors';
import {
  CoreContributorPersonHeader,
  CoreContributorRoleFields,
} from './core-contributor-role-details';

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
    </div>
  );
}
