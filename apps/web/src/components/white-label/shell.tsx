'use client';

import * as React from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import {
  Building2,
  LayoutGrid,
  Network,
  PanelLeftClose,
  PenLine,
  Users,
} from 'lucide-react';
import { useSpaceBySlug } from '@hypha-platform/core/client';
import {
  resolveSpaceNounLabel,
  sanitizeSpaceNoun,
  type SpaceNounKind,
  type SpaceScreenLayoutInput,
} from '@hypha-platform/core/space/screen-layout';
import {
  OptimizedAvatarImage,
  focusNounTabLabel,
  splitFocusMobileSections,
} from '@hypha-platform/epics';
import {
  Avatar,
  MenuTop,
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  MOBILE_BREAKPOINT_PX,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

import { showsTabBar } from '@web/lib/white-label/nav';
import { WhiteLabelTopBarControls } from './profile-menu';
import {
  useWhiteLabelMenuItems,
  type WhiteLabelMenuItem,
} from './use-menu-items';
import { useWhiteLabel } from './white-label-provider';

/** Same marks as the Space naming choice in the Space's settings. */
const NOUN_ICONS: Record<SpaceNounKind, typeof LayoutGrid> = {
  space: LayoutGrid,
  community: Users,
  organisation: Building2,
  ecosystem: Network,
  other: PenLine,
};

/**
 * Chrome sizes, as in the main app's Focus view: the icon rail and the
 * expanded menu (`panel-wrap-layout.tsx`), the top bar, and the phone bar.
 * The bottom bar is fixed, so the page keeps room for it through
 * `--mobile-tab-offset` (the same variable the main app uses).
 */
const RAIL_PX = 72;
const EXPANDED_PX = 320;
const TOP_BAR_PX = 70;
const TAB_BAR_PX = 68;
const SUB_NAV_PX = 52;
/** The main app's desktop chrome breakpoint (`xl`): rail above, bottom bar below. */
const XL_QUERY = '(min-width: 1280px)';
/**
 * The frame's breakpoint (`md`). A partner's page column rarely reaches `xl`,
 * and a bar fixed to the bottom of a tall iframe is off the visitor's screen.
 */
const MD_QUERY = `(min-width: ${MOBILE_BREAKPOINT_PX}px)`;
/** The main app's rail and menu surface (`ai-left-panel.tsx`). */
const SURFACE_CLASS = 'bg-background-2 dark:bg-background-5';
/** The main app's menu row (`ai-left-panel.tsx` `MENU_BUTTON_CLASS`). */
const MENU_BUTTON_CLASS =
  'h-10 w-full rounded-none border-0 border-b border-transparent bg-transparent p-0 text-sm font-medium text-foreground shadow-none transition-colors hover:border-transparent hover:bg-transparent hover:text-foreground active:bg-transparent data-[active=true]:border-accent-9 data-[active=true]:!bg-transparent data-[active=true]:text-foreground data-[active=true]:shadow-none group-data-[collapsible=icon]:!h-10 group-data-[collapsible=icon]:!w-full group-data-[collapsible=icon]:!rounded-none group-data-[collapsible=icon]:!bg-transparent group-data-[collapsible=icon]:!p-0 [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:stroke-[1.25] [&_svg]:text-current';

export type WhiteLabelShellProps = {
  spaceSlug: string;
  /** The Space's own name and logo (no Hypha branding on a host). */
  title: string;
  logoUrl: string;
  /** The Space's screen layout as the server read it (menu names, phone menu). */
  initialScreenLayout?: SpaceScreenLayoutInput | null;
  /** Sign in / out and the profile menu: a host with login settings. */
  showAuthControl: boolean;
  /**
   * The chat engine and panel run (a host with login whose Space shows
   * Messages): the top bar then has the chat button for a signed-in visitor.
   */
  chatOn?: boolean;
  /**
   * Decided on the server from the tabs the client and the Space show (one
   * item or none: no menu), so the rail is there from the first paint.
   */
  hasMenu: boolean;
  coherenceEnabled: boolean;
  memoryEnabled: boolean;
  children: React.ReactNode;
};

function useMinWidth(query: string): boolean {
  const [matches, setMatches] = React.useState(false);
  React.useEffect(() => {
    const mq = window.matchMedia(query);
    const sync = () => setMatches(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [query]);
  return matches;
}

/**
 * What a white-label page draws around the Space, on a mapped host and in the
 * frame (iframe) alike: the main app's per-Space Focus view. From `xl`, the Space's menu as the main app's
 * sidebar (the shared `Sidebar`: a full-height icon rail that the Space's logo
 * expands to a labelled menu); a top bar (the Space's name, the language
 * button, the chat button where chat runs, the account); below `xl` the icon
 * bottom bar. In the frame the rail starts at `md` instead, the bottom bar is
 * below `md`, and below `xl` the labelled menu lies over the page. Cross-Space
 * controls (other Spaces, search, notifications, create, AI) do not exist
 * here. The frame is always signed out (`showAuthControl` false), so it has
 * no account control, only language and theme. In the frame the breakpoints,
 * the sticky top bar and the fixed rail and bar follow the iframe's viewport.
 *
 * Only the context the shared parts need is provided (a `SidebarProvider`
 * of its own), never the main app's shell. The menu comes from
 * `useWhiteLabelMenuItems`.
 */
export function WhiteLabelShell({
  spaceSlug,
  title,
  logoUrl,
  initialScreenLayout,
  showAuthControl,
  chatOn = false,
  hasMenu,
  coherenceEnabled,
  memoryEnabled,
  children,
}: WhiteLabelShellProps) {
  const { items, settled } = useWhiteLabelMenuItems(
    spaceSlug,
    { coherenceEnabled, memoryEnabled },
    initialScreenLayout,
  );
  const framed = useWhiteLabel()?.mode === 'embed';
  const wide = useMinWidth(XL_QUERY);
  // The rail is on screen, so the bottom bar is not.
  const desktop = useMinWidth(framed ? MD_QUERY : XL_QUERY);
  const [expanded, setExpanded] = React.useState(false);

  // Until energy and pipeline are known the list can still grow: the rail
  // keeps the place the server gave it, and only hides once the final list
  // has one item or none.
  const railOn =
    hasMenu && (!settled || showsTabBar(items.map((item) => item.key)));
  const mobileItems = items.filter((item) => !item.mobileHidden);
  const mobileOn = hasMenu && showsTabBar(mobileItems.map((item) => item.key));
  // The labelled menu exists only with the rail.
  const open = railOn && desktop && expanded;
  const overlaid = open && !wide;

  // Opening or closing swaps the button that was pressed, which drops keyboard
  // focus. In the frame, put it on the button that took its place.
  const focusToggle = React.useRef(false);
  React.useEffect(() => {
    if (!focusToggle.current) return;
    focusToggle.current = false;
    document.querySelector<HTMLElement>('[data-wl-menu-toggle]')?.focus();
  }, [open]);

  // A new layout starts closed: a menu opened beside the page must not come
  // back lying over it.
  React.useEffect(() => setExpanded(false), [wide, desktop]);

  React.useEffect(() => {
    if (!overlaid) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      focusToggle.current = true;
      setExpanded(false);
    };
    // Picking a screen closes the menu. A window capture listener, because the
    // white-label provider takes over link clicks before the link sees them;
    // deferred, so the link is still in place while that happens.
    const onPick = (event: MouseEvent) => {
      const target = event.target as Element;
      if (target.closest('[data-wl-sidebar] a')) {
        setTimeout(() => {
          focusToggle.current = true;
          setExpanded(false);
        }, 0);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('click', onPick, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('click', onPick, true);
    };
  }, [overlaid]);
  // The logo opens Overview (with the energy query, when the menu has it), or
  // the first screen when the client leaves Overview out.
  const homeHref =
    (items.find((item) => item.key === 'overview') ?? items[0])?.href ?? '#';

  // Overlays and dialogs place themselves beside the left chrome through
  // `--sidebar-left-width`, as in the main app.
  React.useEffect(() => {
    const px =
      railOn && desktop ? (open && !overlaid ? EXPANDED_PX : RAIL_PX) : 0;
    document.documentElement.style.setProperty(
      '--sidebar-left-width',
      `${px}px`,
    );
    return () => {
      document.documentElement.style.removeProperty('--sidebar-left-width');
    };
  }, [railOn, desktop, open, overlaid]);

  return (
    <SidebarProvider
      defaultOpen={false}
      open={open}
      onOpenChange={setExpanded}
      data-wl-shell
      className="h-auto min-h-svh"
      style={
        {
          '--sidebar-width': `${EXPANDED_PX}px`,
          '--sidebar-width-icon': `${RAIL_PX}px`,
        } as React.CSSProperties
      }
    >
      {railOn ? (
        <WhiteLabelSidebar
          items={items}
          title={title}
          logoUrl={logoUrl}
          open={open}
          framed={framed}
          onToggle={() => {
            focusToggle.current = framed;
            setExpanded((value) => !value);
          }}
        />
      ) : null}
      {overlaid ? (
        <div
          data-wl-menu-backdrop
          aria-hidden
          // Above the top bar, below the menu.
          style={{ position: 'fixed', inset: 0, zIndex: 45 }}
          onClick={() => {
            focusToggle.current = true;
            setExpanded(false);
          }}
        />
      ) : null}
      {/* Out of reach of keyboard and screen reader while the menu covers it. */}
      <div className="flex min-w-0 flex-1 flex-col" inert={overlaid}>
        <div
          data-app-chrome
          className="sticky top-0 z-40 shrink-0 bg-page-background"
        >
          <MenuTop
            logoHref={homeHref}
            logoNode={
              <SpaceMark
                title={title}
                logoUrl={logoUrl}
                // With the rail on screen the logo is at the top of it.
                logoInRail={railOn}
                framed={framed}
                withSignIn={showAuthControl}
                withChat={showAuthControl && chatOn}
              />
            }
            trailingAction={
              <WhiteLabelTopBarControls
                showAuthControl={showAuthControl}
                chatOn={chatOn}
              />
            }
            showMobileHamburger={false}
          />
        </div>
        {/* Room for the fixed phone bar (only while it shows). Inline, not a
            `max-xl:` class: the shared stylesheet is not generated from
            classes that only `apps/web` uses. */}
        <div
          className="min-w-0 flex-1"
          style={
            mobileOn && !desktop
              ? { paddingBottom: 'var(--mobile-tab-offset, 0px)' }
              : undefined
          }
        >
          {children}
        </div>
      </div>
      {mobileOn ? (
        <WhiteLabelBottomBar
          spaceSlug={spaceSlug}
          initialScreenLayout={initialScreenLayout}
          items={mobileItems}
          framed={framed}
          shown={!desktop}
        />
      ) : null}
    </SidebarProvider>
  );
}

function SpaceLogo({ logoUrl, size = 36 }: { logoUrl: string; size?: number }) {
  return (
    <Avatar className="shrink-0" style={{ width: size, height: size }}>
      <OptimizedAvatarImage
        src={logoUrl}
        alt=""
        pixelSize={size}
        className="object-cover"
      />
    </Avatar>
  );
}

/**
 * Width left for the Space name on a narrow screen: the page padding, the logo,
 * the gaps and the trailing controls (language, theme, and Sign in on a host
 * with login, plus the chat button where chat runs), in rem. `MenuTop` keeps
 * the logo link from shrinking, so the name is capped here to stay clear of
 * the controls. An estimate with a floor, not a measurement: a long name
 * truncates early rather than run under them.
 */
const TITLE_RESERVED_REM = { readOnly: 12, withSignIn: 18, chatButton: 3 };

/** The Space's own logo and name where the main app shows its wordmark. */
function SpaceMark({
  title,
  logoUrl,
  logoInRail,
  framed,
  withSignIn,
  withChat = false,
}: {
  title: string;
  logoUrl: string;
  logoInRail: boolean;
  framed: boolean;
  withSignIn: boolean;
  withChat?: boolean;
}) {
  const reserved =
    (withSignIn ? TITLE_RESERVED_REM.withSignIn : TITLE_RESERVED_REM.readOnly) +
    (withChat ? TITLE_RESERVED_REM.chatButton : 0);
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <span
        className={cn(
          'shrink-0',
          logoInRail && (framed ? 'md:hidden' : 'xl:hidden'),
        )}
      >
        <SpaceLogo logoUrl={logoUrl} />
      </span>
      <span
        className="min-w-0 truncate text-3 font-medium tracking-tight text-foreground"
        style={{
          maxWidth: `min(14rem, max(3rem, calc(100vw - ${reserved}rem)))`,
        }}
        title={title}
      >
        {title}
      </span>
    </span>
  );
}

/**
 * The Space's menu from `xl` up (`md` in the frame), as the main app's sidebar: the shared
 * `Sidebar` (fixed, full height), collapsed to a 72px icon rail with the
 * Space's logo on top; the logo expands it to the 320px labelled menu, which
 * pushes the page as in the main app. Below that width the shared `Sidebar`
 * hides the rail itself (the bottom bar takes over).
 */
function WhiteLabelSidebar({
  items,
  title,
  logoUrl,
  open,
  framed,
  onToggle,
}: {
  items: WhiteLabelMenuItem[];
  title: string;
  logoUrl: string;
  open: boolean;
  framed: boolean;
  onToggle: () => void;
}) {
  const t = useTranslations('Navigation');
  const tAside = useTranslations('ModalAside');

  return (
    <Sidebar
      side="left"
      variant="sidebar"
      collapsible="icon"
      railBreakpoint={framed ? 'md' : 'xl'}
      data-wl-sidebar
      data-app-chrome
      className={cn('z-[50] border-border', SURFACE_CLASS)}
    >
      <SidebarHeader
        className={cn(
          'flex shrink-0 flex-row items-center gap-2 border-b border-border p-0',
          open ? 'justify-between px-4' : 'justify-center',
          SURFACE_CLASS,
        )}
        style={{ height: TOP_BAR_PX }}
      >
        {open ? (
          <>
            <span className="flex min-w-0 items-center gap-2.5">
              <SpaceLogo logoUrl={logoUrl} />
              <span className="min-w-0 truncate text-3 font-medium tracking-tight text-foreground">
                {title}
              </span>
            </span>
            <button
              type="button"
              onClick={onToggle}
              aria-label={t('closeMenu')}
              title={t('closeMenu')}
              aria-expanded
              data-wl-menu-toggle
              className="flex h-[36px] w-[36px] shrink-0 items-center justify-center text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
            >
              <PanelLeftClose className="craft-icon" aria-hidden />
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={onToggle}
            aria-label={t('openMenu')}
            title={t('openMenu')}
            aria-expanded={false}
            data-wl-menu-toggle
            className="flex h-[36px] w-[36px] shrink-0 items-center justify-center overflow-hidden rounded-full"
          >
            <SpaceLogo logoUrl={logoUrl} />
          </button>
        )}
      </SidebarHeader>
      <SidebarContent
        className={cn('min-h-0 flex-1 overflow-y-auto', SURFACE_CLASS)}
      >
        <SidebarGroup className="p-2">
          <SidebarGroupContent>
            <nav aria-label={tAside('spaceNavigation')}>
              <SidebarMenu className="gap-2">
                {items.map((item) => (
                  <SidebarMenuItem key={item.key}>
                    <SidebarMenuButton
                      asChild
                      tooltip={open ? undefined : item.label}
                      forceTooltip={!open}
                      isActive={item.active}
                      className={MENU_BUTTON_CLASS}
                    >
                      <Link
                        href={item.href}
                        scroll={false}
                        aria-label={item.label}
                        aria-current={item.active ? 'page' : undefined}
                        className={cn(
                          'flex h-full w-full min-w-0 items-center',
                          open ? 'pl-1.5' : 'justify-center',
                        )}
                      >
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center">
                          <item.Icon
                            className="craft-icon"
                            strokeWidth={1.25}
                            aria-hidden
                          />
                        </span>
                        {open ? (
                          <span className="min-w-0 truncate">{item.label}</span>
                        ) : null}
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </nav>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  );
}

/**
 * The phone (and tablet) bar, below `xl` (below `md` in the frame): the first `FOCUS_MOBILE_ROOT_SLOTS`
 * screens as icon tabs; with more, the Space-name tab opens the rest on a
 * second row (the main app's Focus rules, `splitFocusMobileSections`).
 */
function WhiteLabelBottomBar({
  spaceSlug,
  initialScreenLayout,
  items,
  framed,
  shown,
}: {
  spaceSlug: string;
  initialScreenLayout?: SpaceScreenLayoutInput | null;
  items: WhiteLabelMenuItem[];
  framed: boolean;
  /** False once the rail has taken over: the page keeps no room for the bar. */
  shown: boolean;
}) {
  const tAside = useTranslations('ModalAside');
  const tSpaces = useTranslations('Spaces');
  const ctx = useWhiteLabel();
  const { space } = useSpaceBySlug(spaceSlug);
  const { root, more } = splitFocusMobileSections(items);
  const firstMore = more[0];
  const moreActive = more.some((item) => item.active);
  const secondary = moreActive ? more : [];

  React.useEffect(() => {
    const px = TAB_BAR_PX + (secondary.length > 0 ? SUB_NAV_PX : 0);
    // `0px`, not unset, while the rail replaces the bar: parts that size
    // themselves around it assume a bar when there is no value.
    document.documentElement.style.setProperty(
      '--mobile-tab-offset',
      shown ? `calc(${px}px + env(safe-area-inset-bottom, 0px))` : '0px',
    );
    return () => {
      document.documentElement.style.removeProperty('--mobile-tab-offset');
    };
  }, [secondary.length, shown]);

  const noun = sanitizeSpaceNoun(
    (space?.screenLayout ?? initialScreenLayout ?? undefined)?.noun,
  );
  const nounLabel = focusNounTabLabel(
    noun.kind,
    noun.kind === 'other'
      ? resolveSpaceNounLabel(noun, ctx?.lang ?? 'en', {
          space: '',
          community: '',
          organisation: '',
          ecosystem: '',
        })
      : '',
    {
      space: tSpaces('nounSpace'),
      community: tSpaces('nounCommunity'),
      organisation: tSpaces('nounOrganisation'),
      ecosystem: tSpaces('nounEcosystem'),
      other: tSpaces('nounOther'),
    },
  );
  const NounIcon = NOUN_ICONS[noun.kind];
  const tabCount = root.length + (more.length > 0 ? 1 : 0);

  return (
    <nav
      data-wl-bottom-bar
      data-app-chrome
      aria-label={tAside('spaceNavigation')}
      className={cn(
        'fixed inset-x-0 bottom-0 z-40 border-t border-border bg-page-background',
        framed ? 'md:hidden' : 'xl:hidden',
      )}
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      {secondary.length > 0 ? (
        <div
          className="flex items-center overflow-x-auto border-b border-border bg-background-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          style={{ height: SUB_NAV_PX }}
        >
          <div className="mx-auto flex h-full w-max items-center gap-0.5 px-2">
            {secondary.map((item) => (
              <BarLink key={item.key} item={item} sub />
            ))}
          </div>
        </div>
      ) : null}
      <div
        className="mx-auto grid max-w-lg items-end px-1"
        style={{
          height: TAB_BAR_PX,
          gridTemplateColumns: `repeat(${tabCount}, minmax(0, 1fr))`,
        }}
      >
        {root.map((item) => (
          <BarLink key={item.key} item={item} />
        ))}
        {firstMore ? (
          <BarLink
            item={{
              ...firstMore,
              label: nounLabel,
              active: moreActive,
              Icon: NounIcon,
            }}
            // The current page is the screen on the second row; this tab
            // only shows that its group is open.
            current={false}
          />
        ) : null}
      </div>
    </nav>
  );
}

function BarLink({
  item,
  sub = false,
  current = item.active,
}: {
  item: WhiteLabelMenuItem;
  sub?: boolean;
  /** `aria-current="page"`: the link of the page shown (default: active). */
  current?: boolean;
}) {
  const { href, label, active, Icon } = item;
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={current ? 'page' : undefined}
      className={cn(
        'flex flex-col items-center gap-0.5 text-muted-foreground',
        sub
          ? 'h-full w-[4.25rem] shrink-0 justify-center px-0.5'
          : 'justify-end overflow-visible pb-2',
        active && 'text-foreground',
      )}
    >
      <span
        className={cn(
          'grid shrink-0 place-items-center',
          active && 'border-t border-foreground',
        )}
        style={{ width: sub ? 22 : 28, height: sub ? 22 : 28 }}
      >
        <Icon
          className={sub ? 'block h-4 w-4' : 'block h-5 w-5'}
          strokeWidth={sub ? 1.5 : 1.25}
          aria-hidden
        />
      </span>
      <span
        className={cn(
          'max-w-full truncate px-0.5 leading-tight tracking-tight',
          sub ? 'text-[9px]' : 'text-[10px]',
        )}
      >
        {label}
      </span>
    </Link>
  );
}
