import { POLL } from '@hypha-platform/core/client';
import { Locale } from '@hypha-platform/i18n';
import {
  MembersSection,
  namedSpaceScreen,
  SpaceTabAccessWrapper,
} from '@hypha-platform/epics';
import { getSpaceShell } from '@web/lib/space-shell';
import { SpaceScreenCount } from '../_components/space-screen-count';
import { getTranslations } from 'next-intl/server';

import { useMembers } from '@web/hooks/use-members';

import { getDhoPathMembers } from './constants';
import { TabScreenTitle } from '../_components/tab-screen-title';

type PageProps = {
  params: Promise<{ lang: Locale; id: string }>;
};

export default async function MembershipPage(props: PageProps) {
  const params = await props.params;
  const tCommon = await getTranslations('Common');

  const { lang, id } = params;

  const spaceFromDb = await getSpaceShell(id);
  const web3SpaceId = spaceFromDb?.web3SpaceId;

  const basePath = getDhoPathMembers(lang as Locale, id as string);

  return (
    <SpaceTabAccessWrapper spaceId={web3SpaceId as number} spaceSlug={id}>
      <div className="flex flex-col gap-4 py-4">
        <TabScreenTitle
          title={namedSpaceScreen(
            'members',
            tCommon('Members'),
            spaceFromDb?.screenLayout,
            lang,
          )}
          lang={lang}
          trailing={
            <SpaceScreenCount slug={id} field="memberCount" lang={lang} />
          }
        />
        <MembersSection
          basePath={`${basePath}/person`}
          useMembers={useMembers}
          spaceSlug={id}
          refreshInterval={POLL.BACKGROUND}
        />
      </div>
    </SpaceTabAccessWrapper>
  );
}
