'use client';

import type { SpaceContextSectionKey } from '@hypha-platform/core/space-context';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import type { CoherenceRoomKind } from './quest-channel-join';

export type { CoherenceRoomKind };

/**
 * Shared panel context type used by both AI and Human panel triggers.
 * This decouples triggers from SidebarProvider nesting so they can be
 * placed anywhere in the component tree.
 */
export type PanelContextValue = {
  open: boolean;
  overlayVisible: boolean;
  toggle: () => void;
  /** Idempotently expands the AI sidebar without toggling it closed. */
  openAiPanel: () => void;
  /** Idempotently collapses the AI sidebar without toggling it open. */
  closeAiPanel: () => void;
  /** Shows AI overlay without changing collapsed/expanded intent. */
  showAiOverlay: () => void;
  /** Hides AI overlay without changing collapsed/expanded intent. */
  hideAiOverlay: () => void;
  /** Sets AI overlay visibility immediately without transition delay. */
  setAiOverlayVisible: (visible: boolean) => void;
};

// ─── AI Panel Context ────────────────────────────────────────────────────────

const AiPanelContext = createContext<PanelContextValue>({
  open: false,
  overlayVisible: false,
  toggle: () => {},
  openAiPanel: () => {},
  closeAiPanel: () => {},
  showAiOverlay: () => {},
  hideAiOverlay: () => {},
  setAiOverlayVisible: () => {},
});

export const AiPanelProvider = AiPanelContext.Provider;

export function useAiPanel() {
  return useContext(AiPanelContext);
}

// ─── Human Chat Panel Context ────────────────────────────────────────────────

/**
 * Space picked on the network map. `roomId` may be the member room
 * (`spaces.chatRoomId`); map chat entry points must open the public
 * channel via `useOpenSpacePublicChat` and the slug, not this id.
 */
export type FocusedSpaceChat = {
  roomId: string | null;
  title: string;
  slug: string;
  description: string | null;
};

/** Peer in a person-to-person room — drives the chat header avatar. */
export type CoherencePeerPerson = {
  slug: string;
  address?: string | null;
  id?: number;
};

/**
 * Non-DM channel opened from Messages. Distinguishes space / ecosystem /
 * network headers from person-to-person chats that also use an empty slug.
 */
export type CoherenceOpenedChannel =
  | 'space'
  | 'space-public'
  | 'ecosystem'
  | 'network'
  | 'signal'
  | 'pipeline'
  | 'quest'
  | 'proposal'
  | 'context';

export type OpenCoherenceChatOptions = {
  public?: boolean;
  peerPerson?: CoherencePeerPerson | null;
  channel?: CoherenceOpenedChannel | null;
  /** Context section whose room this is, so its section agent answers. */
  contextSectionKey?: SpaceContextSectionKey | null;
  /** Page of the item this thread belongs to, for the link on the panel logo. */
  itemHref?: string | null;
  /**
   * When `channel` is `quest`, a task discussion keeps this room instead of
   * the quest's persistent room.
   */
  roomKind?: CoherenceRoomKind | null;
  /**
   * A message to open the room at: the panel scrolls to it and marks it, as
   * it does for a `?msg=` link. Used when opening a mention from Home.
   */
  scrollToEventId?: string | null;
};

/** The message an open asked the panel to scroll to, in the room it is in. */
export type CoherenceScrollTarget = { roomId: string; eventId: string };

/** Space Context section shown in the right panel in place of a chat. */
export type SpaceContextPanelSection = {
  spaceSlug: string;
  sectionKey: SpaceContextSectionKey;
  /** The page's `readOnly` (white label): edit controls follow the delivery. */
  readOnly?: boolean;
  /** Where Submit for voting goes. Absent: the main app's create page. */
  proposeHref?: (sectionKeys: SpaceContextSectionKey[]) => string;
};

