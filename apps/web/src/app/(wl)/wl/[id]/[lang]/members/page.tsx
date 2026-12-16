import { POLL } from '@hypha-platform/core/client';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import {
  MembersSection,
  namedSpaceScreen,
  SpaceTabAccessWrapper,
} from '@hypha-platform/epics';

import { useMembers } from '@web/hooks/use-members';
import { TabScreenTitle } from '@web/app/(main)/[lang]/dho/[id]/@tab/_components/tab-screen-title';
import {
  getWhiteLabelSpace,
  type WhiteLabelPageProps,
} from '../../../../_lib/space';

export default async function WhiteLabelMembersPage(
  props: WhiteLabelPageProps,
) {
  const { id: slug, lang } = await props.params;
  const tCommon = await getTranslations('Common');
  const space = await getWhiteLabelSpace(slug);
  const web3SpaceId = space.web3SpaceId;
  if (web3SpaceId == null) notFound();

  return (
    <SpaceTabAccessWrapper spaceId={web3SpaceId} spaceSlug={slug}>
      <div className="flex flex-col gap-4 py-4">
        <TabScreenTitle
          title={namedSpaceScreen(
            'members',
            tCommon('Members'),
            space.screenLayout,
            lang,
          )}
          count={space.memberCount ?? null}
          lang={lang}
        />
        {/* Person pages are not served here: the link opens the full app. */}
        <MembersSection
          basePath={`/${lang}/dho/${slug}/members/person`}
          useMembers={useMembers}
          spaceSlug={slug}
          refreshInterval={POLL.BACKGROUND}
        />
      </div>
    </SpaceTabAccessWrapper>
  );
}
