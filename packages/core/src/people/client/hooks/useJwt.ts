'use client';

import { useRef } from 'react';
import { useAuthentication } from '@hypha-platform/authentication';
import useSWR from 'swr';

/**
 * The access token of the signed-in account, and of no other: after a switch
 * from one account to another there is no token until the new account's own
 * has been fetched, and after a sign-out there is none.
 */
export const useJwt = () => {
  const {
    getAccessToken,
    user,
    isAuthenticated,
    isLoading,
    isLoginSettling,
    isPostLoginHold,
  } = useAuthentication();
  const userId = user?.id ?? null;
  // A sign-in made in Privy's modal: wait until that modal has closed (a
  // bounded wait, see `LoginSettleProvider`). Every signed-in fetch is keyed
  // on this token (profile, memberships, Matrix, notifications, the redirect
  // after login). Started while the modal was still closing, that work
  // competed with it for the main thread and kept its "Successfully
  // connected" screen up. `isLoadingJwt` stays true meanwhile, the same state
  // callers already see while the token is fetched.
  const signedInAs =
    !isLoading && isAuthenticated && !isLoginSettling ? userId : null;
  // No `keepPreviousData`: it hands the token of the key before to the next
  // key, and the key before can be another account.
  const { data, isLoading: isLoadingJwt } = useSWR(
    signedInAs ? [signedInAs, 'jwt'] : null,
    async () => {
      const token = await getAccessToken();
      // Privy can report `authenticated` before the first Bearer token exists
      // (typical for brand-new email/Gmail signups). Caching `null` would
      // skip `/me` until the 5-minute refresh and look like "no profile".
      if (!token) {
        throw new Error('Access token not ready');
      }
      return token;
    },
    {
      // Privy returns a cached token and only refreshes it when it is close to
      // expiry, so there is no need to poll every second. Refreshing every few
      // minutes keeps the token fresh without causing every `useJwt` consumer
      // to re-render (and dependent SWR keys to churn) once per second.
      refreshInterval: 5 * 60 * 1000,
      revalidateOnFocus: true,
      dedupingInterval: 60 * 1000,
    },
  );

  // The last token and the account it was fetched for. Auth loading can
  // briefly null the key; the last token stays through that, so every
  // `[endpoint, jwt]` consumer does not flash empty and refetch as uncached.
  // It is dropped as soon as the account is another one, or nobody is signed in.
  const last = useRef<{ userId: string; token: string } | null>(null);
  if (last.current) {
    const notTheirs = userId ? last.current.userId !== userId : !isLoading;
    if (notTheirs) last.current = null;
  }
  if (signedInAs && data) last.current = { userId: signedInAs, token: data };
  const jwt = last.current?.token;

  return {
    jwt,
    /**
     * True while a sign-in is finishing and for a short moment after (see
     * `LoginSettleProvider`). The token is there by then; requests that are
     * background work wait for this to turn false. False for a restored
     * session.
     */
    isPostLoginHold: Boolean(isPostLoginHold),
    isLoadingJwt:
      isLoading || isLoadingJwt || Boolean(isAuthenticated && user?.id && !jwt),
  };
};
