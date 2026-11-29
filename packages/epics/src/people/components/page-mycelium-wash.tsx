'use client';

import { usePathname } from 'next/navigation';
import { MemberHomeBanner } from './member-home-banner';
import {
  isConnectionsPath,
  isMemberHomePath,
  isMySpacesPath,
  isMyWalletPath,
  isNetworkPath,
} from '../../common/use-is-space-context';

/**
 * Quiet mycelium field for top-level member screens only:
 * home, messages, wallet, spaces, network — never in-space routes.
 *
 * Sticky + h-0 host keeps the field fixed in the main column while page
 * content scrolls over it, flush under the sticky top menu.
 *
 * To revert: remove `<TopLevelPageMyceliumWash />` from the main layout
 * (and this file).
 */
export function isTopLevelMyceliumPath(
  pathname: string | null | undefined,
): boolean {
  return (
    isMemberHomePath(pathname) ||
    isConnectionsPath(pathname) ||
    isMyWalletPath(pathname) ||
    isMySpacesPath(pathname) ||
    isNetworkPath(pathname)
  );
}

/** Layout-mounted wash — path-gated so it cannot leak into a space. */
export function TopLevelPageMyceliumWash() {
  const pathname = usePathname();
  if (!isTopLevelMyceliumPath(pathname)) return null;
  return <PageMyceliumWash />;
}

/**
 * Stable field for the main column scrollport. Prefer
 * `TopLevelPageMyceliumWash` at the layout; keep this export for a single
 * explicit mount if a screen needs the same treatment later.
 */
export function PageMyceliumWash() {
  return (
    <div
      aria-hidden
      className="pointer-events-none sticky top-0 z-0 h-0 w-full"
      data-page-mycelium-wash=""
    >
      {/*
        Tall paint surface clipped by the h-0 sticky host's overflow… none —
        the host is h-0 so layout is empty, but the child still paints. Height
        matches the visible column under MenuTop (and the mobile tab bar).
      */}
      <div className="relative w-full max-xl:h-[calc(100dvh-var(--menu-top-height,70px)-var(--mobile-tab-offset,6rem))] xl:h-[calc(100dvh-var(--menu-top-height,70px))]">
        <MemberHomeBanner className="member-home-banner--subtle" />
      </div>
    </div>
  );
}
