import { Locale } from '@hypha-platform/i18n';
import { SpaceTabAccessWrapper } from '@hypha-platform/epics';
import { getSpaceShell } from '@web/lib/space-shell';
import { notFound } from 'next/navigation';
import { RewardsMainPanel } from '../../_components/rewards-main-panel';

type PageProps = {
  params: Promise<{ lang: Locale; id: string }>;
};

export default async function RewardsPage(props: PageProps) {
  const params = await props.params;
  const { lang, id } = params;
  const spaceFromDb = await getSpaceShell(id);
  const web3SpaceId = spaceFromDb?.web3SpaceId;

  if (!spaceFromDb || web3SpaceId == null) {
    return notFound();
  }

  return (
    <SpaceTabAccessWrapper spaceId={web3SpaceId} spaceSlug={id}>
      <RewardsMainPanel lang={lang} spaceSlug={id} web3SpaceId={web3SpaceId} />
    </SpaceTabAccessWrapper>
  );
}
