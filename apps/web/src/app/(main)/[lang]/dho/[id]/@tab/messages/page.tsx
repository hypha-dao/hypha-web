import { namedSpaceScreen, SpaceTabAccessWrapper } from '@hypha-platform/epics';
import { getSpaceBySlug } from '@hypha-platform/core/server';
import { Locale } from '@hypha-platform/i18n';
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
  const spaceFromDb = await getSpaceBySlug({ slug: id });
  if (!spaceFromDb) notFound();
  const t = await getTranslations('Navigation');

  return (
    <SpaceTabAccessWrapper
      spaceId={spaceFromDb.web3SpaceId ?? undefined}
      spaceSlug={id}
    >
      <div className="flex flex-col gap-4 py-4">
        <TabScreenTitle
          title={namedSpaceScreen(
            'messages',
            t('chat'),
            spaceFromDb.screenLayout,
            lang,
          )}
        />
        <SpaceMessagesScreen spaceSlug={id} />
      </div>
    </SpaceTabAccessWrapper>
  );
}
