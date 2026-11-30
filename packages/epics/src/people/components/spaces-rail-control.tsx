'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { usePathname } from 'next/navigation';
import { ChevronsUpDown, Circle } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useTranslations } from 'next-intl';
import { useSpaceBySlug } from '@hypha-platform/core/client';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

import { APP_CHROME_ICON_TRIGGER } from '../../common/chrome-radius';
import { getDhoSpaceSlugFromPathname } from '../../common/get-dho-space-slug-from-pathname';
import {
  isConnectionsPath,
  isMemberHomePath,
  isMyWalletPath,
  isNetworkPath,
} from '../../common/use-is-space-context';
import { MySpacesSwitcherMenu } from '../../spaces/components/my-spaces-switcher-menu';
import { SpaceSwitcherMark } from '../../spaces/components/space-switcher-option';
import { resolveSpaceDisplayLogoUrl } from '../../spaces/utils/resolve-space-display-logo-url';
import { MemberHomeMark } from './member-home-mark';

export const SPACES_RAIL_ID = 'member-spaces-rail';

type SpacesRailControlValue = {
  /** A collapsible rail is mounted on this page. */
  active: boolean;
  open: boolean;
  toggle: () => void;
  /** Call from the rail while it is mounted. Returns an unregister function. */
  register: () => () => void;
};

const SpacesRailControlContext = createContext<SpacesRailControlValue | null>(
  null,
);

const inactiveRail: SpacesRailControlValue = {
  active: false,
  open: false,
  toggle: () => {},
  register: () => () => {},
};

export function useSpacesRailControl() {
  return useContext(SpacesRailControlContext) ?? inactiveRail;
}

export function SpacesRailProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(0);
  const register = useCallback(() => {
    setMounted((count) => count + 1);
    return () => setMounted((count) => Math.max(0, count - 1));
  }, []);
  const toggle = useCallback(() => setOpen((current) => !current), []);

  useEffect(() => {
    if (mounted > 0) return;
    setOpen(false);
  }, [mounted]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const value = useMemo<SpacesRailControlValue>(
    () => ({
      active: mounted > 0,
      open: mounted > 0 && open,
      toggle,
      register,
    }),
    [mounted, open, register, toggle],
  );

  return (
    <SpacesRailControlContext.Provider value={value}>
      {children}
    </SpacesRailControlContext.Provider>
  );
}

function showsMobileSpaceSwitcher(pathname: string) {
  return (
    isMemberHomePath(pathname) ||
    isConnectionsPath(pathname) ||
    isMyWalletPath(pathname) ||
    isNetworkPath(pathname) ||
    Boolean(getDhoSpaceSlugFromPathname(pathname))
  );
}

/** Current space opens the spaces list. */
function MemberMobileSpaceSwitcher() {
  const pathname = usePathname() ?? '';
  const slug = getDhoSpaceSlugFromPathname(pathname);
  const { resolvedTheme } = useTheme();
  const { space } = useSpaceBySlug(slug ?? '');
  const tNavigation = useTranslations('Navigation');
  const tAiPanel = useTranslations('AiPanel');
  const [open, setOpen] = useState(false);
  const title = space?.title?.trim() || '';
  const iconUrl = resolveSpaceDisplayLogoUrl(
    space,
    resolvedTheme === 'dark' ? 'dark' : 'light',
  );
  const networkTitle = tAiPanel('networkTitle');
  const label = title || networkTitle;

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex min-w-0 max-w-[min(12rem,46vw)] items-center gap-1.5 text-2 font-medium leading-snug tracking-tight text-foreground"
          aria-label={title ? tNavigation('mySpaces') : networkTitle}
          data-testid="member-spaces-switcher"
        >
          {title ? (
            <SpaceSwitcherMark iconUrl={iconUrl} alt="" />
          ) : (
            // Network / home — mycelium mark, not the AI sparkles fallback.
            <span
              className="grid shrink-0 place-items-center overflow-hidden rounded-full text-foreground"
              style={{ width: 24, height: 24 }}
              aria-hidden
            >
              <MemberHomeMark className="h-5 w-5" />
            </span>
          )}
          <span className="min-w-0 truncate">{label}</span>
          <ChevronsUpDown className="h-3 w-3 shrink-0" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        sideOffset={6}
        className="z-[70] w-[min(16rem,calc(100vw-1.5rem))] overflow-hidden rounded-none p-0"
      >
        <div className="h-72">
          <MySpacesSwitcherMenu open={open} onSelect={() => setOpen(false)} />
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Top bar space control.
 * Phone / tablet (below xl, with the bottom menu) get the space dropdown.
 * Desktop keeps space identity in the AI panel / icon rail — not a second
 * switcher beside the sparkle.
 * The circle is only for a mounted rail on a page that does not use that
 * dropdown, and it leaves at xl.
 */
export function SpacesRailTopToggle({
  hideSpaceSwitcher = false,
}: {
  /** Escape hatch to omit the dropdown when a sibling already owns it. */
  hideSpaceSwitcher?: boolean;
} = {}) {
  const pathname = usePathname() ?? '';
  const { active, open, toggle } = useSpacesRailControl();
  const t = useTranslations('MemberHome');
  const dropdown = showsMobileSpaceSwitcher(pathname);
  const showSwitcher = dropdown && !hideSpaceSwitcher;

  if (!showSwitcher && !active) return null;

  return (
    <>
      {showSwitcher ? (
        <div className="xl:hidden">
          <MemberMobileSpaceSwitcher />
        </div>
      ) : null}
      {active && !dropdown ? (
        <button
          type="button"
          className={cn(APP_CHROME_ICON_TRIGGER, 'xl:hidden')}
          aria-label={t('spacesRail')}
          aria-expanded={open}
          aria-controls={SPACES_RAIL_ID}
          title={t('spacesRail')}
          onClick={toggle}
        >
          <Circle aria-hidden />
        </button>
      ) : null}
    </>
  );
}
