'use client';

import React from 'react';
import type {
  NotificationClickEvent,
  NotificationDismissEvent,
  NotificationForegroundWillDisplayEvent,
  SubscriptionChangeEvent,
  UserChangeEvent,
} from 'react-onesignal';
import { HookRegistryProvider } from '@hypha-platform/core/hook-registry';
import { useMe } from '@hypha-platform/core/use-me';
import {
  isEnrolled,
  isPushActive,
  NotificationsContext,
  useSendNotifications,
} from '../hooks';
import { loadOneSignalSdk, getOneSignalSdk } from '../hooks/onesignal-sdk';
import { useRouter } from 'next/navigation';

const DEV_ENV = process.env.NODE_ENV === 'development';
let oneSignalInitPromise: Promise<void> | null = null;
let oneSignalInitialized = false;

export interface NotificationSubscriberProps {
  appId: string;
  safariWebId: string;
  serviceWorkerPath?: string;
  children: React.ReactNode;
}

export function NotificationSubscriber({
  appId,
  safariWebId,
  serviceWorkerPath,
  children,
}: NotificationSubscriberProps) {
  const { person, isLoading } = useMe();
  const [initialized, setInitialized] = React.useState(false);
  const [subscribed, setSubscribed] = React.useState(false);
  const [pushActive, setPushActive] = React.useState(false);
  const [loggedIn, setLoggedIn] = React.useState(false);
  const [initFailed, setInitFailed] = React.useState(false);
  const hasInitAttemptRef = React.useRef(false);
  const syncedExternalIdRef = React.useRef<string | null>(null);
  const router = useRouter();
  const personSlug = person?.slug ?? null;

  React.useEffect(() => {
    const OneSignal = getOneSignalSdk();
    if (!initialized || !OneSignal || isLoading) {
      return;
    }
    if (personSlug) {
      if (syncedExternalIdRef.current === personSlug) {
        return;
      }
      const loginNotifications = async (personSlug: string) => {
        try {
          const currentExternalId = OneSignal.User.externalId;
          if (currentExternalId !== personSlug) {
            if (currentExternalId) {
              await OneSignal.logout();
            }
            await OneSignal.login(personSlug);
          }
          syncedExternalIdRef.current = personSlug;
          setLoggedIn(true);
          setSubscribed(await isEnrolled());
          setPushActive(isPushActive());
        } catch (err) {
          console.error('Error on login:', err);
        }
      };
      loginNotifications(personSlug);
    } else {
      if (syncedExternalIdRef.current === null) {
        return;
      }
      const logoutNotifications = async () => {
        try {
          if (OneSignal.User.externalId) {
            await OneSignal.logout();
          }
        } catch (err) {
          console.error('Error on logout:', err);
        } finally {
          syncedExternalIdRef.current = null;
          setLoggedIn(false);
          setSubscribed(false);
          setPushActive(false);
        }
      };
      logoutNotifications();
    }
  }, [initialized, isLoading, personSlug]);

  React.useEffect(() => {
    const initialize = async () => {
      if (initialized || hasInitAttemptRef.current) {
        return;
      }
      if (!person?.slug || !appId) {
        return;
      }
      hasInitAttemptRef.current = true;
      try {
        if (oneSignalInitialized) {
          setInitialized(true);
          setSubscribed(await isEnrolled());
          setPushActive(isPushActive());
          return;
        }

        const scope = serviceWorkerPath
          ? `/${serviceWorkerPath.split('/').filter(Boolean)[0]}/`
          : '/';
        const sdk = await loadOneSignalSdk();
        oneSignalInitPromise ??= sdk
          .init({
            appId,
            safari_web_id: safariWebId,
            serviceWorkerPath,
            serviceWorkerParam: { scope },
            /**
             * Without this, the SDK assumes a "typical" setup (worker served from site root) and
             * registers against a root-relative script URL regardless of `serviceWorkerPath` —
             * the worker here lives at `/onesignal/OneSignalSDKWorker.js`, not `/`, so that
             * mismatched registration fails with a SecurityError (redirect/404 on the wrong URL).
             * Pre-existing gap, unrelated to #2470 — just never exercised until push was first
             * tested locally.
             */
            serviceWorkerOverrideForTypical: true,
            allowLocalhostAsSecureOrigin: DEV_ENV,
            promptOptions: {
              slidedown: {
                prompts: [
                  {
                    autoPrompt: false,
                    categories: [],
                    delay: {},
                    text: {
                      actionMessage:
                        'Subscribe if you’d like to be notified about proposals and other Network activity.',
                      acceptButton: 'Subscribe',
                      cancelMessage: 'Later',
                    },
                    type: 'push',
                  },
                ],
              },
            },
            welcomeNotification: {
              disable: true,
              message: '',
            },
            notificationClickHandlerMatch: 'origin',
            notificationClickHandlerAction: 'focus',
          })
          .then(() => {
            oneSignalInitialized = true;
          });

        await oneSignalInitPromise;
        oneSignalInitPromise = null;
        console.log('OneSignal initialized');
        setInitFailed(false);
        setInitialized(true);
        setSubscribed(await isEnrolled());
        setPushActive(isPushActive());
      } catch (err) {
        oneSignalInitPromise = null;
        const message = err instanceof Error ? err.message : String(err);
        // The OneSignal app is locked to one site origin. Preview deploys
        // each have their own host, so init throws there every time. Retrying
        // cannot succeed, and it is not an application failure.
        const siteMismatch = message.includes('Can only be used on');
        if (!siteMismatch) {
          hasInitAttemptRef.current = false;
        }
        setInitFailed(true);
        if (siteMismatch) {
          console.warn(
            '[notifications-subscriber] Push is off on this site. OneSignal is registered for a different origin.',
            err,
          );
          return;
        }
        console.error(
          '[notifications-subscriber] OneSignal initialization error:',
          err,
        );
      }
    };
    initialize();
  }, [appId, safariWebId, serviceWorkerPath, initialized, personSlug]);

  React.useEffect(() => {
    const sdk = getOneSignalSdk();
    if (!initialized || !sdk) {
      return;
    }

    const notificationClickHandler = (event: NotificationClickEvent) => {
      if (DEV_ENV) {
        console.log('The notification was clicked!', event);
      }
      if (event.notification.launchURL) {
        const url = new URL(
          event.notification.launchURL,
          window.location.origin,
        );
        router.push(url.pathname + url.search + url.hash);
      }
    };
    const foregroundWillDisplayHandler = (
      event: NotificationForegroundWillDisplayEvent,
    ) => {
      console.log('The notification foreground will display:', event);
    };
    const notificationDismiss = (event: NotificationDismissEvent) => {
      console.log('The notification dismiss:', event);
    };
    const permissionChangeHandler = (permission: boolean) => {
      if (DEV_ENV) {
        console.log('The notification permission change:', permission);
      }
      // Push is per browser: a permission change only affects this browser's push switch, never
      // the account-level enrolment.
      setPushActive(isPushActive());
    };
    const permissionPromptDisplayHandler = () => {
      console.log('The notification permission prompt display!');
    };
    const slidedownAllowClickHandler = (wasShown: boolean) => {
      console.log('Slidedown Allow Click:', wasShown);
    };
    const slidedownCancelClick = (wasShown: boolean) => {
      console.log('Slidedown Cancel Click:', wasShown);
    };
    const slidedownClosedHandler = (wasShown: boolean) => {
      console.log('Slidedown Closed:', wasShown);
    };
    const slidedownQueuedHandler = (wasShown: boolean) => {
      console.log('Slidedown Queued:', wasShown);
    };
    const slidedownShownHandler = (wasShown: boolean) => {
      console.log('Slidedown Shown:', wasShown);
    };
    const userChangeHandler = (change: UserChangeEvent) => {
      console.log('User change:', change);
    };
    const subscriptionChangeHandler = (event: SubscriptionChangeEvent) => {
      setPushActive(isPushActive());
      if (DEV_ENV) {
        console.log('User PushSubscription change:', {
          previous: {
            id: event.previous.id,
            optedIn: event.previous.optedIn,
          },
          current: {
            id: event.current.id,
            optedIn: event.current.optedIn,
          },
        });
      }
    };

    sdk.Notifications.addEventListener('click', notificationClickHandler);
    sdk.Notifications.addEventListener(
      'foregroundWillDisplay',
      foregroundWillDisplayHandler,
    );
    sdk.Notifications.addEventListener('dismiss', notificationDismiss);
    sdk.Notifications.addEventListener(
      'permissionChange',
      permissionChangeHandler,
    );
    sdk.Notifications.addEventListener(
      'permissionPromptDisplay',
      permissionPromptDisplayHandler,
    );
    sdk.Slidedown.addEventListener(
      'slidedownAllowClick',
      slidedownAllowClickHandler,
    );
    sdk.Slidedown.addEventListener(
      'slidedownCancelClick',
      slidedownCancelClick,
    );
    sdk.Slidedown.addEventListener('slidedownClosed', slidedownClosedHandler);
    sdk.Slidedown.addEventListener('slidedownQueued', slidedownQueuedHandler);
    sdk.Slidedown.addEventListener('slidedownShown', slidedownShownHandler);
    sdk.User.addEventListener('change', userChangeHandler);
    sdk.User.PushSubscription.addEventListener(
      'change',
      subscriptionChangeHandler,
    );

    return () => {
      sdk.Notifications.removeEventListener('click', notificationClickHandler);
      sdk.Notifications.removeEventListener(
        'foregroundWillDisplay',
        foregroundWillDisplayHandler,
      );
      sdk.Notifications.removeEventListener('dismiss', notificationDismiss);
      sdk.Notifications.removeEventListener(
        'permissionChange',
        permissionChangeHandler,
      );
      sdk.Notifications.removeEventListener(
        'permissionPromptDisplay',
        permissionPromptDisplayHandler,
      );
      sdk.Slidedown.removeEventListener(
        'slidedownAllowClick',
        slidedownAllowClickHandler,
      );
      sdk.Slidedown.removeEventListener(
        'slidedownCancelClick',
        slidedownCancelClick,
      );
      sdk.Slidedown.removeEventListener(
        'slidedownClosed',
        slidedownClosedHandler,
      );
      sdk.Slidedown.removeEventListener(
        'slidedownQueued',
        slidedownQueuedHandler,
      );
      sdk.Slidedown.removeEventListener(
        'slidedownShown',
        slidedownShownHandler,
      );
      sdk.User.removeEventListener('change', userChangeHandler);
      sdk.User.PushSubscription.removeEventListener(
        'change',
        subscriptionChangeHandler,
      );
    };
  }, [initialized, router]);

  return (
    <NotificationsContext.Provider
      value={{
        initialized,
        setInitialized,
        subscribed,
        setSubscribed,
        pushActive,
        setPushActive,
        loggedIn,
        initFailed,
      }}
    >
      <HookRegistryProvider useSendNotifications={useSendNotifications}>
        {children}
      </HookRegistryProvider>
    </NotificationsContext.Provider>
  );
}
