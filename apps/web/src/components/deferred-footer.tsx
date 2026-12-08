'use client';

import { useNetworkGlobeReady } from '@hypha-platform/epics/network-globe-ready';
import { Footer, type FooterProps } from '@hypha-platform/ui';
import { usePathname, useSearchParams } from 'next/navigation';

function isNetworkMapView(pathname: string, view: string | null): boolean {
  if (!/\/network\/?$/.test(pathname)) {
    return false;
  }
  return view !== 'list';
}

/** Member home fills the viewport. The site footer sits under that frame. */
function isMemberHome(pathname: string): boolean {
  return /^\/[^/]+\/(?:my-dashboard|home)\/?$/.test(pathname);
}

export function DeferredFooter(props: FooterProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const globeReady = useNetworkGlobeReady();
  const view = searchParams.get('view');

  if (isMemberHome(pathname)) {
    return null;
  }

  if (isNetworkMapView(pathname, view) && !globeReady) {
    return null;
  }

  return <Footer {...props} />;
}