export type SpaceQuestDraftChatMessage = {
  id: string;
  role: 'user' | 'member';
  text: string;
  timestamp: Date;
  senderName?: string;
  senderMatrixId?: string;
  avatarUrl?: string;
  agentSpecialistId?: string;
};

/** Quest draft chat shown in the right panel while creating a quest. */
export type SpaceQuestDraftPanelSession = {
  spaceSlug: string;
  questTitle: string;
  messages: SpaceQuestDraftChatMessage[];
  input: string;
  onInputChange: (next: string) => void;
  onSend: () => void;
  onQuickPrompt?: (prompt: string) => void;
  isAgentTyping?: boolean;
  /**
   * Quest Helper is a 1:1 coach. The create flow and the saved-quest
   * helper set this. Discussion refine leaves it unset and stays AI Agents.
   */
  coach?: 'quest-helper';
};

/** Space-panel room strip: Messages / Space / Ecosystem / Public. */
export type SpacePanelRoomChoice =
  | 'messages'
  | 'space'
  | 'ecosystem'
  | 'public';

export type OpenHumanChatPanelOptions = {
  /** When set, the space panel selects this room after open. */
  spaceRoom?: SpacePanelRoomChoice;
};

export type HumanChatPanelContextValue = {
  open: boolean;
  toggle: () => void;
  /** Opens the Human Chat sidebar (right panel) without toggling closed if already open. */
  openHumanChatPanel: (options?: OpenHumanChatPanelOptions) => void;
  /**
   * Room choice requested by the latest `openHumanChatPanel({ spaceRoom })`.
   * The mounted panel consumes and clears this.
   */
  pendingSpaceRoom: SpacePanelRoomChoice | null;
  clearPendingSpaceRoom: () => void;
  /** Idempotently closes the Human Chat sidebar without toggling it open. */
  closeHumanChatPanel: () => void;
  /** Aggregate unread @mention count across joined rooms (for header badge). */
  unreadMentionCount: number;
  /** Publish unread mention count from the mounted chat panel. */
  setUnreadMentionCount: (count: number) => void;
  /** Space currently selected on the network. Null when no card is open. */
  focusedSpaceChat: FocusedSpaceChat | null;
  setFocusedSpaceChat: (space: FocusedSpaceChat | null) => void;
  // Coherence mode
  mode: 'space' | 'coherence';
  coherenceRoomId: string | null;
  coherenceTitle: string | null;
  coherenceSlug: string | null;
  coherenceDescription: string | null;
  /** Space a direct conversation belongs to, so a call can start the way it does in that space. */
  coherenceSpaceSlug: string | null;
  /** True when this coherence room is the space’s public channel (network connect). */
  coherencePublic: boolean;
  /** Person on the other side of a direct chat (when known). */
  coherencePeerPerson: CoherencePeerPerson | null;
  /** Set when opening a non-DM channel from Messages. */
  coherenceChannel: CoherenceOpenedChannel | null;
  /** Set with `coherenceChannel: 'context'` for a Context section room. */
  coherenceContextSectionKey: SpaceContextSectionKey | null;
  /** Page of the opened item (see `OpenCoherenceChatOptions.itemHref`). */
  coherenceItemHref: string | null;
  /** Set with `OpenCoherenceChatOptions.roomKind` for a quest-task room. */
  coherenceRoomKind: CoherenceRoomKind | null;
  /**
   * Bumps on every `openCoherenceChat` call so a reselection after a failed
   * join restarts the room open without remounting the panel.
   */
  coherenceOpenNonce: number;
  /** Set by `OpenCoherenceChatOptions.scrollToEventId` until the panel takes it. */
  coherenceScrollTarget: CoherenceScrollTarget | null;
  /** The panel calls this once it has started the jump, so it runs once. */
  consumeCoherenceScrollTarget: () => void;
  openCoherenceChat: (
    roomId: string | null,
    title: string,
    slug: string,
    description?: string | null,
    spaceSlug?: string | null,
    options?: OpenCoherenceChatOptions,
  ) => void;
  closeCoherenceChat: () => void;
  /** True while the layout renders the right panel on this route. */
  panelAvailable: boolean;
  setPanelAvailable: (available: boolean) => void;
  spaceContextSection: SpaceContextPanelSection | null;
  /** Opens the right panel on a Space Context section (detail + discussion). */
  openSpaceContextSection: (section: SpaceContextPanelSection) => void;
  closeSpaceContextSection: () => void;
  spaceQuestDraft: SpaceQuestDraftPanelSession | null;
  setSpaceQuestDraft: (session: SpaceQuestDraftPanelSession | null) => void;
  /**
   * The create-quest helper session can stay loaded without being shown.
   * The create flow's quest chat button sets this. A saved quest's Open
   * discussion opens that quest's room and leaves this false.
   */
  questChatRequested: boolean;
  requestQuestChat: () => void;
  dismissQuestChat: () => void;
};

