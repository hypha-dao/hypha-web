'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useParams, usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import {
  ArrowLeftRight,
  Building2,
  House,
  LayoutDashboard,
  LayoutGrid,
  Globe2,
  MessagesSquare,
  Network,
  PenLine,
  Plus,
  Rows3,
  Settings,
  Users,
  Zap,
  Wallet,
} from 'lucide-react';
import {
  resolveSpaceNounLabel,
  sanitizeSpaceNoun,
  type SpaceNounKind,
} from '@hypha-platform/core/space/screen-layout';
import { useAuthentication } from '@hypha-platform/authentication';
import { useMe, useSpaceBySlug } from '@hypha-platform/core/client';
import { MEMBER_ENERGY_MEMBERSHIP_SWR } from '@hypha-platform/core/energy-home';
import type { Locale } from '@hypha-platform/i18n';
import { cn } from '@hypha-platform/ui-utils';

import {
  focusMobileSecondaryItems,
  focusNounTabLabel,
  isAppMenuItemVisible,
  splitFocusMobileSections,
} from '../../common/app-layout-mode';
import { getDhoSpaceSlugFromPathname } from '../../common/get-dho-space-slug-from-pathname';
import {
  useAppLayoutMode,
  useRecentSpaceSlug,
} from '../../common/use-app-layout-mode';
import {
  toLinkPrefetch,
  useEnergyOverviewIdleGate,
} from '../../common/use-after-idle';
import {
  buildSpaceSectionNavItems,
  namedSpaceScreen,
} from '../../common/space-section-nav';
import type { SpaceSectionNavKey } from '../../common/space-section-nav';
import { SPACE_SECTION_NAV_ICONS } from '../../common/space-section-nav-icons';
import { isNetworkPath } from '../../common/use-is-space-context';
import {
  buildWalletSectionNavItems,
  isWalletSectionNavActive,
} from '../../wallet/components/wallet-section-nav';
import {
  buildMessagesSectionNavItems,
  isMessagesSectionNavActive,
  isMessagesSectionPath,
} from './messages-section-nav';
import { useMemberIntelligence } from '../../common/member-intelligence-swr';
import { useSpaceEnergy } from '../../treasury/hooks/use-space-energy';
import { useMemberEnergyCommunities } from './member-home-energy-panel';
import {
  HOME_VIEW_EVENT,
  readHomeView,
  writeHomeView,
  type HomeView,
} from './member-home-view';
import { useMessagesScreenCount } from './my-connections';
import {
  shouldShowMessagesNav,
  shouldShowSpacesScreen,
} from './app-nav-visibility';
import { spacesTabHref } from '../../common/app-navigation-session';

const NetworkQuickCreate = dynamic(
  () =>
    import('../../network-exchange/network-quick-create').then(
      (mod) => mod.NetworkQuickCreate,
    ),
  { ssr: false },
);

const OPEN_MOBILE_CREATE = 'hypha:open-mobile-create';

/** Same marks as the space naming choice in space settings. */
const FOCUS_NOUN_ICONS: Record<SpaceNounKind, typeof LayoutGrid> = {
  space: LayoutGrid,
  community: Users,
  organisation: Building2,
  ecosystem: Network,
  other: PenLine,
};

const iconClass = 'block h-5 w-5 shrink-0';
/** Secondary strip — a step quieter than primary tab icons. */
const subIconClass = 'block h-4 w-4 shrink-0';
/** Bar is fixed. Glyphs use px so the spacing scale cannot make them taller than the row. */
const TAB_BAR_PX = 68;
const SUB_NAV_PX = 52;
const TAB_GLYPH_PX = 28;
const SUB_GLYPH_PX = 22;
const TAB_CENTER_GLYPH_PX = 36;

function segmentActive(pathname: string, segment: string) {
  return pathname.split('/').includes(segment);
}

export function MobileContentFrame({ children }: { children: ReactNode }) {
  return children;
}

