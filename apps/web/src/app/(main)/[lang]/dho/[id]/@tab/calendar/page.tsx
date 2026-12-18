import { SpaceCalendar, SpaceTabAccessWrapper } from '@hypha-platform/epics';
import { Locale } from '@hypha-platform/i18n';
import { getSpaceShell } from '@web/lib/space-shell';
import { notFound } from 'next/navigation';

type PageProps = {
  params: Promise<{ lang: Locale; id: string }>;
};

export default async function CalendarPage(props: PageProps) {
  const params = await props.params;
  const { id } = params;

  const spaceFromDb = await getSpaceShell(id);
  if (!spaceFromDb) {
    return notFound();
  }

  return (
    <SpaceTabAccessWrapper
      spaceId={spaceFromDb.web3SpaceId ?? undefined}
      spaceSlug={id}
    >
      <div className="flex flex-col py-2">
        <SpaceCalendar
          spaceSlug={id}
          spaceId={spaceFromDb.id}
          lang={params.lang}
        />
      </div>
    </SpaceTabAccessWrapper>
  );
}
