'use client';

import {
  useRouter,
  useParams,
  usePathname,
  useSearchParams,
} from 'next/navigation';
import {
  ProfileUseAuthentication,
  ResolvePostAuthRedirectPathOrDefault,
  UseMe,
} from '../hooks/types';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  clearPendingLoginEntry,
  consumeAuthReturnPath,
  keepSpaceInviteSearch,
  peekAuthReturnPath,
  peekPendingLoginEntry,
  resolveAccountEntryPath,
  saveAuthReturnPath,
} from '@hypha-platform/authentication';
import { isInteractiveCreatePath } from '../../common/get-path-function';
import {
  preferredSpaceSlug,
  rootEntryPath,
} from '../../common/app-navigation-session';
import { useRecentSpaceOwner } from '../../common/use-recent-space-owner';
import { useMemberIntelligence } from '../../common/member-intelligence-swr';
import {
  releasePostLoginWork,
  resetPostLoginWork,
} from '../../common/post-login-work';

export type PostLoginControllerProps = {
  useAuthentication: ProfileUseAuthentication;
  useMe: UseMe;
  newUserRedirectPath: string;
  baseRedirectPath: string;
  resolvePostAuthRedirectPathOrDefault: ResolvePostAuthRedirectPathOrDefault;
};

/**
 * What happens once after a sign-in, and on every page of a signed-in member:
 * the redirect (saved return path, last space, memberships, Network, or the
 * welcome flow for someone with no profile), releasing the member data that
 * waited for the profile, and remembering whose the recent spaces are.
 *
 * It used to live in `ConnectedButtonProfile`, which the layout mounts twice
 * (mobile and desktop header), so all of it ran twice on every page. Mount
 * this once and pass `runPostLoginEffects={false}` to the buttons.
 */
