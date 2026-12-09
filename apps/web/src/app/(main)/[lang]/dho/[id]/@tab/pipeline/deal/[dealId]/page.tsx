import { SpaceMemberAsideGuard } from '@hypha-platform/epics';
import { connectionFor, findSpaceBySlug } from '@hypha-platform/core/server';
import { getEnableHumanChat } from '@hypha-platform/feature-flags';
import { Locale } from '@hypha-platform/i18n';
import { notFound, redirect } from 'next/navigation';
import { getDhoPathOverview } from '../../../overview/constants';
import { DealDetailClient } from './deal-detail-client';

type PageProps = {
  params: Promise<{ lang: Locale; id: string; dealId: string }>;
};

function parseDealId(raw: string): number | null {
  const value = raw.trim();
  if (!/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export default async function PipelineDealPage({ params }: PageProps) {
  const { lang, id, dealId: dealIdRaw } = await params;
  const dealId = parseDealId(dealIdRaw);
  if (!dealId) {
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
    <SpaceMemberAsideGuard
      spaceId={spaceFromDb.web3SpaceId ?? undefined}
      spaceSlug={id}
      space={spaceFromDb}
    >
      <DealDetailClient
        lang={lang}
        spaceSlug={id}
        dealId={dealId}
        humanChatEnabled={humanChatEnabled}
      />
    </SpaceMemberAsideGuard>
  );
}
