'use client';

import * as React from 'react';
import { useAuthentication } from '@hypha-platform/authentication';
import { shouldReloadAfterSignOut } from '@web/lib/white-label/sign-out';

/**
 * Reloads the page after a sign-out (see `shouldReloadAfterSignOut`), watching
 * the transition, not the click: Privy finishes clearing the session after
 * `logout` returns. Rendered once by the layout, outside the banner, so a
 * banner remount (live logo, image or title) or a second copy of the controls
 * cannot lose or repeat the transition.
 */
export function WhiteLabelSignOutReload() {
  const { isAuthenticated, isLoading } = useAuthentication();
  const wasAuthenticated = React.useRef<boolean | undefined>(undefined);
  React.useEffect(() => {
    const current = isLoading ? undefined : isAuthenticated;
    if (shouldReloadAfterSignOut(wasAuthenticated.current, current)) {
      window.location.reload();
    }
    if (current !== undefined) wasAuthenticated.current = current;
  }, [isAuthenticated, isLoading]);
  return null;
}
