import { VercelToolbar } from '@vercel/toolbar/next';
import { NextSSRPlugin } from '@uploadthing/react/next-ssr-plugin';
import { extractRouterConfig } from 'uploadthing/server';
import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import { Suspense } from 'react';
import { preconnect } from 'react-dom';

import { hyphaFontVariables } from '@web/lib/hypha-fonts';

import { getLocale, getTranslations } from 'next-intl/server';
import { getLocaleMessagesSync } from '@hypha-platform/i18n/messages';

import { Html, ThemeProvider } from '@hypha-platform/ui/server';
import { AuthProvider } from '@hypha-platform/authentication';
import {
  AiPanelTrigger,
  PanelProviders,
  PanelWrapLayout,
} from '@hypha-platform/epics/panel-layout';
import { MemberPresenceProvider } from '@hypha-platform/epics/member-presence';
import { LayoutContextSwitch } from '@hypha-platform/epics/layout-context-switch';
import {
  MobileContentFrame,
  MobileTabBar,
} from '@hypha-platform/epics/mobile-chrome';
import { RecentSpaceHistoryTracker } from '@hypha-platform/epics/recent-space-tracker';
import { SpacesRailProvider } from '@hypha-platform/epics/spaces-rail';
import { TopLevelPageMyceliumWash } from '@hypha-platform/epics/page-mycelium-wash';

import { BootFrame } from '@web/components/boot-frame';
import { PrefetchMainTabs } from '@web/components/prefetch-main-tabs';
import {
  DeferredAiPanel,
  DeferredCallDock,
  DeferredCallOverlay,
  DeferredHumanPanel,
  DeferredHumanTrigger,
  DeferredNotificationCentre,
} from '@web/components/deferred-shell';
import { PageMessageScope } from '@web/components/page-message-scope';

import { DeferredFooter } from '@web/components/deferred-footer';
import {
  ConnectedButtonProfile,
  ConnectedPostLoginController,
} from '@web/components/connected-button-profile';
import { ConditionalMatrixProvider } from '@web/components/conditional-matrix-provider';
import { fileRouter } from '@hypha-platform/core/file-router';
import { TooltipProvider } from '@hypha-platform/ui';
import { ROOT_URL } from '../constants';
import {
  getEnableAiChat,
  getEnableSpaceMemory,
  getEnableHumanChat,
} from '@hypha-platform/feature-flags';
import { NotificationSubscriber } from '@hypha-platform/notifications/client';

