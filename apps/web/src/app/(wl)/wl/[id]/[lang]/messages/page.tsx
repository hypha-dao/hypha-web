import { getTranslations } from 'next-intl/server';
import { namedSpaceScreen, SpaceTabAccessWrapper } from '@hypha-platform/epics';

import { TabScreenTitle } from '@web/app/(main)/[lang]/dho/[id]/@tab/_components/tab-screen-title';
import {
  getWhiteLabelSpace,
  type WhiteLabelPageProps,
} from '../../../../_lib/space';
import { WhiteLabelMessagesScreen } from './messages-screen-client';

/**
 * The Space's Messages screen: the visitor's conversations in this Space (its
 * channels, item discussions, direct messages and groups), as on the main
 * app. A conversation opens in the right-hand panel of the host shell.
 */
export default async function WhiteLabelMessagesPage(
  props: WhiteLabelPageProps,
) {
  const { id: slug, lang } = await props.params;
  const space = await getWhiteLabelSpace(slug);
  const t = await getTranslations('Navigation');

  return (
    <SpaceTabAccessWrapper
      spaceId={space.web3SpaceId ?? undefined}
      spaceSlug={slug}
    >
      <div className="flex flex-col gap-4 py-4">
        <TabScreenTitle
          title={namedSpaceScreen(
            'messages',
            t('chat'),
            space.screenLayout,
            lang,
          )}
        />
        <WhiteLabelMessagesScreen spaceSlug={slug} />
      </div>
    </SpaceTabAccessWrapper>
  );
}
