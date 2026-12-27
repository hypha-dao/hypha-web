'use client';

import { useTranslations } from 'next-intl';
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
  const { role, isLoading } = useSpaceCoreContributorByDocumentId({
    spaceSlug,
    documentId,
  });

  if (!documentId) return null;
  if (isLoading) {
    return <div className="h-24 w-full bg-muted" aria-hidden />;
  }
  if (!role) return null;

  return (
    <section className="flex flex-col gap-4">
      <h3 className="text-2 font-medium text-foreground">
        {t('proposalRole')}
      </h3>
      <CoreContributorRoleFields role={role} />
    </section>
  );
}
