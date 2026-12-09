'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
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
import {
  SPACE_NAME_ICON_PX,
  spaceNameFitsInline,
  spaceNameOverlayWidth,
} from './space-name-fit';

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

const SPACE_NAME_TEXT_CLASS =
  'text-2 font-medium leading-snug tracking-tight text-foreground';

/** Re-measure when the header, logo, or pinned trailing cluster changes width. */
function observeSpaceNameChrome(root: HTMLElement, observer: ResizeObserver) {
  const header = root.closest('header');
  if (header instanceof HTMLElement) observer.observe(header);
  const leading = root.closest('[data-menu-top-leading]');
  if (leading instanceof HTMLElement) {
    observer.observe(leading);
    for (const child of Array.from(leading.children)) {
      if (child instanceof HTMLElement && !child.contains(root)) {
        observer.observe(child);
      }
    }
  }
  const trailing = header?.querySelector('[data-menu-top-trailing]');
  if (trailing instanceof HTMLElement) observer.observe(trailing);
}

/**
 * Room left for an inline name: from the row start to the pinned trailing
 * cluster (menu icons, language, profile), minus anything else in the
 * leading cluster. `Infinity` until that cluster has been laid out.
 */
function readSpaceNameRoom(root: HTMLElement): number {
  const header = root.closest('header');
  const row = header?.querySelector('[data-menu-top-row]');
  const trailing = header?.querySelector('[data-menu-top-trailing]');
  if (!(row instanceof HTMLElement) || !(trailing instanceof HTMLElement)) {
    return Number.POSITIVE_INFINITY;
  }
  const trailingRect = trailing.getBoundingClientRect();
  if (trailingRect.width <= 0) return Number.POSITIVE_INFINITY;
  const rowRect = row.getBoundingClientRect();
  const leading = root.closest('[data-menu-top-leading]');
  let siblings = 0;
  if (leading instanceof HTMLElement) {
    for (const child of Array.from(leading.children)) {
      if (!(child instanceof HTMLElement) || child.contains(root)) continue;
      const width = child.getBoundingClientRect().width;
      if (width > 0) siblings += width + 8;
    }
  }
  // Use the row's own width. A name that has already overflowed pushes the
  // trailing cluster past the row, and its left edge would look like free room.
  return rowRect.width - trailingRect.width - siblings - 8;
}

function readSpaceNameAnchor(root: HTMLElement): {
  left: number;
  height: number;
} | null {
  const header = root.closest('header');
  if (!(header instanceof HTMLElement)) return null;
  const headerRect = header.getBoundingClientRect();
  const slotRect = root.getBoundingClientRect();
  return {
    left: slotRect.left - headerRect.left,
    height: headerRect.height,
  };
}

function readSpaceNameOverlayWidth(root: HTMLElement, labelPx: number): number {
  const header = root.closest('header');
  if (!(header instanceof HTMLElement)) return SPACE_NAME_ICON_PX;
  const headerRect = header.getBoundingClientRect();
  const slotRect = root.getBoundingClientRect();
  const end = header.querySelector('[data-menu-top-end]');
  const endLeft =
    end instanceof HTMLElement
      ? end.getBoundingClientRect().left
      : headerRect.right - 16;
  return spaceNameOverlayWidth({
    labelPx,
    roomPx: endLeft - slotRect.left,
  });
}

/**
 * Phone / tablet space control.
 * The full name stays in the row when it fits beside the menu icons and the
 * profile. When it does not (a long name on an iPhone), only the mark shows.
 * Tap the mark and the name expands over the menu icons, stopping short of
 * the language control and the profile. A second tap opens the space list.
 */
