'use client';

import { usePathname } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from 'react';

import {
  bootHoldCount,
  bootOpenedOnServerPaint,
  bootSplashShouldLeave,
  countBootReady,
  dismissBoot,
  getBootVersion,
  isBootDismissed,
  isBootMarked,
  markBootReady,
  noteBootPath,
  subscribeBootReady,
} from '@hypha-platform/epics/boot-ready';
import { BootRootMark, BootSpaceMark } from '@web/components/boot-frame-mark';
import {
  bootSpaceDisplayName,
  readBootSpaceBrand,
  type BootSpaceBrand,
} from '@web/components/boot-space-brand';
import { resolveBootSurface } from '@web/components/boot-surface';
import { isStoredThemeDark } from '@web/components/boot-theme';
import { cn } from '@hypha-platform/ui-utils';

/**
 * Safety valve if a gate never reports and no screen is holding.
 * A hold (root redirect, home data) keeps the splash up — lifting it
 * shows the blank underlay behind the menu.
 */
const BOOT_LIMIT_MS = 12_000;
/** Let the bar reach the end before the frame leaves. */
const FINISH_MS = 320;

/**
 * A server-painted screen (`bootLeavesOnServerPaint`): the frame leaves as
 * soon as the screen's HTML is in the document. `PageMessageScope` renders the
 * `data-boot-page` mark with that HTML, and this rule needs no JavaScript, so
 * the screen is visible while the scripts are still on their way. A browser
 * without `:has()` keeps the frame until this component has hydrated.
 * React streams a pending boundary into a hidden div first; its marker must
 * not uncover the page until that boundary is revealed.
 */
const LEAVE_ON_PAINT_CSS =
  "body:has([data-boot-page]:not([hidden] *)) [data-boot-leaves='paint']{display:none}";

function formatSpaceLabel(template: string, name: string): string {
  return template.replace(/\{name\}/g, name);
}

/** Space copy: "Opening" above a compact wrapping name (matches bar width). */
function SpaceOpeningLabel({
  template,
  name,
}: {
  template: string;
  name: string;
}) {
  const token = '{name}';
  const index = template.indexOf(token);
  const labelClass =
    'm-0 w-[168px] text-center text-[15px] leading-snug tracking-[0.04em]';

  if (index === -1) {
    return (
      <p className={labelClass} style={{ fontFamily: 'inherit' }}>
        {formatSpaceLabel(template, name)}
      </p>
    );
  }

  const before = template.slice(0, index).trim();
  const after = template.slice(index + token.length).trim();

  return (
    <p className={labelClass} style={{ fontFamily: 'inherit' }}>
      {before ? (
        <span className="block text-foreground/70">{before}</span>
      ) : null}
      <span className="block break-words text-balance">{name}</span>
      {after ? <span className="block text-foreground/70">{after}</span> : null}
    </p>
  );
}

/**
 * Brand frame painted with the first HTML. It stays until that first screen
 * is ready. Leaving the screen, or a later visit, does not bring it back.
 *
 * The mark follows the URL: root → Hypha wordmark; `/dho/[slug]` → space logo.
 * Colours follow the saved theme (`localStorage.theme` / `.dark`).
 */
