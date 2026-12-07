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
  accountLoginEntryPath,
  consumeAuthReturnPath,
  keepSpaceInviteSearch,
  peekAuthReturnPath,
  resolveAccountEntryPath,
  saveAuthReturnPath,
} from '@hypha-platform/authentication';
import {
  getOnboardingPath,
  isInteractiveCreatePath,
} from '../../common/get-path-function';
import { ButtonNavItemProps } from '@hypha-platform/ui';
import { useTheme } from 'next-themes';
import { spacesTabHref } from '../../common/app-navigation-session';
import { getDhoSpaceSlugFromPathname } from '../../common/get-dho-space-slug-from-pathname';
import { useMemberIntelligence } from '../../common/member-intelligence-swr';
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
  const { resolvedTheme, setTheme } = useTheme();
  const locale = typeof lang === 'string' ? lang : undefined;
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
    if (
      person &&
      isLoggingIn &&
      pathname !== newUserRedirectPath &&
      pathname !== signupPath
    ) {
      // Space AI onboarding is not the account entry. A space/invite return
      // path wins; otherwise bare /{lang} runs last space → membership →
      // Network. Signup completion still uses Home via resolveSignupDestination.
      if (!isInteractiveCreatePath(pathname)) {
        const nextPath = keepSpaceInviteSearch(
          resolvePostAuthRedirectPathOrDefault({
            pathname,
            lang: locale,
            baseRedirectPath: accountLoginEntryPath(locale),
          }),
          window.location.search,
        );
        router.replace(isInteractiveCreatePath(nextPath) ? homePath : nextPath);
      }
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

  const { data: membership } = useMemberIntelligence();
  const membershipSlugs = useMemo(
    () =>
      (membership?.spaces ?? [])
        .map((space) => space.slug?.trim())
        .filter((slug): slug is string => Boolean(slug)),
    [membership?.spaces],
  );

  const visibleNavItems = useMemo(() => {
    const orientation = person?.primaryOrientation;
    const langCode = typeof lang === 'string' ? lang : 'en';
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
        return {
          ...item,
          href: spacesTabHref({
            lang: langCode,
            membershipSlugs,
            currentSlug: getDhoSpaceSlugFromPathname(pathname),
          }),
        };
      });
  }, [lang, membershipSlugs, navItems, pathname, person?.primaryOrientation]);

  return (
    <ButtonProfile
      address={user?.wallet?.address}
      person={person ?? undefined}
      isConnected={isAuthenticated}
      isAuthLoading={isAuthLoading}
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
