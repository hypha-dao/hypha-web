'use client';

import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { useContext, useEffect, useState, type ReactNode } from 'react';

import {
  NoSessionCookieContext,
  browserHasNoSessionTrace,
  oauthReturnHoldMs,
  useAuthentication,
} from '@hypha-platform/authentication';
import { useDocumentSettled } from '@hypha-platform/epics/screen-prefetch';
import {
  requestMatrixEngine,
  useMatrixEngineDemanded,
} from '@hypha-platform/core/matrix-context';

const MatrixEngine = dynamic(
  () => import('./matrix-engine').then((mod) => mod.MatrixEngine),
  { ssr: false },
);

/**
 * When the chat engine (matrix-js-sdk) starts loading.
 *
 * With the page while the sign-in check is open or the person is signed in:
 * chat should be ready as soon as they are. A visitor already
 * known to be signed out has no session to start, so the engine waits for the
 * document to load and go idle instead of competing with the first screen.
 * Until it has loaded, `useMatrix` answers with its idle value, as it always
 * did while this chunk was on its way.
 *
 * A sign-in coming back from a provider has no session yet either, and Privy
 * needs the processor to complete it: the engine starts once the person is
 * signed in (or the wait runs out), not before.
 *
 * A sign-in that has just completed is still finishing: Privy's modal is
 * closing, the profile is fetched, the redirect runs. The engine, and the
 * session it opens (`useMatrixToken`), wait for that and a short moment more
 * (`isPostLoginHold`, a bounded wait). Two things end the wait at once: the
 * Messages screen, and a discussion on screen (`requestMatrixEngine`). A
 * session that was restored is never held, so a normal page load is as fast
 * as before.
 *
 * Decided in an effect, with the browser read directly: the hook's answer
 * ("known signed out") is not there yet in the first render.
 */
/** The Messages screen, in any language: `/en/messages`, `/pt/messages/...`. */
export function isMessagesPath(pathname: string | null | undefined): boolean {
  return /^\/[^/]+\/messages(\/|$)/.test(pathname ?? '');
}

function useLoadEngine(enabled: boolean): boolean {
  const { isAuthenticated, isPostLoginHold } = useAuthentication();
  const pathname = usePathname();
  const onMessages = isMessagesPath(pathname);
  useEffect(() => {
    if (onMessages) requestMatrixEngine();
  }, [onMessages]);
  const demanded = useMatrixEngineDemanded();
  const heldAfterSignIn = Boolean(isPostLoginHold) && !demanded && !onMessages;
  const noSessionCookie = useContext(NoSessionCookieContext);
  const settled = useDocumentSettled();
  // Once started it stays: signing out must not unmount a running engine.
  // With a session cookie on the request (or a tree that did not look) it
  // starts in the server HTML, as before: the page then names the engine's
  // scripts from the start instead of after hydration.
  const [started, setStarted] = useState(enabled && !noSessionCookie);
  useEffect(() => {
    if (!enabled || started) return;
    if (isAuthenticated) {
      // Still finishing a sign-in: this runs again when the hold ends.
      if (heldAfterSignIn) return;
      setStarted(true);
      return;
    }
    const holdMs = noSessionCookie ? oauthReturnHoldMs() : 0;
    if (holdMs > 0) {
      const timer = window.setTimeout(() => setStarted(true), holdMs);
      return () => window.clearTimeout(timer);
    }
    const knownSignedOut = noSessionCookie && browserHasNoSessionTrace();
    if (settled || !knownSignedOut) setStarted(true);
  }, [
    enabled,
    heldAfterSignIn,
    isAuthenticated,
    noSessionCookie,
    settled,
    started,
  ]);
  return enabled && started;
}

export function ConditionalMatrixProvider({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  const loadEngine = useLoadEngine(enabled);
  return (
    <>
      {loadEngine ? <MatrixEngine /> : null}
      {children}
    </>
  );
}
