'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';

import { WL_LANDING_HASH } from '@web/lib/white-label/constants';
import { landingTab } from '@web/lib/white-label/tabs';
import { sectionHref, sectionSegment } from '@web/lib/white-label/link';
import { landingFallback } from '@web/lib/white-label/nav';
import { useWhiteLabel } from './white-label-provider';
import { useTabAvailability } from './use-tab-availability';

/**
 * A client's landing is the first tab it lists. When this Space cannot serve
 * that tab (energy on a Space that is not an energy community, a pipeline the
 * visitor cannot read), the bare path goes to the first listed tab it can,
 * once the Space's answer has loaded. Only the bare path, or the URL the server
 * sent the bare path to (marked with the `#wl-landing` fragment, removed here):
 * a URL that names a section is otherwise left alone. Renders nothing.
 */
export function WhiteLabelTabLandingGuard({
  spaceSlug,
  coherenceEnabled,
  memoryEnabled,
}: {
  spaceSlug: string;
  coherenceEnabled: boolean;
  memoryEnabled: boolean;
}) {
  const ctx = useWhiteLabel();
  const pathname = usePathname() ?? '';
  const router = useRouter();
  const { available, settled } = useTabAvailability(spaceSlug, {
    coherenceEnabled,
    memoryEnabled,
  });

  const landing = ctx ? landingTab(ctx.tabs) : null;
  const ready =
    landing === 'energy'
      ? settled.energy
      : landing === 'pipeline'
      ? settled.pipeline
      : true;
  // The server sent the bare path here: this pathname (and only this one) is
  // still the landing for this check. Leaving it clears the mark.
  const [markedPath, setMarkedPath] = useState<string | null>(null);
  useEffect(() => {
    if (window.location.hash !== `#${WL_LANDING_HASH}`) {
      // A new pathname without the mark: any earlier mark is spent, so coming
      // back to that path later is an ordinary visit.
      setMarkedPath(null);
      return;
    }
    setMarkedPath(pathname);
    window.history.replaceState(
      window.history.state,
      '',
      window.location.pathname + window.location.search,
    );
  }, [pathname]);
  const bare = ctx ? sectionSegment(ctx, pathname) === undefined : false;
  const target =
    ctx && (bare || markedPath === pathname) && ready
      ? landingFallback(ctx.tabs, available)
      : null;

  useEffect(() => {
    if (ctx && target) router.replace(sectionHref(ctx, target));
  }, [ctx, target, router]);

  return null;
}
