import { notFound } from 'next/navigation';
import { SpaceTabAccessWrapper } from '@hypha-platform/epics';

import { servedQuestSlug, servedQuestTab } from '@web/lib/white-label/quest';
import {
  requireCreateAction,
  requireEmbeddedDetail,
} from '@web/lib/white-label/require-create-action';

import { WhiteLabelQuestDetail } from '../../../quest-detail-client';

type PageProps = {
  params: Promise<{
    id: string;
    lang: string;
    questSlug: string;
    questTab: string;
  }>;
};

/**
 * Quest tabs served here: Updates, and Settings (edit controls) only on a host
 * with login whose client enabled `quest` and serves details embedded
 * (checked here on the server, not only in the client; otherwise the
 * white-label 404). Any other tab is the
 * 404. Who may edit is decided by the write routes.
 */
export default async function WhiteLabelQuestTabPage(props: PageProps) {
  const { id: slug, questSlug: raw, questTab } = await props.params;
  const questSlug = servedQuestSlug(raw);
  if (!questSlug) notFound();
  // Same decoding as `servedQuestTab` (`%73ettings` is Settings too).
  const isSettings = servedQuestTab(questTab, true) === 'settings';
  if (isSettings) {
    await requireCreateAction('quest');
    await requireEmbeddedDetail();
  }
  const tab = servedQuestTab(questTab, true);
  if (!tab) notFound();

  return (
    <SpaceTabAccessWrapper spaceSlug={slug}>
      <div className="w-full min-w-0 py-4">
        <WhiteLabelQuestDetail
          spaceSlug={slug}
          questSlug={questSlug}
          tab={tab}
        />
      </div>
    </SpaceTabAccessWrapper>
  );
}