function MemberMobileSpaceSwitcher() {
  const pathname = usePathname() ?? '';
  const slug = getDhoSpaceSlugFromPathname(pathname);
  const { resolvedTheme } = useTheme();
  const { space } = useSpaceBySlug(slug ?? '');
  const tNavigation = useTranslations('Navigation');
  const tAiPanel = useTranslations('AiPanel');
  const [menuOpen, setMenuOpen] = useState(false);
  // Start on the icon so a long name cannot paint past the profile before
  // the row is measured. Short names open up once they are known to fit.
  const [fits, setFits] = useState(false);
  const [peek, setPeek] = useState(false);
  const [box, setBox] = useState<{
    left: number;
    height: number;
    width: number;
  } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const probeRef = useRef<HTMLSpanElement>(null);
  const title = space?.title?.trim() || '';
  const iconUrl = resolveSpaceDisplayLogoUrl(
    space,
    resolvedTheme === 'dark' ? 'dark' : 'light',
  );
  const networkTitle = tAiPanel('networkTitle');
  const label = title || networkTitle;
  const labelRef = useRef(label);
  const expanded = !fits && peek;

  useLayoutEffect(() => {
    const root = rootRef.current;
    const probe = probeRef.current;
    if (!root || !probe) return;

    const measure = () => {
      const availablePx = readSpaceNameRoom(root);
      const labelPx = probe.scrollWidth;
      setFits((current) =>
        spaceNameFitsInline({
          availablePx,
          labelPx,
          collapsed: !current,
        }),
      );
    };

    measure();
    const observer = new ResizeObserver(measure);
    observeSpaceNameChrome(root, observer);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [label]);

  useEffect(() => {
    if (labelRef.current === label) return;
    labelRef.current = label;
    setPeek(false);
    setMenuOpen(false);
  }, [label]);

  useLayoutEffect(() => {
    if (!expanded) {
      setBox((current) => (current === null ? current : null));
      return;
    }
    const anchor = rootRef.current
      ? readSpaceNameAnchor(rootRef.current)
      : null;
    if (!anchor) return;
    setBox({
      left: anchor.left,
      height: anchor.height,
      width: SPACE_NAME_ICON_PX,
    });
  }, [expanded]);

  useEffect(() => {
    if (!expanded) return;
    const root = rootRef.current;
    let frame = 0;
    const apply = () => {
      if (!root) return;
      const anchor = readSpaceNameAnchor(root);
      const labelPx = probeRef.current?.scrollWidth ?? 0;
      if (!anchor) return;
      setBox({
        left: anchor.left,
        height: anchor.height,
        width: readSpaceNameOverlayWidth(root, labelPx),
      });
    };
    frame = window.requestAnimationFrame(() => {
      apply();
      if (root) observeSpaceNameChrome(root, observer);
    });
    const observer = new ResizeObserver(apply);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [expanded, label]);

  useEffect(() => {
    if (fits) setPeek(false);
  }, [fits]);

  useEffect(() => {
    if (!expanded) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (rootRef.current?.contains(target)) return;
      if (
        target instanceof Element &&
        target.closest('[role="menu"], [data-radix-popper-content-wrapper]')
      ) {
        return;
      }
      setPeek(false);
      setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setPeek(false);
      setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [expanded]);

  const onMenuOpenChange = (open: boolean) => {
    if (open && !fits && !peek) {
      setPeek(true);
      return;
    }
    setMenuOpen(open);
    if (!open) setPeek(false);
  };

  const onTriggerPointerDown = (
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    if (fits || peek) return;
    event.preventDefault();
    setPeek(true);
  };

  const mark = title ? (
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
  );

  const showLabel = fits || expanded;

  return (
    <div
      ref={rootRef}
      className={cn(fits ? 'min-w-0 max-w-full' : 'h-[36px] w-[36px] shrink-0')}
    >
      <span
        className="pointer-events-none absolute h-0 w-0 overflow-hidden"
        aria-hidden
      >
        <span
          ref={probeRef}
          className={cn(
            'inline-block w-max whitespace-nowrap',
            SPACE_NAME_TEXT_CLASS,
          )}
        >
          {label}
        </span>
      </span>
      <DropdownMenu open={menuOpen} onOpenChange={onMenuOpenChange}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={cn(
              'flex min-w-0 items-center gap-1.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
              SPACE_NAME_TEXT_CLASS,
              fits && 'h-[36px] max-w-full',
              !fits && !expanded && 'h-[36px] w-[36px] justify-center',
              expanded &&
                'absolute top-0 z-20 box-border overflow-hidden bg-page-background pl-1.5 pr-2 transition-[width] duration-200 ease-out motion-reduce:transition-none',
            )}
            style={
              expanded
                ? {
                    left: box?.left ?? 0,
                    height: box?.height ?? SPACE_NAME_ICON_PX,
                    width: box?.width ?? SPACE_NAME_ICON_PX,
                  }
                : undefined
            }
            aria-label={
              !showLabel
                ? `${label}, ${tNavigation('mySpaces')}`
                : title
                ? tNavigation('mySpaces')
                : networkTitle
            }
            data-testid="member-spaces-switcher"
            data-space-name={fits ? 'inline' : expanded ? 'expanded' : 'icon'}
            title={label}
            onPointerDown={onTriggerPointerDown}
          >
            {mark}
            <span
              className={cn(
                'min-w-0 truncate',
                expanded && 'flex-1',
                !showLabel && 'hidden',
              )}
            >
              {label}
            </span>
            <ChevronsUpDown
              className={cn('h-3 w-3 shrink-0', showLabel ? '' : 'hidden')}
              aria-hidden
            />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          sideOffset={6}
          className="z-[70] w-[min(16rem,calc(100vw-1.5rem))] overflow-hidden rounded-none p-0"
        >
          <div className="h-72">
            <MySpacesSwitcherMenu
              open={menuOpen}
              onSelect={() => {
                setMenuOpen(false);
                setPeek(false);
              }}
            />
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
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
        <div className="min-w-0 max-w-full xl:hidden">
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
