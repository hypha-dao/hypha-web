import { SpaceTabAccessWrapper } from '@hypha-platform/epics';
import {
  readPipelineConfig,
  type PipelineSwimlane,
} from '@hypha-platform/core/server';
import { Locale } from '@hypha-platform/i18n';
import { db } from '@hypha-platform/storage-postgres';
import { getSpaceShell } from '@web/lib/space-shell';
import { notFound, redirect } from 'next/navigation';
import { getDhoPathOverview } from '../../../overview/constants';
import { getDhoPathPipeline } from '../../constants';
import { PipelineTrackClient } from './pipeline-track-client';

type PageProps = {
  params: Promise<{ lang: Locale; id: string; swimlane: string }>;
};

export default async function PipelineTrackPage(props: PageProps) {
  const params = await props.params;
  const { lang, id, swimlane: swimlaneRaw } = params;

  const swimlane = decodeURIComponent(swimlaneRaw) as PipelineSwimlane;

  const spaceFromDb = await getSpaceShell(id);
  if (!spaceFromDb) {
    return notFound();
  }
  if (!spaceFromDb.pipelineEnabled) {
    redirect(getDhoPathOverview(lang, id));
  }

  const pipelineConfig = await readPipelineConfig(
    { spaceId: spaceFromDb.id },
    { db },
  );
  if (!pipelineConfig.tracks.some((track) => track.slug === swimlane)) {
    notFound();
  }

  return (
    <SpaceTabAccessWrapper
      spaceId={spaceFromDb.web3SpaceId ?? undefined}
      spaceSlug={id}
    >
      <div className="flex min-w-0 flex-col gap-4 py-4">
        <PipelineTrackClient
          lang={lang}
          spaceSlug={id}
          swimlane={swimlane}
          boardHref={getDhoPathPipeline(lang, id)}
        />
      </div>
    </SpaceTabAccessWrapper>
  );
}
