'use client';

import * as React from 'react';
import { useSearchParams } from 'next/navigation';
import {
  buildCallJoinHref,
  ChatSidePanel,
  HumanRightPanel,
  mainAppChatRoutes,
  useAgentRepliesEnabled,
  useCallRecordingEnabled,
  useHumanChatPanel,
  useMemberCallsEnabled,
  type ChatPanelCapabilities,
  type ChatPanelLocation,
  type ChatRoutes,
} from '@hypha-platform/epics';
import { useAuthentication } from '@hypha-platform/authentication';
import { HookRegistryProvider } from '@hypha-platform/core/hook-registry';
import type {
  UseSendNotificationsInput,
  UseSendNotificationsReturn,
} from '@hypha-platform/core/client';
import { useSendNotifications } from '@hypha-platform/notifications/client';

import { useMembers } from '@web/hooks/use-members';
import { useWhiteLabel, useWhiteLabelNavigate } from './white-label-provider';

/** Docked width on a wide screen, as in the main app. */
const PANEL_WIDTH = '320px';

/**
 * Publishes the width the docked panel takes as `--sidebar-right-width` on
 * `<html>`, as the main app's panel layout does: overlays are portaled to
 * `body` and center themselves in what the panel leaves. Zero while the panel
 * is closed and on a phone (the sheet takes no room).
 */
function usePublishedPanelWidth(
  pageRef: React.RefObject<HTMLDivElement | null>,
) {
  React.useLayoutEffect(() => {
    const wrapper = pageRef.current?.parentElement;
    if (!wrapper) return;
    const root = document.documentElement;
    const resize = new ResizeObserver(() => publish());
    function publish() {
      const gap = wrapper?.querySelector<HTMLElement>(
        ':scope > [data-side="right"] [data-sidebar-gap]',
      );
      const width = gap ? Math.round(gap.getBoundingClientRect().width) : 0;
      root.style.setProperty('--sidebar-right-width', `${width}px`);
    }
    const observeGap = () => {
      resize.disconnect();
      const gap = wrapper.querySelector(
        ':scope > [data-side="right"] [data-sidebar-gap]',
      );
      if (gap) resize.observe(gap);
      publish();
    };
    // The sidebar swaps between docked and sheet with the viewport.
    const mutation = new MutationObserver(observeGap);
    mutation.observe(wrapper, { childList: true });
    observeGap();
    return () => {
      mutation.disconnect();
      resize.disconnect();
      root.style.removeProperty('--sidebar-right-width');
    };
  }, [pageRef]);
}

/**
 * What a host leaves out of the chat: what makes no sense inside one Space
 * (the Everywhere scope, the ecosystem room, people search across the whole
 * network: a host finds people who share a Space with the visitor) and what
 * a host does not offer yet (notification settings). Agent replies, calls and
 * call recording are off here and follow the partner site's switches in the
 * panel (see `useAgentRepliesEnabled`, `useMemberCallsEnabled` and
 * `useCallRecordingEnabled`).
 */
export const WHITE_LABEL_CHAT_CAPABILITIES: Partial<ChatPanelCapabilities> = {
  everywhereScope: false,
  ecosystemRoom: false,
  newConversation: true,
  networkPeopleSearch: false,
  mentions: true,
  agentReplies: false,
  calls: false,
  callCapture: false,
  notificationSettings: false,
};

const SENDS_NOTHING: UseSendNotificationsReturn = {
  notifyCallStarted: async () => {},
};

/**
 * The panel reads its notification sender from the hook registry, which the
 * main app gets from its notifications subscriber. A host mounts no
 * notifications subscriber; the one thing the panel sends is a call started,
 * so where the partner site has calls on the host sends it with the main
 * app's sender (its link is the full app's, see `whiteLabelChatRoutes`), and
 * elsewhere it sends nothing.
 */
export function useHostSendNotifications(
  input: UseSendNotificationsInput,
): UseSendNotificationsReturn {
  const callsOn = useMemberCallsEnabled();
  const sender = useSendNotifications(input);
  return callsOn ? sender : SENDS_NOTHING;
}

/** A call's join link names this query (see `buildCallJoinHref`). */
function useJoinCallRequested(enabled: boolean): boolean {
  const searchParams = useSearchParams();
  return enabled && searchParams?.get('joinCall')?.trim() === '1';
}

/** The panel's location on a host: always this Space. */
export function whiteLabelChatLocation(
  lang: string,
  spaceSlug: string,
): ChatPanelLocation {
  return {
    locale: lang,
    surface: {
      kind: 'space',
      spaceSlug,
      coherenceBoard: false,
      signalSlug: null,
    },
  };
}

