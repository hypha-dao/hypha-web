'use client';

import { usePathname } from 'next/navigation';
import { MemberHomeBanner } from './member-home-banner';
import { getActiveTabFromPath } from '../../common/get-active-tab-from-path';
import { getDhoSpaceSlugFromPathname } from '../../common/get-dho-space-slug-from-pathname';
import { isMemberHomeFeedPath } from '../../common/use-is-space-context';

/**
 * Quiet mycelium field for the Home feed and Space Overview only.
 * SEE ALL list pages, Messages, wallet, spaces list, network, and other space
 * tabs use the normal page background.
 *
 * Sticky + h-0 host keeps the field fixed in the main column while page
 * content scrolls over it, flush under the sticky top menu. The wash paints
 * at z-0 under page content; the site footer must stay at z-[1] (or higher)
 * so short Home pages do not hide "Powered by Hypha" under the field.
 *
 * To revert: remove `<TopLevelPageMyceliumWash />` from the main layout
 * (and this file).
 */
export function isSpaceOverviewMyceliumPath(
  pathname: string | null | undefined,
): boolean {
  if (!pathname || !getDhoSpaceSlugFromPathname(pathname)) return false;
  return getActiveTabFromPath(pathname) === 'overview';
}

export function isTopLevelMyceliumPath(
  pathname: string | null | undefined,
): boolean {
  return (
    isMemberHomeFeedPath(pathname) || isSpaceOverviewMyceliumPath(pathname)
  );
}

/** Layout-mounted wash — path-gated to Home and Space Overview. */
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
