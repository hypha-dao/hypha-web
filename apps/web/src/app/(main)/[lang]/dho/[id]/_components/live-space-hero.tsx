'use client';

import {
  DEFAULT_SPACE_AVATAR_IMAGE,
  DEFAULT_SPACE_LEAD_IMAGE,
  useSpaceBySlug,
} from '@hypha-platform/core/client';
import {
  spaceScreenShowsBanner,
  type SpaceScreenLayoutInput,
} from '@hypha-platform/core/space/screen-layout';
import {
  CompactSpaceBanner,
  SpaceAccentFromImages,
  isSafeImageUrl,
  type CompactSpaceBannerWithStatsProps,
} from '@hypha-platform/epics';
import React, { useSyncExternalStore } from 'react';

function subscribeHydration() {
  return () => {};
}

export type LiveSpaceHeroBannerProps = Omit<
  CompactSpaceBannerWithStatsProps,
  | 'showSpaceStats'
  | 'logoUrl'
  | 'leadImageUrl'
  | 'title'
  | 'description'
  | 'links'
> & {
  spaceSlug: string;
  title: string;
  description: string | null | undefined;
  logoUrl: string;
  leadImageUrl: string;
  links?: string[] | null;
  beforeBanner?: React.ReactNode;
  children?: React.ReactNode;
  /** False hides the photo and name. The space colour still comes from the images. */
  showBanner?: boolean;
  /**
   * The Space's screen layout as the server read it: decides where the banner
   * shows until the live record loads, so nothing moves
   * on a cold load. Unset in the main app (the banner shows until then).
   */
  initialScreenLayout?: SpaceScreenLayoutInput | null;
};

function resolveSafeImageUrl(
  candidate: string | null | undefined,
  fallback: string,
): string {
  const trimmed = candidate?.trim();
  if (trimmed && isSafeImageUrl(trimmed)) return trimmed;
  return isSafeImageUrl(fallback) ? fallback : fallback;
}

/**
 * Hero chrome that prefers live SWR space identity over the SSR snapshot so
 * logo/banner changes appear immediately after Configure Space saves.
 */
export function LiveSpaceHero({
  spaceSlug,
  title,
  description,
  logoUrl,
  leadImageUrl,
  links,
  beforeBanner,
  children,
  showBanner = true,
  initialScreenLayout,
  logoAlt: _logoAlt,
  ...bannerRest
}: LiveSpaceHeroBannerProps) {
  const { space: liveSpace } = useSpaceBySlug(spaceSlug);
  // The server can already hold this space in the SWR cache while the browser
  // starts empty. Using that cache on the first paint makes the title and
  // description differ, which is React error #418.
  const liveReady = useSyncExternalStore(
    subscribeHydration,
    () => true,
    () => false,
  );
  const live = liveReady ? liveSpace : undefined;

  const resolvedTitle = live?.title?.trim() || title;
  const resolvedDescription =
    live?.description !== undefined ? live.description : description;
  const resolvedLinks = live?.links ?? links;
  const resolvedLogoUrl = resolveSafeImageUrl(
    live?.logoUrl ?? logoUrl,
    DEFAULT_SPACE_AVATAR_IMAGE,
  );
  const resolvedLeadImageUrl = resolveSafeImageUrl(
    live?.leadImage ?? leadImageUrl,
    DEFAULT_SPACE_LEAD_IMAGE,
  );
  const layout =
    live?.screenLayout !== undefined ? live.screenLayout : initialScreenLayout;
  const bannerOnWeb =
    layout !== undefined ? spaceScreenShowsBanner(layout) : showBanner;
  const bannerOnMobile =
    layout !== undefined
      ? spaceScreenShowsBanner(layout, { mobile: true })
      : showBanner;

  return (
    <SpaceAccentFromImages
      bannerSrc={resolvedLeadImageUrl}
      logoSrc={resolvedLogoUrl}
      className="pt-0"
    >
      {beforeBanner}
      {bannerOnWeb ? (
        <div className={bannerOnMobile ? undefined : 'max-xl:hidden'}>
          <CompactSpaceBanner
            key={`${resolvedLogoUrl}|${resolvedLeadImageUrl}|${resolvedTitle}`}
            {...bannerRest}
            showSpaceStats
            title={resolvedTitle}
            description={resolvedDescription}
            logoUrl={resolvedLogoUrl}
            logoAlt={resolvedTitle}
            links={resolvedLinks}
            leadImageUrl={resolvedLeadImageUrl}
          />
        </div>
      ) : null}
      {children}
    </SpaceAccentFromImages>
  );
}