const HumanChatPanelContext = createContext<HumanChatPanelContextValue>({
  open: false,
  toggle: () => {},
  openHumanChatPanel: () => {},
  pendingSpaceRoom: null,
  clearPendingSpaceRoom: () => {},
  closeHumanChatPanel: () => {},
  unreadMentionCount: 0,
  setUnreadMentionCount: () => {},
  focusedSpaceChat: null,
  setFocusedSpaceChat: () => {},
  mode: 'space',
  coherenceRoomId: null,
  coherenceTitle: null,
  coherenceSlug: null,
  coherenceDescription: null,
  coherenceSpaceSlug: null,
  coherencePublic: false,
  coherencePeerPerson: null,
  coherenceChannel: null,
  coherenceContextSectionKey: null,
  coherenceItemHref: null,
  coherenceRoomKind: null,
  coherenceOpenNonce: 0,
  coherenceScrollTarget: null,
  consumeCoherenceScrollTarget: () => {},
  openCoherenceChat: () => {},
  closeCoherenceChat: () => {},
  panelAvailable: false,
  setPanelAvailable: () => {},
  spaceContextSection: null,
  openSpaceContextSection: () => {},
  closeSpaceContextSection: () => {},
  spaceQuestDraft: null,
  setSpaceQuestDraft: () => {},
  questChatRequested: false,
  requestQuestChat: () => {},
  dismissQuestChat: () => {},
});

/**
 * Stateful provider for the Human Chat Panel.
 * Accepts `open` and `toggle` from the parent (sidebar state),
 * and manages coherence mode state internally.
 */
