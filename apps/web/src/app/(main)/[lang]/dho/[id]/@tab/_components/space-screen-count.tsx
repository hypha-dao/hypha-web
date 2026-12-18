'use client';

import { useEffect, useState } from 'react';

import { readSpaceScreenCount } from './space-screen-count-action';

/**
 * Member and agreement counts come from chain. They fill in after the screen
 * is already on screen, so the route does not wait on those reads.
 */
export function SpaceScreenCount({
  slug,
  field,
  lang,
}: {
  slug: string;
  field: 'memberCount' | 'documentCount';
  lang: string;
}) {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    readSpaceScreenCount(slug, field)
      .then((value) => {
        if (!cancelled) setCount(value);
      })
      .catch(() => {
        if (!cancelled) setCount(null);
      });
    return () => {
      cancelled = true;
    };
  }, [field, slug]);

  if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) {
    return null;
  }

  return (
    <span className="ml-2 text-4 font-normal text-muted-foreground">
      | {Intl.NumberFormat(lang).format(count)}
    </span>
  );
}
