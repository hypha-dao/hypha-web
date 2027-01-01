import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { getLocale, getMessages } from 'next-intl/server';
import { getAppBaseUrl } from '@hypha-platform/core/server';
import {
  getEnableCoherence,
  getEnableSpaceMemory,
} from '@hypha-platform/feature-flags';
import { defaultMessages } from '@hypha-platform/i18n/messages';
import { Html, ThemeProvider } from '@hypha-platform/ui/server';
import { TooltipProvider } from '@hypha-platform/ui';
// One module per import, not the `@hypha-platform/epics` index: a server file
// that imports the index makes every browser module the index re-exports part
// of this layout's first load.
import { ActionCapabilitiesProvider } from '@hypha-platform/epics/action-capabilities';
import { MemberPresenceProvider } from '@hypha-platform/epics/member-presence';
import { PanelProviders } from '@hypha-platform/epics/panel-layout';
import { SpacesRailProvider } from '@hypha-platform/epics/spaces-rail';

import { hyphaFontVariables } from '@web/lib/hypha-fonts';
import { LocalizedIntlProvider } from '@web/components/localized-intl-provider';
import { ConditionalMatrixProvider } from '@web/components/conditional-matrix-provider';
import { SwrProvider } from '@web/components/swr-provider';
import { StaleDeploymentNotice } from '@web/components/stale-deployment-notice';
import { ThemeStorageNormalize } from '@web/components/theme-storage-normalize';
import {
  WhiteLabelLinkGuard,
  WhiteLabelProvider,
} from '@web/components/white-label/white-label-provider';
import { WhiteLabelAuthProvider } from '@web/components/white-label/auth-seam';
import { WhiteLabelTabLandingGuard } from '@web/components/white-label/tab-landing-guard';
import { getSpaceTabs } from './_lib/tabs';
import { isWhiteLabelChatOn } from './_lib/chat';
import {
  WL_AUTH_HEADER,
  WL_CLIENT_HEADER,
  WL_CREATE_ACTIONS_HEADER,
  WL_DETAIL_VIEW_HEADER,
  WL_MODE_HEADER,
  WL_SPACE_HEADER,
  WL_UNSUPPORTED_ACTIONS_HEADER,
  authKindFor,
  readAuthConfigHeader,
  readCreateActionsHeader,
  type WhiteLabelLinkContext,
  type WhiteLabelMode,
} from '@web/lib/white-label';
import { isQuestHelperOn } from '@web/lib/white-label/quest-helper';
import { isHostAgentRepliesOn } from '@web/lib/white-label/agent-replies';
import {
  isHostCallRecordingOn,
  isHostCallsOn,
} from '@web/lib/white-label/calls';
import { withWalletKillSwitch } from '@web/lib/white-label/wallet';
import { DeferredWhiteLabelCallDock } from '@web/components/white-label/call-dock-deferred';

import '@hypha-platform/ui-utils/global.css';
import './wl-overlay.css';
import 'react-tooltip/dist/react-tooltip.css';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export const metadata: Metadata = {
  title: 'Hypha',
  // A framed view of a Space is not a page to index on its own.
  robots: { index: false, follow: false },
};

/**
 * Root layout of the white-label tree (second root layout next to `(main)`).
 * It resolves nothing: middleware does, and sets the request headers read here.
 * Without them (a direct request to /wl/...) it renders the 404.
 *
 * The mode (`embed` on the main host, `host` on a mapped host) picks the auth
 * provider through `WhiteLabelAuthProvider`. The iframe is signed out and
 * mounts no Privy; a mapped host with login settings mounts Privy on its own
 * client (the sections stay read-only: writes are a later step).
 */
