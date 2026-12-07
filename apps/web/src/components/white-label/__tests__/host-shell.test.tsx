// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Ctx = {
  mode: 'host' | 'embed';
  spaceSlug: string;
  lang: string;
  tabs?: string[];
};
let ctx: Ctx = { mode: 'host', spaceSlug: 's', lang: 'en' };
let pathname = '/en/members';
let screenLayout: Record<string, unknown> | null = null;
let available = {
  energy: false,
  coherence: true,
  pipeline: false,
  memory: false,
};

vi.mock('next/navigation', () => ({ usePathname: () => pathname }));
vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
vi.mock('../white-label-provider', () => ({ useWhiteLabel: () => ctx }));
vi.mock('../use-tab-availability', () => ({
  useTabAvailability: () => ({
    available,
    settled: { energy: true, pipeline: true },
  }),
}));
vi.mock('@hypha-platform/core/client', () => ({
  useSpaceBySlug: () => ({ space: { screenLayout } }),
}));
vi.mock('@hypha-platform/ui', () => ({
  Avatar: ({ children }: { children: React.ReactNode }) => (
    <span>{children}</span>
  ),
  // The real bar measures itself; the shell only needs its slots.
  MenuTop: ({
    logoNode,
    logoHref,
    trailingAction,
  }: {
    logoNode: React.ReactNode;
    logoHref: string;
    trailingAction: React.ReactNode;
  }) => (
    <header data-testid="top-bar">
      <a href={logoHref}>{logoNode}</a>
      {trailingAction}
    </header>
  ),
}));
vi.mock('@hypha-platform/epics', async () => {
  const layout = await import(
    '../../../../../../packages/epics/src/common/app-layout-mode'
  );
  const nav = await import(
    '../../../../../../packages/epics/src/common/space-section-nav'
  );
  return {
    OptimizedAvatarImage: () => <img alt="" />,
    focusNounTabLabel: layout.focusNounTabLabel,
    splitFocusMobileSections: layout.splitFocusMobileSections,
    namedSpaceScreen: nav.namedSpaceScreen,
    SPACE_DASHBOARD_BOARD_PARAM: nav.SPACE_DASHBOARD_BOARD_PARAM,
    SPACE_DASHBOARD_BOARD_VALUE: nav.SPACE_DASHBOARD_BOARD_VALUE,
    SPACE_SECTION_NAV_ICONS: new Proxy(
      {},
      { get: () => () => <svg data-icon /> },
    ),
  };
});
vi.mock('../profile-menu', () => ({
  WhiteLabelProfileMenu: ({
    showAuthControl,
  }: {
    showAuthControl: boolean;
  }) => (
    <button type="button" data-testid="profile" data-auth={showAuthControl} />
  ),
}));

import { WhiteLabelHostShell } from '../host-shell';
import { WhiteLabelSectionNav } from '../section-nav';

const shell = (
  over: Partial<React.ComponentProps<typeof WhiteLabelHostShell>> = {},
) => (
  <WhiteLabelHostShell
    spaceSlug="s"
    title="Acme Space"
    logoUrl="/logo.png"
    showAuthControl={false}
    hasMenu
    coherenceEnabled
    memoryEnabled={false}
    {...over}
  >
    <main>page</main>
  </WhiteLabelHostShell>
);

const labelsIn = (el: HTMLElement) =>
  within(el)
    .getAllByRole('link')
    .map((a) => a.getAttribute('aria-label') ?? a.textContent);

