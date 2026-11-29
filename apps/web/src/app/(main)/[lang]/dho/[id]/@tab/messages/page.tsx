import { SpaceTabAccessWrapper } from '@hypha-platform/epics';
import { findSpaceBySlug } from '@hypha-platform/core/server';
import { Locale } from '@hypha-platform/i18n';
import { db } from '@hypha-platform/storage-postgres';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';

import { TabScreenTitle } from '../_components/tab-screen-title';
import { SpaceMessagesScreen } from './space-messages-screen';

type PageProps = {
  params: Promise<{ lang: Locale; id: string }>;
};

export default async function SpaceMessagesPage(props: PageProps) {
  const params = await props.params;
  const { lang, id } = params;
  const spaceFromDb = await findSpaceBySlug({ slug: id }, { db });
  if (!spaceFromDb) notFound();
  const t = await getTranslations('Navigation');

  return (
    <SpaceTabAccessWrapper
      spaceId={spaceFromDb.web3SpaceId ?? undefined}
      spaceSlug={id}
    >
      <div className="flex flex-col gap-4 py-4">
        <TabScreenTitle title={t('chat')} />
        <SpaceMessagesScreen spaceSlug={id} />
      </div>
    </SpaceTabAccessWrapper>
  );
}
