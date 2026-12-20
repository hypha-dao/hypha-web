// @vitest-environment jsdom
import * as React from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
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
let settled = { energy: true, pipeline: true };
/** `null`: the client fetch has not returned the Space yet. */
let fetched: { screenLayout: Record<string, unknown> | null } | null = null;
let width = 1440;

vi.mock('next/navigation', () => ({ usePathname: () => pathname }));
vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
vi.mock('../white-label-provider', () => ({ useWhiteLabel: () => ctx }));
vi.mock('../use-tab-availability', () => ({
  useTabAvailability: () => ({ available, settled }),
}));
vi.mock('@hypha-platform/core/client', () => ({
  useSpaceBySlug: () => ({
    space: fetched === null ? { screenLayout } : fetched,
  }),
}));
vi.mock('@hypha-platform/ui', () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => (
    <>{children}</>
  );
  return {
    MOBILE_BREAKPOINT_PX: 768,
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
        <a href={logoHref} data-testid="logo">
          {logoNode}
        </a>
        {trailingAction}
      </header>
    ),
    // The shared sidebar: its own breakpoint rules are tested in packages/ui;
    // here, what the shell hands it.
    SidebarProvider: ({
      children,
      open,
      defaultOpen: _d,
      onOpenChange: _o,
      ...rest
    }: {
      children: React.ReactNode;
      open?: boolean;
      defaultOpen?: boolean;
      onOpenChange?: unknown;
    } & Record<string, unknown>) => (
      <div {...rest} data-open={String(open)}>
        {children}
      </div>
    ),
    Sidebar: ({
      children,
      collapsible,
      side,
      variant: _v,
      railBreakpoint,
      ...rest
    }: {
      children: React.ReactNode;
      collapsible?: string;
      side?: string;
      variant?: string;
      railBreakpoint?: string;
    } & Record<string, unknown>) => (
      <aside
        {...rest}
        data-collapsible-mode={collapsible}
        data-side={side}
        data-rail-breakpoint={railBreakpoint}
      >
        {children}
      </aside>
    ),
    SidebarHeader: ({
      children,
      className: _c,
      style: _s,
    }: {
      children: React.ReactNode;
      className?: string;
      style?: unknown;
    }) => <div>{children}</div>,
    SidebarContent: Pass,
    SidebarGroup: Pass,
    SidebarGroupContent: Pass,
    SidebarMenu: ({ children }: { children: React.ReactNode }) => (
      <ul>{children}</ul>
    ),
    SidebarMenuItem: ({ children }: { children: React.ReactNode }) => (
      <li>{children}</li>
    ),
    SidebarMenuButton: Pass,
  };
});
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
    spaceMenuLabel: nav.spaceMenuLabel,
    SPACE_DASHBOARD_BOARD_PARAM: nav.SPACE_DASHBOARD_BOARD_PARAM,
    SPACE_DASHBOARD_BOARD_VALUE: nav.SPACE_DASHBOARD_BOARD_VALUE,
    SPACE_SECTION_NAV_ICONS: new Proxy(
      {},
      { get: () => () => <svg data-icon /> },
    ),
  };
});
vi.mock('../profile-menu', () => ({
  WhiteLabelTopBarControls: ({
    showAuthControl,
  }: {
    showAuthControl: boolean;
  }) => <div data-testid="controls" data-auth={showAuthControl} />,
}));

import { WhiteLabelShell } from '../shell';

const shell = (
  over: Partial<React.ComponentProps<typeof WhiteLabelShell>> = {},
) => (
  <WhiteLabelShell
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
  </WhiteLabelShell>
);

const labelsIn = (el: HTMLElement) =>
  within(el)
    .getAllByRole('link')
    .map((a) => a.getAttribute('aria-label') ?? a.textContent);

