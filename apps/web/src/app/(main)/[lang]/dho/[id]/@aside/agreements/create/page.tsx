import {
  CreateAgreementForm,
  ProposalOverlayShell,
} from '@hypha-platform/epics';
import { Locale } from '@hypha-platform/i18n';
import { getDhoPathAgreements } from '../../../@tab/agreements/constants';
import { PATH_SELECT_CREATE_ACTION } from '@web/app/constants';
import { findSpaceShellBySlug } from '@hypha-platform/core/server';
import { db } from '@hypha-platform/storage-postgres';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

type PageProps = {
  params: Promise<{ lang: Locale; id: string }>;
};

export default async function CreateAgreementPage({ params }: PageProps) {
  const tAgreementFlow = await getTranslations('AgreementFlow');
  const tModalAside = await getTranslations('ModalAside');
  const { lang, id } = await params;

  // TODO: implement authorization
  const spaceFromDb = await findSpaceShellBySlug({ slug: id }, { db });

  if (!spaceFromDb) notFound();

  const spaceId = spaceFromDb.id;
  const web3SpaceId = spaceFromDb.web3SpaceId;
  const successfulUrl = getDhoPathAgreements(lang as Locale, id);

  return (
    <ProposalOverlayShell>
      <CreateAgreementForm
        successfulUrl={successfulUrl}
        backUrl={`${successfulUrl}${PATH_SELECT_CREATE_ACTION}`}
        spaceId={spaceId}
        web3SpaceId={web3SpaceId}
        label={tAgreementFlow('labels.collectiveAgreement')}
        stickyHeaderTitle={tModalAside('createProposal')}
      />
    </ProposalOverlayShell>
  );
}
