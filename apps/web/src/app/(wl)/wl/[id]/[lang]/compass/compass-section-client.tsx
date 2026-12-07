'use client';

import * as React from 'react';
import { SpaceContextSection } from '@hypha-platform/epics';

import { useWhiteLabelSectionHref } from '@web/components/white-label/white-label-provider';
import { compassProposeHref } from '@web/lib/white-label/compass';

/**
 * Client side of the Compass page: reading only (no discussion, no section
 * agent), with Submit for voting sent to this tree's ratify overlay. Edit
 * controls follow the client's `compass` capability inside the component.
 */
export function WhiteLabelCompassSection({ spaceSlug }: { spaceSlug: string }) {
  const sectionHref = useWhiteLabelSectionHref();
  const proposeHref = React.useCallback(
    (sectionKeys: string[]) => compassProposeHref(sectionHref, sectionKeys),
    [sectionHref],
  );
  return (
    <SpaceContextSection
      readOnly
      spaceSlug={spaceSlug}
      proposeHref={proposeHref}
    />
  );
}
