'use client';

import { HomeTokenHoldingsDashboardLazy } from './home-token-holdings-dashboard-lazy';
import { SpaceDashboard } from './space-dashboard';

/**
 * Space overview content. Mycelium wash is top-level only (home / messages /
 * wallet / spaces / network) — not inside a space.
 */
export function SpaceOpsHome({ spaceSlug }: { spaceSlug: string }) {
  return (
    <div className="relative isolate flex flex-col gap-12 py-4">
      <SpaceDashboard spaceSlug={spaceSlug} />
      <HomeTokenHoldingsDashboardLazy spaceSlug={spaceSlug} />
    </div>
  );
}