export function usePostLoginRedirect({
  useAuthentication,
  useMe,
  newUserRedirectPath,
  baseRedirectPath,
  resolvePostAuthRedirectPathOrDefault,
}: PostLoginControllerProps) {
  const {
    isAuthenticated,
    isLoggingIn,
    setLoggingIn,
    user,
    isLoading: isAuthLoading,
  } = useAuthentication();
  const { person, isLoading: isPersonLoading, meError } = useMe();
  // After inactivity a /me refresh can briefly look like "no profile". Once
  // this session has seen a person, do not send them to the welcome flow.
  const hadPersonRef = useRef(false);
  if (person) hadPersonRef.current = true;
  if (!isAuthenticated) hadPersonRef.current = false;

  const router = useRouter();
  const pathname = usePathname();
  const { lang } = useParams();
  const searchParams = useSearchParams();
  const locale = typeof lang === 'string' ? lang : undefined;
  const langCode = locale ?? 'en';
  const signupPath = resolveAccountEntryPath({
    lang: locale,
    hasProfile: false,
  });
  const homePath =
    baseRedirectPath.includes('/home') ||
    baseRedirectPath.includes('/my-dashboard')
      ? baseRedirectPath
      : resolveAccountEntryPath({ lang: locale, hasProfile: true });

  // Right after a sign-in the memberships list is requested with the profile
  // only when the redirect below is decided from it: a sign-in from the nav
  // button, with no space to return to and no space remembered. In every
  // other case the redirect does not read it, and it waits for the profile
  // to answer (`post-login-work.ts`) instead of competing with it while
  // Privy's modal closes. The decision and where it lands are unchanged.
  const [membershipsDecideRedirect, setMembershipsDecideRedirect] =
    useState(false);
  useEffect(() => {
    if (!isAuthenticated) {
      setMembershipsDecideRedirect(false);
      resetPostLoginWork();
      return;
    }
    if (!(isLoggingIn || peekPendingLoginEntry())) return;
    const hasSpaceReturn =
      Boolean(peekAuthReturnPath()) || pathname.includes('/dho/');
    if (!hasSpaceReturn && preferredSpaceSlug() == null) {
      setMembershipsDecideRedirect(true);
    }
  }, [isAuthenticated, isLoggingIn, pathname]);
  const {
    data: membership,
    error: membershipError,
    isLoading: isMembershipLoading,
  } = useMemberIntelligence(undefined, { urgent: membershipsDecideRedirect });
  const membershipSlugs = useMemo(
    () =>
      (membership?.spaces ?? [])
        .map((space) => space.slug?.trim())
        .filter((slug): slug is string => Boolean(slug)),
    [membership?.spaces],
  );
  // The last space to reopen is the signed-in member's own, and is there once
  // it is known who that is: this renders again then.
  useRecentSpaceOwner();
  const membershipsReady =
    preferredSpaceSlug() != null ||
    (!isMembershipLoading &&
      (membership !== undefined || Boolean(membershipError)));

  useEffect(() => {
    if (isAuthLoading || isPersonLoading || !isAuthenticated) {
      return;
    }
    // /me 5xx (or a not-yet-ready JWT) must not log the user out or send them
    // to signup — that is what broke brand-new Privy email/Gmail sessions.
    if (meError) {
      return;
    }
    if (!user) {
      return;
    }
    // The profile has answered: what waited for it after a sign-in may start.
    releasePostLoginWork();
    if (person === null) {
      if (hadPersonRef.current) {
        return;
      }
      if (
        pathname !== newUserRedirectPath &&
        pathname !== signupPath &&
        !pathname.includes('/profile/signup')
      ) {
        saveAuthReturnPath(
          pathname,
          searchParams.toString() ? `?${searchParams.toString()}` : '',
        );
        router.replace(signupPath);
      }
      return;
    }
    const pendingLoginEntry = isLoggingIn || peekPendingLoginEntry();
    if (
      person &&
      pendingLoginEntry &&
      pathname !== newUserRedirectPath &&
      pathname !== signupPath
    ) {
      // Space/invite return wins. Otherwise last space → membership → Network.
      // Pending flag is session-backed so OAuth reloads still run this path.
      if (!isInteractiveCreatePath(pathname)) {
        const hasSpaceReturn =
          Boolean(peekAuthReturnPath()) || pathname.includes('/dho/');
        if (hasSpaceReturn) {
          const nextPath = keepSpaceInviteSearch(
            resolvePostAuthRedirectPathOrDefault({
              pathname,
              lang: locale,
              baseRedirectPath: homePath,
            }),
            window.location.search,
          );
          router.replace(
            isInteractiveCreatePath(nextPath) ? homePath : nextPath,
          );
        } else {
          if (!membershipsReady) {
            // The redirect waits for the memberships: ask for them now.
            setMembershipsDecideRedirect(true);
            return;
          }
          const nextPath = keepSpaceInviteSearch(
            rootEntryPath(langCode, {
              membershipSlugs,
              includeVisitHistory: true,
            }),
            window.location.search,
          );
          if (nextPath !== pathname) {
            router.replace(nextPath);
          }
        }
      }
      clearPendingLoginEntry();
      setLoggingIn(false);
      return;
    }
    const storedSpacePath = peekAuthReturnPath();
    const spaceSlug = pathname.match(/\/dho\/([^/]+)/)?.[1];
    if (
      storedSpacePath &&
      spaceSlug &&
      storedSpacePath.includes(`/dho/${spaceSlug}`)
    ) {
      consumeAuthReturnPath();
      return;
    }
    const onHome =
      locale != null &&
      (pathname === `/${locale}/home` || pathname === `/${locale}/home/`);
    if (storedSpacePath && onHome) {
      const nextPath = keepSpaceInviteSearch(
        resolvePostAuthRedirectPathOrDefault({
          pathname,
          lang: locale,
          baseRedirectPath: homePath,
        }),
        window.location.search,
      );
      if (nextPath !== pathname) {
        router.replace(nextPath);
      }
    }
  }, [
    isPersonLoading,
    isAuthLoading,
    isAuthenticated,
    meError,
    person,
    user,
    router,
    homePath,
    newUserRedirectPath,
    isLoggingIn,
    setLoggingIn,
    pathname,
    signupPath,
    locale,
    langCode,
    membershipSlugs,
    membershipsReady,
    resolvePostAuthRedirectPathOrDefault,
  ]);
}

/** Runs `usePostLoginRedirect` and renders nothing. */
export function PostLoginController(props: PostLoginControllerProps) {
  usePostLoginRedirect(props);
  return null;
}
