'use client';

import { Logo } from '../atoms';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Menu } from 'lucide-react';
import { RxCross1 } from 'react-icons/rx';
import { usePathname } from 'next/navigation';
import clsx from 'clsx';
import Link from 'next/link';
import {
  resolveDesktopClusterWidth,
  shouldUseCompactHeader,
} from './menu-top-compact';

type MenuTopProps = {
  children?: React.ReactNode;
  leadingAction?: React.ReactNode;
  trailingAction?: React.ReactNode;
  mobileAction?: React.ReactNode;
  logoHref?: string;
  logoText?: string;
  logoNode?: React.ReactNode;
  /** Sits right after the logo, in the left cluster. */
  afterLogo?: React.ReactNode;
  hrefTarget?: string;
  openMenuLabel?: string;
  closeMenuLabel?: string;
  showMobileHamburger?: boolean;
  compactSafeThresholdPx?: number;
  compactReleaseThresholdPx?: number;
  compactDataAttribute?: string;
  showLeadingActionOnlyWhenCompact?: boolean;
};

/** Gap reserved between leading cluster and desktop actions in the free-space math. */
const ROW_CLUSTER_GAP_PX = 16;

export const MenuTop = ({
  children,
  leadingAction,
  trailingAction,
  mobileAction,
  logoHref,
  logoText,
  logoNode,
  afterLogo,
  hrefTarget,
  openMenuLabel = 'Open menu',
  closeMenuLabel = 'Close menu',
  showMobileHamburger = true,
  // Leftover pixels after the logo and the desktop links. Enter compact only
  // when that leftover goes negative (the links would overflow). Require a
  // few extra pixels to expand again so ResizeObserver noise cannot flicker.
  // A side panel is not an input — it compacts the bar only by narrowing the row.
  compactSafeThresholdPx = 0,
  compactReleaseThresholdPx = 16,
  compactDataAttribute = 'data-compact-header',
  showLeadingActionOnlyWhenCompact = false,
}: MenuTopProps) => {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const leadingClusterRef = useRef<HTMLDivElement>(null);
  const desktopActionsRef = useRef<HTMLDivElement>(null);
  const [headerHeight, setHeaderHeight] = useState(0);
  // Conservative SSR/first-paint: prefer compact until measured (avoids overlap flash).
  const [isCompact, setIsCompact] = useState(true);
  const isCompactRef = useRef(true);
  const desktopNeededRef = useRef(0);
  const pathname = usePathname();

  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!showMobileHamburger) {
      setIsMobileMenuOpen(false);
    }
  }, [showMobileHamburger]);

  /** Publish measured height so side panels / overlays align with this bar (see e2e menu-top-consistent-height). */
  useLayoutEffect(() => {
    const el = headerRef.current;
    if (!el || typeof document === 'undefined') return;

    const publish = () => {
      const h = Math.round(el.getBoundingClientRect().height);
      if (h > 0) {
        document.documentElement.style.setProperty(
          '--menu-top-height',
          `${h}px`,
        );
        setHeaderHeight(h);
      }
    };

    publish();
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.documentElement.style.removeProperty('--menu-top-height');
    };
  }, []);

  useLayoutEffect(() => {
    if (typeof window === 'undefined') return;
    const rowEl = rowRef.current;
    const leadEl = leadingClusterRef.current;
    const desktopEl = desktopActionsRef.current;
    if (!rowEl || !leadEl || !desktopEl) return;

    let raf = 0;
    const mobileMq = window.matchMedia('(max-width: 767px)');

    const evaluate = () => {
      raf = 0;
      const rowWidth = rowEl.getBoundingClientRect().width;
      const leadWidth = leadEl.getBoundingClientRect().width;
      const liveDesktopWidth = Math.max(
        desktopEl.scrollWidth,
        desktopEl.offsetWidth,
        desktopEl.getBoundingClientRect().width,
      );
      const hadDesktopMeasure = desktopNeededRef.current > 0;
      const desktopNeeded = resolveDesktopClusterWidth({
        measuredPx: liveDesktopWidth,
        isCompact: isCompactRef.current,
        cachedPx: desktopNeededRef.current,
      });
      if (desktopNeeded > 0) {
        desktopNeededRef.current = desktopNeeded;
      }

      const freeSpace =
        rowWidth - leadWidth - desktopNeeded - ROW_CLUSTER_GAP_PX;
      // First real measure uses the fit test, not the "stay compact" band.
      // The bar starts compact, so a wide row (including one narrowed by a
      // side panel that still fits the links) must expand before paint
      // instead of remaining overflow-hidden.

      const nextCompact = shouldUseCompactHeader({
        freeSpacePx: freeSpace,
        isCurrentlyCompact: hadDesktopMeasure && isCompactRef.current,
        enterBelowPx: compactSafeThresholdPx,
        exitBelowPx: compactReleaseThresholdPx,
        forceCompactViewport: mobileMq.matches,
      });

      if (nextCompact !== isCompactRef.current) {
        isCompactRef.current = nextCompact;
        setIsCompact(nextCompact);
      }
    };

    const schedule = () => {
      if (raf !== 0) return;
      raf = window.requestAnimationFrame(evaluate);
    };

    const ro = new ResizeObserver(schedule);
    ro.observe(rowEl);
    ro.observe(leadEl);
    ro.observe(desktopEl);
    const onMobileMq = () => schedule();
    if (typeof mobileMq.addEventListener === 'function') {
      mobileMq.addEventListener('change', onMobileMq);
    } else {
      // Safari < 14
      mobileMq.addListener(onMobileMq);
    }
    window.addEventListener('resize', schedule);
    // Run before paint. `schedule()` waits a frame, so the first paint stayed
    // on the compact (overflow-hidden) nav and clipped the wordmark.
    evaluate();

    return () => {
      if (raf !== 0) {
        window.cancelAnimationFrame(raf);
      }
      ro.disconnect();
      if (typeof mobileMq.removeEventListener === 'function') {
        mobileMq.removeEventListener('change', onMobileMq);
      } else {
        mobileMq.removeListener(onMobileMq);
      }
      window.removeEventListener('resize', schedule);
    };
    // Intentionally omit `isCompact`: hysteresis lives in isCompactRef so toggling
    // compact does not tear down ResizeObserver (which itself caused re-entry jitter).
  }, [compactReleaseThresholdPx, compactSafeThresholdPx]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.setAttribute(
      compactDataAttribute,
      isCompact ? 'true' : 'false',
    );
    return () => {
      document.documentElement.removeAttribute(compactDataAttribute);
    };
  }, [compactDataAttribute, isCompact]);

  return (
    <header
      ref={headerRef}
      className={clsx(
        'relative z-30 flex h-[70px] min-w-0 flex-shrink-0 items-center justify-between gap-x-2 gap-y-2',
        'hypha-topbar bg-page-background px-4',
        /*
         * Span the flex gap between SidebarInset and the fixed left rail so the underline meets
         * the sidebar seam cleanly. The right panel draws its own matching border, which avoids
         * a doubled or awkward underline where the main top menu and right panel meet.
         */
        'after:pointer-events-none after:absolute after:bottom-0 after:h-px after:bg-border',
        'after:left-[calc(-1_*_var(--sidebar-left-width,0px))]',
        'after:right-0',
      )}
    >
      <div
        ref={rowRef}
        data-menu-top-row=""
        className={clsx(
          'mx-auto flex w-full min-w-0 items-center gap-x-2',
          // Start-align so a tight row cannot shove the logo off the left
          // ("ypha"). The desktop cluster pins itself to the right; when it
          // does not fit, compact mode hides it instead of scrolling.
          children || trailingAction ? 'justify-start' : 'justify-center',
        )}
      >
        <div
          ref={leadingClusterRef}
          data-menu-top-leading=""
          // The space name may shrink. The logo inside stays shrink-0, and the
          // trailing cluster is shrink-0, so a long name cannot push the profile out.
          className="flex min-w-0 shrink items-center gap-1.5 sm:gap-2"
        >
          {leadingAction ? (
            <div
              className={clsx(
                'flex min-w-0 items-center gap-1.5 sm:gap-2',
                showLeadingActionOnlyWhenCompact && !isCompact ? 'hidden' : '',
              )}
            >
              {leadingAction}
            </div>
          ) : null}
          {logoNode ? (
            logoHref ? (
              <Link
                href={logoHref}
                target={hrefTarget}
                rel={
                  hrefTarget === '_blank' ? 'noopener noreferrer' : undefined
                }
                className="inline-flex shrink-0 items-center"
              >
                {logoNode}
              </Link>
            ) : (
              <div className="inline-flex shrink-0 items-center">
                {logoNode}
              </div>
            )
          ) : logoText ? (
            logoHref ? (
              <Link
                href={logoHref}
                target={hrefTarget}
                rel={
                  hrefTarget === '_blank' ? 'noopener noreferrer' : undefined
                }
                className="inline-flex h-[36px] max-w-[min(12rem,40vw)] items-center truncate text-xl font-medium leading-none tracking-tight text-foreground sm:max-w-[22rem] sm:text-3xl"
              >
                {logoText}
              </Link>
            ) : (
              <span className="inline-flex h-[36px] max-w-[min(12rem,40vw)] items-center truncate text-xl font-medium leading-none tracking-tight text-foreground sm:max-w-[22rem] sm:text-3xl">
                {logoText}
              </span>
            )
          ) : logoHref ? (
            <Logo width={96} href={logoHref} target={hrefTarget} />
          ) : null}
          {afterLogo}
        </div>

        {/* Desktop Nav + Trailing action (right-aligned group).
            Always mount so desktopActionsRef is available on first paint —
            a children/trailingAction guard would skip ResizeObserver setup and
            leave isCompact stuck true if content appears later.
            When compact, keep `flex w-max` so intrinsic width stays measurable;
            dropping `flex` was collapsing scrollWidth on iPad WebKit and
            oscillating compact ↔ expanded every frame. */}
        <div
          ref={desktopActionsRef}
          id="menu-top-actions"
          className={clsx(
            !(children || trailingAction)
              ? 'hidden'
              : 'flex w-max items-center gap-2',
            isCompact
              ? // Keep flex + intrinsic width while out of flow. Zero-height clip
                // avoids document scroll growth; cache still guards WebKit quirks.
                'pointer-events-none absolute left-0 top-0 h-0 overflow-hidden opacity-0'
              : 'relative ml-auto',
          )}
          aria-hidden={isCompact || undefined}
        >
          {children}
          {trailingAction ? (
            <div className="hidden shrink-0 items-center xl:flex">
              {trailingAction}
            </div>
          ) : null}
        </div>

        {/* Compact action group (right side): chat, profile, optional hamburger.
            Always show below `xl` so auth (e.g. Sign in) stays visible whenever the
            desktop action row is hidden by the app layout; `isCompact` still controls
            xl+ when the desktop group is collapsed into this column. */}
        <div
          data-menu-top-trailing=""
          className={clsx(
            'ml-auto shrink-0 items-center gap-1.5 max-xl:flex sm:gap-2',
            isCompact ? 'xl:flex' : 'xl:hidden',
          )}
        >
          {trailingAction ? (
            <div data-menu-top-tools="" className="flex shrink-0 items-center">
              {trailingAction}
            </div>
          ) : null}
          {mobileAction || showMobileHamburger ? (
            <div
              data-menu-top-end=""
              className="relative z-30 flex shrink-0 items-center gap-1.5 sm:gap-2"
            >
              {mobileAction ? (
                <div className="flex shrink-0 items-center">{mobileAction}</div>
              ) : null}
              {showMobileHamburger ? (
                <button
                  type="button"
                  className="flex h-[36px] w-[36px] items-center justify-center rounded-chrome text-muted-foreground ring-1 ring-border/70 transition-colors hover:bg-muted/80 hover:text-foreground"
                  aria-label={isMobileMenuOpen ? closeMenuLabel : openMenuLabel}
                  aria-expanded={isMobileMenuOpen}
                  aria-controls="mobile-menu"
                  onClick={() => setIsMobileMenuOpen((isOpen) => !isOpen)}
                >
                  {!isMobileMenuOpen && <Menu className="craft-icon" />}
                  {isMobileMenuOpen && <RxCross1 className="craft-icon" />}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Mobile Full Screen Menu */}
        {showMobileHamburger && isMobileMenuOpen && (
          <div
            id="mobile-menu"
            className="fixed inset-x-0 bottom-0 z-40 flex flex-col items-center overflow-y-auto bg-background-2 p-4"
            style={{ top: headerHeight }}
          >
            <div className="flex flex-col space-y-8 items-center">
              {children}
            </div>
          </div>
        )}
      </div>
    </header>
  );
};
