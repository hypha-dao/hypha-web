// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

let liveSpace: { screenLayout?: { showBanner?: boolean } } | undefined;
vi.mock('@hypha-platform/core/client', () => ({
  DEFAULT_SPACE_AVATAR_IMAGE: '',
  DEFAULT_SPACE_LEAD_IMAGE: '',
  resolveSpaceThemePaint: () => null,
  useSpaceBySlug: () => ({ space: liveSpace }),
}));
vi.mock('@hypha-platform/epics', () => ({
  SpaceAccentFromImages: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  CompactSpaceBanner: () => <section data-testid="banner" />,
  isSafeImageUrl: () => true,
  useSpaceEnergy: () => ({ data: undefined }),
  useSpaceThemePreview: () => null,
}));

import { LiveSpaceHero } from '../live-space-hero';

const hero = (initial?: {
  showBanner?: boolean;
  showBannerMobile?: boolean;
}) => (
  <LiveSpaceHero
    spaceSlug="s"
    title="t"
    description={null}
    logoUrl=""
    logoAlt="t"
    defaultLogoSrc=""
    leadImageUrl=""
    descriptionLabel="d"
    memberCount={null}
    agreementCount={null}
    createdOnText=""
    membersLabel=""
    agreementsLabel=""
    initialScreenLayout={initial}
  />
);

describe('LiveSpaceHero initialScreenLayout', () => {
  afterEach(cleanup);

  it('cold load of a Space that hides its banner: no banner from the first paint', () => {
    liveSpace = undefined;
    const r = render(hero({ showBanner: false }));
    expect(r.queryByTestId('banner')).toBeNull();
  });

  it('without an initial layout the banner shows until the live record loads (main app)', () => {
    liveSpace = undefined;
    const r = render(hero());
    expect(r.getByTestId('banner')).toBeTruthy();
  });

  it('hides an inactivated mobile banner from the first paint', () => {
    liveSpace = undefined;
    const r = render(hero({ showBanner: true, showBannerMobile: false }));
    const banner = r.getByTestId('banner');
    expect(banner.parentElement?.className).toContain('max-xl:hidden');
  });

  it('the live record wins once loaded', () => {
    liveSpace = { screenLayout: { showBanner: true } };
    const r = render(hero({ showBanner: false }));
    expect(r.getByTestId('banner')).toBeTruthy();
  });
});
