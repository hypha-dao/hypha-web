'use client';

import dynamic from 'next/dynamic';
import { useContext, useEffect, useState, type ReactNode } from 'react';

import {
  NoSessionCookieContext,
  browserHasNoSessionTrace,
  oauthReturnHoldMs,
  useAuthentication,
} from '@hypha-platform/authentication';
import { useDocumentSettled } from '@hypha-platform/epics/screen-prefetch';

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
 * needs the processor to complete it: the engine starts the moment the person
 * is signed in (or the wait runs out), not before.
 *
 * Decided in an effect, with the browser read directly: the hook's answer
 * ("known signed out") is not there yet in the first render.
 */
function useLoadEngine(enabled: boolean): boolean {
  const { isAuthenticated } = useAuthentication();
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
  }, [enabled, isAuthenticated, noSessionCookie, settled, started]);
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