export function MobileTabBar({
  spaceMemoryEnabled = false,
}: {
  spaceMemoryEnabled?: boolean;
}) {
  const t = useTranslations('Navigation');
  const tCommon = useTranslations('Common');
  const tCoherence = useTranslations('CoherenceTab');
  const tNetwork = useTranslations('NetworkExchange');
  const tMyWallet = useTranslations('MyWallet');
  const tConnections = useTranslations('Connections');
  const tHome = useTranslations('MemberHome');
  const tEnergy = useTranslations('MemberHome.energy');
  const tTreasury = useTranslations('TreasuryTab');
  const tSelectNavigation = useTranslations('SelectNavigationAction');
  const tSpaces = useTranslations('Spaces');
  const pathname = usePathname() ?? '';
  const prefetchNav = useEnergyOverviewIdleGate();
  const params = useParams<{ lang?: string }>();
  const lang = (typeof params.lang === 'string' ? params.lang : 'en') as Locale;
  const { person } = useMe();
  const showMessages = shouldShowMessagesNav(person?.primaryOrientation);
  const showSpaces = shouldShowSpacesScreen(person?.primaryOrientation);
  const onHome =
    pathname === `/${lang}/my-dashboard` ||
    pathname === `/${lang}/my-dashboard/` ||
    pathname === `/${lang}/home` ||
    pathname === `/${lang}/home/`;
  const { communities: energyCommunities } = useMemberEnergyCommunities(
    person?.slug,
    MEMBER_ENERGY_MEMBERSHIP_SWR,
  );
  const showEnergy = energyCommunities.length > 0;
  const { data: membership } = useMemberIntelligence();
  const memberSpaces = membership?.spaces ?? [];
  const singleSpace = memberSpaces.length === 1 ? memberSpaces[0] : null;
  const { isAuthenticated, logout } = useAuthentication();
  const { resolvedTheme, setTheme } = useTheme();
  const [createOpen, setCreateOpen] = useState(false);
  const [homeView, setHomeView] = useState<HomeView>('ai');
  const [mounted, setMounted] = useState(false);
  const unreadCount = useMessagesScreenCount();

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const sync = () => setHomeView(readHomeView());
    sync();
    window.addEventListener(HOME_VIEW_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(HOME_VIEW_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  useEffect(() => {
    const openCreate = () => {
      setCreateOpen(true);
    };
    window.addEventListener(OPEN_MOBILE_CREATE, openCreate);
    return () => window.removeEventListener(OPEN_MOBILE_CREATE, openCreate);
  }, []);

  useEffect(() => {
    setCreateOpen(false);
  }, [pathname]);

  const routeSpaceSlug = getDhoSpaceSlugFromPathname(pathname);
  const recentSpaceSlug = useRecentSpaceSlug();
  const layoutMode = useAppLayoutMode();
  const menuSlug =
    layoutMode === 'focus'
      ? routeSpaceSlug ?? recentSpaceSlug ?? undefined
      : routeSpaceSlug;
  const { space, isLoading: spaceLoading } = useSpaceBySlug(menuSlug ?? '');
  const { data: spaceEnergy } = useSpaceEnergy(menuSlug);
  const spaceMenu = useMemo((): Array<{
    key: string;
    href: string;
    label: string;
    active: boolean;
    icon: ReactNode;
  }> => {
    if (menuSlug) {
      const labelFor = (key: SpaceSectionNavKey): string => {
        const fallback = (() => {
          switch (key) {
            case 'overview':
              return tCommon('overview');
            case 'agreements':
              return tCommon('Agreements');
            case 'quests':
              return tCommon('quests');
            case 'members':
              return tCommon('Members');
            case 'treasury':
              return tCommon('Treasury');
            case 'wallet':
              return t('myWallet');
            case 'messages':
              return t('chat');
            case 'calendar':
              return tCommon('Calendar');
            case 'coherence':
              return tCommon('Signals');
            case 'pipeline':
              return tCommon('Pipeline');
            case 'energy':
              return tCommon('Energy');
            case 'rewards':
              return tTreasury('rewardsSection.title');
            case 'memory':
              return tCoherence('spaceMemory');
            case 'context':
              return tCommon('context');
            case 'ecosystem-navigation':
              return tSelectNavigation('ecosystem');
            default:
              return key;
          }
        })();
        return namedSpaceScreen(key, fallback, space?.screenLayout, lang);
      };
      return buildSpaceSectionNavItems({
        lang,
        spaceSlug: menuSlug,
        pathname,
        pipelineEnabled: Boolean(space?.pipelineEnabled),
        energyEnabled: Boolean(spaceEnergy?.enabled),
        coherenceEnabled: true,
        memoryEnabled: spaceMemoryEnabled,
        screenLayout: space?.screenLayout,
        forMobile: true,
      }).map((item) => {
        const Icon = SPACE_SECTION_NAV_ICONS[item.key];
        return {
          key: item.key,
          href: item.href,
          label: labelFor(item.key),
          active: item.active,
          icon: <Icon className={subIconClass} strokeWidth={1.5} />,
        };
      });
    }
    return [];
  }, [
    lang,
    pathname,
    space?.pipelineEnabled,
    space?.screenLayout,
    spaceEnergy?.enabled,
    menuSlug,
    spaceMemoryEnabled,
    t,
    tCoherence,
    tCommon,
    tSelectNavigation,
    tTreasury,
  ]);

  const focusMenu =
    layoutMode === 'focus' && space && menuSlug
      ? splitFocusMobileSections(spaceMenu)
      : null;
  const useFocusBar = Boolean(focusMenu && focusMenu.root.length > 0);
  const showFocusNounTab = Boolean(focusMenu && focusMenu.more.length > 0);
  const focusMoreActive = Boolean(focusMenu?.more.some((item) => item.active));
  const spaceNoun = sanitizeSpaceNoun(space?.screenLayout?.noun);
  const nounLabel = focusNounTabLabel(
    spaceNoun.kind,
    spaceNoun.kind === 'other'
      ? resolveSpaceNounLabel(spaceNoun, lang, {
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
  const FocusNounIcon = FOCUS_NOUN_ICONS[spaceNoun.kind];
  // While the focused space is still loading, keep today's bar off so Network
  // does not flash in. With no space at all, fall back to today's bar.
  const showMemberTabs =
    !useFocusBar &&
    !(layoutMode === 'focus' && Boolean(menuSlug) && (spaceLoading || space));
  const showNetworkTab = isAppMenuItemVisible(layoutMode, `/${lang}/network`);
  const showAppMenu = useFocusBar || showMemberTabs;
  const appTabCount = useFocusBar
    ? (focusMenu?.root.length ?? 0) + (showFocusNounTab ? 1 : 0)
    : 2 +
      Number(showNetworkTab) +
      Number(showEnergy) +
      Number(showMessages) +
      Number(showSpaces);

  const dashboardHref = `/${lang}/home`;
  const connectionsHref = `/${lang}/messages`;
  const membershipSlugs = memberSpaces
    .map((space) => space.slug?.trim())
    .filter((slug): slug is string => Boolean(slug));
  const spacesHref = spacesTabHref({
    lang,
    membershipSlugs,
    currentSlug: getDhoSpaceSlugFromPathname(pathname),
  });
  const spacesLabel = singleSpace ? t('space') : t('mySpaces');
  const walletHref = `/${lang}/my-wallet`;
  const networkHref = `/${lang}/network`;
  const profileHref = person?.slug
    ? `/${lang}/profile/${person.slug}`
    : `/${lang}/profile/signup`;

  const dashboardActive = !createOpen && onHome && homeView !== 'energy';
  const energyActive = !createOpen && onHome && homeView === 'energy';
  // Member inbox only. A space Messages screen (`/dho/{slug}/messages`)
  // shares the segment and must not light this strip or the app Messages tab.
  const connectionsActive = !createOpen && isMessagesSectionPath(pathname);
  const spacesActive =
    !createOpen &&
    (segmentActive(pathname, 'my-spaces') || segmentActive(pathname, 'dho'));
  const walletActive = !createOpen && segmentActive(pathname, 'my-wallet');
  const networkActive = !createOpen && segmentActive(pathname, 'network');

  // Member-area secondary screens (wallet / messages / network / home views).
  // Live in the bottom strip — never as a floating overlay over page content.
  type StripItem = {
    key: string;
    label: string;
    active: boolean;
    icon: ReactNode;
    href?: string;
    onClick?: () => void;
  };
  const memberSecondaryStrip = useMemo((): StripItem[] => {
    if (onHome && homeView !== 'energy') {
      return [
        {
          key: 'classic',
          label: tHome('viewClassic'),
          active: homeView === 'classic',
          icon: <Rows3 className={subIconClass} strokeWidth={1.5} />,
          onClick: () =>
            writeHomeView(homeView === 'classic' ? 'ai' : 'classic'),
        },
        {
          key: 'field',
          label: tHome('viewField'),
          active: homeView === 'field',
          icon: <LayoutDashboard className={subIconClass} strokeWidth={1.5} />,
          onClick: () => writeHomeView(homeView === 'field' ? 'ai' : 'field'),
        },
      ];
    }
    if (walletActive) {
      return buildWalletSectionNavItems(walletHref).map((item) => {
        const Icon = item.icon;
        return {
          key: item.key,
          label: tMyWallet(item.labelKey),
          active: isWalletSectionNavActive(item, pathname),
          icon: <Icon className={subIconClass} strokeWidth={1.5} />,
          href: item.href,
        };
      });
    }
    if (connectionsActive) {
      return buildMessagesSectionNavItems(connectionsHref).map((item) => {
        const Icon = item.icon;
        return {
          key: item.key,
          label: tConnections(item.labelKey),
          active: isMessagesSectionNavActive(item, pathname),
          icon: <Icon className={subIconClass} strokeWidth={1.5} />,
          href: item.href,
        };
      });
    }
    if (networkActive && isNetworkPath(pathname)) {
      const exchangeHref = `${networkHref}/exchange`;
      const exchangeActive =
        pathname === exchangeHref || pathname.startsWith(`${exchangeHref}/`);
      return [
        {
          key: 'network',
          label: t('network'),
          active: !exchangeActive,
          icon: <Globe2 className={subIconClass} strokeWidth={1.5} />,
          href: networkHref,
        },
        {
          key: 'exchange',
          label: tNetwork('navExchange'),
          active: exchangeActive,
          icon: <ArrowLeftRight className={subIconClass} strokeWidth={1.5} />,
          href: exchangeHref,
        },
      ];
    }
    return [];
  }, [
    connectionsActive,
    connectionsHref,
    homeView,
    networkActive,
    networkHref,
    onHome,
    pathname,
    t,
    tConnections,
    tHome,
    tMyWallet,
    tNetwork,
    walletActive,
    walletHref,
  ]);

  // Focus: overflow screens on the space-name row. A space screen on the
  // root bar has no secondary row.
  // Expanded: space sections only — no home / energy / wallet / messages strip.
  // Complete: member-area secondaries when present, otherwise space sections.
  const secondLevel: StripItem[] =
    layoutMode === 'focus'
      ? focusMobileSecondaryItems({
          overflowActive: focusMoreActive,
          overflow: focusMenu?.more ?? [],
          onSpaceRoute: Boolean(routeSpaceSlug),
          memberStrip: memberSecondaryStrip,
        })
      : layoutMode === 'expanded'
      ? spaceMenu
      : memberSecondaryStrip.length > 0
      ? memberSecondaryStrip
      : spaceMenu;
  const showSectionStrip = secondLevel.length > 0;

  useEffect(() => {
    const px =
      (showAppMenu ? TAB_BAR_PX : 0) + (showSectionStrip ? SUB_NAV_PX : 0);
    document.documentElement.style.setProperty(
      '--mobile-tab-offset',
      `calc(${px}px + env(safe-area-inset-bottom, 0px))`,
    );
    return () => {
      document.documentElement.style.removeProperty('--mobile-tab-offset');
    };
  }, [showAppMenu, showSectionStrip]);

  if (!mounted) return null;
  if (!showSectionStrip && !showAppMenu) return null;

  return createPortal(
    <>
      <div
        className={cn(
          'fixed inset-x-0 z-[35] flex flex-col border-t border-border bg-page-background transition-transform duration-300 ease-out xl:hidden',
          !createOpen && 'pointer-events-none',
        )}
        style={{
          top: 70,
          bottom:
            'var(--mobile-tab-offset, calc(64px + env(safe-area-inset-bottom, 0px)))',
          transform: createOpen ? 'translateY(0)' : 'translateY(100%)',
        }}
        aria-hidden={!createOpen}
        inert={!createOpen}
      >
        <div className="narrow-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <NetworkQuickCreate lang={lang} enabled={createOpen} />
          <div className="mt-6 border border-border">
            <p className="border-b border-border px-3 py-2 text-[11px] tracking-[0.14em] text-muted-foreground uppercase">
              {t('settings')}
            </p>
            <Link
              href={profileHref}
              className="flex items-center gap-3 border-b border-border px-3 py-3 text-2 text-foreground hover:bg-accent-2"
              onClick={() => setCreateOpen(false)}
            >
              <Settings className={iconClass} strokeWidth={1.25} aria-hidden />
              {t('myProfile')}
            </Link>
            <button
              type="button"
              className="flex w-full items-center gap-3 border-b border-border px-3 py-3 text-left text-2 text-foreground hover:bg-accent-2"
              onClick={() =>
                setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')
              }
            >
              <span className="flex-1">
                {resolvedTheme === 'dark'
                  ? t('switchToLightMode')
                  : t('switchToDarkMode')}
              </span>
            </button>
            {isAuthenticated ? (
              <button
                type="button"
                className="flex w-full items-center px-3 py-3 text-left text-2 text-error-11 hover:bg-accent-2"
                onClick={() => logout()}
              >
                {t('logout')}
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-page-background xl:hidden"
        style={{
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
        aria-label={t('openMenu')}
      >
        {showSectionStrip ? (
          // Outer scrolls; inner `mx-auto` centers when the row fits. Do not put
          // `justify-center` on the scrollport — overflowing centered flex clips
          // the first tab and scrollLeft cannot reach it.
          <div
            className="flex items-center overflow-x-auto border-b border-border bg-background-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            style={{ height: SUB_NAV_PX }}
            aria-label={t('mySpaces')}
          >
            <div className="mx-auto flex h-full w-max items-center gap-0.5 px-2">
              {secondLevel.map((item) => {
                const className = cn(
                  'flex h-full w-[4.25rem] shrink-0 flex-col items-center justify-center gap-0.5 border-0 bg-transparent px-0.5 text-muted-foreground',
                  item.active && 'text-foreground',
                );
                const glyph = (
                  <>
                    <span
                      className={cn(
                        'grid shrink-0 place-items-center',
                        item.active && 'border-t border-foreground',
                      )}
                      style={{ width: SUB_GLYPH_PX, height: SUB_GLYPH_PX }}
                    >
                      {item.icon}
                    </span>
                    <span className="max-w-full truncate text-[9px] leading-tight tracking-tight">
                      {item.label}
                    </span>
                  </>
                );
                if (item.href) {
                  return (
                    <Link
                      key={item.key}
                      href={item.href}
                      prefetch={toLinkPrefetch(prefetchNav)}
                      aria-current={item.active ? 'page' : undefined}
                      className={className}
                    >
                      {glyph}
                    </Link>
                  );
                }
                return (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={item.active}
                    aria-label={item.label}
                    onClick={item.onClick}
                    className={className}
                  >
                    {glyph}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
        {showAppMenu ? (
          <div
            className="mx-auto grid max-w-lg items-end px-1"
            style={{
              height: TAB_BAR_PX,
              gridTemplateColumns: `repeat(${appTabCount}, minmax(0, 1fr))`,
            }}
          >
            {useFocusBar && focusMenu
              ? focusMenu.root.map((item) => {
                  const Icon =
                    SPACE_SECTION_NAV_ICONS[item.key as SpaceSectionNavKey];
                  return (
                    <TabLink
                      key={item.key}
                      href={item.href}
                      label={item.label}
                      active={!createOpen && item.active}
                      badge={item.key === 'messages' ? unreadCount : 0}
                      prefetch={toLinkPrefetch(prefetchNav)}
                      onClick={() => setCreateOpen(false)}
                      icon={<Icon className={iconClass} strokeWidth={1.25} />}
                    />
                  );
                })
              : null}
            {useFocusBar && focusMenu && showFocusNounTab ? (
              <TabLink
                href={focusMenu.more[0]?.href ?? '#'}
                label={nounLabel}
                active={!createOpen && focusMoreActive}
                prefetch={toLinkPrefetch(prefetchNav)}
                onClick={() => setCreateOpen(false)}
                icon={
                  <FocusNounIcon className={iconClass} strokeWidth={1.25} />
                }
              />
            ) : null}
            {showMemberTabs ? (
              <TabLink
                href={dashboardHref}
                label={t('myDashboard')}
                active={dashboardActive}
                prefetch={toLinkPrefetch(prefetchNav)}
                onClick={() => {
                  writeHomeView('ai');
                  setCreateOpen(false);
                }}
                icon={<House className={iconClass} strokeWidth={1.25} />}
              />
            ) : null}
            {showMemberTabs && showEnergy ? (
              <TabLink
                href={dashboardHref}
                label={tEnergy('title')}
                active={energyActive}
                prefetch={toLinkPrefetch(prefetchNav)}
                onClick={() => {
                  writeHomeView('energy');
                  setCreateOpen(false);
                }}
                icon={<Zap className={iconClass} strokeWidth={1.25} />}
              />
            ) : null}
            {showMemberTabs && showMessages ? (
              <TabLink
                href={connectionsHref}
                label={t('chat')}
                active={connectionsActive}
                badge={unreadCount}
                prefetch={toLinkPrefetch(prefetchNav)}
                onClick={() => setCreateOpen(false)}
                icon={
                  <MessagesSquare className={iconClass} strokeWidth={1.25} />
                }
              />
            ) : null}
            {showMemberTabs ? (
              <TabLink
                href={walletHref}
                label={t('myWallet')}
                active={walletActive}
                prefetch={toLinkPrefetch(prefetchNav)}
                onClick={() => setCreateOpen(false)}
                icon={<Wallet className={iconClass} strokeWidth={1.25} />}
              />
            ) : null}
            {showMemberTabs && showSpaces ? (
              <TabLink
                href={spacesHref}
                label={spacesLabel}
                active={spacesActive}
                // Bare space-root and overview hops can soft-navigate through
                // an energy redirect. Prefetching that on Focus → Complete was
                // crashing the messages screen (React #318).
                prefetch={false}
                onClick={() => setCreateOpen(false)}
                icon={<LayoutGrid className={iconClass} strokeWidth={1.25} />}
              />
            ) : null}
            {showMemberTabs && showNetworkTab ? (
              <TabLink
                href={networkHref}
                label={t('network')}
                active={networkActive}
                prefetch={toLinkPrefetch(prefetchNav)}
                onClick={() => setCreateOpen(false)}
                icon={<Globe2 className={iconClass} strokeWidth={1.25} />}
              />
            ) : null}
          </div>
        ) : null}
      </nav>
    </>,
    document.body,
  );
}

function TabLink({
  href,
  label,
  active,
  center,
  badge = 0,
  prefetch = null,
  onClick,
  icon,
}: {
  href: string;
  label: string;
  active: boolean;
  center?: boolean;
  badge?: number;
  prefetch?: boolean | null;
  onClick: () => void;
  icon: ReactNode;
}) {
  return (
    <Link
      href={href}
      prefetch={prefetch}
      aria-current={active ? 'page' : undefined}
      onClick={onClick}
      className={cn(
        'flex flex-col items-center justify-end gap-0.5 overflow-visible pb-2 text-muted-foreground',
        active && 'text-foreground',
      )}
    >
      <span className="relative">
        <TabGlyph active={active} center={center}>
          {icon}
        </TabGlyph>
        {badge > 0 ? (
          <span
            className="absolute -top-1 -right-1 inline-grid min-h-4 min-w-4 place-items-center bg-foreground px-1 text-[9px] font-medium leading-none tabular-nums text-background"
            aria-hidden
          >
            {badge > 99 ? '99+' : badge}
          </span>
        ) : null}
      </span>
      <span className="max-w-full truncate px-0.5 text-[10px] leading-tight tracking-tight">
        {label}
      </span>
    </Link>
  );
}

export function MobileCreateButton() {
  const t = useTranslations('Navigation');
  return (
    <button
      type="button"
      className="grid h-[36px] w-[36px] place-items-center text-foreground xl:hidden"
      aria-label={t('create')}
      onClick={() => window.dispatchEvent(new Event(OPEN_MOBILE_CREATE))}
    >
      <Plus className="h-5 w-5" strokeWidth={1.25} aria-hidden />
    </button>
  );
}

function TabGlyph({
  active,
  center,
  children,
}: {
  active: boolean;
  center?: boolean;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        'grid shrink-0 place-items-center',
        center &&
          cn(
            'border bg-page-background',
            active ? 'border-foreground' : 'border-border',
          ),
        active && !center && 'border-t border-foreground',
      )}
      style={{
        width: center ? TAB_CENTER_GLYPH_PX : TAB_GLYPH_PX,
        height: center ? TAB_CENTER_GLYPH_PX : TAB_GLYPH_PX,
        marginTop: center ? -10 : undefined,
      }}
    >
      {children}
    </span>
  );
}
