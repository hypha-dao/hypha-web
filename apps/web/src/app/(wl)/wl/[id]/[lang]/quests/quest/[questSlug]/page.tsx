import { notFound } from 'next/navigation';
import { SpaceTabAccessWrapper } from '@hypha-platform/epics';

import { servedQuestSlug } from '@web/lib/white-label/quest';

import { WhiteLabelQuestDetail } from '../../quest-detail-client';

type PageProps = {
  params: Promise<{ id: string; lang: string; questSlug: string }>;
};

/**
 * One quest, Overview: a nested page as in the main app (the quest screen is a
 * full page with its own tabs, not an aside). Edit controls appear only on a
 * host with login whose client enabled `quest`, and "Open discussion" only
 * where the chat engine runs (see `SpaceQuestDetail`). `new` is the create
 * page, not served. The data comes from the Space's quest route, which
 * checks access and finds the quest among this Space's quests only.
 */
export default async function WhiteLabelQuestPage(props: PageProps) {
  const { id: slug, questSlug: raw } = await props.params;
  const questSlug = servedQuestSlug(raw);
  if (!questSlug) notFound();

  return (
    <SpaceTabAccessWrapper spaceSlug={slug}>
      <div className="w-full min-w-0 py-4">
        <WhiteLabelQuestDetail
          spaceSlug={slug}
          questSlug={questSlug}
          tab="overview"
        />
      </div>
    </SpaceTabAccessWrapper>
  );
}
