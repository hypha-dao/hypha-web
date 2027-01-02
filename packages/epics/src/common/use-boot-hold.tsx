'use client';

import {
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type ComponentType,
} from 'react';

import { usePathname } from 'next/navigation';

import {
  bootCoversScreen,
  getBootVersion,
  holdBoot,
  isBootMarked,
  markBootReady,
  releaseBoot,
  subscribeBootReady,
} from './boot-ready';

/**
 * True until the opening splash has finished its exit. Nested skeletons must
 * stay blank while this is true so the splash is the only loader.
 *
 * False from the first render on a visit that opened on a server-painted
 * screen (`bootLeavesOnServerPaint`): the splash leaves with the HTML there,
 * so the skeletons are the loader. The server and the browser's first render
 * agree because both answer from the address of the document.
 */
export function useBootCovering(): boolean {
  const pathname = usePathname();
  const version = useSyncExternalStore(
    subscribeBootReady,
    getBootVersion,
    () => 0,
  );
  void version;
  return bootCoversScreen(pathname);
}

/**
 * Keep the opening frame up while `holding` is true.
 * `maxMs` releases the hold if the screen never settles, so a hung request
 * cannot pin the splash. Omit it when the screen must stay covered.
 */
export function useBootHold(id: string, holding: boolean, maxMs = 0) {
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    setExpired(false);
  }, [id]);

  useEffect(() => {
    if (!holding || maxMs <= 0) return;
    const timer = window.setTimeout(() => setExpired(true), maxMs);
    return () => window.clearTimeout(timer);
  }, [holding, id, maxMs]);

  const active = holding && !expired;
  useLayoutEffect(() => {
    if (!active) return;
    holdBoot(id);
    return () => releaseBoot(id);
  }, [active, id]);
}

export function useBootReady(id: string) {
  const version = useSyncExternalStore(
    subscribeBootReady,
    getBootVersion,
    () => 0,
  );
  void version;
  return isBootMarked(id);
}

/** Marks a deferred chunk ready once its real component has mounted. */
export function withBootReady<P extends object>(
  id: string,
  Component: ComponentType<P>,
): ComponentType<P> {
  function BootReady(props: P) {
    useLayoutEffect(() => {
      markBootReady(id);
    }, []);
    return <Component {...props} />;
  }
  return BootReady;
}
