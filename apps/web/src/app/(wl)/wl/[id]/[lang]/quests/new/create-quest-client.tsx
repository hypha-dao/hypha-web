'use client';

import * as React from 'react';
import {
  SpaceQuestCreateDraft,
  type SpaceQuestCreateHrefs,
} from '@hypha-platform/epics';

import {
  useWhiteLabel,
  useWhiteLabelSectionHref,
} from '@web/components/white-label/white-label-provider';
import { questCreateHrefs } from '@web/lib/white-label/quest';

/**
 * Client side of the quest create page. The component navigates with
 * `router.push`, which the link guard does not remap, so its destinations
 * are this tree's URLs (as the signal and agreement forms get theirs).
 */
export function WhiteLabelCreateQuest({
  spaceSlug,
  resumeDraftId,
  startFresh,
}: {
  spaceSlug: string;
  resumeDraftId: number | null;
  startFresh: boolean;
}) {
  const sectionHref = useWhiteLabelSectionHref();
  const ctx = useWhiteLabel();
  const detailView = ctx?.detailView;
  const tabs = ctx?.tabs;
  const hrefs = React.useMemo<SpaceQuestCreateHrefs>(
    () => questCreateHrefs(sectionHref, { detailView, tabs }),
    [sectionHref, detailView, tabs],
  );
  return (
    <SpaceQuestCreateDraft
      spaceSlug={spaceSlug}
      resumeDraftId={resumeDraftId}
      startFresh={startFresh}
      hrefs={hrefs}
    />
  );
}
