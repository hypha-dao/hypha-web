'use client';

import Link from 'next/link';

import { useBootReady } from '@hypha-platform/epics/boot-hold';

const MAIN_TABS = ['home', 'messages', 'my-spaces', 'network'] as const;

/**
 * Full-route prefetch of the four main tabs, started only after the shell
 * has painted. Doing it earlier pulls those pages into the first load.
 */
export function PrefetchMainTabs({ locale }: { locale: string }) {
  const pageReady = useBootReady('page');

  if (!pageReady) return null;

  return (
    <div hidden aria-hidden>
      {MAIN_TABS.map((tab) => (
        <Link key={tab} href={`/${locale}/${tab}`} prefetch={true} />
      ))}
    </div>
  );
}
