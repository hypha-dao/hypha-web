import {
  CreateCoreContributorForm,
  ProposalOverlayShell,
} from '@hypha-platform/epics';
import { Locale } from '@hypha-platform/i18n';
import { getDhoPathAgreements } from '../../../../@tab/agreements/constants';
import { Plugin } from '../../../../_components/plugins';
import { notFound } from 'next/navigation';
import { PATH_SELECT_CREATE_ACTION } from '@web/app/constants';
import { getSpaceShell } from '@web/lib/space-shell';

type PageProps = {
  params: Promise<{ lang: Locale; id: string }>;
};

export default async function CreateCoreContributorPage({ params }: PageProps) {
  const { lang, id } = await params;
  const spaceFromDb = await getSpaceShell(id);

  if (!spaceFromDb) notFound();
  const { id: spaceId, web3SpaceId, slug: spaceSlug } = spaceFromDb;
  const successfulUrl = getDhoPathAgreements(lang as Locale, id);

  return (
    <ProposalOverlayShell>
      <CreateCoreContributorForm
        successfulUrl={successfulUrl}
        backUrl={`${successfulUrl}${PATH_SELECT_CREATE_ACTION}`}
        spaceId={spaceId}
        web3SpaceId={web3SpaceId}
        plugin={<Plugin name="core-contributor" spaceSlug={spaceSlug} />}
      />
    </ProposalOverlayShell>
  );
}
