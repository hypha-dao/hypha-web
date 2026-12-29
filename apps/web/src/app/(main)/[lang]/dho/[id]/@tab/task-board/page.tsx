import { SpaceTabAccessWrapper, SpaceTaskBoard } from '@hypha-platform/epics';
import { Locale } from '@hypha-platform/i18n';
import { getSpaceShell } from '@web/lib/space-shell';
import { notFound, redirect } from 'next/navigation';
import { getDhoPathOverview } from '../overview/constants';

type PageProps = {
  params: Promise<{ lang: Locale; id: string }>;
};

export default async function TaskBoardPage(props: PageProps) {
  const { lang, id } = await props.params;

  const spaceFromDb = await getSpaceShell(id);
  if (!spaceFromDb) {
    return notFound();
  }
  if (!spaceFromDb.taskBoardEnabled) {
    redirect(getDhoPathOverview(lang, id));
  }

  return (
    <SpaceTabAccessWrapper
      spaceId={spaceFromDb.web3SpaceId ?? undefined}
      spaceSlug={id}
    >
      <div className="flex min-w-0 flex-col gap-4 py-4">
        <SpaceTaskBoard lang={lang} spaceSlug={id} />
      </div>
    </SpaceTabAccessWrapper>
  );
}
