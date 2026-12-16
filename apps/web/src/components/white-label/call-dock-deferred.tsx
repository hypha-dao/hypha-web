'use client';

import dynamic from 'next/dynamic';

/**
 * The host's call dock (see `call-dock.tsx`), loaded in the browser only and
 * only where it is mounted: a host without calls never downloads it.
 */
export const DeferredWhiteLabelCallDock = dynamic(
  () => import('./call-dock').then((mod) => mod.WhiteLabelCallDock),
  { ssr: false },
);
