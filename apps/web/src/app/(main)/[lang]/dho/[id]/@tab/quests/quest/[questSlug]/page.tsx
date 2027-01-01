import { spaceQuestDetailHref } from '@hypha-platform/core/client';
import {
  SpaceQuestDetail,
  SpaceTabAccessWrapper,
  questDetailSearchTargetsParticipantTab,
} from '@hypha-platform/epics';
import { Locale } from '@hypha-platform/i18n';
import { getSpaceShellWeb3Id } from '@web/lib/space-shell';
import { redirect } from 'next/navigation';

type PageProps = {
  params: Promise<{ lang: Locale; id: string; questSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function QuestOverviewPage(props: PageProps) {
  const { lang, id, questSlug } = await props.params;
  const searchParams = await props.searchParams;
  if (questDetailSearchTargetsParticipantTab(searchParams)) {
    redirect(spaceQuestDetailHref(lang, id, decodeURIComponent(questSlug)));
  }

  return (
    <SpaceTabAccessWrapper
      spaceId={await getSpaceShellWeb3Id(id)}
      spaceSlug={id}
    >
      <div className="w-full min-w-0 py-4">
        <SpaceQuestDetail
          spaceSlug={id}
          questSlug={decodeURIComponent(questSlug)}
          tab="overview"
        />
      </div>
    </SpaceTabAccessWrapper>
  );
}
