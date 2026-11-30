'use client';

import { SpaceDashboard } from './space-dashboard';

/**
 * Space overview content. Mycelium wash mounts in the main layout for Home
 * and this Overview tab only. Token holdings live inside the dashboard main
 * column; page scroll + sticky dual columns are owned by SpaceDashboard.
 */
export function SpaceOpsHome({ spaceSlug }: { spaceSlug: string }) {
  return (
    <div className="relative isolate py-4">
      <SpaceDashboard spaceSlug={spaceSlug} />
    </div>
  );
}
