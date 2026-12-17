'use client';

import { createContext, useContext, type ReactNode } from 'react';

import type { CallJoinNotificationTarget } from './human-chat-panel/use-call-join-chime';

/**
 * What the chat side panel is told by the page around it: where it is, how
 * to build and follow links, and which features it shows. The page or the
 * layout reads its own address and passes these to `HumanRightPanel`; the
 * panel does not read the address for them.
 */

/** The kind of page the panel sits beside. */
export type ChatPanelSurface =
  | {
      kind: 'space';
      spaceSlug: string;
      /** The Space's coherence board, a signal's own page included. */
      coherenceBoard: boolean;
      /** Set on a signal's own page. */
      signalSlug: string | null;
    }
  /** The member's Messages page. */
  | { kind: 'member' }
  /** Home, Wallet, My Spaces, or the Network page (`networkPage`). */
  | { kind: 'network'; networkPage: boolean }
  | { kind: 'none' };

export type ChatPanelLocation = {
  locale: string;
  surface: ChatPanelSurface;
};

/** Links the panel builds, and how it follows one. */
export type ChatRoutes = {
  spaceOverview: (spaceSlug: string) => string;
  /**
   * A signal's page in the main app's path shape
   * (`/<lang>/dho/<space>/coherence/signal/<slug>`): the panel reads the
   * signal back from it, and a host's link guard maps it to its own page.
   */
  signal: (spaceSlug: string, signalSlug: string) => string;
  /** Absolute link to one message, or null when there is none to give. */
  messageLink: (input: {
    roomId: string;
    messageId: string;
    signalSlug?: string | null;
  }) => string | null;
  navigate: (href: string) => void;
  /**
   * Absolute link that joins a call, sent in the call-started notification.
   */
  callJoinLink: (target: CallJoinNotificationTarget) => string;
  /**
   * Follows a call's join path (`/<lang>/dho/<space>?joinCall=1` or a
   * signal's page with `joinCall`) when the browser notification of a call
   * in a hidden tab is clicked.
   */
  openCallJoin: (href: string) => void;
};

/** Features the panel and the Messages list can leave out. */
export type ChatPanelCapabilities = {
  /** The Everywhere / this Space scope choice of the Messages list. */
  everywhereScope: boolean;
  /** The ecosystem room in the Space room choice. */
  ecosystemRoom: boolean;
  /**
   * The search box (the visitor's own conversations and people to write to)
   * and the new-group picker in the Messages list. A member card's Chat
   * button is not covered: it opens the direct message with that member,
   * created on first use.
   */
  newConversation: boolean;
  /**
   * People search also looks across the whole network. Without it, people
   * search (in the Messages list and when adding people to a group) finds
   * only people who share a Space with the visitor.
   */
  networkPeopleSearch: boolean;
  /** The mention picker in the composer. */
  mentions: boolean;
  /** Asking an agent to reply when it is mentioned. */
  agentReplies: boolean;
  /** Calls, video and the call dock. */
  calls: boolean;
  /** Recording and transcript capture in a call. */
  callCapture: boolean;
  /** The notification settings button in the panel header. */
  notificationSettings: boolean;
};

/** The main app shows every feature. */
export const ALL_CHAT_PANEL_CAPABILITIES: ChatPanelCapabilities = {
  everywhereScope: true,
  ecosystemRoom: true,
  newConversation: true,
  networkPeopleSearch: true,
  mentions: true,
  agentReplies: true,
  calls: true,
  callCapture: true,
  notificationSettings: true,
};

export type ChatPanelInputs = {
  location: ChatPanelLocation;
  routes: ChatRoutes;
  capabilities?: Partial<ChatPanelCapabilities>;
};

export function resolveChatPanelCapabilities(
  capabilities?: Partial<ChatPanelCapabilities> | null,
): ChatPanelCapabilities {
  return { ...ALL_CHAT_PANEL_CAPABILITIES, ...(capabilities ?? {}) };
}

type ResolvedChatPanelInputs = {
  location: ChatPanelLocation;
  routes: ChatRoutes;
  capabilities: ChatPanelCapabilities;
};

const ChatPanelInputsContext = createContext<ResolvedChatPanelInputs | null>(
  null,
);

/** Private to the panel: hands its inputs to the parts inside it. */
export function ChatPanelInputsProvider({
  value,
  children,
}: {
  value: ResolvedChatPanelInputs;
  children: ReactNode;
}) {
  return (
    <ChatPanelInputsContext.Provider value={value}>
      {children}
    </ChatPanelInputsContext.Provider>
  );
}

/**
 * The panel's inputs, or null for a part used outside the panel (for
 * example the Context tab discussion), which keeps its own defaults.
 */
export function useOptionalChatPanelInputs(): ResolvedChatPanelInputs | null {
  return useContext(ChatPanelInputsContext);
}

export function useChatPanelInputs(): ResolvedChatPanelInputs {
  const value = useContext(ChatPanelInputsContext);
  if (!value) {
    throw new Error('useChatPanelInputs must be used inside HumanRightPanel');
  }
  return value;
}

/** The Space the panel's page belongs to (`''` when none). */
export function chatLocationSpaceSlug(location: ChatPanelLocation): string {
  return location.surface.kind === 'space' ? location.surface.spaceSlug : '';
}

/** The member's Messages page. */
export function isChatMessagesPage(location: ChatPanelLocation): boolean {
  return location.surface.kind === 'member';
}

/** Home, Messages, Wallet, My Spaces and Network share the network room. */
export function isChatNetworkShell(location: ChatPanelLocation): boolean {
  return (
    location.surface.kind === 'member' || location.surface.kind === 'network'
  );
}

export function isChatNetworkPage(location: ChatPanelLocation): boolean {
  return location.surface.kind === 'network' && location.surface.networkPage;
}

export function chatLocationSignalSlug(
  location: ChatPanelLocation,
): string | null {
  return location.surface.kind === 'space' ? location.surface.signalSlug : null;
}

export function isChatCoherenceBoard(location: ChatPanelLocation): boolean {
  return location.surface.kind === 'space' && location.surface.coherenceBoard;
}
