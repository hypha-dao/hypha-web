'use client';

import * as React from 'react';
import {
  CreateContextRatifyForm,
  ProposalOverlayShell,
} from '@hypha-platform/epics';

import { ConnectedSpaceMemberAsideGuard } from '@web/components/connected-space-member-aside-guard';
import { useWhiteLabelSectionHref } from '@web/components/white-label/white-label-provider';
import { compassRatifyHrefs } from '@web/lib/white-label/compass';

/**
 * Client side of the ratify page. The form navigates with `router.push`,
 * which the link guard does not remap, so its return URLs are this tree's
 * Compass URL, never the main-app path.
 */
export function CreateContextRatifyOverlay({
  spaceSlug,
  spaceId,
  web3SpaceId,
}: {
  spaceSlug: string;
  spaceId: number;
  web3SpaceId: number;
}) {
  const sectionHref = useWhiteLabelSectionHref();
  const hrefs = React.useMemo(
    () => compassRatifyHrefs(sectionHref),
    [sectionHref],
  );
  return (
    <ProposalOverlayShell>
      <ConnectedSpaceMemberAsideGuard
        spaceSlug={spaceSlug}
        spaceId={web3SpaceId}
        closeUrl={hrefs.closeUrl}
      >
        <CreateContextRatifyForm
          successfulUrl={hrefs.successfulUrl}
          backUrl={hrefs.backUrl}
          closeUrl={hrefs.closeUrl}
          spaceId={spaceId}
          web3SpaceId={web3SpaceId}
          spaceSlug={spaceSlug}
        />
      </ConnectedSpaceMemberAsideGuard>
    </ProposalOverlayShell>
  );
}