/**
 * Host links: item links keep the main-app shape (the link guard maps them to
 * this Space's pages or opens the full app); a copied message link and a
 * call's join link are the full app's, as notification links are. `navigate`
 * follows the guard's rule, and so does a call's join path.
 */
export function whiteLabelChatRoutes({
  lang,
  spaceSlug,
  fullAppOrigin,
  navigate,
}: {
  lang: string;
  spaceSlug: string;
  fullAppOrigin: string;
  navigate: (href: string) => void;
}): ChatRoutes {
  const main = mainAppChatRoutes({ pathname: '', locale: lang, navigate });
  return {
    spaceOverview: main.spaceOverview,
    signal: main.signal,
    messageLink: ({ messageId, signalSlug }) => {
      const params = new URLSearchParams({ msg: messageId });
      const signal = signalSlug?.trim();
      const path = signal
        ? main.signal(spaceSlug, signal)
        : `/${lang}/dho/${spaceSlug}`;
      return `${fullAppOrigin}${path}?${params.toString()}`;
    },
    navigate,
    callJoinLink: (target) => `${fullAppOrigin}${buildCallJoinHref(target)}`,
    openCallJoin: navigate,
  };
}

/**
 * The chat on a host with login: the right-hand panel beside the page (docked
 * on a wide screen, a full-screen sheet on a phone), always on this Space.
 * The panel content mounts on first open, or when a call's join link
 * (`?joinCall=1`) arrives where calls are on: the panel then opens on the
 * Space's room, as on the main app.
 */
export function WhiteLabelChatPanel({
  spaceSlug,
  lang,
  children,
}: {
  spaceSlug: string;
  lang: string;
  children: React.ReactNode;
}) {
  const ctx = useWhiteLabel();
  const { open, openHumanChatPanel, closeHumanChatPanel, setPanelAvailable } =
    useHumanChatPanel();
  // What opens in the right panel on the main app (a Compass section, a quest
  // draft's discussion) opens here too. Signed out, a section stays beside
  // its cards.
  const { isAuthenticated } = useAuthentication();
  React.useEffect(() => {
    setPanelAvailable(isAuthenticated);
    return () => setPanelAvailable(false);
  }, [isAuthenticated, setPanelAvailable]);
  const pageRef = React.useRef<HTMLDivElement>(null);
  usePublishedPanelWidth(pageRef);
  // The partner site's switch, set by the white-label layout: the panel and
  // the item discussions follow the same value.
  const agentReplies = useAgentRepliesEnabled();
  // Calls follow the partner site's switch the same way, and so do recording
  // and transcripts in them.
  const calls = useMemberCallsEnabled();
  const callCapture = useCallRecordingEnabled();
  const capabilities = React.useMemo(
    () => ({
      ...WHITE_LABEL_CHAT_CAPABILITIES,
      agentReplies,
      calls,
      callCapture,
    }),
    [agentReplies, calls, callCapture],
  );
  const joinCallRequested = useJoinCallRequested(calls && isAuthenticated);
  const [hasOpened, setHasOpened] = React.useState(false);
  React.useEffect(() => {
    if (open || joinCallRequested) setHasOpened(true);
  }, [open, joinCallRequested]);

  const fullAppOrigin = ctx?.mode === 'host' ? ctx.fullAppOrigin : '';
  // The same rule as a link click (see `WhiteLabelLinkGuard`).
  const navigate = useWhiteLabelNavigate();
  const location = React.useMemo(
    () => whiteLabelChatLocation(lang, spaceSlug),
    [lang, spaceSlug],
  );
  const routes = React.useMemo(
    () => whiteLabelChatRoutes({ lang, spaceSlug, fullAppOrigin, navigate }),
    [lang, spaceSlug, fullAppOrigin, navigate],
  );

  return (
    <HookRegistryProvider useSendNotifications={useHostSendNotifications}>
      <ChatSidePanel
        open={open}
        onOpenChange={(next) =>
          next ? openHumanChatPanel() : closeHumanChatPanel()
        }
        width={PANEL_WIDTH}
        // The host page scrolls the window, not a column of its own.
        className="h-auto min-h-0"
        panel={
          hasOpened || open || joinCallRequested ? (
            <HumanRightPanel
              useMembers={useMembers}
              location={location}
              routes={routes}
              capabilities={capabilities}
            />
          ) : null
        }
      >
        {/* The page beside the panel takes the room the panel leaves (the
            wrapper is a row): without this it shrinks to its content. */}
        <div
          ref={pageRef}
          data-wl-chat-page
          className="flex min-w-0 flex-1 flex-col"
        >
          {children}
        </div>
      </ChatSidePanel>
    </HookRegistryProvider>
  );
}