export default async function WhiteLabelRootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const requestHeaders = await headers();
  const spaceSlug = requestHeaders.get(WL_SPACE_HEADER);
  const mode = requestHeaders.get(WL_MODE_HEADER);
  if (!spaceSlug || (mode !== 'embed' && mode !== 'host')) {
    notFound();
  }
  const whiteLabelMode: WhiteLabelMode = mode;
  // Only an explicit `embedded` serves the details (fail closed).
  const detailView =
    requestHeaders.get(WL_DETAIL_VIEW_HEADER) === 'embedded'
      ? 'embedded'
      : 'full-app';
  // Only an explicit `full-app` shows unsupported actions (fail closed: hide).
  const unsupportedActions =
    requestHeaders.get(WL_UNSUPPORTED_ACTIONS_HEADER) === 'full-app'
      ? 'full-app'
      : 'hide';
  const authConfig =
    whiteLabelMode === 'host'
      ? readAuthConfigHeader(requestHeaders.get(WL_AUTH_HEADER))
      : null;

  // Create flows need a host with login (fail closed: known values only).
  // Wallet transfers (`wallet`) also follow their kill switch, per request.
  const createActions =
    authKindFor(whiteLabelMode, authConfig) === 'privy'
      ? withWalletKillSwitch(
          readCreateActionsHeader(requestHeaders.get(WL_CREATE_ACTIONS_HEADER)),
        )
      : [];

  // The client's tabs minus what the Space hides, or the Space's own order when
  // the client lists none. The section layouts answer a hidden tab with the 404
  // from the same list (see `requireTab`).
  // Read leniently here: a missing Space or a failed read is answered by the
  // Space layout below (inside this layout's not-found and error handling),
  // which reads the same cached value and throws again.
  const tabs = await getSpaceTabs(spaceSlug).catch(() => []);

  // The landing guard lives here, above the white-label not-found boundary: a
  // landing tab whose page answers 404 (energy, pipeline) must not unmount it.
  const [coherenceEnabled, memoryEnabled, chatOn] = await Promise.all([
    getEnableCoherence(),
    getEnableSpaceMemory(),
    isWhiteLabelChatOn(spaceSlug),
  ]);

  // Per partner site (its client's `calls`, set by middleware on a host with
  // login only), where chat runs; the kill switch turns it off everywhere.
  const callsOn =
    chatOn && whiteLabelMode === 'host' && isHostCallsOn(requestHeaders);

  let locale = 'en';
  let messages: Record<string, unknown> = defaultMessages;
  try {
    locale = await getLocale();
    messages = await getMessages();
  } catch (error) {
    console.error('[wl/layout] Failed to resolve locale or messages', error);
  }

  const linkContext: WhiteLabelLinkContext =
    whiteLabelMode === 'host'
      ? {
          mode: 'host',
          spaceSlug,
          lang: locale,
          fullAppOrigin: getAppBaseUrl(),
          detailView,
          unsupportedActions,
          createActions,
          tabs,
        }
      : {
          mode: 'embed',
          spaceSlug,
          lang: locale,
          ...(requestHeaders.get(WL_CLIENT_HEADER)
            ? { clientId: requestHeaders.get(WL_CLIENT_HEADER) as string }
            : {}),
          detailView,
          unsupportedActions,
          tabs,
        };

  return (
    <Html lang={locale} className={`${hyphaFontVariables} wl-root`}>
      <WhiteLabelAuthProvider mode={whiteLabelMode} authConfig={authConfig}>
        <SwrProvider skipClientErrorRetry>
          <ThemeProvider
            attribute="class"
            defaultTheme="light"
            enableSystem={false}
            storageKey="theme"
            disableTransitionOnChange
          >
            <ThemeStorageNormalize />
            <LocalizedIntlProvider locale={locale} messages={messages}>
              <StaleDeploymentNotice />
              <TooltipProvider>
                <WhiteLabelProvider value={linkContext}>
                  <ActionCapabilitiesProvider
                    value={{
                      unsupportedActions,
                      // The iframe is on the full app's origin: relative links work.
                      fullAppOrigin:
                        linkContext.mode === 'host'
                          ? linkContext.fullAppOrigin
                          : '',
                      // Only a signed-in member can read the pipeline.
                      pipelineData:
                        authKindFor(whiteLabelMode, authConfig) === 'privy',
                      // Only a host with login can vote (a signed-in member).
                      voteLive:
                        authKindFor(whiteLabelMode, authConfig) === 'privy',
                      createActions,
                      // Runtime switch (env), read per request: the quest
                      // helper is on only with the opt-in value (off by default).
                      questHelper: isQuestHelperOn(),
                      // Item discussions open where the chat engine runs.
                      discussion: chatOn,
                      // Per partner site (its client's `agentReplies`, set by
                      // middleware on a host with login only), where chat
                      // runs. The chat panel and the item discussions follow
                      // this one value.
                      agentReplies:
                        chatOn &&
                        whiteLabelMode === 'host' &&
                        isHostAgentRepliesOn(requestHeaders),
                      // The call buttons (panel, chat button, Members cards)
                      // and the call-started sender follow this one value.
                      calls: callsOn,
                      // Recording and transcripts in those calls: a switch
                      // of their own (`callRecording`), read by the panel
                      // and the call window.
                      callRecording:
                        callsOn && isHostCallRecordingOn(requestHeaders),
                    }}
                  >
                    {/* Context providers the shared sections read. The Matrix
                      engine runs on a host with login whose Space shows
                      Messages (the panel mounts in the Space layout);
                      notifications are not mounted. The call engine and
                      window mount here, above the Space layout, so a call
                      stays up across tab changes (a language change reloads
                      the page and the engine rejoins the call); only where the
                      partner site has calls on (elsewhere readers get the
                      dock's idle state). */}
                    <ConditionalMatrixProvider enabled={chatOn}>
                      <MemberPresenceProvider>
                        <PanelProviders>
                          <SpacesRailProvider>
                            <WhiteLabelLinkGuard>
                              <WhiteLabelTabLandingGuard
                                spaceSlug={spaceSlug}
                                coherenceEnabled={coherenceEnabled}
                                memoryEnabled={memoryEnabled}
                              />
                              <div className="w-full min-h-screen bg-page-background">
                                {children}
                              </div>
                              {callsOn ? <DeferredWhiteLabelCallDock /> : null}
                            </WhiteLabelLinkGuard>
                          </SpacesRailProvider>
                        </PanelProviders>
                      </MemberPresenceProvider>
                    </ConditionalMatrixProvider>
                  </ActionCapabilitiesProvider>
                </WhiteLabelProvider>
              </TooltipProvider>
            </LocalizedIntlProvider>
          </ThemeProvider>
        </SwrProvider>
      </WhiteLabelAuthProvider>
    </Html>
  );
}
