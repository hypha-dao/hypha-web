import { Locale } from '@hypha-platform/i18n';
import {
  EnergyScreen,
  EnergySectionSkeleton,
  SpaceTabAccessWrapper,
} from '@hypha-platform/epics';
import { getSpaceShell } from '@web/lib/space-shell';
import { notFound } from 'next/navigation';

type PageProps = {
  params: Promise<{ lang: Locale; id: string }>;
};

export default async function EnergyPage(props: PageProps) {
  const params = await props.params;
  const { id } = params;
  const spaceFromDb = await getSpaceShell(id);
  if (!spaceFromDb) notFound();

  return (
    <SpaceTabAccessWrapper
      spaceId={spaceFromDb.web3SpaceId as number}
      spaceSlug={id}
      pendingFallback={
        <div className="flex flex-col gap-6 py-4">
          <EnergySectionSkeleton />
        </div>
      }
    >
      <div className="flex flex-col gap-6 py-4">
        <EnergyScreen spaceSlug={id} />
      </div>
    </SpaceTabAccessWrapper>
  );
}
