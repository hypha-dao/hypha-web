'use client';

import * as React from 'react';
import {
  SpaceQuestDetail,
  type SpaceQuestDetailHrefs,
  type SpaceQuestDetailTab,
} from '@hypha-platform/epics';

import {
  useWhiteLabel,
  useWhiteLabelSectionHref,
} from '@web/components/white-label/white-label-provider';
import { questDetailHrefs } from '@web/lib/white-label/quest';

/**
 * Client side of the quest detail pages. Editing navigates with `router`
 * (after a save from Settings, after a delete), which the link guard does not
 * remap, so its destinations are this tree's URLs. Edit controls and the
 * Settings tab come from the capabilities (see `SpaceQuestDetail`); this
 * component always passes `readOnly`, and the capabilities lift it for edit
 * (client lists `quest`) and for the discussion (the chat engine runs).
 */
export function WhiteLabelQuestDetail({
  spaceSlug,
  questSlug,
  tab,
  taskSlug = null,
}: {
  spaceSlug: string;
  questSlug: string;
  tab: SpaceQuestDetailTab;
  taskSlug?: string | null;
}) {
  const sectionHref = useWhiteLabelSectionHref();
  const detailView = useWhiteLabel()?.detailView;
  const hrefs = React.useMemo<SpaceQuestDetailHrefs>(
    () => questDetailHrefs(sectionHref, questSlug, { detailView }),
    [sectionHref, questSlug, detailView],
  );
  return (
    <SpaceQuestDetail
      readOnly
      spaceSlug={spaceSlug}
      questSlug={questSlug}
      tab={tab}
      taskSlug={taskSlug}
      hrefs={hrefs}
    />
  );
}