describe('white-label host shell', () => {
  beforeEach(() => {
    ctx = { mode: 'host', spaceSlug: 's', lang: 'en' };
    pathname = '/en/members';
    screenLayout = null;
    available = {
      energy: false,
      coherence: true,
      pipeline: false,
      memory: false,
    };
  });
  afterEach(cleanup);

  it('draws the top bar with the Space name (not Hypha), the profile menu, the sidebar and the bottom bar', () => {
    const { container } = render(shell());
    const top = screen.getByTestId('top-bar');
    expect(within(top).getByText('Acme Space')).toBeTruthy();
    expect(top.textContent).not.toMatch(/hypha/i);
    expect(within(top).getByTestId('profile')).toBeTruthy();
    expect(container.querySelector('[data-wl-sidebar]')).not.toBeNull();
    expect(container.querySelector('[data-wl-bottom-bar]')).not.toBeNull();
    expect(screen.getByText('page')).toBeTruthy();
  });

  it('the sidebar and the bottom bar are shown by the xl breakpoint, as in the main app', () => {
    const { container } = render(shell());
    const side = container.querySelector('[data-wl-sidebar]') as HTMLElement;
    const bar = container.querySelector('[data-wl-bottom-bar]') as HTMLElement;
    expect(side.className).toMatch(/\bhidden\b/);
    expect(side.className).toMatch(/\bxl:flex\b/);
    expect(bar.className).toMatch(/\bxl:hidden\b/);
  });

  it('the sidebar lists the same screens as the layers feed (no client tabs: product order minus unavailable)', () => {
    const { container } = render(shell());
    const side = container.querySelector('[data-wl-sidebar]') as HTMLElement;
    expect(labelsIn(side)).toEqual([
      'overview',
      'context',
      'Agreements',
      'quests',
      'Members',
      'Treasury',
      'Signals',
      'Calendar',
      'ecosystem',
    ]);
  });

  it('client tabs: their order and only their screens; an unavailable one is dropped', () => {
    ctx.tabs = ['members', 'energy', 'calendar'];
    const { container } = render(shell());
    const side = container.querySelector('[data-wl-sidebar]') as HTMLElement;
    expect(labelsIn(side)).toEqual(['Members', 'Calendar']);
  });

  it("the Space's hidden-on-phone screens leave the bottom bar only", () => {
    ctx.tabs = ['overview', 'members', 'calendar'];
    screenLayout = { hiddenMobile: ['members'] };
    const { container } = render(shell());
    const side = container.querySelector('[data-wl-sidebar]') as HTMLElement;
    const bar = container.querySelector('[data-wl-bottom-bar]') as HTMLElement;
    expect(labelsIn(side)).toEqual(['overview', 'Members', 'Calendar']);
    expect(labelsIn(bar)).toEqual(['overview', 'Calendar']);
  });

  it('up to five screens stay on the root bar; more go behind the Space-name tab', () => {
    ctx.tabs = ['overview', 'members', 'calendar', 'quests', 'agreements'];
    let r = render(shell());
    let bar = r.container.querySelector('[data-wl-bottom-bar]') as HTMLElement;
    expect(within(bar).getAllByRole('link')).toHaveLength(5);
    cleanup();

    ctx.tabs = [
      'overview',
      'members',
      'calendar',
      'quests',
      'agreements',
      'treasury',
    ];
    r = render(shell());
    bar = r.container.querySelector('[data-wl-bottom-bar]') as HTMLElement;
    // Four root slots plus the Space-name tab; the rest wait on the second row.
    expect(within(bar).getAllByRole('link')).toHaveLength(5);
    expect(within(bar).getByText('nounSpace')).toBeTruthy();
    cleanup();

    // An overflow screen open: the rest of the menu shows on the second row.
    pathname = '/en/treasury';
    r = render(shell());
    bar = r.container.querySelector('[data-wl-bottom-bar]') as HTMLElement;
    expect(within(bar).getAllByRole('link')).toHaveLength(7);
  });

  it('every menu link is a white-label URL, never a main-app one', () => {
    ctx.tabs = undefined;
    const { container } = render(shell());
    const hrefs = Array.from(container.querySelectorAll('a')).map((a) =>
      a.getAttribute('href'),
    );
    expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs) {
      expect(href).toMatch(/^\/en(\/|$)/);
      expect(href).not.toMatch(/\/dho\/|\/embed\//);
    }
  });

  it('the active screen is marked in both menus', () => {
    const { container } = render(shell());
    for (const sel of ['[data-wl-sidebar]', '[data-wl-bottom-bar]']) {
      const el = container.querySelector(sel) as HTMLElement;
      const current = el.querySelectorAll('[aria-current="page"]');
      expect(current).toHaveLength(1);
      expect(current[0]?.getAttribute('href')).toBe('/en/members');
    }
  });

  it('one screen only: no sidebar and no bottom bar', () => {
    ctx.tabs = ['overview'];
    const { container } = render(shell({ hasMenu: false }));
    expect(container.querySelector('[data-wl-sidebar]')).toBeNull();
    expect(container.querySelector('[data-wl-bottom-bar]')).toBeNull();
    expect(screen.getByTestId('top-bar')).toBeTruthy();
  });

  it('hands the login setting to the profile menu', () => {
    render(shell({ showAuthControl: true }));
    expect(screen.getByTestId('profile').getAttribute('data-auth')).toBe(
      'true',
    );
  });

  it('the frame keeps its bare tab row and draws no shell', () => {
    ctx = { mode: 'embed', spaceSlug: 's', lang: 'en' };
    pathname = '/embed/s/en/members';
    const { container } = render(
      <WhiteLabelSectionNav
        spaceSlug="s"
        coherenceEnabled
        memoryEnabled={false}
      />,
    );
    expect(container.querySelector('nav ul')).not.toBeNull();
    expect(container.querySelector('[data-wl-host-shell]')).toBeNull();
    expect(container.querySelector('[data-wl-sidebar]')).toBeNull();
    expect(container.querySelector('[data-wl-bottom-bar]')).toBeNull();
  });
});
