import { SpaceTabAccessWrapper } from '@hypha-platform/epics';

import { requireCreateAction } from '@web/lib/white-label/require-create-action';

import type { WhiteLabelPageProps } from '../../../../../_lib/space';
import { WhiteLabelCreateQuest } from './create-quest-client';

type PageProps = WhiteLabelPageProps & {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Create and resume a quest draft, and submit the quest proposal. A nested
 * page (as in the main app). Served only on a host with login whose client
 * enabled `quest`; otherwise the white-label 404. Membership is enforced by
 * each write route (token + Space member) and by the on-chain submit.
 */
export default async function WhiteLabelNewQuestPage(props: PageProps) {
  const { id: slug } = await props.params;
  await requireCreateAction('quest');
  const searchParams = await props.searchParams;
  const draftParam = firstParam(searchParams.draft);
  const freshParam = firstParam(searchParams.fresh);
  const parsedDraft =
    draftParam && /^[1-9]\d*$/.test(draftParam) ? Number(draftParam) : null;
  const resumeDraftId =
    parsedDraft != null && Number.isSafeInteger(parsedDraft)
      ? parsedDraft
      : null;

  return (
    <SpaceTabAccessWrapper spaceSlug={slug}>
      <div className="w-full min-w-0 py-4">
        <WhiteLabelCreateQuest
          spaceSlug={slug}
          resumeDraftId={resumeDraftId}
          startFresh={freshParam === '1' && resumeDraftId == null}
        />
      </div>
    </SpaceTabAccessWrapper>
  );
}
