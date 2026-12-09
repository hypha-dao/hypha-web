import {
  SpaceMemberWallet,
  SpaceTabAccessWrapper,
} from '@hypha-platform/epics';
import { getSpaceBySlug } from '@hypha-platform/core/server';
import { Locale } from '@hypha-platform/i18n';
import { notFound } from 'next/navigation';

type PageProps = {
  params: Promise<{ lang: Locale; id: string }>;
};

export default async function SpaceWalletPage(props: PageProps) {
  const params = await props.params;
  const { lang, id } = params;
  const spaceFromDb = await getSpaceBySlug({ slug: id });
  if (!spaceFromDb) notFound();

  return (
    <SpaceTabAccessWrapper
      spaceId={spaceFromDb.web3SpaceId ?? undefined}
      spaceSlug={id}
    >
      <div className="flex flex-col gap-4 py-4">
        <SpaceMemberWallet lang={lang} spaceSlug={id} />
      </div>
    </SpaceTabAccessWrapper>
  );
}
