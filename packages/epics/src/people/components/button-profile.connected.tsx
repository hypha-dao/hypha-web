'use client';

import { ButtonProfile } from './button-profile';
import {
  useRouter,
  useParams,
  usePathname,
  useSearchParams,
} from 'next/navigation';
import { buildDialogHref } from '../../notifications/dialog-url';
import {
  ProfileUseAuthentication,
  ResolvePostAuthRedirectPathOrDefault,
  UseMe,
} from '../hooks/types';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Locale } from '@hypha-platform/i18n';
import {
  clearPendingLoginEntry,
  consumeAuthReturnPath,
  keepSpaceInviteSearch,
  peekAuthReturnPath,
  peekPendingLoginEntry,
  resolveAccountEntryPath,
  saveAuthReturnPath,
} from '@hypha-platform/authentication';
import {
  getOnboardingPath,
  isInteractiveCreatePath,
} from '../../common/get-path-function';
import { ButtonNavItemProps } from '@hypha-platform/ui';
import { useTheme } from 'next-themes';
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
import {
  isMessagesNavHref,
  isSpacesNavHref,
  shouldShowMessagesNav,
  shouldShowSpacesScreen,
} from './app-nav-visibility';

type ConnectedButtonProfileProps = {
  useAuthentication: ProfileUseAuthentication;
  useMe: UseMe;
  newUserRedirectPath: string;
  baseRedirectPath: string;
  resolvePostAuthRedirectPathOrDefault: ResolvePostAuthRedirectPathOrDefault;
  navItems: ButtonNavItemProps[];
  trailingBeforeProfile?: ReactNode;
  languageSelect?: ReactNode;
  profileMenuLanguage?: ReactNode;
  showNetworkFeedback?: boolean;
  compact?: boolean;
};

export const ConnectedButtonProfile = ({
  useAuthentication,
  useMe,
  newUserRedirectPath,
  baseRedirectPath,
  resolvePostAuthRedirectPathOrDefault,
  navItems,
  trailingBeforeProfile,
  languageSelect,
  profileMenuLanguage,
  showNetworkFeedback,
  compact = false,
}: ConnectedButtonProfileProps) => {
  const {
    isAuthenticated,
    logout,
    login,
    isLoggingIn,
    setLoggingIn,
    user,
    isLoading: isAuthLoading,
    isLoggingOut = false,
  } = useAuthentication();
  // A sign-out that has started: the session is still there for a moment (it
  // ends after a round trip to the sign-in service), and the header is
  // already not this member's. No avatar, no profile menu and no member
  // navigation from the click on; the sign-in buttons come when it has ended.
  const isLeaving = isAuthenticated && isLoggingOut;
  const isConnected = isAuthenticated && !isLeaving;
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
  const { resolvedTheme, setTheme } = useTheme();
  const locale = typeof lang === 'string' ? lang : undefined;
  const langCode = locale ?? 'en';
  const onboardingUrl = locale
    ? getOnboardingPath(locale as Locale)
    : undefined;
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

  const notificationCentrePath = useMemo(
    () =>
      !isPersonLoading && person?.slug
        ? buildDialogHref(pathname, searchParams)
        : undefined,
    [person, isPersonLoading, pathname, searchParams],
  );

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

  const handleThemeChange = () => {
    setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
  };

  /**
   * #2456: `logout()` doesn't expose completion (its teardown — leaving calls, closing the
   * Matrix session — can take a moment), so there's no promise to await. `isAuthenticated`
   * flipping false is the actual completion signal; fall back to clearing the spinner if that
   * doesn't happen shortly, rather than leaving the button stuck disabled forever on failure.
   */
  const [loggingOut, setLoggingOut] = useState(false);
  const handleLogout = useCallback(() => {
    setLoggingOut(true);
    logout();
  }, [logout]);

  useEffect(() => {
    if (!isAuthenticated) {
      setLoggingOut(false);
      return;
    }
    if (!loggingOut) return;
    const timer = setTimeout(() => setLoggingOut(false), 10000);
    return () => clearTimeout(timer);
  }, [isAuthenticated, loggingOut]);

  const handleOnDelete = () => {
    console.log('Delete profile');
  };

  const visibleNavItems = useMemo(() => {
    const orientation = person?.primaryOrientation;
    return navItems
      .filter((item) => {
        if (
          isMessagesNavHref(item.href) &&
          !shouldShowMessagesNav(orientation)
        ) {
          return false;
        }
        if (
          isSpacesNavHref(item.href) &&
          !shouldShowSpacesScreen(orientation)
        ) {
          return false;
        }
        return true;
      })
      .map((item) => {
        if (!isSpacesNavHref(item.href)) return item;
        // Spaces always opens the list, never a remembered space.
        return { ...item, href: `/${langCode}/my-spaces` };
      });
  }, [langCode, navItems, person?.primaryOrientation]);

  return (
    <ButtonProfile
      address={isConnected ? user?.wallet?.address : undefined}
      person={isConnected ? person ?? undefined : undefined}
      isConnected={isConnected}
      isAuthLoading={isAuthLoading || isLeaving}
      onLogin={login}
      onLogout={handleLogout}
      loggingOut={loggingOut}
      onDelete={handleOnDelete}
      onChangeThemeMode={handleThemeChange}
      resolvedTheme={resolvedTheme}
      profileUrl={
        meError
          ? undefined
          : person?.slug
          ? `/${lang}/profile/${person.slug}`
          : signupPath
      }
      onboardingUrl={onboardingUrl}
      notificationCentrePath={notificationCentrePath}
      navItems={visibleNavItems}
      showNetworkFeedback={showNetworkFeedback}
      trailingBeforeProfile={trailingBeforeProfile}
      languageSelect={languageSelect}
      profileMenuLanguage={profileMenuLanguage}
      compact={compact}
    />
  );
};
