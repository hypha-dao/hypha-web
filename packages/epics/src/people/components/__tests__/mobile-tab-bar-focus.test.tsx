// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({
  pathname: '/en/home',
  layoutMode: 'focus' as 'focus' | 'expanded' | 'complete',
  spaceLoading: false,
  spaceSlugsAsked: [] as string[],
}));

vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useParams: () => ({ lang: 'en' }),
}));
vi.mock('next/dynamic', () => ({ default: () => () => null }));
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    prefetch: _prefetch,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    prefetch?: boolean | null;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light', setTheme: () => undefined }),
}));
vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({ isAuthenticated: true, logout: () => undefined }),
}));
vi.mock('@hypha-platform/core/client', () => ({
  useMe: () => ({ person: { slug: 'me' } }),
  useSpaceBySlug: (slug: string) => {
    nav.spaceSlugsAsked.push(slug);
    if (!slug) return { space: undefined, isLoading: false };
    return nav.spaceLoading
      ? { space: undefined, isLoading: true }
      : { space: { slug }, isLoading: false };
  },
}));
vi.mock('../../../common/use-app-layout-mode', () => ({
  useAppLayoutMode: () => nav.layoutMode,
}));
vi.mock('../../../common/use-after-idle', () => ({
  toScreenLinkPrefetch: () => false,
  useEnergyOverviewIdleGate: () => false,
}));
vi.mock('../../../common/member-intelligence-swr', () => ({
  useMemberIntelligence: () => ({
    data: { spaces: [{ slug: 'x' }, { slug: 'y' }] },
  }),
}));
vi.mock('../../../treasury/hooks/use-space-energy', () => ({
  useSpaceEnergy: () => ({ data: undefined }),
}));
vi.mock('../member-home-energy-panel', () => ({
  useMemberEnergyCommunities: () => ({ communities: [] }),
}));
vi.mock('../my-connections', () => ({
  useMessagesScreenCount: () => 0,
}));

import { syncRecentSpacesForActiveSlug } from '../../../common/recent-space-history';
import { MobileTabBar } from '../mobile-tab-bar';

function tabHrefs() {
  return screen
    .getAllByRole('link')
    .map((link) => link.getAttribute('href') ?? '');
}

describe('MobileTabBar in Focus', () => {
  beforeEach(() => {
    nav.pathname = '/en/home';
    nav.layoutMode = 'focus';
    nav.spaceLoading = false;
    nav.spaceSlugsAsked = [];
    window.localStorage.clear();
    // The member opened space "x" earlier.
    syncRecentSpacesForActiveSlug('x');
    syncRecentSpacesForActiveSlug(null);
  });
  afterEach(cleanup);

  it.each(['/en/home', '/en/my-wallet', '/en/messages', '/en/my-spaces'])(
    'shows the member bar with Spaces on %s, not the last space',
    (pathname) => {
      nav.pathname = pathname;
      render(<MobileTabBar />);
      const hrefs = tabHrefs();
      expect(hrefs).toContain('/en/home');
      expect(hrefs).toContain('/en/my-wallet');
      expect(hrefs).toContain('/en/my-spaces');
      expect(hrefs.some((href) => href.startsWith('/en/dho/'))).toBe(false);
      expect(nav.spaceSlugsAsked.every((slug) => slug === '')).toBe(true);
    },
  );

  it('shows the space tabs on /en/dho/x/agreements', () => {
    nav.pathname = '/en/dho/x/agreements';
    render(<MobileTabBar />);
    const hrefs = tabHrefs();
    expect(hrefs).toContain('/en/dho/x/overview');
    expect(hrefs).toContain('/en/dho/x/agreements');
    expect(hrefs).not.toContain('/en/home');
    expect(hrefs).not.toContain('/en/my-spaces');
    expect(
      screen
        .getAllByRole('link')
        .find((link) => link.getAttribute('aria-current') === 'page')
        ?.getAttribute('href'),
    ).toBe('/en/dho/x/agreements');
  });

  it('does not flash the member bar while the space on screen loads', () => {
    nav.pathname = '/en/dho/x/agreements';
    nav.spaceLoading = true;
    render(<MobileTabBar />);
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });
});
