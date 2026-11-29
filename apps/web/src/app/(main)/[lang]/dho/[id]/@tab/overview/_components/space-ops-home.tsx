'use client';

import { HomeTokenHoldingsDashboardLazy } from './home-token-holdings-dashboard-lazy';
import { SpaceDashboard } from './space-dashboard';

/**
 * Space overview content. Mycelium ground stays on member HOME only — this
 * page uses the normal canvas so cards and the right rail stay readable.
 *
 * Top padding is `py-4` — same as Signals (`@tab/coherence`). When the space
 * photo banner is off, sticky chrome releases scroll to the top so this padding
 * is the only gap under the menu.
 */
export function SpaceOpsHome({ spaceSlug }: { spaceSlug: string }) {
  return (
    <div className="relative isolate">
      <div className="relative z-[1] flex flex-col gap-12 py-4">
        <SpaceDashboard spaceSlug={spaceSlug} />
        <HomeTokenHoldingsDashboardLazy spaceSlug={spaceSlug} />
      </div>
    </div>
  );
}
