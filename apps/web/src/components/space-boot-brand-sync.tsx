'use client';

import { useEffect } from 'react';

import {
  bootSpaceLogoForSplash,
  writeBootSpaceBrand,
} from '@web/components/boot-space-brand';

/** Remembers this space's mark so the next opening splash can show it. */
export function SpaceBootBrandSync({
  slug,
  title,
  logoUrl,
}: {
  slug: string;
  title: string;
  logoUrl: string;
}) {
  useEffect(() => {
    writeBootSpaceBrand({
      slug,
      title,
      // Strip the legacy Hypha placeholder so the next splash never flashes it.
      logoUrl: bootSpaceLogoForSplash(logoUrl) ?? '',
    });
  }, [logoUrl, slug, title]);

  return null;
}
