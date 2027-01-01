import { SpaceQuestDetail, SpaceTabAccessWrapper } from '@hypha-platform/epics';
import { Locale } from '@hypha-platform/i18n';
import { getSpaceShellWeb3Id } from '@web/lib/space-shell';

type PageProps = {
  params: Promise<{
    lang: Locale;
    id: string;
    questSlug: string;
    taskSlug: string;
  }>;
};

export default async function QuestTaskDetailPage(props: PageProps) {
  const { id, questSlug, taskSlug } = await props.params;

  return (
    <SpaceTabAccessWrapper
      spaceId={await getSpaceShellWeb3Id(id)}
      spaceSlug={id}
    >
      <div className="w-full min-w-0 py-4">
        <SpaceQuestDetail
          spaceSlug={id}
          questSlug={decodeURIComponent(questSlug)}
          tab="tasks"
          taskSlug={decodeURIComponent(taskSlug)}
        />
      </div>
    </SpaceTabAccessWrapper>
  );
}
