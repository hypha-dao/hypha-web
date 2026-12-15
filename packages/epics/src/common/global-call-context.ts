/**
 * #2955 / #2857 PR 2: the call's own room + space, fixed at join.
 *
 * The dock keeps two sets of values: what the page is browsing ("bound") and what the call uses
 * ("active"). While a call context exists the active values are the context's and a bind from the
 * page only updates the bound ones. Pure rules here, wiring in `global-call-dock-context.tsx`.
 */

export type CallContext = {
  roomId: string;
  spaceSlug: string | null;
};

export type CallTarget = {
  roomId: string | null;
  spaceSlug: string | null;
};

/** The room/space the call uses: the context's while one exists, else what the page binds. */
export function resolveActiveCallTarget({
  context,
  bound,
}: {
  context: CallContext | null;
  bound: CallTarget;
}): CallTarget {
  if (context) {
    return { roomId: context.roomId, spaceSlug: context.spaceSlug };
  }
  return bound;
}

/**
 * The context a join (fresh, direct enter, refresh, room switch) sets. For the same room the
 * previous context's slug wins: a refresh from another space's panel (a room shared by several
 * spaces) must not move the call. The incoming slug is used for a new room, or when the previous
 * context has none.
 */
export function contextOnJoin(
  target: { roomId: string; spaceSlug?: string | null },
  previous?: CallContext | null,
): CallContext {
  const slug = target.spaceSlug?.trim() || null;
  const previousSlug =
    previous && previous.roomId === target.roomId
      ? previous.spaceSlug?.trim() || null
      : null;
  return {
    roomId: target.roomId,
    spaceSlug: previousSlug ?? slug,
  };
}

/** The context the resume snapshot restores. */
export function contextOnRestore(snapshot: {
  roomId: string;
  spaceSlug: string | null;
}): CallContext {
  return {
    roomId: snapshot.roomId,
    spaceSlug: snapshot.spaceSlug?.trim() || null,
  };
}

/**
 * A context created without a slug (the slug was not known at join) may take the bound slug, but
 * only for its own room and only while it has none. Never overwrites a slug.
 */
export function adoptMissingSlug(
  context: CallContext,
  bound: CallTarget,
): CallContext {
  if (context.spaceSlug) return context;
  if (bound.roomId !== context.roomId) return context;
  const slug = bound.spaceSlug?.trim() || null;
  return slug ? { ...context, spaceSlug: slug } : context;
}

/**
 * Same condition that cleared the old session refs: idle, nothing waiting to join, not
 * recovering, not restoring.
 */
export function shouldClearCallContext({
  callState,
  pendingJoin,
  isCallRecovering,
  restoreInProgress,
}: {
  callState: string;
  pendingJoin: boolean;
  isCallRecovering: boolean;
  restoreInProgress: boolean;
}): boolean {
  return (
    callState === 'idle' &&
    !pendingJoin &&
    !isCallRecovering &&
    !restoreInProgress
  );
}

/**
 * Auth token from a bind. The latest non-empty token wins (a JWT lasts 60 minutes, a recording can
 * run longer). An empty token never replaces a good one while a call context exists.
 */
export function resolveBoundAuthToken({
  previous,
  incoming,
  hasContext,
}: {
  previous: string | null;
  incoming: string | null | undefined;
  hasContext: boolean;
}): string | null {
  const next = incoming?.trim() || null;
  if (next) return next;
  return hasContext ? previous : null;
}
