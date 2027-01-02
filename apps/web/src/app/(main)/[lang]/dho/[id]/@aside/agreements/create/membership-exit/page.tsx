import { findSpaceShellBySlug } from '@hypha-platform/core/server';
import {
  MembershipExitForm,
  ProposalOverlayShell,
} from '@hypha-platform/epics';
import { Locale } from '@hypha-platform/i18n';
import { db } from '@hypha-platform/storage-postgres';
import { PATH_SELECT_SETTINGS_ACTION } from '@web/app/constants';
import { notFound } from 'next/navigation';
import { Plugin } from '../../../../_components/plugins';
import { getDhoPathAgreements } from '../../../../@tab/agreements/constants';

type PageProps = {
  params: Promise<{ lang: Locale; id: string }>;
};

export default async function MembershipExitPage({ params }: PageProps) {
  const { lang, id } = await params;
  const successfulUrl = getDhoPathAgreements(lang, id);

  const spaceFromDb = await findSpaceShellBySlug({ slug: id }, { db });

  if (!spaceFromDb) notFound();

  const { id: spaceId, web3SpaceId, slug: spaceSlug } = spaceFromDb;

  return (
    <ProposalOverlayShell>
      <MembershipExitForm
        successfulUrl={successfulUrl}
        backUrl={`${successfulUrl}${PATH_SELECT_SETTINGS_ACTION}`}
        spaceId={spaceId}
        web3SpaceId={web3SpaceId}
        plugin={<Plugin name="membership-exit" spaceSlug={spaceSlug} />}
      />
    </ProposalOverlayShell>
  );
}