describe('white-label shell', () => {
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
    settled = { energy: true, pipeline: true };
    fetched = null;
    width = 1440;
    window.matchMedia = ((query: string) => ({
      matches: width >= Number(/\d+/.exec(query)?.[0]),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => {
    cleanup();
    document.documentElement.style.removeProperty('--sidebar-left-width');
  });

  it('draws the top bar with the Space name (not Hypha), its controls, the sidebar and the bottom bar', () => {
    const { container } = render(shell());
    const top = screen.getByTestId('top-bar');
    expect(within(top).getByText('Acme Space')).toBeTruthy();
    expect(top.textContent).not.toMatch(/hypha/i);
    expect(within(top).getByTestId('controls')).toBeTruthy();
    expect(container.querySelector('[data-wl-sidebar]')).not.toBeNull();
    expect(container.querySelector('[data-wl-bottom-bar]')).not.toBeNull();
    expect(top.closest('[data-app-chrome]')).not.toBeNull();
    expect(
      container.querySelector('[data-wl-sidebar][data-app-chrome]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-wl-bottom-bar][data-app-chrome]'),
    ).not.toBeNull();
    expect(screen.getByText('page')).toBeTruthy();
  });

  it("the sidebar is the main app's shared one (icon rail, left), and the bottom bar is below xl", () => {
    const { container } = render(shell());
    const side = container.querySelector('[data-wl-sidebar]') as HTMLElement;
    const bar = container.querySelector('[data-wl-bottom-bar]') as HTMLElement;
    // `collapsible="icon"`: the shared Sidebar draws the full-height 72px rail
    // from xl and hides it below xl (the main app's Focus rule).
    expect(side.dataset.collapsibleMode).toBe('icon');
    expect(side.dataset.side).toBe('left');
    expect(bar.className).toMatch(/\bxl:hidden\b/);
    const shellEl = container.querySelector('[data-wl-shell]') as HTMLElement;
    expect(shellEl.style.getPropertyValue('--sidebar-width-icon')).toBe('72px');
    expect(shellEl.style.getPropertyValue('--sidebar-width')).toBe('320px');
  });

  it("the Space's logo expands the rail to the labelled menu and collapses it again", () => {
    const { container } = render(shell());
    const side = container.querySelector('[data-wl-sidebar]') as HTMLElement;
    const shellEl = container.querySelector('[data-wl-shell]') as HTMLElement;
    const toggle = () =>
      side.querySelector('[data-wl-menu-toggle]') as HTMLButtonElement;
    expect(shellEl.dataset.open).toBe('false');
    expect(within(side).queryByText('Members')).toBeNull();
    expect(
      document.documentElement.style.getPropertyValue('--sidebar-left-width'),
    ).toBe('72px');
    expect(toggle().getAttribute('aria-label')).toBe('openMenu');

    fireEvent.click(toggle());
    expect(shellEl.dataset.open).toBe('true');
    expect(within(side).getByText('Members')).toBeTruthy();
    expect(within(side).getByText('Acme Space')).toBeTruthy();
    expect(
      document.documentElement.style.getPropertyValue('--sidebar-left-width'),
    ).toBe('320px');

    fireEvent.click(toggle());
    expect(shellEl.dataset.open).toBe('false');
  });

  it('below xl: no left chrome width and the menu cannot be open', () => {
    width = 1100;
    const { container } = render(shell());
    const shellEl = container.querySelector('[data-wl-shell]') as HTMLElement;
    fireEvent.click(
      container.querySelector('[data-wl-menu-toggle]') as HTMLButtonElement,
    );
    expect(shellEl.dataset.open).toBe('false');
    expect(
      document.documentElement.style.getPropertyValue('--sidebar-left-width'),
    ).toBe('0px');
  });

  describe('in the frame (rail from md)', () => {
    const left = () =>
      document.documentElement.style.getPropertyValue('--sidebar-left-width');
    const parts = (container: HTMLElement) => ({
      side: container.querySelector('[data-wl-sidebar]') as HTMLElement,
      bar: container.querySelector('[data-wl-bottom-bar]') as HTMLElement,
      shellEl: container.querySelector('[data-wl-shell]') as HTMLElement,
      toggle: () =>
        container.querySelector('[data-wl-menu-toggle]') as HTMLButtonElement,
      backdrop: () => container.querySelector('[data-wl-menu-backdrop]'),
    });
    beforeEach(() => {
      ctx = { mode: 'embed', spaceSlug: 's', lang: 'en' };
      width = 1100;
    });

    it('between md and xl the rail is on and the bottom bar is off', () => {
      const { side, bar } = parts(render(shell()).container);
      expect(side.dataset.railBreakpoint).toBe('md');
      expect(bar.className).toMatch(/\bmd:hidden\b/);
      expect(bar.className).not.toMatch(/\bxl:hidden\b/);
      expect(left()).toBe('72px');
    });

    it('below md the bottom bar takes over', () => {
      width = 390;
      const { shellEl, toggle } = parts(render(shell()).container);
      fireEvent.click(toggle());
      expect(shellEl.dataset.open).toBe('false');
      expect(left()).toBe('0px');
    });

    it('below xl the labelled menu lies over the page and closes on the backdrop, Escape or a screen', async () => {
      // As in the app: the provider takes over link clicks in the capture
      // phase, so the link's own handlers never run.
      const { side, shellEl, toggle, backdrop } = parts(
        render(
          <div
            onClickCapture={(e) => {
              if (!(e.target as Element).closest('a')) return;
              e.preventDefault();
              e.stopPropagation();
            }}
          >
            {shell()}
          </div>,
        ).container,
      );
      const closers = [
        () => fireEvent.click(backdrop() as Element),
        () => fireEvent.keyDown(window, { key: 'Escape' }),
        () => fireEvent.click(within(side).getByText('Members')),
      ];
      for (const close of closers) {
        fireEvent.click(toggle());
        expect(shellEl.dataset.open).toBe('true');
        expect(backdrop()).not.toBeNull();
        expect(left()).toBe('72px');
        close();
        await waitFor(() => expect(shellEl.dataset.open).toBe('false'));
        expect(backdrop()).toBeNull();
      }
    });

    it('keyboard focus follows the menu button on open, close and Escape', () => {
      const { toggle } = parts(render(shell()).container);
      const focused = () => document.activeElement?.getAttribute('aria-label');
      fireEvent.click(toggle());
      expect(focused()).toBe('closeMenu');
      fireEvent.click(toggle());
      expect(focused()).toBe('openMenu');
      fireEvent.click(toggle());
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(focused()).toBe('openMenu');
    });

    it('closing on the backdrop or by picking a screen also returns focus to the menu button', async () => {
      const { side, toggle, backdrop } = parts(render(shell()).container);
      const focused = () => document.activeElement?.getAttribute('aria-label');
      fireEvent.click(toggle());
      fireEvent.click(backdrop() as Element);
      expect(focused()).toBe('openMenu');

      fireEvent.click(toggle());
      const link = within(side).getByText('Members');
      // jsdom cannot follow the link.
      link.addEventListener('click', (e) => e.preventDefault());
      fireEvent.click(link);
      await waitFor(() => expect(focused()).toBe('openMenu'));
    });

    it('while the menu lies over the page, the page is inert', () => {
      const { toggle } = parts(render(shell()).container);
      const column = screen.getByText('page').parentElement
        ?.parentElement as HTMLElement;
      expect(column.hasAttribute('inert')).toBe(false);
      fireEvent.click(toggle());
      expect(column.hasAttribute('inert')).toBe(true);
    });

    it('a menu opened beside the page is closed when the frame narrows', () => {
      width = 1440;
      const listeners: (() => void)[] = [];
      window.matchMedia = ((query: string) => ({
        get matches() {
          return width >= Number(/\d+/.exec(query)?.[0]);
        },
        media: query,
        addEventListener: (_: string, l: () => void) => listeners.push(l),
        removeEventListener: () => {},
      })) as unknown as typeof window.matchMedia;
      const { shellEl, toggle, backdrop } = parts(render(shell()).container);
      fireEvent.click(toggle());
      width = 1100;
      act(() => listeners.forEach((l) => l()));
      expect(shellEl.dataset.open).toBe('false');
      expect(backdrop()).toBeNull();
    });

    it('with the rail on, the page keeps no room for a bottom bar', () => {
      render(shell());
      expect(
        document.documentElement.style.getPropertyValue('--mobile-tab-offset'),
      ).toBe('0px');
    });

    it('from xl the menu pushes the page, as on a host', () => {
      width = 1440;
      const { toggle, backdrop } = parts(render(shell()).container);
      fireEvent.click(toggle());
      expect(backdrop()).toBeNull();
      expect(left()).toBe('320px');
    });
  });

  it('a mapped host keeps the rail from xl', () => {
    width = 1100;
    const { container } = render(shell());
    const side = container.querySelector('[data-wl-sidebar]') as HTMLElement;
    expect(side.dataset.railBreakpoint).toBe('xl');
    expect(
      document.documentElement.style.getPropertyValue('--sidebar-left-width'),
    ).toBe('0px');
  });

  it('both menus are labelled as the Space navigation', () => {
    const { container } = render(shell());
    const labels = Array.from(container.querySelectorAll('nav')).map((n) =>
      n.getAttribute('aria-label'),
    );
    expect(labels).toEqual(['spaceNavigation', 'spaceNavigation']);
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
      'myWallet',
      'chat',
    ]);
  });

  it('client tabs: their order and only their screens; an unavailable one is dropped', () => {
    ctx.tabs = ['members', 'energy', 'calendar'];
    const { container } = render(shell());
    const side = container.querySelector('[data-wl-sidebar]') as HTMLElement;
    expect(labelsIn(side)).toEqual(['Members', 'Calendar']);
  });

  it('a Space that shows Wallet: its entry is in the sidebar and the phone bottom bar, by name, with the wallet icon slot and its own URL', () => {
    ctx.tabs = ['overview', 'wallet', 'members'];
    const { container } = render(shell());
    const side = container.querySelector('[data-wl-sidebar]') as HTMLElement;
    const bar = container.querySelector('[data-wl-bottom-bar]') as HTMLElement;
    expect(labelsIn(side)).toEqual(['overview', 'myWallet', 'Members']);
    expect(labelsIn(bar)).toEqual(['overview', 'myWallet', 'Members']);
    for (const menu of [side, bar]) {
      const link = within(menu)
        .getAllByRole('link')
        .find(
          (a) => (a.getAttribute('aria-label') ?? a.textContent) === 'myWallet',
        ) as HTMLElement;
      expect(link.getAttribute('href')).toBe('/en/wallet');
    }
  });

  it('a Space that hides Wallet on the phone only: the sidebar keeps it, the bottom bar drops it', () => {
    ctx.tabs = ['overview', 'wallet', 'members'];
    screenLayout = {
      order: ['overview', 'wallet', 'members'],
      hiddenMobile: ['wallet'],
    };
    const { container } = render(shell());
    const side = container.querySelector('[data-wl-sidebar]') as HTMLElement;
    const bar = container.querySelector('[data-wl-bottom-bar]') as HTMLElement;
    expect(labelsIn(side)).toContain('myWallet');
    expect(labelsIn(bar)).not.toContain('myWallet');
  });

  it('a tab list without wallet (a read-only host, or a Space that hides it): no entry', () => {
    ctx.tabs = ['overview', 'members'];
    const { container } = render(shell());
    const side = container.querySelector('[data-wl-sidebar]') as HTMLElement;
    const bar = container.querySelector('[data-wl-bottom-bar]') as HTMLElement;
    expect(labelsIn(side)).not.toContain('myWallet');
    expect(labelsIn(bar)).not.toContain('myWallet');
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
    expect(screen.getByTestId('logo').getAttribute('href')).toBe(
      '/en/overview',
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

  it('hands the login setting to the top-bar controls', () => {
    render(shell({ showAuthControl: true }));
    expect(screen.getByTestId('controls').getAttribute('data-auth')).toBe(
      'true',
    );
  });

  it('on an overflow screen only that screen is the current page (not also the Space-name tab)', () => {
    ctx.tabs = [
      'overview',
      'members',
      'calendar',
      'quests',
      'agreements',
      'treasury',
    ];
    pathname = '/en/treasury';
    const { container } = render(shell());
    const bar = container.querySelector('[data-wl-bottom-bar]') as HTMLElement;
    const current = bar.querySelectorAll('[aria-current="page"]');
    expect(current).toHaveLength(1);
    expect(current[0]?.getAttribute('href')).toBe('/en/treasury');
  });

  it('the logo opens Overview even when the client lists another screen first; the first screen when Overview is left out', () => {
    ctx.tabs = ['members', 'overview', 'calendar'];
    let r = render(shell());
    expect(screen.getByTestId('logo').getAttribute('href')).toBe(
      '/en/overview',
    );
    cleanup();
    ctx.tabs = ['members', 'calendar'];
    r = render(shell());
    expect(screen.getByTestId('logo').getAttribute('href')).toBe('/en/members');
    r.unmount();
  });

  it('the Space name is capped to leave room for the controls (more on a host with Sign in)', () => {
    const width = (auth: boolean) => {
      const { unmount } = render(shell({ showAuthControl: auth }));
      const el = screen.getByText('Acme Space');
      const max = (el as HTMLElement).style.maxWidth;
      unmount();
      return max;
    };
    expect(width(false)).toContain('100vw - 12rem');
    expect(width(true)).toContain('100vw - 18rem');
  });

  it('energy community: the logo opens the same Overview as the menu (the Space dashboard)', () => {
    available.energy = true;
    const { container } = render(shell());
    const side = container.querySelector('[data-wl-sidebar]') as HTMLElement;
    const overview = within(side).getByLabelText('overview');
    expect(overview.getAttribute('href')).toMatch(/^\/en\/overview\?/);
    expect(screen.getByTestId('logo').getAttribute('href')).toBe(
      overview.getAttribute('href'),
    );
  });

  it('while energy and pipeline load, the rail keeps its place; it hides only once the final list has one screen', () => {
    ctx.tabs = ['overview', 'energy'];
    settled = { energy: false, pipeline: true };
    let r = render(shell());
    expect(r.container.querySelector('[data-wl-sidebar]')).not.toBeNull();
    cleanup();

    settled = { energy: true, pipeline: true };
    r = render(shell());
    expect(r.container.querySelector('[data-wl-sidebar]')).toBeNull();
    cleanup();

    available.energy = true;
    r = render(shell());
    expect(r.container.querySelector('[data-wl-sidebar]')).not.toBeNull();
  });

  it("before the Space's fetch returns, the server's screen layout already shapes the phone menu and names", () => {
    ctx.tabs = ['overview', 'members', 'calendar'];
    // Not fetched yet: the client has no layout for the Space.
    screenLayout = null;
    const { container } = render(
      shell({
        initialScreenLayout: {
          hiddenMobile: ['members'],
          noun: { kind: 'community' },
        } as never,
      }),
    );
    const bar = container.querySelector('[data-wl-bottom-bar]') as HTMLElement;
    expect(labelsIn(bar)).toEqual(['overview', 'Calendar']);
  });

  describe('in the frame', () => {
    /** Per menu: each link's name and its screen (the path after the prefix). */
    const menusOf = (prefix: RegExp) => {
      const { container, unmount } = render(shell());
      const menus = ['[data-wl-sidebar]', '[data-wl-bottom-bar]'].map((sel) =>
        Array.from(
          (container.querySelector(sel) as HTMLElement).querySelectorAll('a'),
        ).map((a) => [
          a.getAttribute('aria-label') ?? a.textContent,
          (a.getAttribute('href') ?? '').replace(prefix, '').split('?')[0],
          a.getAttribute('aria-current'),
        ]),
      );
      unmount();
      return menus;
    };

    it.each([
      ['no client tabs', undefined],
      ["a client's list", ['members', 'overview', 'energy', 'calendar']],
      [
        'more screens than the root bar holds',
        ['overview', 'members', 'calendar', 'quests', 'agreements', 'treasury'],
      ],
    ])('same menus as a read-only host (%s)', (_name, tabs) => {
      ctx = { mode: 'host', spaceSlug: 's', lang: 'en', tabs };
      pathname = '/en/members';
      const host = menusOf(/^\/en\//);
      ctx = { mode: 'embed', spaceSlug: 's', lang: 'en', tabs };
      pathname = '/embed/s/en/members';
      expect(menusOf(/^\/embed\/s\/en\//)).toEqual(host);
    });

    it('every menu link stays under /embed and keeps the client; the logo too', () => {
      ctx = {
        mode: 'embed',
        spaceSlug: 's',
        lang: 'en',
        clientId: 'c1',
      } as Ctx;
      pathname = '/embed/s/en/members';
      const { container } = render(shell());
      const links = Array.from(container.querySelectorAll('a'));
      expect(links.length).toBeGreaterThan(1);
      for (const a of links) {
        expect(a.getAttribute('href')).toMatch(
          /^\/embed\/s\/en\/[a-z-]+\?(.*&)?client=c1/,
        );
      }
      expect(screen.getByTestId('logo').getAttribute('href')).toBe(
        '/embed/s/en/overview?client=c1',
      );
    });
  });
});
