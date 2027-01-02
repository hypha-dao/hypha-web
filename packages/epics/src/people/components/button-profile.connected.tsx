'use client';

import { ButtonProfile } from './button-profile';
import { PostLoginController } from './post-login-controller';
import { useParams, usePathname, useSearchParams } from 'next/navigation';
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
  useState,
  type ReactNode,
} from 'react';
import type { Locale } from '@hypha-platform/i18n';
import { resolveAccountEntryPath } from '@hypha-platform/authentication';
import { getOnboardingPath } from '../../common/get-path-function';
import { ButtonNavItemProps } from '@hypha-platform/ui';
import { useTheme } from 'next-themes';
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
  /**
   * Whether this button also runs the post-login redirect and profile effects
   * (`PostLoginController`). Default: yes. A layout that shows two buttons
   * (mobile and desktop header) mounts one `PostLoginController` itself and
   * turns this off on both, so the effects run once.
   */
  runPostLoginEffects?: boolean;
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
  runPostLoginEffects = true,
}: ConnectedButtonProfileProps) => {
  const {
    isAuthenticated,
    logout,
    login,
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

  const notificationCentrePath = useMemo(
    () =>
      !isPersonLoading && person?.slug
        ? buildDialogHref(pathname, searchParams)
        : undefined,
    [person, isPersonLoading, pathname, searchParams],
  );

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
    <>
      {runPostLoginEffects ? (
        <PostLoginController
          useAuthentication={useAuthentication}
          useMe={useMe}
          newUserRedirectPath={newUserRedirectPath}
          baseRedirectPath={baseRedirectPath}
          resolvePostAuthRedirectPathOrDefault={
            resolvePostAuthRedirectPathOrDefault
          }
        />
      ) : null}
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
    </>
  );
};

export {
  PostLoginController,
  usePostLoginRedirect,
  type PostLoginControllerProps,
} from './post-login-controller';
