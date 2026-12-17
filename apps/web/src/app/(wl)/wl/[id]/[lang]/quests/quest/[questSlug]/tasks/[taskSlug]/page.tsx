import { notFound } from 'next/navigation';
import { SpaceTabAccessWrapper } from '@hypha-platform/epics';

import { servedQuestSlug } from '@web/lib/white-label/quest';

import { WhiteLabelQuestDetail } from '../../../../quest-detail-client';

type PageProps = {
  params: Promise<{
    id: string;
    lang: string;
    questSlug: string;
    taskSlug: string;
  }>;
};

export default async function WhiteLabelQuestTaskPage(props: PageProps) {
  const { id: slug, questSlug: raw, taskSlug: rawTask } = await props.params;
  const questSlug = servedQuestSlug(raw);
  if (!questSlug) notFound();
  let taskSlug: string;
  try {
    taskSlug = decodeURIComponent(rawTask).trim();
  } catch {
    notFound();
  }
  if (!taskSlug) notFound();

  return (
    <SpaceTabAccessWrapper spaceSlug={slug}>
      <div className="w-full min-w-0 py-4">
        <WhiteLabelQuestDetail
          spaceSlug={slug}
          questSlug={questSlug}
          tab="tasks"
          taskSlug={taskSlug}
        />
      </div>
    </SpaceTabAccessWrapper>
  );
}
