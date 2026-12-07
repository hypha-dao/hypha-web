// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

let liveSpace: { screenLayout?: { showBanner?: boolean } } | undefined;
vi.mock('@hypha-platform/core/client', () => ({
  DEFAULT_SPACE_AVATAR_IMAGE: '',
  DEFAULT_SPACE_LEAD_IMAGE: '',
  useSpaceBySlug: () => ({ space: liveSpace }),
}));
vi.mock('@hypha-platform/epics', () => ({
  SpaceAccentFromImages: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  CompactSpaceBanner: ({
    headerTrailing,
  }: {
    headerTrailing?: React.ReactNode;
  }) => <section data-testid="banner">{headerTrailing}</section>,
  isSafeImageUrl: () => true,
}));

import { LiveSpaceHero } from '../live-space-hero';

const hero = (initial?: { showBanner?: boolean }) => (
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
    headerTrailing={<span data-testid="controls" />}
  />
);

describe('LiveSpaceHero initialScreenLayout', () => {
  afterEach(cleanup);

  it('cold load of a Space that hides its banner: controls start in the plain row', () => {
    liveSpace = undefined;
    const r = render(hero({ showBanner: false }));
    expect(r.queryByTestId('banner')).toBeNull();
    expect(r.getAllByTestId('controls')).toHaveLength(1);
  });

  it('without an initial layout the banner shows until the live record loads (main app)', () => {
    liveSpace = undefined;
    const r = render(hero());
    expect(r.getByTestId('banner').contains(r.getByTestId('controls'))).toBe(
      true,
    );
  });

  it('the live record wins once loaded', () => {
    liveSpace = { screenLayout: { showBanner: true } };
    const r = render(hero({ showBanner: false }));
    expect(r.getByTestId('banner')).toBeTruthy();
  });
});
