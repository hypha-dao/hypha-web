import { notFound } from 'next/navigation';
import { SpaceQuestDetail, SpaceTabAccessWrapper } from '@hypha-platform/epics';

import { servedQuestSlug } from '@web/lib/white-label/quest';

type PageProps = {
  params: Promise<{ id: string; lang: string; questSlug: string }>;
};

/**
 * One quest, Overview, read-only: a nested page as in the main app (the quest
 * screen is a full page with its own tabs, not an aside). No edit controls,
 * no Settings tab, no discussion (Matrix is not mounted here). `new` is the
 * create page, not served. The data comes from the Space's quest route, which
 * checks access and finds the quest among this Space's quests only.
 */
export default async function WhiteLabelQuestPage(props: PageProps) {
  const { id: slug, questSlug: raw } = await props.params;
  const questSlug = servedQuestSlug(raw);
  if (!questSlug) notFound();

  return (
    <SpaceTabAccessWrapper spaceSlug={slug}>
      <div className="w-full min-w-0 py-4">
        <SpaceQuestDetail
          readOnly
          spaceSlug={slug}
          questSlug={questSlug}
          tab="overview"
        />
      </div>
    </SpaceTabAccessWrapper>
  );
}
