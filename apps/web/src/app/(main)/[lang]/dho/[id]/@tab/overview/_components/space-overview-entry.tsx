'use client';

import { useEffect, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useSpaceEnergy } from '@hypha-platform/epics';

/**
 * Energy communities open on the energy dashboard. Overview stays available
 * when the menu asks for the space dashboard (`board=space`) or an invite is open.
 */
export function SpaceOverviewEntry({
  spaceSlug,
  stay,
  children,
}: {
  spaceSlug: string;
  stay: boolean;
  children: ReactNode;
}) {
  const { data } = useSpaceEnergy(spaceSlug);
  const pathname = usePathname();
  const router = useRouter();
  const energyHome = !stay && data?.enabled === true;

  useEffect(() => {
    if (!energyHome || !pathname) return;
    const energyPath = pathname.replace(/\/overview\/?$/, '/energy');
    if (energyPath !== pathname) router.replace(energyPath);
  }, [energyHome, pathname, router]);

  // The energy check used to hide the whole overview until it finished, so
  // opening a space painted the hero and an empty body. Known energy
  // communities are redirected on the server. Until this client check resolves,
  // keep the overview on screen.
  if (energyHome) return null;

  return children;
}
