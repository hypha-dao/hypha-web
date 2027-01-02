'use client';

import { useSyncExternalStore } from 'react';
import { useAuthentication } from '@hypha-platform/authentication';
import { Skeleton } from '@hypha-platform/ui';
import { useSpaceBySlug } from '@hypha-platform/core/client';
import { useSpaceDiscoverability } from '../hooks/use-space-discoverability';
import { useUserSpaceState } from '../hooks/use-user-space-state.web3.rpc';
import { useBootCovering, useBootHold } from '../../common/use-boot-hold';
import { usePromiseValue } from '../../common/use-promise-value';
import { checkAccess } from '../utils/transparency-access';
import { TransparencyLevel } from './transparency-level';
import { SpaceAccessDenied } from './space-access-denied';

/** A hung access check must not pin the opening splash. */
const ACCESS_HOLD_MS = 20_000;

function subscribeHydration() {
  return () => {};
}

/**
 * False on the server and on the client's first paint. Auth is often already
 * restored in the browser while the server still renders the skeleton, and
 * that text mismatch is React error #418.
 */
function useAccessUiReady() {
  return useSyncExternalStore(
    subscribeHydration,
    () => true,
    () => false,
  );
}

type SpaceTabAccessWrapperProps = {
  spaceId?: number;
  spaceSlug?: string;
  children: React.ReactNode;
  /** Shown while auth/on-chain access is unresolved. */
  pendingFallback?: React.ReactNode;
  /**
   * Keep the opening splash up until this check settles. Overview uses it.
   * Other tabs leave it off so their own masks stay visible.
   */
  holdWhilePending?: boolean;
  /**
   * The space's on-chain access level as the page's server render reads it,
   * sent along with the page without holding it back. Only PUBLIC is used,
   * and only until the browser's own read answers: a public space admits
   * every visitor, so its screen need not wait for that read. Any other
   * level, or none, waits as before.
   */
  initialAccess?: Promise<number | undefined>;
};

export function SpaceTabAccessWrapper({
  spaceId,
  spaceSlug,
  children,
  pendingFallback,
  holdWhilePending = false,
  initialAccess,
}: SpaceTabAccessWrapperProps) {
  const { isLoading: isAuthLoading } = useAuthentication();
  const { space } = useSpaceBySlug(spaceSlug || '');
  const effectiveSpaceId = spaceId || space?.web3SpaceId || undefined;
  const bootCovering = useBootCovering();

  const {
    access: liveAccess,
    isLoading: isLiveAccessLoading,
    error: liveAccessError,
  } = useSpaceDiscoverability({
    spaceId: effectiveSpaceId ? BigInt(effectiveSpaceId) : undefined,
  });
  // The server's read stands in only for PUBLIC, and only while the browser's
  // read has neither answered nor failed.
  const pageAccess = usePromiseValue(initialAccess);
  const seededPublic =
    liveAccess === undefined &&
    !liveAccessError &&
    pageAccess === TransparencyLevel.PUBLIC;
  const access = seededPublic ? TransparencyLevel.PUBLIC : liveAccess;
  const isDiscoverabilityLoading = isLiveAccessLoading && !seededPublic;

  const { userState, isDirectAccessPending } = useUserSpaceState({
    spaceId: effectiveSpaceId,
    spaceSlug,
    space,
  });
  const accessUiReady = useAccessUiReady();

  // Wait for auth and the on-chain access level. The direct member/delegate
  // read only blocks when the current state would still be denied — a public
  // or network tab can render as soon as visibility is known. Do not block
  // the deny path on slow org/sibling checks — those left Belica on an empty
  // tab under the renewal banner with no Request Invite. If the user later
  // resolves to LOGGED_IN_ORG / LOGGED_IN_SPACE, checkAccess flips and
  // children mount.
  const accessKnown = access !== undefined;
  const alreadyGranted = accessKnown && checkAccess(access, userState);
  const isAccessLevelPending =
    !accessUiReady ||
    !effectiveSpaceId ||
    isAuthLoading ||
    isDiscoverabilityLoading ||
    (isDirectAccessPending && !alreadyGranted);
  const accessPending = isAccessLevelPending || !accessKnown;
  // First open: keep the splash over a blank underlay. Soft tab switches after
  // boot still show the skeleton. Overview can also opt in with holdWhilePending.
  const holdAccess = (holdWhilePending || bootCovering) && accessPending;

  useBootHold('space-access', holdAccess, ACCESS_HOLD_MS);

  if (accessPending) {
    // Blank only under the splash. With a fallback of its own the screen
    // shows it once the splash is not covering: on a visit that opened on a
    // server-painted screen that is the first HTML, so the space does not
    // open on its cover over an empty page.
    if (holdAccess && (bootCovering || !pendingFallback)) return null;
    return (
      pendingFallback ?? (
        <div
          className="flex min-h-[12rem] flex-col gap-3 py-4"
          aria-busy="true"
          aria-live="polite"
        >
          <Skeleton loading height={28} width="40%" />
          <Skeleton loading height={120} width="100%" />
          <Skeleton loading height={120} width="100%" />
        </div>
      )
    );
  }

  if (!alreadyGranted) {
    return (
      <SpaceAccessDenied
        userState={userState}
        spaceId={effectiveSpaceId}
        spaceSlug={spaceSlug}
      />
    );
  }

  return <>{children}</>;
}
