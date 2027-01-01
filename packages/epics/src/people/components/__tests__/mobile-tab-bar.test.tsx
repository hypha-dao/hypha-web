// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { syncRecentSpacesForActiveSlug } from '../../../common/recent-space-history';
import { MobileTabBar } from '../mobile-tab-bar';

const route = vi.hoisted(() => ({ pathname: '/en/home' }));
const spaceLookup = vi.hoisted(() => ({
  loading: false,
  slugs: [] as string[],
}));

vi.mock('next/navigation', () => ({
  usePathname: () => route.pathname,
  useParams: () => ({ lang: 'en' }),
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    'aria-current': ariaCurrent,
  }: {
    href: string;
    children: ReactNode;
    'aria-current'?: 'page';
  }) => (
    <a href={href} aria-current={ariaCurrent}>
      {children}
    </a>
  ),
}));

vi.mock('next/dynamic', () => ({
  default: () => () => null,
}));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light', setTheme: vi.fn() }),
}));

// A phone always uses Focus.
vi.mock('@hypha-platform/ui', () => ({
  useIsMobile: () => true,
}));

vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({ isAuthenticated: true, logout: vi.fn() }),
}));

vi.mock('@hypha-platform/core/client', () => ({
  useMe: () => ({ person: { slug: 'member' } }),
  // Every slug resolves, so a remembered space would render its tabs.
  useSpaceBySlug: (slug: string) => {
    spaceLookup.slugs.push(slug);
    return {
      space: slug && !spaceLookup.loading ? { slug, title: slug } : undefined,
      isLoading: Boolean(slug) && spaceLookup.loading,
    };
  },
}));

vi.mock('../../../common/member-intelligence-swr', () => ({
  useMemberIntelligence: () => ({
    data: { spaces: [{ slug: 'recent-space' }, { slug: 'x' }] },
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

function installLocalStorage() {
  const store = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => {
        store.clear();
      },
    },
  });
}

function linkHrefs() {
  return screen
    .getAllByRole('link')
    .map((link) => link.getAttribute('href') ?? '');
}

describe('MobileTabBar in Focus', () => {
  beforeEach(() => {
    installLocalStorage();
    spaceLookup.loading = false;
    spaceLookup.slugs = [];
    // The member opened a space earlier, then left it.
    syncRecentSpacesForActiveSlug('recent-space');
    syncRecentSpacesForActiveSlug(null);
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
  });

  it('shows the member bar with Spaces on Home, not the last space', () => {
    route.pathname = '/en/home';
    render(<MobileTabBar />);

    expect(
      screen.getByRole('link', { name: 'mySpaces' }).getAttribute('href'),
    ).toBe('/en/my-spaces');
    expect(
      screen.getByRole('link', { name: 'myDashboard' }).getAttribute('href'),
    ).toBe('/en/home');
    expect(linkHrefs().filter((href) => href.includes('/dho/'))).toEqual([]);
    expect(spaceLookup.slugs).not.toContain('recent-space');
  });

  it.each(['/en/my-wallet', '/en/messages', '/en/my-spaces'])(
    'shows the member bar with Spaces on %s',
    (pathname) => {
      route.pathname = pathname;
      render(<MobileTabBar />);

      expect(
        screen.getByRole('link', { name: 'mySpaces' }).getAttribute('href'),
      ).toBe('/en/my-spaces');
      expect(linkHrefs().filter((href) => href.includes('/dho/'))).toEqual([]);
    },
  );

  it('shows the space tabs on a space route', () => {
    route.pathname = '/en/dho/x/agreements';
    render(<MobileTabBar />);

    const agreements = screen.getByRole('link', { name: 'Agreements' });
    expect(agreements.getAttribute('href')).toBe('/en/dho/x/agreements');
    expect(agreements.getAttribute('aria-current')).toBe('page');
    expect(linkHrefs()).toContain('/en/dho/x/overview');
    expect(linkHrefs().some((href) => href.includes('recent-space'))).toBe(
      false,
    );
    // The member bar is replaced, not stacked under the space tabs.
    expect(screen.queryByRole('link', { name: 'mySpaces' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'myDashboard' })).toBeNull();
    expect(linkHrefs()).not.toContain('/en/my-spaces');
  });

  it('keeps the member bar off while the space on the route loads', () => {
    route.pathname = '/en/dho/x/agreements';
    spaceLookup.loading = true;
    render(<MobileTabBar />);

    expect(screen.queryByRole('link', { name: 'myDashboard' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'network' })).toBeNull();
  });
});
