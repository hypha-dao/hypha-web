'use client';

import * as React from 'react';
import { useAuthentication } from '@hypha-platform/authentication';
import {
  OAUTH_RETURN_SKIP_COOKIE,
  OAUTH_RETURN_SKIP_MAX_AGE_S,
  OAUTH_RETURN_TO_PARAM,
  handBackPath,
  hasPrivyOAuthParams,
  resolveOAuthReturnStep,
  safeReturnPath,
} from '@web/lib/oauth-return-route';
import { warmReturnDestination } from '@web/lib/oauth-return-warmup';

const POLL_MS = 200;

function isPrivyPopup(): boolean {
  try {
    return window.opener !== null && Boolean(window.opener.location.origin);
  } catch {
    return false;
  }
}

/**
 * Completes a returning sign-in and goes back to where it started.
 *
 * Privy (mounted by the auth layout) reads its parameters from the address
 * and exchanges the code by itself; this only waits for it to finish and for
 * its window to close, then replaces the page. The app's post-login redirect
 * runs on the address it goes back to, as before.
 *
 * Meanwhile the browser fetches the scripts and styles of the page it goes
 * back to (`oauth-return-warmup.ts`): this page's own scripts have all
 * arrived by the time this runs, and what Privy still does is a few small
 * requests, so the connection is otherwise idle until the sign-in completes.
 */
export function OAuthReturnClient() {
  const { isAuthenticated, isLoading, isModalOpen, getAccessToken } =
    useAuthentication();
  const latest = React.useRef({ isAuthenticated, isLoading, isModalOpen });
  latest.current = { isAuthenticated, isLoading, isModalOpen };
  const left = React.useRef(false);

  React.useEffect(() => {
    const startedAt = Date.now();
    // Read once: Privy removes its parameters from the address when done.
    const initialSearch = window.location.search;
    const initialHash = window.location.hash;
    const isPopup = isPrivyPopup();
    let oauthEndedAt: number | null = null;
    // A popup never goes back: it reports to its opener and closes.
    const stopWarmup = isPopup
      ? () => undefined
      : warmReturnDestination(
          safeReturnPath(
            new URLSearchParams(initialSearch).get(OAUTH_RETURN_TO_PARAM),
          ),
        );

    const check = () => {
      if (left.current) return;
      const now = Date.now();
      const oauthInProgress = hasPrivyOAuthParams(
        new URLSearchParams(window.location.search),
      );
      if (oauthInProgress) oauthEndedAt = null;
      else if (oauthEndedAt === null) oauthEndedAt = now;

      const step = resolveOAuthReturnStep({
        ready: !latest.current.isLoading,
        authenticated: latest.current.isAuthenticated,
        isModalOpen: latest.current.isModalOpen,
        oauthInProgress,
        isPopup,
        elapsedMs: now - startedAt,
        sinceOAuthEndedMs: oauthEndedAt === null ? null : now - oauthEndedAt,
      });
      if (step === 'wait') return;
      left.current = true;
      window.clearInterval(timer);

      if (step === 'hand-back') {
        // Privy did not start here: the app completes the return itself, and
        // the middleware must not send it back to this page.
        document.cookie = `${OAUTH_RETURN_SKIP_COOKIE}=1; Max-Age=${OAUTH_RETURN_SKIP_MAX_AGE_S}; Path=/; SameSite=Lax`;
        window.location.replace(`${handBackPath(initialSearch)}${initialHash}`);
        return;
      }
      const returnPath = safeReturnPath(
        new URLSearchParams(initialSearch).get(OAUTH_RETURN_TO_PARAM),
      );
      // The browser carried the fragment of the starting address over here.
      const destination = returnPath.includes('#')
        ? returnPath
        : `${returnPath}${initialHash}`;
      const go = () => window.location.replace(destination);
      if (latest.current.isAuthenticated) {
        // The session is stored before the next page asks for it.
        void Promise.resolve()
          .then(() => getAccessToken())
          .catch(() => null)
          .then(go);
      } else {
        go();
      }
    };

    const timer = window.setInterval(check, POLL_MS);
    check();
    return () => {
      window.clearInterval(timer);
      stopWarmup();
    };
    // One run for the life of the page: the state is read through `latest`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <main
      className="flex min-h-dvh flex-1 items-center justify-center"
      aria-busy="true"
    >
      <span
        role="status"
        className="h-8 w-8 animate-spin rounded-full border-2 border-neutral-6 border-t-accent-9"
      />
    </main>
  );
}
