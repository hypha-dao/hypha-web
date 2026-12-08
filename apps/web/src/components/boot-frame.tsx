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
      suppressHydrationWarning
      className={cn(
        'fixed inset-0 z-[80] flex flex-col items-center justify-center gap-7 bg-page-background text-foreground',
        dark && 'dark',
      )}
    >
      {isSpace ? (
        <BootSpaceMark slug={surface.slug} onBrand={onSpaceBrand} />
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
