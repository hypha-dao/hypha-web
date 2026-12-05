'use client';

import { usePathname } from 'next/navigation';
import {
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

/** A stuck chunk or a hung request must not leave the frame up forever. */
const BOOT_LIMIT_MS = 20_000;
/** Let the bar reach the end before the frame leaves. */
const FINISH_MS = 280;

/**
 * Brand frame painted with the first HTML. It stays until that first screen
 * is ready. Leaving the screen, or a later visit, does not bring it back.
 */
export function BootFrame({
  label,
  gates,
}: {
  label: string;
  gates: readonly string[];
}) {
  const pathname = usePathname() ?? '';
  const openingPath = useRef<string | null>(null);
  if (openingPath.current == null && pathname) openingPath.current = pathname;
  const [showThisVisit] = useState(() => !isBootDismissed());
  if (typeof window !== 'undefined') noteBootPath(pathname);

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

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 80,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 28,
        background: '#f7f6f3',
        color: '#1c1917',
      }}
    >
      <img
        src="/brand/hypha-logo-black.png"
        alt=""
        width={132}
        height={36}
        style={{ width: 132, height: 'auto' }}
      />
      <p
        style={{
          margin: 0,
          fontSize: 15,
          letterSpacing: '0.04em',
          fontFamily: 'inherit',
        }}
      >
        {label}
      </p>
      <div
        style={{
          width: 168,
          height: 2,
          borderRadius: 999,
          background: 'rgba(28, 25, 23, 0.12)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            height: '100%',
            width,
            borderRadius: 999,
            background: '#1c1917',
            transition: 'width 240ms ease-out',
          }}
        />
      </div>
    </div>
  );
}
