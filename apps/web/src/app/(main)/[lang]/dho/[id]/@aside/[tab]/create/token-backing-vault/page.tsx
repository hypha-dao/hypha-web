import {
  CreateProposalTokenBackingVaultForm,
  ProposalOverlayShell,
} from '@hypha-platform/epics';
import { Locale } from '@hypha-platform/i18n';
import { notFound } from 'next/navigation';
import { PATH_SELECT_SETTINGS_ACTION } from '@web/app/constants';
import { getDhoPathAgreements } from '../../../../@tab/agreements/constants';
import { findSpaceShellBySlug } from '@hypha-platform/core/server';
import { db } from '@hypha-platform/storage-postgres';
import { getAllSpaces } from '@hypha-platform/core/server';
import { findAllPeopleWithoutPagination } from '@hypha-platform/core/server';
import { Person, Space } from '@hypha-platform/core/client';
import { Plugin } from '../../../../_components/plugins';
type PageProps = {
  params: Promise<{ lang: Locale; id: string; tab: string }>;
  searchParams: Promise<{ hideBack?: string }>;
};

export default async function TokenBackingVaultPage({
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

  let spaces: Space[] = [];
  const people: Person[] = await findAllPeopleWithoutPagination({ db });
  const filteredPeople = people.filter(
    (person) => person.address && person.address.trim() !== '',
  );

  try {
    spaces = await getAllSpaces({
      parentOnly: false,
      omitSandbox: false,
    });
  } catch (err) {
    console.error('Failed to fetch spaces:', err);
  }

  const filteredSpaces = spaces?.filter(
    (space) =>
      space?.address && space.address.trim() !== '' && space.id !== spaceId,
  );

  return (
    <ProposalOverlayShell>
      <CreateProposalTokenBackingVaultForm
        spaceId={spaceId}
        web3SpaceId={web3SpaceId}
        successfulUrl={successfulUrl}
        backUrl={backUrl}
        closeUrl={closeUrl}
        plugin={
          <Plugin
            name="token-backing-vault"
            spaceSlug={slug}
            spaces={filteredSpaces}
            members={filteredPeople}
          />
        }
      />
    </ProposalOverlayShell>
  );
}