export function HumanChatPanelProvider({
  children,
  open,
  toggle,
  setOpen,
}: {
  children: React.ReactNode;
  open: boolean;
  toggle: () => void;
  setOpen: (value: boolean) => void;
}) {
  const [mode, setMode] = useState<'space' | 'coherence'>('space');
  const [coherenceRoomId, setCoherenceRoomId] = useState<string | null>(null);
  const [coherenceTitle, setCoherenceTitle] = useState<string | null>(null);
  const [coherenceSlug, setCoherenceSlug] = useState<string | null>(null);
  const [coherenceDescription, setCoherenceDescription] = useState<
    string | null
  >(null);
  const [coherenceSpaceSlug, setCoherenceSpaceSlug] = useState<string | null>(
    null,
  );
  const [coherencePublic, setCoherencePublic] = useState(false);
  const [coherencePeerPerson, setCoherencePeerPerson] =
    useState<CoherencePeerPerson | null>(null);
  const [coherenceChannel, setCoherenceChannel] =
    useState<CoherenceOpenedChannel | null>(null);
  const [coherenceContextSectionKey, setCoherenceContextSectionKey] =
    useState<SpaceContextSectionKey | null>(null);
  const [coherenceItemHref, setCoherenceItemHref] = useState<string | null>(
    null,
  );
  const [coherenceRoomKind, setCoherenceRoomKind] =
    useState<CoherenceRoomKind | null>(null);
  const [coherenceOpenNonce, setCoherenceOpenNonce] = useState(0);
  const [coherenceScrollTarget, setCoherenceScrollTarget] =
    useState<CoherenceScrollTarget | null>(null);
  const [unreadMentionCount, setUnreadMentionCountState] = useState(0);
  const [focusedSpaceChat, setFocusedSpaceChatState] =
    useState<FocusedSpaceChat | null>(null);
  const [panelAvailable, setPanelAvailable] = useState(false);
  const [spaceContextSection, setSpaceContextSection] =
    useState<SpaceContextPanelSection | null>(null);
  const [spaceQuestDraft, setSpaceQuestDraft] =
    useState<SpaceQuestDraftPanelSession | null>(null);
  const [questChatRequested, setQuestChatRequested] = useState(false);
  const [pendingSpaceRoom, setPendingSpaceRoom] =
    useState<SpacePanelRoomChoice | null>(null);

  useEffect(() => {
    if (!open) setSpaceContextSection(null);
  }, [open]);

  const openSpaceContextSection = useCallback(
    (section: SpaceContextPanelSection) => {
      setSpaceContextSection((prev) =>
        prev?.spaceSlug === section.spaceSlug &&
        prev.sectionKey === section.sectionKey &&
        prev.readOnly === section.readOnly &&
        prev.proposeHref === section.proposeHref
          ? prev
          : section,
      );
      setOpen(true);
    },
    [setOpen],
  );

  const closeSpaceContextSection = useCallback(() => {
    setSpaceContextSection(null);
  }, []);

  const setUnreadMentionCount = useCallback((count: number) => {
    const next = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
    setUnreadMentionCountState((prev) => (prev === next ? prev : next));
  }, []);

  const setFocusedSpaceChat = useCallback((next: FocusedSpaceChat | null) => {
    setFocusedSpaceChatState((prev) => {
      if (prev === next) return prev;
      if (
        prev &&
        next &&
        prev.roomId === next.roomId &&
        prev.title === next.title &&
        prev.slug === next.slug &&
        prev.description === next.description
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  const openCoherenceChat = useCallback(
    (
      roomId: string | null,
      title: string,
      slug: string,
      description?: string | null,
      spaceSlug?: string | null,
      options?: OpenCoherenceChatOptions,
    ) => {
      const nextSlug = slug;
      const nextChannel = options?.channel ?? null;
      const nextRoomKind = options?.roomKind ?? null;
      const nextRoom = roomId?.trim() || null;
      const sameTarget =
        (coherenceSlug ?? '') === nextSlug &&
        coherenceChannel === nextChannel &&
        coherenceRoomKind === nextRoomKind;
      // Filling in a room id after create is not a new open. Reselecting the
      // same item (retry after failure) is, and must bump the open nonce.
      const onlyLinkedRoom =
        sameTarget && !coherenceRoomId && Boolean(nextRoom);
      if (!onlyLinkedRoom) {
        setCoherenceOpenNonce((n) => n + 1);
      }
      setCoherenceRoomId(nextRoom);
      setCoherenceTitle(title);
      setCoherenceSlug(slug);
      setCoherenceDescription(description?.trim() ? description.trim() : null);
      setCoherenceSpaceSlug(spaceSlug?.trim() ? spaceSlug.trim() : null);
      setCoherencePublic(Boolean(options?.public));
      setCoherenceChannel(nextChannel);
      setCoherenceContextSectionKey(
        options?.channel === 'context'
          ? options.contextSectionKey ?? null
          : null,
      );
      // Every open names its own item link or has none (a DM, a group, a
      // room). A re-open that only fills in the room id passes it again.
      setCoherenceItemHref(options?.itemHref?.trim() || null);
      setCoherenceRoomKind(nextRoomKind);
      const scrollEventId = options?.scrollToEventId?.trim() || null;
      setCoherenceScrollTarget(
        nextRoom && scrollEventId
          ? { roomId: nextRoom, eventId: scrollEventId }
          : null,
      );
      const peerSlug = options?.peerPerson?.slug?.trim() ?? '';
      const peerAddress = options?.peerPerson?.address?.trim() || null;
      const peerId =
        options?.peerPerson?.id && options.peerPerson.id > 0
          ? options.peerPerson.id
          : undefined;
      setCoherencePeerPerson(
        peerSlug || peerId || peerAddress
          ? {
              slug: peerSlug,
              address: peerAddress,
              id: peerId,
            }
          : null,
      );
      setMode('coherence');
      setSpaceContextSection(null);
      // A real room replaces the quest helper. This does not create a room.
      setQuestChatRequested(false);
      // Idempotently open the sidebar — avoids race condition with toggle()
      setOpen(true);
    },
    [
      coherenceChannel,
      coherenceRoomId,
      coherenceRoomKind,
      coherenceSlug,
      setOpen,
    ],
  );

  const closeCoherenceChat = useCallback(() => {
    setMode('space');
    setCoherenceRoomId(null);
    setCoherenceTitle(null);
    setCoherenceSlug(null);
    setCoherenceDescription(null);
    setCoherenceSpaceSlug(null);
    setCoherencePublic(false);
    setCoherencePeerPerson(null);
    setCoherenceChannel(null);
    setCoherenceContextSectionKey(null);
    setCoherenceItemHref(null);
    setCoherenceRoomKind(null);
    setCoherenceScrollTarget(null);
  }, []);

  const consumeCoherenceScrollTarget = useCallback(() => {
    setCoherenceScrollTarget(null);
  }, []);

  const openHumanChatPanel = useCallback(
    (options?: OpenHumanChatPanelOptions) => {
      const next = options?.spaceRoom;
      if (
        next === 'messages' ||
        next === 'space' ||
        next === 'ecosystem' ||
        next === 'public'
      ) {
        setPendingSpaceRoom(next);
      }
      setOpen(true);
    },
    [setOpen],
  );

  const clearPendingSpaceRoom = useCallback(() => {
    setPendingSpaceRoom(null);
  }, []);

  const closeHumanChatPanel = useCallback(() => {
    setQuestChatRequested(false);
    setOpen(false);
  }, [setOpen]);

  const requestQuestChat = useCallback(() => {
    setQuestChatRequested(true);
    setOpen(true);
  }, [setOpen]);

  const dismissQuestChat = useCallback(() => {
    setQuestChatRequested(false);
  }, []);

  return (
    <HumanChatPanelContext.Provider
      value={{
        open,
        toggle,
        openHumanChatPanel,
        pendingSpaceRoom,
        clearPendingSpaceRoom,
        closeHumanChatPanel,
        unreadMentionCount,
        setUnreadMentionCount,
        focusedSpaceChat,
        setFocusedSpaceChat,
        mode,
        coherenceRoomId,
        coherenceTitle,
        coherenceSlug,
        coherenceDescription,
        coherenceSpaceSlug,
        coherencePublic,
        coherencePeerPerson,
        coherenceChannel,
        coherenceContextSectionKey,
        coherenceItemHref,
        coherenceRoomKind,
        coherenceOpenNonce,
        coherenceScrollTarget,
        consumeCoherenceScrollTarget,
        openCoherenceChat,
        closeCoherenceChat,
        panelAvailable,
        setPanelAvailable,
        spaceContextSection,
        openSpaceContextSection,
        closeSpaceContextSection,
        spaceQuestDraft,
        setSpaceQuestDraft,
        questChatRequested,
        requestQuestChat,
        dismissQuestChat,
      }}
    >
      {children}
    </HumanChatPanelContext.Provider>
  );
}

export function useHumanChatPanel(): HumanChatPanelContextValue {
  return useContext(HumanChatPanelContext);
}