export function BootFrame({
  rootLabel,
  spaceLabelTemplate,
  gates,
}: {
  /** Root splash copy, e.g. "Opening Hypha". */
  rootLabel: string;
  /** Space splash copy with `{name}`, e.g. "Opening {name}". */
  spaceLabelTemplate: string;
  gates: readonly string[];
}) {
  const pathname = usePathname() ?? '';
  const [showThisVisit] = useState(() => !isBootDismissed());
  // First render must match the server. Reading the saved theme or space
  // mark here makes the phone HTML differ and React logs minified error #418.
  const [dark, setDark] = useState(false);

  // Follow the live URL so a root→space redirect can swap to the space mark
  // without tearing the splash down early.
  const surface = resolveBootSurface(pathname);
  const spaceSlug = surface.kind === 'space' ? surface.slug : null;
  const [spaceBrand, setSpaceBrand] = useState<BootSpaceBrand | null>(null);
  const onSpaceBrand = useCallback((brand: BootSpaceBrand | null) => {
    setSpaceBrand(brand);
  }, []);

  useLayoutEffect(() => {
    noteBootPath(pathname);
    setDark(isStoredThemeDark());
  }, [pathname]);

  // Keyed by slug only. A locale swap changes the path but not the slug
  // (`/en/dho/team` → `/es/dho/team`). Re-reading the cache there would wipe a
  // title the splash already fetched when the write did not stick.
  useLayoutEffect(() => {
    if (!spaceSlug) {
      setSpaceBrand(null);
      return;
    }
    setSpaceBrand(readBootSpaceBrand(spaceSlug));
  }, [spaceSlug]);

  const version = useSyncExternalStore(
    subscribeBootReady,
    getBootVersion,
    () => 0,
  );
  void version;
  const readyCount = countBootReady(gates);
  const holds = bootHoldCount();
  const [forced, setForced] = useState(false);
  const [gone, setGone] = useState(false);
  // Same answer on the server and in the browser's first render: both read
  // the address of the document.
  const leavesOnPaint = bootOpenedOnServerPaint(pathname);
  const complete = leavesOnPaint
    ? forced || isBootMarked('page')
    : bootSplashShouldLeave({
        forced,
        gatesReady: gates.length === 0 || readyCount === gates.length,
        holds,
      });

  useEffect(() => {
    let cancelled = false;
    const fonts = document.fonts?.ready ?? Promise.resolve();
    void fonts.then(() => {
      if (!cancelled) markBootReady('fonts');
    });
    const timer = window.setTimeout(() => setForced(true), BOOT_LIMIT_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!complete) return;
    if (leavesOnPaint) {
      // The style rule has already taken the frame off the screen.
      dismissBoot();
      setGone(true);
      return;
    }
    const timer = window.setTimeout(() => {
      dismissBoot();
      setGone(true);
    }, FINISH_MS);
    return () => window.clearTimeout(timer);
  }, [complete, leavesOnPaint]);

  // Paint until `gone` — do not hide on `isBootDismissed()` mid-exit; that
  // skipped the finish bar and flashed white on mobile redirects.
  if (!showThisVisit || gone) return null;

  const fraction =
    gates.length === 0 ? 1 : Math.min(1, readyCount / gates.length);
  const width = complete
    ? '100%'
    : `${Math.round((holds > 0 ? Math.min(fraction, 0.92) : fraction) * 100)}%`;

  const isSpace = surface.kind === 'space';
  const spaceName = isSpace
    ? bootSpaceDisplayName(spaceBrand?.title, surface.slug)
    : '';

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      data-boot-surface={surface.kind}
      data-boot-theme={dark ? 'dark' : 'light'}
      data-boot-leaves={leavesOnPaint ? 'paint' : undefined}
      suppressHydrationWarning
      className={cn(
        'fixed inset-0 z-[80] flex flex-col items-center justify-center gap-7 bg-page-background text-foreground',
        dark && 'dark',
      )}
    >
      {leavesOnPaint ? <style>{LEAVE_ON_PAINT_CSS}</style> : null}
      {isSpace ? (
        <BootSpaceMark
          slug={surface.slug}
          onBrand={onSpaceBrand}
          lookUp={!leavesOnPaint}
        />
      ) : (
        <BootRootMark />
      )}
      {isSpace ? (
        <SpaceOpeningLabel template={spaceLabelTemplate} name={spaceName} />
      ) : (
        <p
          className="m-0 text-[15px] tracking-[0.04em]"
          style={{ fontFamily: 'inherit' }}
        >
          {rootLabel}
        </p>
      )}
      <div className="h-0.5 w-[168px] overflow-hidden rounded-full bg-foreground/12">
        <div
          className="h-full rounded-full bg-foreground transition-[width] duration-[240ms] ease-out"
          style={{ width }}
        />
      </div>
    </div>
  );
}