import '@hypha-platform/ui-utils/global.css';
import 'react-tooltip/dist/react-tooltip.css';
import { ConnectedLanguageSelect } from '@web/components/connected-language-select';
import { getShowLanguageSelect } from '@hypha-platform/feature-flags';
import ScrollUp from '@web/components/scroll-up';
import SeamlessScrollPolyfill from '@web/components/seamless-scroll-polyfill';
import { ThemeStorageNormalize } from '@web/components/theme-storage-normalize';
import { AppNavigationSessionCounter } from '@web/components/app-navigation-session-counter';
import { ConnectedMenuTop } from '@web/components/connected-menu-top';
import { LocalizedIntlProvider } from '@web/components/localized-intl-provider';
import { SwrProvider } from '@web/components/swr-provider';
import { StaleDeploymentNotice } from '@web/components/stale-deployment-notice';
import '@web/utils/initialize-proxy';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  title: 'Hypha',
  description:
    "Hypha's complete DAO toolkit helps individuals, projects, and organizations achieve more together",
  icons: {
    icon: [
      {
        url: '/icon/favicon.ico',
        type: 'image/x-icon',
      },
      {
        url: '/icon/favicon-16x16.png',
        type: 'image/png',
        sizes: '16x16',
      },
      {
        url: '/icon/favicon-32x32.png',
        type: 'image/png',
        sizes: '32x32',
      },
      {
        url: '/icon/android-chrome-192x192.png',
        sizes: '192x192',
        type: 'image/png',
      },
      {
        url: '/icon/android-chrome-512x512.png',
        sizes: '512x512',
        type: 'image/png',
      },
    ],
    apple: {
      url: '/icon/apple-touch-icon.png',
      type: 'image/png',
    },
  },
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const shouldInjectToolbar = process.env.NODE_ENV === 'development';
  const notificationAppId = process.env.NEXT_PUBLIC_ONESIGNAL_APP_ID ?? '';
  const safariWebId = process.env.NEXT_PUBLIC_ONESIGNAL_SAFARI_WEB_ID ?? '';
  const serviceWorkerPath = 'onesignal/OneSignalSDKWorker.js';
  let isLanguageSelectVisible = false;
  let locale = 'en';
  let aiChatEnabled = false;
  let spaceMemoryEnabled = false;
  let humanChatEnabled = false;

  let navHomeLabel = 'Home';
  let navMessagesLabel = 'Messages';
  let navMyWalletLabel = 'Wallet';
  let navMySpacesLabel = 'Spaces';
  let navNetworkLabel = 'Network';
  let navOpenMenuLabel = 'Open menu';
  let navCloseMenuLabel = 'Close menu';
  let navSelectLanguageLabel = 'Select language';
  let footerPoweredByLabel = 'Powered by';
  let footerHyphaServicesLabel = 'Hypha Services';
  let footerHyphaTokenomicsLabel = 'Hypha Tokenomics';
  let footerLicensingPolicyLabel = 'Licensing Policy';
  let footerTermsAndConditionsLabel = 'Terms and Conditions';
  let footerPrivacyPolicyLabel = 'Privacy Policy';
  let bootRootLabel = 'Opening Hypha';
  let bootSpaceLabelTemplate = 'Opening {name}';

  // Every visit asks Privy whether there is a session, with credentials, once
  // the scripts have run. Open the connection while they load.
  preconnect('https://auth.privy.io');

  // A `privy-` cookie is a session, also one the page itself cannot read.
  // Without any, and with an empty browser store, the visitor is signed out
  // before Privy has loaded (`useKnownSignedOut`). Any failure reads as "one
  // may exist", which is the old behaviour: wait for Privy.
  let noSessionCookie = false;
  try {
    const cookieStore = await cookies();
    noSessionCookie = !cookieStore
      .getAll()
      .some((cookie) => cookie.name.toLowerCase().startsWith('privy-'));
  } catch (error) {
    console.error('[app/layout] Failed to read cookies', error);
  }

  const [
    languageSelectResult,
    localeResult,
    bootTranslationsResult,
    navTranslationsResult,
    footerTranslationsResult,
    aiChatEnabledResult,
    spaceMemoryEnabledResult,
    humanChatEnabledResult,
  ] = await Promise.allSettled([
    getShowLanguageSelect(),
    getLocale(),
    getTranslations('Boot'),
    getTranslations('Navigation'),
    getTranslations('Footer'),
    getEnableAiChat(),
    getEnableSpaceMemory(),
    getEnableHumanChat(),
  ]);

  if (languageSelectResult.status === 'fulfilled') {
    isLanguageSelectVisible = languageSelectResult.value;
  } else {
    console.error(
      '[app/layout] Failed to resolve showLanguageSelect',
      languageSelectResult.reason,
    );
  }

  if (localeResult.status === 'fulfilled') {
    locale = localeResult.value;
  } else {
    console.error('[app/layout] Failed to resolve locale', localeResult.reason);
  }

  if (bootTranslationsResult.status === 'fulfilled') {
    const tBoot = bootTranslationsResult.value;
    try {
      bootRootLabel = tBoot('opening');
      // `{name}` stays in the string. BootFrame swaps in the space title.
      // Formatting it here without a value throws and takes down the layout.
      bootSpaceLabelTemplate = tBoot('openingSpace', { name: '{name}' });
    } catch (error) {
      console.error('[app/layout] Failed to format Boot translations', error);
    }
  } else {
    console.error(
      '[app/layout] Failed to resolve Boot translations',
      bootTranslationsResult.reason,
    );
  }

  if (navTranslationsResult.status === 'fulfilled') {
    const tNav = navTranslationsResult.value;
    navHomeLabel = tNav('myDashboard');
    navMessagesLabel = tNav('chat');
    navMyWalletLabel = tNav('myWallet');
    navMySpacesLabel = tNav('mySpaces');
    navNetworkLabel = tNav('network');
    navOpenMenuLabel = tNav('openMenu');
    navCloseMenuLabel = tNav('closeMenu');
    navSelectLanguageLabel = tNav('selectLanguage');
  } else {
    console.error(
      '[app/layout] Failed to resolve Navigation translations',
      navTranslationsResult.reason,
    );
  }

  if (footerTranslationsResult.status === 'fulfilled') {
    const tFooter = footerTranslationsResult.value;
    footerPoweredByLabel = tFooter('poweredBy');
    footerHyphaServicesLabel = tFooter('hyphaServices');
    footerHyphaTokenomicsLabel = tFooter('hyphaTokenomics');
    footerLicensingPolicyLabel = tFooter('licensingPolicy');
    footerTermsAndConditionsLabel = tFooter('termsAndConditions');
    footerPrivacyPolicyLabel = tFooter('privacyPolicy');
  } else {
    console.error(
      '[app/layout] Failed to resolve Footer translations',
      footerTranslationsResult.reason,
    );
  }

  if (aiChatEnabledResult.status === 'fulfilled') {
    aiChatEnabled = aiChatEnabledResult.value === true;
  } else {
    console.error(
      '[app/layout] Failed to resolve aiChatEnabled',
      aiChatEnabledResult.reason,
    );
  }

  if (spaceMemoryEnabledResult.status === 'fulfilled') {
    spaceMemoryEnabled = spaceMemoryEnabledResult.value === true;
  } else {
    console.error(
      '[app/layout] Failed to resolve spaceMemoryEnabled',
      spaceMemoryEnabledResult.reason,
    );
  }

  if (humanChatEnabledResult.status === 'fulfilled') {
    humanChatEnabled = humanChatEnabledResult.value === true;
  } else {
    console.error(
      '[app/layout] Failed to resolve humanChatEnabled',
      humanChatEnabledResult.reason,
    );
  }

  // Full catalog at the root: MobileTabBar, deferred panels, and space chrome
  // all sit outside PageMessageScope. A trimmed shell left Spaces missing and
  // painted the maintenance error page on every space visit.
  const messages = getLocaleMessagesSync(locale).messages;
  // Shell-only gates. Deferred chunks (notifications, AI, human, call) must
  // not block first paint on mobile — that pinned splash for many seconds.
  const bootGates = ['fonts', 'page'];

  return (
    <Html lang={locale} className={hyphaFontVariables}>
      <BootFrame
        rootLabel={bootRootLabel}
        spaceLabelTemplate={bootSpaceLabelTemplate}
        gates={bootGates}
      />
      <ScrollUp />
      <SeamlessScrollPolyfill />
      <AuthProvider
        config={{
          appId: process.env.NEXT_PUBLIC_PRIVY_APP_ID!,
        }}
        noSessionCookie={noSessionCookie}
      >
        <SwrProvider>
          <ThemeProvider
            attribute="class"
            defaultTheme="light"
            enableSystem={false}
            storageKey="theme"
            disableTransitionOnChange
          >
            <ThemeStorageNormalize />
            <AppNavigationSessionCounter />
            <LocalizedIntlProvider locale={locale} messages={messages}>
              <PrefetchMainTabs locale={locale} />
              <StaleDeploymentNotice />
              <TooltipProvider>
                <NotificationSubscriber
                  appId={notificationAppId}
                  safariWebId={safariWebId}
                  serviceWorkerPath={serviceWorkerPath}
                >
                  <ConditionalMatrixProvider enabled={humanChatEnabled}>
                    <MemberPresenceProvider>
                      <PanelProviders>
                        <SpacesRailProvider>
                          <RecentSpaceHistoryTracker />
                          {humanChatEnabled ? <DeferredCallDock /> : null}
                          <PanelWrapLayout
                            left={
                              aiChatEnabled
                                ? {
                                    content: (
                                      <DeferredAiPanel
                                        enableSpaceMemory={spaceMemoryEnabled}
                                      />
                                    ),
                                  }
                                : undefined
                            }
                            right={
                              humanChatEnabled
                                ? { content: <DeferredHumanPanel /> }
                                : undefined
                            }
                          >
                            {/* Fixed menu bar — clamped to center column by SidebarInset */}
                            <div className="sticky top-0 z-40 shrink-0 bg-page-background">
                              <ConnectedMenuTop
                                aiChatEnabled={aiChatEnabled}
                                logoHref={ROOT_URL}
                                openMenuLabel={navOpenMenuLabel}
                                closeMenuLabel={navCloseMenuLabel}
                                leadingAction={
                                  aiChatEnabled ? <AiPanelTrigger /> : undefined
                                }
                                trailingAction={
                                  humanChatEnabled ? (
                                    <DeferredHumanTrigger />
                                  ) : undefined
                                }
                                mobileAction={
                                  <>
                                    <Suspense fallback={null}>
                                      <ConnectedButtonProfile
                                        newUserRedirectPath="/profile/signup"
                                        baseRedirectPath={`/${locale}/home`}
                                        runPostLoginEffects={false}
                                        navItems={[
                                          {
                                            label: navHomeLabel,
                                            href: `/${locale}/home`,
                                          },
                                          {
                                            label: navMessagesLabel,
                                            href: `/${locale}/messages`,
                                          },
                                          {
                                            label: navMyWalletLabel,
                                            href: `/${locale}/my-wallet`,
                                          },
                                          {
                                            label: navMySpacesLabel,
                                            href: `/${locale}/my-spaces`,
                                          },
                                          {
                                            label: navNetworkLabel,
                                            href: `/${locale}/network`,
                                          },
                                        ]}
                                        showNetworkFeedback
                                        trailingBeforeProfile={
                                          <LayoutContextSwitch />
                                        }
                                        languageSelect={
                                          isLanguageSelectVisible ? (
                                            <ConnectedLanguageSelect
                                              selectLanguageLabel={
                                                navSelectLanguageLabel
                                              }
                                            />
                                          ) : null
                                        }
                                        profileMenuLanguage={
                                          isLanguageSelectVisible ? (
                                            <ConnectedLanguageSelect
                                              selectLanguageLabel={
                                                navSelectLanguageLabel
                                              }
                                              variant="menu"
                                            />
                                          ) : null
                                        }
                                        compact
                                      />
                                    </Suspense>
                                  </>
                                }
                              >
                                <div className="hidden xl:flex">
                                  <Suspense fallback={null}>
                                    {/* The post-login redirect and profile
                                        effects, once: both header buttons
                                        (mobile above, desktop below) leave
                                        them to this. */}
                                    <ConnectedPostLoginController
                                      newUserRedirectPath="/profile/signup"
                                      baseRedirectPath={`/${locale}/home`}
                                    />
                                    <ConnectedButtonProfile
                                      newUserRedirectPath="/profile/signup"
                                      baseRedirectPath={`/${locale}/home`}
                                      runPostLoginEffects={false}
                                      navItems={[
                                        {
                                          label: navHomeLabel,
                                          href: `/${locale}/home`,
                                        },
                                        {
                                          label: navMessagesLabel,
                                          href: `/${locale}/messages`,
                                        },
                                        {
                                          label: navMyWalletLabel,
                                          href: `/${locale}/my-wallet`,
                                        },
                                        {
                                          label: navMySpacesLabel,
                                          href: `/${locale}/my-spaces`,
                                        },
                                        {
                                          label: navNetworkLabel,
                                          href: `/${locale}/network`,
                                        },
                                      ]}
                                      showNetworkFeedback
                                      trailingBeforeProfile={
                                        <>
                                          <LayoutContextSwitch />
                                          {isLanguageSelectVisible ? (
                                            <ConnectedLanguageSelect
                                              selectLanguageLabel={
                                                navSelectLanguageLabel
                                              }
                                            />
                                          ) : null}
                                        </>
                                      }
                                    />
                                  </Suspense>
                                </div>
                              </ConnectedMenuTop>
                            </div>
                            {/* Scrollable content area */}
                            <NextSSRPlugin
                              routerConfig={extractRouterConfig(fileRouter)}
                            />
                            {/* mb-auto is the gap under short pages. The footer stays a
                                sibling so that gap sits above it, at the fold,
                                and is not counted as column content. */}
                            <div className="mb-auto max-xl:pb-[var(--mobile-tab-offset,6rem)]">
                              {/* Sticky mycelium under MenuTop — Home and Space
                                  Overview only. Other screens keep the normal background. */}
                              <TopLevelPageMyceliumWash />
                              <div className="relative z-[1] pb-8">
                                <MobileContentFrame>
                                  <div className="flex h-full justify-normal pt-4 md:pt-5">
                                    <div className="w-full h-full">
                                      <Suspense fallback={null}>
                                        <PageMessageScope locale={locale}>
                                          {children}
                                        </PageMessageScope>
                                      </Suspense>
                                    </div>
                                  </div>
                                </MobileContentFrame>
                              </div>
                            </div>
                            <Suspense fallback={null}>
                              {/* Match MobileTabBar (`xl:hidden`): site footer only on desktop.
                                  relative z-[1] keeps it above the Home mycelium wash (z-0),
                                  which otherwise paints over the footer on short pages. */}
                              <div className="relative z-[1] hidden shrink-0 xl:block">
                                <DeferredFooter
                                  poweredByLabel={footerPoweredByLabel}
                                  hyphaServicesLabel={footerHyphaServicesLabel}
                                  hyphaTokenomicsLabel={
                                    footerHyphaTokenomicsLabel
                                  }
                                  licensingPolicyLabel={
                                    footerLicensingPolicyLabel
                                  }
                                  termsAndConditionsLabel={
                                    footerTermsAndConditionsLabel
                                  }
                                  privacyPolicyLabel={footerPrivacyPolicyLabel}
                                />
                              </div>
                            </Suspense>
                            <MobileTabBar
                              spaceMemoryEnabled={spaceMemoryEnabled}
                            />
                          </PanelWrapLayout>
                          <Suspense fallback={null}>
                            <DeferredNotificationCentre />
                          </Suspense>
                          {humanChatEnabled ? <DeferredCallOverlay /> : null}
                        </SpacesRailProvider>
                      </PanelProviders>
                    </MemberPresenceProvider>
                  </ConditionalMatrixProvider>
                </NotificationSubscriber>
              </TooltipProvider>
            </LocalizedIntlProvider>
          </ThemeProvider>
        </SwrProvider>
      </AuthProvider>
      {shouldInjectToolbar && <VercelToolbar />}
    </Html>
  );
}
