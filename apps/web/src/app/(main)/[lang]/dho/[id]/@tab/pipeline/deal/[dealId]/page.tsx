import { SpaceTabAccessWrapper } from '@hypha-platform/epics';
import { connectionFor, findSpaceBySlug } from '@hypha-platform/core/server';
import { getEnableHumanChat } from '@hypha-platform/feature-flags';
import { Locale } from '@hypha-platform/i18n';
import { notFound, redirect } from 'next/navigation';
import { getDhoPathOverview } from '../../../overview/constants';
import { DealDetailClient } from './deal-detail-client';

type PageProps = {
  params: Promise<{ lang: Locale; id: string; dealId: string }>;
};

export default async function PipelineDealPage({ params }: PageProps) {
  const { lang, id, dealId: dealIdRaw } = await params;
  const dealId = Number.parseInt(dealIdRaw, 10);
  if (!Number.isInteger(dealId) || dealId <= 0) {
    notFound();
  }

  const [spaceFromDb, humanChatEnabled] = await Promise.all([
    findSpaceBySlug(
      { slug: id },
      {
        db: connectionFor({
          actor: { kind: 'service', name: 'pipeline-deal-page' },
        }),
      },
    ),
    getEnableHumanChat(),
  ]);
  if (!spaceFromDb) notFound();
  if (!spaceFromDb.pipelineEnabled) {
    redirect(getDhoPathOverview(lang, id));
  }

  return (
    <SpaceTabAccessWrapper
      spaceId={spaceFromDb.web3SpaceId ?? undefined}
      spaceSlug={id}
    >
      <DealDetailClient
        lang={lang}
        spaceSlug={id}
        dealId={dealId}
        humanChatEnabled={humanChatEnabled}
      />
    </SpaceTabAccessWrapper>
  );
}
