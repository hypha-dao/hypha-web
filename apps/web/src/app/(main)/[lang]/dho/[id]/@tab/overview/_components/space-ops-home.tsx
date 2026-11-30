'use client';

import { HomeTokenHoldingsDashboardLazy } from './home-token-holdings-dashboard-lazy';
import { SpaceDashboard } from './space-dashboard';

/**
 * Space overview content. Mycelium wash mounts in the main layout for Home
 * and this Overview tab only.
 */
export function SpaceOpsHome({ spaceSlug }: { spaceSlug: string }) {
  return (
    <div className="relative isolate flex flex-col gap-12 py-4">
      <SpaceDashboard spaceSlug={spaceSlug} />
      <HomeTokenHoldingsDashboardLazy spaceSlug={spaceSlug} />
    </div>
  );
}
