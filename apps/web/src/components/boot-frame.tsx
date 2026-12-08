'use client';

import { usePathname } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import {
  bootHoldCount,
  countBootReady,
  dismissBoot,
  getBootVersion,
  isBootDismissed,
  isBootSettled,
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

/** A stuck chunk or a hung request must not leave the frame up forever. */
const BOOT_LIMIT_MS = 20_000;
/** Let the bar reach the end before the frame leaves. */
const FINISH_MS = 280;

function formatSpaceLabel(template: string, name: string): string {
  return template.replace(/\{name\}/g, name);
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
  const openingPath = useRef<string | null>(null);
  if (openingPath.current == null && pathname) openingPath.current = pathname;
  const [showThisVisit] = useState(() => !isBootDismissed());
  // Head bootstrap + this class: ThemeProvider's script arrives too late in the tree.
  const [dark] = useState(() => isStoredThemeDark());
  if (typeof window !== 'undefined') noteBootPath(pathname);

  const surface = resolveBootSurface(openingPath.current ?? pathname);
  const [spaceBrand, setSpaceBrand] = useState<BootSpaceBrand | null>(() =>
    surface.kind === 'space' ? readBootSpaceBrand(surface.slug) : null,
  );
  const onSpaceBrand = useCallback((brand: BootSpaceBrand | null) => {
    setSpaceBrand(brand);
  }, []);

  const version = useSyncExternalStore(
    subscribeBootReady,
    getBootVersion,
    () => 0,
  );
  void version;
  const readyCount = countBootReady(gates);
  const holds = bootHoldCount();
  const settled = isBootSettled(gates);
  const [forced, setForced] = useState(false);
  const [gone, setGone] = useState(false);
  const complete = forced || settled;
  const leftOpeningScreen =
    openingPath.current != null &&
    pathname !== '' &&
    pathname !== openingPath.current;

  useLayoutEffect(() => {
    if (complete || leftOpeningScreen) dismissBoot();
  }, [complete, leftOpeningScreen]);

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
    const timer = window.setTimeout(() => setGone(true), FINISH_MS);
    return () => window.clearTimeout(timer);
  }, [complete]);

  if (!showThisVisit || isBootDismissed() || gone) return null;

  const fraction =
    gates.length === 0 ? 1 : Math.min(1, readyCount / gates.length);
  const width = complete
    ? '100%'
    : `${Math.round((holds > 0 ? Math.min(fraction, 0.92) : fraction) * 100)}%`;

  const label =
    surface.kind === 'space'
      ? formatSpaceLabel(
          spaceLabelTemplate,
          bootSpaceDisplayName(spaceBrand?.title, surface.slug),
        )
      : rootLabel;
  const isSpace = surface.kind === 'space';

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      data-boot-surface={surface.kind}
      data-boot-theme={dark ? 'dark' : 'light'}
      suppressHydrationWarning
      className={cn(
        'fixed inset-0 z-[80] flex flex-col items-center justify-center bg-page-background text-foreground',
        dark && 'dark',
      )}
    >
      {isSpace ? (
        <div
          className="pointer-events-none absolute inset-0 overflow-hidden"
          aria-hidden
        >
          <div className="absolute left-1/2 top-[44%] size-[min(72vw,28rem)] -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground/[0.035] blur-3xl" />
        </div>
      ) : null}
      <div
        className={cn(
          'relative flex flex-col items-center',
          isSpace ? 'gap-8' : 'gap-7',
        )}
      >
        {isSpace ? (
          <BootSpaceMark slug={surface.slug} onBrand={onSpaceBrand} />
        ) : (
          <BootRootMark />
        )}
        <p
          className={cn(
            'm-0 max-w-[min(20rem,calc(100vw-3rem))] truncate text-center tracking-[0.04em]',
            isSpace ? 'text-[16px] text-foreground/90' : 'text-[15px]',
          )}
          style={{ fontFamily: 'inherit' }}
        >
          {label}
        </p>
        <div
          className={cn(
            'overflow-hidden rounded-full bg-foreground/12',
            isSpace ? 'h-[2px] w-[196px]' : 'h-0.5 w-[168px]',
          )}
        >
          <div
            className="h-full rounded-full bg-foreground transition-[width] duration-[240ms] ease-out"
            style={{ width }}
          />
        </div>
      </div>
    </div>
  );
}
