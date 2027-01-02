'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState, type ComponentProps } from 'react';

import type { SpaceCallJoinHeroBanner } from './space-call-join-hero-banner';

const Banner = dynamic(
  () =>
    import('./space-call-join-hero-banner').then(
      (mod) => mod.SpaceCallJoinHeroBanner,
    ),
  { ssr: false },
);

/**
 * `SpaceCallJoinHeroBanner`, loaded after the space has hydrated.
 *
 * The banner only ever shows to a signed-in member with a chat session, and
 * its module imports the chat SDK. Imported by the space layout it made that
 * SDK part of what the cover and the menu wait for on every visit. Mounted
 * from an effect, so its scripts are asked for after hydration and are not
 * named in the first HTML either.
 */
export function DeferredSpaceCallJoinHeroBanner(
  props: ComponentProps<typeof SpaceCallJoinHeroBanner>,
) {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    setHydrated(true);
  }, []);
  return hydrated ? <Banner {...props} /> : null;
}
