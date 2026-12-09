'use client';

import type { MouseEvent } from 'react';

type AsideRouter = {
  back: () => void;
  push: (href: string) => void;
  refresh: () => void;
};

function isOverlayChildPath(pathname: string, closeUrl: string): boolean {
  return pathname !== closeUrl && pathname.startsWith(`${closeUrl}/`);
}

/**
 * Close handler for {@link ProposalOverlayShell} aside routes (parallel `@aside` slots).
 *
 * Always `push`es the explicit close URL. `history.back()` leaves the overlay in
 * the parallel-route slot / history stack, so Configure Space (and other settings
 * overlays) can reappear after the next soft navigation between screens.
 */
export function createAsideOverlayCloseHandler({
  closeUrl,
  pathname,
  router,
}: {
  closeUrl: string;
  pathname: string;
  router: AsideRouter;
}) {
  return (event: MouseEvent<HTMLAnchorElement>) => {
    const onOverlayChild = isOverlayChildPath(pathname, closeUrl);

    if (onOverlayChild) {
      event.preventDefault();
      router.push(closeUrl);
      return;
    }

    if (pathname === closeUrl) {
      event.preventDefault();
      router.refresh();
    }
  };
}
