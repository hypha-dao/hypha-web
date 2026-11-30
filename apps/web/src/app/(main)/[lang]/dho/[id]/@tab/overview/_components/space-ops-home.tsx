'use client';

import { SpaceDashboard } from './space-dashboard';

/**
 * Space overview content. Mycelium wash mounts in the main layout for Home
 * and this Overview tab only. Token holdings live inside the dashboard main
 * column so the fixed fold can scroll them with the rest of the page.
 */
export function SpaceOpsHome({ spaceSlug }: { spaceSlug: string }) {
  return (
    <div className="relative isolate py-4 lg:flex lg:min-h-0 lg:flex-1 lg:flex-col lg:overflow-hidden lg:py-0">
      <SpaceDashboard spaceSlug={spaceSlug} />
    </div>
  );
}
