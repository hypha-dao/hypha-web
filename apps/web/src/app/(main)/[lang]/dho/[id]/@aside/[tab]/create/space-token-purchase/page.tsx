import {
  ProposalOverlayShell,
  SpaceTokenPurchaseForm,
  SpaceTokenPurchasePlugin,
} from '@hypha-platform/epics';
import { Locale } from '@hypha-platform/i18n';
import { notFound } from 'next/navigation';
import { PATH_SELECT_SETTINGS_ACTION } from '@web/app/constants';
import { getDhoPathAgreements } from '../../../../@tab/agreements/constants';
import { findSpaceShellBySlug } from '@hypha-platform/core/server';
import { db } from '@hypha-platform/storage-postgres';
type PageProps = {
  params: Promise<{ lang: Locale; id: string; tab: string }>;
  searchParams: Promise<{ hideBack?: string }>;
};

export default async function SpaceTokenPurchasePage({
  params,
  searchParams,
}: PageProps) {
  const { lang, id, tab } = await params;
  const { hideBack = 'false' } = await searchParams;
  const hideBackUrl = hideBack?.toLowerCase?.() === 'true';

  const spaceFromDb = await findSpaceShellBySlug({ slug: id }, { db });

  if (!spaceFromDb) notFound();

  const { id: spaceId, web3SpaceId, slug } = spaceFromDb;

  const successfulUrl = getDhoPathAgreements(lang, id);
  const closeUrl = `/${lang}/dho/${id}/${tab}`;
  const backUrl = hideBackUrl
    ? undefined
    : `${closeUrl}${PATH_SELECT_SETTINGS_ACTION}`;

  return (
    <ProposalOverlayShell>
      <SpaceTokenPurchaseForm
        spaceId={spaceId}
        web3SpaceId={web3SpaceId}
        successfulUrl={successfulUrl}
        backUrl={backUrl}
        closeUrl={closeUrl}
        plugin={
          <SpaceTokenPurchasePlugin
            spaceSlug={slug}
            spaceId={spaceId}
            web3SpaceId={web3SpaceId}
          />
        }
      />
    </ProposalOverlayShell>
  );
}
