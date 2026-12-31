'use client';

import { coreContributorDisplayName } from '@hypha-platform/core/client';
import { Button } from '@hypha-platform/ui';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { PersonAvatar } from '../../people/components/person-avatar';
import { useSpaceCoreContributorByDocumentId } from '../hooks/use-space-core-contributors';
import { CoreContributorRoleFields } from './core-contributor-role-details';

export function ProposalCoreContributorData({
  spaceSlug,
  documentId,
}: {
  spaceSlug?: string;
  documentId?: number;
}) {
  const t = useTranslations('CoreContributor');
  const locale = useLocale();
  const { role, isLoading, error, refresh } =
    useSpaceCoreContributorByDocumentId({
      spaceSlug,
      documentId,
    });

  if (!documentId) return null;
  if (isLoading) {
    return <div className="h-24 w-full bg-muted" aria-hidden />;
  }
  if (error && !role) {
    return (
      <div className="flex flex-col gap-3" role="alert">
        <p className="text-2 text-neutral-11">{t('loadError')}</p>
        <Button
          type="button"
          variant="outline"
          className="w-fit"
          onClick={() => void refresh()}
        >
          {t('retry')}
        </Button>
      </div>
    );
  }
  if (!role) return null;

  const name = coreContributorDisplayName(role.person);
  const profileHref = role.person.slug
    ? `/${locale}/profile/${encodeURIComponent(role.person.slug)}`
    : null;

  return (
    <section className="flex flex-col gap-4">
      <h3 className="text-2 font-medium text-foreground">
        {t('proposalRole')}
      </h3>
      <div className="flex flex-col gap-1">
        <p className="text-1 text-neutral-11">{t('nominee')}</p>
        {profileHref ? (
          <Link
            href={profileHref}
            className="flex min-w-0 items-center gap-3 text-foreground hover:underline"
          >
            <PersonAvatar
              size="md"
              shape="circle"
              showPresence={false}
              avatarSrc={role.person.avatarUrl ?? undefined}
              userName={name}
              personId={role.person.id}
            />
            <span className="truncate text-2 font-medium">{name}</span>
          </Link>
        ) : (
          <div className="flex min-w-0 items-center gap-3">
            <PersonAvatar
              size="md"
              shape="circle"
              showPresence={false}
              avatarSrc={role.person.avatarUrl ?? undefined}
              userName={name}
              personId={role.person.id}
            />
            <span className="truncate text-2 font-medium">{name}</span>
          </div>
        )}
      </div>
      <CoreContributorRoleFields role={role} />
    </section>
  );
}
