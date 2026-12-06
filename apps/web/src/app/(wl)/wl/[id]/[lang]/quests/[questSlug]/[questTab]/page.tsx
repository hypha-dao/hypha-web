import { notFound } from 'next/navigation';
import { SpaceQuestDetail, SpaceTabAccessWrapper } from '@hypha-platform/epics';

import { servedQuestSlug, servedQuestTab } from '@web/lib/white-label/quest';

type PageProps = {
  params: Promise<{
    id: string;
    lang: string;
    questSlug: string;
    questTab: string;
  }>;
};

/**
 * Quest tabs served here: Updates only. Settings is edit controls only and is
 * not served; any other tab is the white-label 404.
 */
export default async function WhiteLabelQuestTabPage(props: PageProps) {
  const { id: slug, questSlug: raw, questTab } = await props.params;
  const questSlug = servedQuestSlug(raw);
  const tab = servedQuestTab(questTab);
  if (!questSlug || !tab) notFound();

  return (
    <SpaceTabAccessWrapper spaceSlug={slug}>
      <div className="w-full min-w-0 py-4">
        <SpaceQuestDetail
          readOnly
          spaceSlug={slug}
          questSlug={questSlug}
          tab={tab}
        />
      </div>
    </SpaceTabAccessWrapper>
  );
}
