'use client';

import React from 'react';
import { useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import useSWR from 'swr';
import {
  RoomEvent,
  RoomStateEvent,
  type MatrixEvent,
  type Room,
  type RoomMember,
  type RoomState,
} from 'matrix-js-sdk';
import {
  firstLineForReplyPreview,
  HYPHA_ROOM_TYPES,
  MatrixRoomMembersOnlyError,
  Message,
  stripMatrixReplyFallback,
  useJwt,
  useMatrix,
  useMatrixUserIdsByPersonIds,
  useMe,
  useSpaceBySlug,
  type HyphaRoomType,
  type Person,
} from '@hypha-platform/core/client';
import { matrixMemberAvatarSquare } from './human-chat-panel/matrix-member-avatar';

import {
  HumanChatPanelChatBar,
  HumanChatPanelMessages,
  type ChatDraftAttachment,
  type ChatMentionCandidate,
  type ChatPanelAttachmentMedia,
} from './human-chat-panel';
import { HumanChatPanelTypingIndicator } from './human-chat-panel/human-chat-panel-typing-indicator';
import { useChatRoomTyping } from './human-chat-panel/use-chat-room-typing';
import {
  inviteMatrixAgentIfNeeded,
  requestMatrixAgentReply,
  withMatrixAgentMention,
  type MatrixAgentRoomContext,
  type MatrixAgentSkill,
} from './human-chat-panel/matrix-agent-mention';
import { AgentMentionLabelProvider } from './human-chat-panel/agent-mention-label-context';
import {
  isHyphaBotMatrixIdentity,
  matrixMemberDisplayLabel,
  matrixMemberDisplayLabelFromRoom,
  pickUserVisibleMemberLabel,
  shortenMatrixIdForDisplay,
} from './human-chat-panel/matrix-room-member-display';
import {
  sanitizeMentionDisplayLabel,
  wireComposerPlainForMatrixSend,
} from './human-chat-panel/human-chat-display-mention';
import { buildSpaceRosterMentionCandidates } from './human-chat-panel/build-space-roster-mention-candidates';
import { resolveSpaceDisplayLogoUrl } from '../spaces/utils/resolve-space-display-logo-url';
import { useAgentRepliesEnabled } from './action-capabilities';
import { openRoomWithRetry, waitForSyncedRoom } from './open-matrix-room';

async function loadSpaceMembers(
  spaceSlug: string,
  authToken: string | null,
): Promise<Person[]> {
  const headers: HeadersInit = {};
  if (authToken) headers.Authorization = `Bearer ${authToken}`;
  const people: Person[] = [];
  const pageSize = 100;
  for (let page = 1; page <= 20; page += 1) {
    const response = await fetch(
      `/api/v1/spaces/${encodeURIComponent(
        spaceSlug,
      )}/members?page=${page}&pageSize=${pageSize}`,
      { headers },
    );
    if (!response.ok) break;
    const body = (await response.json()) as {
      persons?: {
        data?: Person[];
        pagination?: { pageCount?: number };
      };
    };
    const batch = body.persons?.data ?? [];
    people.push(...batch);
    const pageCount = body.persons?.pagination?.pageCount;
    if (batch.length < pageSize) break;
    if (pageCount != null && page >= pageCount) break;
  }
  return people;
}

type PanelMessage = {
  id: string;
  role: 'user' | 'member';
  parts?: Array<
    { type: 'text'; text: string } | { type: string; [k: string]: unknown }
  >;
  media?: ChatPanelAttachmentMedia;
  mediaSlots?: ChatPanelAttachmentMedia[];
  senderName?: string;
  senderMatrixId?: string;
  agentSpecialistId?: string;
  avatarUrl?: string;
  timestamp?: Date;
  edited?: boolean;
  formattedContentHtml?: string;
  reactions?: Array<{
    emoji: string;
    count: number;
    includesCurrentUser?: boolean;
    reactorUserIds?: string[];
  }>;
  replyTo?: {
    eventId?: string;
    authorLabel: string;
    excerpt?: string;
    sourceUserId?: string;
    authorAvatarUrl?: string;
  };
  mentionedUserIds?: string[];
};

function disposeDraftAttachmentUrls(drafts: readonly ChatDraftAttachment[]) {
  for (const draft of drafts) {
    if (draft.previewUrl?.startsWith('blob:')) {
      URL.revokeObjectURL(draft.previewUrl);
    }
  }
}

function isMatrixMediaMsgtype(
  msgtype: Message['msgtype'],
): msgtype is 'm.file' | 'm.image' | 'm.audio' {
  return msgtype === 'm.file' || msgtype === 'm.image' || msgtype === 'm.audio';
}

type ReplyDraft = {
  messageId: string;
  authorLabel: string;
  excerpt: string;
  sourceUserId?: string;
  isYou?: boolean;
};

type EditDraft = {
  messageId: string;
  excerpt: string;
};

function computeDuplicateSanitizedDisplayKeys(
  mentionLabelByUserId: ReadonlyMap<string, string>,
): Set<string> {
  const counts = new Map<string, number>();
  for (const label of mentionLabelByUserId.values()) {
    const key = sanitizeMentionDisplayLabel(label);
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const duplicateKeys = new Set<string>();
  for (const [key, count] of counts) {
    if (count > 1) duplicateKeys.add(key);
  }
  return duplicateKeys;
}

function disambiguatedMentionTokenKey(
  userId: string,
  displayLabel: string,
  duplicateKeys: ReadonlySet<string>,
): string {
  let key = sanitizeMentionDisplayLabel(displayLabel);
  if (!key) return '';
  if (!duplicateKeys.has(key)) return key;
  const stem = shortenMatrixIdForDisplay(userId).replace(/^@/, '').trim();
  const short =
    stem.length <= 26 ? stem : `${stem.slice(0, 12)}...${stem.slice(-8)}`;
  const stableSuffix = userId.replace(/^@/, '').trim().slice(-10);
  key = sanitizeMentionDisplayLabel(
    `${displayLabel} (${short}-${stableSuffix})`,
  );
  if (!key) return sanitizeMentionDisplayLabel(userId);
  return key;
}

function plainFromPanelMessage(message: PanelMessage): string {
  const textParts =
    message.parts?.filter(
      (part): part is { type: 'text'; text: string } => part.type === 'text',
    ) ?? [];
  return textParts.map((part) => part.text).join('');
}

export type MatrixDiscussionAgent = {
  /**
   * Label of this room's agent replies. The @ picker always offers "AI Agents",
   * the same row as Signals and other chats.
   */
  label: string;
  skills: readonly MatrixAgentSkill[];
};

export type MatrixDiscussionThreadProps = {
  /** Identity of the discussed entity. The live room resets when it changes. */
  threadKey: string;
  initialChatRoomId?: string | null;
  /** False while the owner is still loading, so a missing room id is not "none". */
  chatRoomResolved?: boolean;
  roomTitle: string;
  roomType: HyphaRoomType;
  /**
   * Store the room on its owner. Resolve with the room id the owner keeps (it
   * may be another member's room), or null when it could not be stored yet.
   */
  persistRoomId: (roomId: string) => Promise<string | null>;
  spaceSlug?: string;
  agent: MatrixDiscussionAgent;
  agentContext: Omit<MatrixAgentRoomContext, 'spaceSlug'>;
  /** A message from the agent arrived in the room. */
  onAgentMessage?: () => void;
  placeholder: string;
  connectingLabel: string;
  unavailableLabel: string;
  /** Prefix for console warnings. */
  logLabel: string;
  messagesClassName?: string;
  /** Wraps the typing indicator and composer. */
  composerClassName?: string;
  /**
   * Empty-room welcome. Without these, the thread uses the direct-message
   * welcome from Human Chat.
   */
  welcomeText?: string;
  welcomeSenderName?: string;
  /** Shown above the composer while the room has no messages. */
  emptyHint?: React.ReactNode;
};

/**
 * Matrix discussion attached to one entity (a proposal, a Context section, …):
 * one room per entity, created lazily, every space member invited. AI Agents
 * answer only when a member @mentions them.
 */
export function MatrixDiscussionThread({
  threadKey,
  initialChatRoomId,
  chatRoomResolved = false,
  roomTitle,
  roomType,
  persistRoomId,
  spaceSlug,
  agent,
  agentContext,
  onAgentMessage,
  placeholder,
  connectingLabel,
  unavailableLabel,
  logLabel,
  messagesClassName,
  composerClassName,
  welcomeText,
  welcomeSenderName,
  emptyHint,
}: MatrixDiscussionThreadProps) {
  const tChat = useTranslations('HumanChatPanel');
  // Off where the delivery turned agent replies off: nothing would answer a
  // mention of AI Agents, so the picker does not offer it and no reply is
  // asked for. A mention already in the room still reads as the agent.
  const agentReplies = useAgentRepliesEnabled();
  const { jwt: authToken } = useJwt();
  const { person: me } = useMe();
  const { resolvedTheme } = useTheme();
  const { space } = useSpaceBySlug(spaceSlug ?? '');
  const currentUserAvatarUrl = me?.avatarUrl?.trim() || undefined;
  const {
    client,
    createRoom,
    joinRoom,
    getRoomMessages,
    loadRoomHistory,
    getRoomMembers,
    registerRoomListener,
    unregisterRoomListener,
    sendMessage: sendMatrixMessage,
    ensureRoomMembers,
    editRoomMessage,
    redactRoomEvent,
    toggleReaction,
  } = useMatrix();

  const [roomId, setRoomId] = React.useState<string | null>(
    initialChatRoomId?.trim() || null,
  );
  const [messages, setMessages] = React.useState<Message[]>([]);
  const [isLoading, setIsLoading] = React.useState(false);
  const [input, setInput] = React.useState('');
  const [draftAttachments, setDraftAttachments] = React.useState<
    ChatDraftAttachment[]
  >([]);
  const draftAttachmentsRef = React.useRef(draftAttachments);
  draftAttachmentsRef.current = draftAttachments;
  const [replyDraft, setReplyDraft] = React.useState<ReplyDraft | null>(null);
  const [scrollToEventId, setScrollToEventId] = React.useState<string | null>(
    null,
  );
  const [editDraft, setEditDraft] = React.useState<EditDraft | null>(null);

  React.useEffect(() => {
    return () => {
      disposeDraftAttachmentUrls(draftAttachmentsRef.current);
    };
  }, []);
  const [mentionMembershipEpoch, setMentionMembershipEpoch] = React.useState(0);
  const [provisionError, setProvisionError] = React.useState<string | null>(
    null,
  );
  const [composerError, setComposerError] = React.useState<string | null>(null);

  const refreshRoomMessages = React.useCallback((targetRoomId: string) => {
    const refreshed = getRoomMessagesRef.current(targetRoomId);
    if (refreshed) setMessages(refreshed);
  }, []);

  const registeredRoomIdRef = React.useRef<string | null>(null);
  const pendingRoomRef = React.useRef<Promise<string | null> | null>(null);
  const backfillTokenRef = React.useRef(0);
  const roomIdRef = React.useRef(roomId);
  roomIdRef.current = roomId;
  const threadKeyRef = React.useRef(threadKey);
  threadKeyRef.current = threadKey;
  const roomTitleRef = React.useRef(roomTitle);
  roomTitleRef.current = roomTitle;
  const roomTypeRef = React.useRef(roomType);
  roomTypeRef.current = roomType;
  const unavailableLabelRef = React.useRef(unavailableLabel);
  unavailableLabelRef.current = unavailableLabel;
  const membersOnlyLabelRef = React.useRef('');
  membersOnlyLabelRef.current = tChat('membersOnlyRoom');
  // The room as stored on its owner: the server only lets people be added once it is.
  const [savedRoomId, setSavedRoomId] = React.useState<string | null>(
    initialChatRoomId?.trim() || null,
  );
  const logLabelRef = React.useRef(logLabel);
  logLabelRef.current = logLabel;
  const onAgentMessageRef = React.useRef(onAgentMessage);
  onAgentMessageRef.current = onAgentMessage;
  const createRoomRef = React.useRef(createRoom);
  createRoomRef.current = createRoom;
  const joinRoomRef = React.useRef(joinRoom);
  joinRoomRef.current = joinRoom;
  const getRoomMessagesRef = React.useRef(getRoomMessages);
  getRoomMessagesRef.current = getRoomMessages;
  const loadRoomHistoryRef = React.useRef(loadRoomHistory);
  loadRoomHistoryRef.current = loadRoomHistory;
  const persistedRoomRef = React.useRef(initialChatRoomId?.trim() || null);
  /** Linking a new room in flight; the owner may keep another member's room. */
  const pendingPersistenceRef = React.useRef<Promise<void> | null>(null);
  /** A room was just created and the effect that stores it has not run yet. */
  const awaitingLinkRef = React.useRef(false);
  const chatRoomResolvedRef = React.useRef(chatRoomResolved);
  chatRoomResolvedRef.current = chatRoomResolved;
  const storedRoomIdRef = React.useRef(initialChatRoomId?.trim() || null);
  storedRoomIdRef.current = initialChatRoomId?.trim() || null;
  const getRoomMembersRef = React.useRef(getRoomMembers);
  getRoomMembersRef.current = getRoomMembers;
  const registerRoomListenerRef = React.useRef(registerRoomListener);
  registerRoomListenerRef.current = registerRoomListener;
  const unregisterRoomListenerRef = React.useRef(unregisterRoomListener);
  unregisterRoomListenerRef.current = unregisterRoomListener;
  /** Room we already joined and hydrated — avoids tearing the timeline down on alias remap. */
  const hydratedRoomIdRef = React.useRef<string | null>(null);
  const clientRef = React.useRef(client);
  clientRef.current = client;
  /** Room that sync has delivered to the client, so its members and events can be read. */
  const [syncedRoomId, setSyncedRoomId] = React.useState<string | null>(null);
  const mountedRef = React.useRef(true);
  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const currentUserId = client?.getUserId() ?? null;
  const agentLabel = agent.label;
  const memberSpaceSlug = spaceSlug?.trim() || '';
  const { data: spaceMembers = [] } = useSWR(
    memberSpaceSlug
      ? ['discussion-chat-members', memberSpaceSlug, authToken ?? null]
      : null,
    () => loadSpaceMembers(memberSpaceSlug, authToken ?? null),
  );
  const rosterPersonIds = React.useMemo(
    () =>
      spaceMembers
        .map((member) => member.id)
        .filter((id): id is number => Number.isFinite(id) && id > 0),
    [spaceMembers],
  );
  const { personIdToMatrixUserId, isLoading: matrixIdsLoading } =
    useMatrixUserIdsByPersonIds({
      personIds: rosterPersonIds,
    });
  const memberMatrixIds = React.useMemo(() => {
    const ids = new Set<string>();
    for (const matrixUserId of Object.values(personIdToMatrixUserId)) {
      const id = matrixUserId?.trim();
      if (id) ids.add(id);
    }
    return [...ids].sort();
  }, [personIdToMatrixUserId]);
  const invitedMembersKeyRef = React.useRef('');

  const resolveMemberLabel = React.useCallback(
    (userId: string | undefined) => {
      if (!userId) return tChat('unknownMember');
      if (isHyphaBotMatrixIdentity(userId)) return agentLabel;
      return matrixMemberDisplayLabelFromRoom(
        clientRef.current ?? null,
        roomIdRef.current,
        userId,
      );
    },
    [agentLabel, tChat],
  );

  const resolveMemberAvatar = React.useCallback(
    (userId: string | undefined) => {
      if (!userId) return undefined;
      if (currentUserId && userId === currentUserId) {
        return currentUserAvatarUrl;
      }
      if (isHyphaBotMatrixIdentity(userId)) {
        // The reply paints a square initials tile. A profile photo or space
        // logo would read as a person's picture.
        return undefined;
      }
      return matrixMemberAvatarSquare(
        clientRef.current,
        roomIdRef.current,
        userId,
        96,
      );
    },
    [currentUserAvatarUrl, currentUserId],
  );

  const panelMessages = React.useMemo((): PanelMessage[] => {
    return messages.map((msg) => {
      const isCurrentUser = Boolean(
        currentUserId && msg.sender === currentUserId,
      );
      const replyAuthorId = msg.inReplyToSender;
      const avatarUrl = isCurrentUser
        ? currentUserAvatarUrl
        : resolveMemberAvatar(msg.sender);
      const replyAuthorAvatar = replyAuthorId
        ? currentUserId && replyAuthorId === currentUserId
          ? currentUserAvatarUrl
          : resolveMemberAvatar(replyAuthorId)
        : undefined;
      const mediaMsgtype = msg.msgtype;
      const isMedia = isMatrixMediaMsgtype(mediaMsgtype);
      const strippedMediaBody = isMedia
        ? stripMatrixReplyFallback(msg.content).trim()
        : '';
      const mediaFilenameForCaption = (msg.filename ?? msg.content).trim();
      const captionForMedia =
        isMedia &&
        strippedMediaBody.length > 0 &&
        strippedMediaBody !== mediaFilenameForCaption
          ? strippedMediaBody
          : '';
      const media: ChatPanelAttachmentMedia | undefined = isMedia
        ? {
            msgtype: mediaMsgtype,
            mxcUrl: msg.mxcUrl,
            filename: msg.filename ?? msg.content,
            mediaInfo: msg.mediaInfo,
            spoiler: msg.spoiler,
          }
        : undefined;
      const mediaSlots: ChatPanelAttachmentMedia[] | undefined =
        isMedia && msg.mediaBundle && msg.mediaBundle.length > 1
          ? msg.mediaBundle.map((slot) => ({
              msgtype: slot.msgtype,
              mxcUrl: slot.mxcUrl,
              filename: slot.filename ?? '',
              mediaInfo: slot.mediaInfo,
              spoiler: slot.spoiler,
            }))
          : undefined;
      return {
        id: msg.id,
        role: isCurrentUser ? 'user' : 'member',
        parts: isMedia
          ? captionForMedia
            ? [{ type: 'text', text: captionForMedia }]
            : []
          : [{ type: 'text', text: msg.content }],
        ...(media ? { media } : {}),
        ...(mediaSlots ? { mediaSlots } : {}),
        senderName: isCurrentUser ? undefined : resolveMemberLabel(msg.sender),
        senderMatrixId: msg.sender,
        ...(msg.agentSpecialistId
          ? { agentSpecialistId: msg.agentSpecialistId }
          : {}),
        ...(avatarUrl ? { avatarUrl } : {}),
        timestamp: msg.timestamp,
        ...(msg.edited ? { edited: true } : {}),
        formattedContentHtml:
          isMedia && !captionForMedia ? undefined : msg.formattedContentHtml,
        reactions: msg.reactions?.map((reaction) => ({
          emoji: reaction.key,
          count: reaction.count,
          includesCurrentUser: reaction.includesCurrentUser,
          reactorUserIds: reaction.reactorUserIds,
        })),
        ...(msg.inReplyToEventId
          ? {
              replyTo: {
                eventId: msg.inReplyToEventId,
                authorLabel: resolveMemberLabel(replyAuthorId),
                excerpt: msg.inReplyToBodyPreview,
                sourceUserId: replyAuthorId,
                ...(replyAuthorAvatar
                  ? { authorAvatarUrl: replyAuthorAvatar }
                  : {}),
              },
            }
          : {}),
        ...(msg.mentionedUserIds?.length
          ? { mentionedUserIds: msg.mentionedUserIds }
          : {}),
      };
    });
  }, [
    currentUserAvatarUrl,
    currentUserId,
    messages,
    resolveMemberAvatar,
    resolveMemberLabel,
  ]);

  const ensureRoom = React.useCallback(async (): Promise<string | null> => {
    if (roomIdRef.current) return roomIdRef.current;
    if (pendingRoomRef.current) return pendingRoomRef.current;
    const task = (async () => {
      let provisioning = false;
      try {
        // A missing id before the owner arrives means "still loading", not
        // "this entity has no room". Creating one here would replace the thread.
        for (
          let attempt = 0;
          attempt < 40 && !chatRoomResolvedRef.current;
          attempt += 1
        ) {
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        const stored = storedRoomIdRef.current;
        if (stored) {
          roomIdRef.current = stored;
          setRoomId(stored);
          return stored;
        }
        if (!chatRoomResolvedRef.current) return null;
        setProvisionError(null);
        provisioning = true;
        setIsLoading(true);
        const kind = roomTypeRef.current;
        // The server needs to know whose room this is to decide who may create it.
        const { roomId: createdId } = await openRoomWithRetry(
          async () => {
            // Another member's room may have been stored since the last try.
            const known = roomIdRef.current ?? storedRoomIdRef.current;
            if (known) return { roomId: known };
            return createRoomRef.current(
              roomTitleRef.current,
              kind === HYPHA_ROOM_TYPES.proposal
                ? { roomType: kind, documentSlug: threadKey }
                : {
                    roomType: HYPHA_ROOM_TYPES.context,
                    spaceSlug: spaceSlug ?? '',
                  },
            );
          },
          {
            isCancelled: () => !mountedRef.current,
            onRetry: (error) =>
              console.warn(
                `[${logLabelRef.current}] room provisioning failed, retrying`,
                error,
              ),
          },
        );
        // The owner's room may have arrived while this one was being made.
        const openedId = roomIdRef.current ?? createdId;
        if (!roomIdRef.current && persistedRoomRef.current !== openedId) {
          awaitingLinkRef.current = true;
        }
        // Joining is left to the effect below. Keeping the id now means a slow
        // join retries this room instead of making another one.
        roomIdRef.current = openedId;
        setRoomId(openedId);
        return openedId;
      } catch (error) {
        console.warn(
          `[${logLabelRef.current}] room provisioning failed`,
          error,
        );
        // The owner's room arrived meanwhile and is opening on its own.
        if (roomIdRef.current) return roomIdRef.current;
        setProvisionError(
          error instanceof MatrixRoomMembersOnlyError
            ? membersOnlyLabelRef.current
            : unavailableLabelRef.current,
        );
        return null;
      } finally {
        if (provisioning) setIsLoading(false);
        pendingRoomRef.current = null;
      }
    })();
    pendingRoomRef.current = task;
    return task;
  }, [spaceSlug, threadKey]);

  React.useEffect(() => {
    const next = initialChatRoomId?.trim() || null;
    if (!next) return;
    persistedRoomRef.current = next;
    setSavedRoomId(next);
    if (next !== roomIdRef.current) {
      roomIdRef.current = next;
      setRoomId(next);
    }
  }, [initialChatRoomId]);

  // Keep the room id on its owner so a later visit opens the same thread.
  React.useEffect(() => {
    if (roomId) awaitingLinkRef.current = false;
    if (!chatRoomResolved || !roomId) return;
    const stored = storedRoomIdRef.current;
    if (stored && stored !== roomId) return;
    if (persistedRoomRef.current === roomId) return;
    let cancelled = false;
    const persistence = persistRoomId(roomId)
      .then((kept) => {
        if (cancelled || !kept) return;
        persistedRoomRef.current = kept;
        setSavedRoomId(kept);
        if (kept !== roomIdRef.current) {
          roomIdRef.current = kept;
          setRoomId(kept);
        }
      })
      .catch((error) => {
        console.warn(
          `[${logLabelRef.current}] failed to store the room`,
          error,
        );
      });
    pendingPersistenceRef.current = persistence;
    void persistence.finally(() => {
      if (pendingPersistenceRef.current === persistence) {
        pendingPersistenceRef.current = null;
      }
    });
    return () => {
      cancelled = true;
    };
  }, [chatRoomResolved, persistRoomId, roomId]);

  // Lazily create + persist a Matrix room when the owner has none yet.
  React.useEffect(() => {
    if (!chatRoomResolved || !threadKey || roomId) return;
    if (storedRoomIdRef.current) return;
    void ensureRoom();
  }, [chatRoomResolved, ensureRoom, roomId, threadKey]);

  // Drop the live room when the discussed entity itself changes.
  React.useEffect(() => {
    return () => {
      const id = registeredRoomIdRef.current;
      if (id) unregisterRoomListenerRef.current(id);
      registeredRoomIdRef.current = null;
      hydratedRoomIdRef.current = null;
      backfillTokenRef.current += 1;
    };
  }, [threadKey]);

  // Join, hydrate timeline, and listen for new messages.
  React.useEffect(() => {
    if (!roomId) return;
    let cancelled = false;

    const open = async (roomIdOrAlias: string) => {
      let canonicalId = roomIdOrAlias;
      try {
        canonicalId = await joinRoomRef.current(roomIdOrAlias);
        if (cancelled) return;
        await waitForSyncedRoom(
          () => Boolean(clientRef.current?.getRoom(canonicalId)),
          () => cancelled,
        );
        if (cancelled) return;
        setSyncedRoomId(canonicalId);

        roomIdRef.current = canonicalId;

        // Already listening on this room — alias remap must not reload history.
        if (hydratedRoomIdRef.current === canonicalId) {
          if (canonicalId !== roomIdOrAlias) setRoomId(canonicalId);
          return;
        }

        // Switching to a different room on the same thread instance.
        if (
          registeredRoomIdRef.current &&
          registeredRoomIdRef.current !== canonicalId
        ) {
          unregisterRoomListenerRef.current(registeredRoomIdRef.current);
          setMessages([]);
        }

        registeredRoomIdRef.current = canonicalId;

        registerRoomListenerRef.current(
          canonicalId,
          async (message: Message) => {
            // Receive chime is global (conversation timeline) — not on open room.
            setMessages((prev) => {
              if (message.redacted) {
                return prev.filter((item) => item.id !== message.id);
              }
              const index = prev.findIndex((item) => item.id === message.id);
              if (index >= 0) {
                const next = [...prev];
                next[index] = message;
                return next;
              }
              return [...prev, message];
            });
            if (!message.redacted && isHyphaBotMatrixIdentity(message.sender)) {
              onAgentMessageRef.current?.();
            }
            await getRoomMembersRef.current(canonicalId);
          },
          async (pinned: string[]) => {
            setMessages((prev) =>
              prev.map((message) => ({
                ...message,
                pinned: pinned.includes(message.id),
              })),
            );
          },
        );

        const readHistory = async (force: boolean) => {
          try {
            await loadRoomHistoryRef.current(canonicalId, {
              pageSize: 50,
              maxBatches: 4,
              force,
            });
          } catch (error) {
            console.warn(`[${logLabelRef.current}] history load failed`, error);
          }
          if (cancelled) return null;
          return getRoomMessagesRef.current(canonicalId);
        };
        let msgs = await readHistory(false);
        // A room joined a moment ago can still have an empty timeline until
        // sync lands. One more pass before treating the thread as empty.
        if (!cancelled && (!msgs || msgs.length === 0)) {
          await new Promise((resolve) => setTimeout(resolve, 700));
          if (!cancelled) msgs = await readHistory(true);
        }
        if (cancelled || !msgs) return;
        const loaded = msgs;
        if (loaded.length > 0) {
          setMessages(loaded);
        } else {
          setMessages((prev) => (prev.length > 0 ? prev : loaded));
        }
        hydratedRoomIdRef.current = canonicalId;
        await getRoomMembersRef.current(canonicalId);
        if (canonicalId !== roomIdOrAlias) setRoomId(canonicalId);
      } catch (error) {
        if (!cancelled && registeredRoomIdRef.current === canonicalId) {
          unregisterRoomListenerRef.current(canonicalId);
          registeredRoomIdRef.current = null;
          hydratedRoomIdRef.current = null;
        }
        throw error;
      }
    };

    const register = async (roomIdOrAlias: string) => {
      setProvisionError(null);
      if (hydratedRoomIdRef.current !== roomIdOrAlias) setIsLoading(true);
      try {
        await openRoomWithRetry(() => open(roomIdOrAlias), {
          isCancelled: () => cancelled,
          onRetry: (error) =>
            console.warn(
              `[${logLabelRef.current}] join failed, retrying`,
              error,
            ),
        });
      } catch (error) {
        if (!cancelled) {
          console.warn(`[${logLabelRef.current}] join failed`, error);
          setProvisionError(
            error instanceof MatrixRoomMembersOnlyError
              ? membersOnlyLabelRef.current
              : unavailableLabelRef.current,
          );
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void register(roomId);
    return () => {
      cancelled = true;
    };
  }, [roomId]);

  React.useEffect(() => {
    if (!client || !roomId) return;
    const room = client.getRoom(roomId);
    if (!room) return;
    const bumpMembership = (
      _event: MatrixEvent,
      state: RoomState,
      _member: RoomMember,
    ) => {
      if (state?.roomId !== roomId) return;
      setMentionMembershipEpoch((n) => n + 1);
    };
    const onLocalEchoUpdated = (
      ev: MatrixEvent,
      _r: Room,
      oldEventId?: string,
    ) => {
      if (!oldEventId) return;
      const newId = ev.getId();
      if (!newId || oldEventId === newId) return;
      setMessages((prev) =>
        prev.map((message) =>
          message.id === oldEventId ? { ...message, id: newId } : message,
        ),
      );
      setReplyDraft((draft) =>
        draft?.messageId === oldEventId
          ? { ...draft, messageId: newId }
          : draft,
      );
      setEditDraft((draft) =>
        draft?.messageId === oldEventId
          ? { ...draft, messageId: newId }
          : draft,
      );
    };
    client.on(RoomStateEvent.Members, bumpMembership);
    client.on(RoomStateEvent.NewMember, bumpMembership);
    room.on(RoomEvent.LocalEchoUpdated, onLocalEchoUpdated);
    return () => {
      client.off(RoomStateEvent.Members, bumpMembership);
      client.off(RoomStateEvent.NewMember, bumpMembership);
      room.off(RoomEvent.LocalEchoUpdated, onLocalEchoUpdated);
    };
  }, [client, roomId, syncedRoomId]);

  const mentionCandidates = React.useMemo((): ChatMentionCandidate[] => {
    const joined: ChatMentionCandidate[] = [];
    const room = client && roomId ? client.getRoom(roomId) : null;
    if (room) {
      for (const member of room.getJoinedMembers()) {
        const userId = member.userId;
        if (!userId) continue;
        if (currentUserId && userId === currentUserId) continue;
        joined.push({
          userId,
          displayLabel: matrixMemberDisplayLabel(member, userId),
        });
      }
    }
    const roster = buildSpaceRosterMentionCandidates({
      spaceMembers,
      personIdToMatrixUserId,
      unknownLabel: tChat('unknownMember'),
      extraCandidates: joined,
    }).filter((candidate) => candidate.userId !== currentUserId);
    if (!agentReplies) {
      // As `withMatrixAgentMention` without the agent row: the bot is never
      // offered as a person either.
      return roster.filter(
        (candidate) =>
          !isHyphaBotMatrixIdentity(candidate.userId, candidate.displayLabel),
      );
    }
    const logoUrl = resolveSpaceDisplayLogoUrl(
      space,
      resolvedTheme === 'dark' ? 'dark' : 'light',
    );
    return withMatrixAgentMention(
      roster,
      tChat('agentMentionLabel'),
      agent.skills,
      roomType === HYPHA_ROOM_TYPES.context
        ? { kind: 'context' }
        : {
            kind: 'space',
            logoUrl,
          },
    );
  }, [
    agent.skills,
    agentReplies,
    client,
    currentUserId,
    mentionMembershipEpoch,
    personIdToMatrixUserId,
    resolvedTheme,
    roomId,
    roomType,
    space,
    spaceMembers,
    syncedRoomId,
    tChat,
  ]);

  React.useEffect(() => {
    if (!roomId || memberMatrixIds.length === 0 || matrixIdsLoading) return;
    if (savedRoomId !== roomId) return;
    const key = `${roomId}:${memberMatrixIds.join(',')}`;
    if (invitedMembersKeyRef.current === key) return;
    invitedMembersKeyRef.current = key;
    void ensureRoomMembers(roomId, memberMatrixIds);
  }, [
    ensureRoomMembers,
    matrixIdsLoading,
    memberMatrixIds,
    roomId,
    savedRoomId,
  ]);

  const mentionLabelByUserId = React.useMemo(
    () =>
      new Map(
        mentionCandidates.map((candidate) => [
          candidate.userId,
          candidate.displayLabel,
        ]),
      ),
    [mentionCandidates],
  );

  const duplicateSanitizedDisplayKeys = React.useMemo(
    () => computeDuplicateSanitizedDisplayKeys(mentionLabelByUserId),
    [mentionLabelByUserId],
  );

  const mentionSanitizedLabelToUserId = React.useMemo(() => {
    const mapped = new Map<string, string>();
    for (const [userId, label] of mentionLabelByUserId) {
      const key = disambiguatedMentionTokenKey(
        userId,
        label,
        duplicateSanitizedDisplayKeys,
      );
      if (!key) continue;
      mapped.set(key, userId);
    }
    return mapped;
  }, [duplicateSanitizedDisplayKeys, mentionLabelByUserId]);

  const getMentionComposerLabel = React.useCallback(
    (member: ChatMentionCandidate, resolvedComposerLabel?: string) => {
      const label = resolvedComposerLabel?.trim() || member.displayLabel;
      const effectiveLabels = new Map(mentionLabelByUserId);
      effectiveLabels.set(member.userId, label);
      const duplicatesForPick =
        computeDuplicateSanitizedDisplayKeys(effectiveLabels);
      return (
        disambiguatedMentionTokenKey(member.userId, label, duplicatesForPick) ||
        label
      );
    },
    [mentionLabelByUserId],
  );

  const handleReplyToMessage = React.useCallback(
    (messageId: string) => {
      const target = panelMessages.find((message) => message.id === messageId);
      if (!target) return;
      const authorLabel =
        target.role === 'user'
          ? tChat('you')
          : isHyphaBotMatrixIdentity(target.senderMatrixId, target.senderName)
          ? agentLabel
          : target.senderName ?? resolveMemberLabel(target.senderMatrixId);
      setEditDraft(null);
      setReplyDraft({
        messageId,
        authorLabel,
        excerpt: firstLineForReplyPreview(plainFromPanelMessage(target)),
        ...(target.role === 'user' ? { isYou: true } : {}),
        ...(target.senderMatrixId
          ? { sourceUserId: target.senderMatrixId }
          : {}),
      });
    },
    [agentLabel, panelMessages, resolveMemberLabel, tChat],
  );

  const handleEditMessage = React.useCallback(
    (messageId: string) => {
      const target = panelMessages.find((message) => message.id === messageId);
      if (!target || target.role !== 'user') return;
      const plain = stripMatrixReplyFallback(plainFromPanelMessage(target));
      setReplyDraft(null);
      setEditDraft({
        messageId,
        excerpt: firstLineForReplyPreview(plain),
      });
      setInput(plain);
    },
    [panelMessages],
  );

  const handleDeleteMessage = React.useCallback(
    async (messageId: string) => {
      if (!roomId) return;
      setComposerError(null);
      try {
        await redactRoomEvent({ roomId, eventId: messageId });
        setMessages((prev) =>
          prev.filter((message) => message.id !== messageId),
        );
        refreshRoomMessages(roomId);
        if (editDraft?.messageId === messageId) {
          setEditDraft(null);
          setInput('');
        }
        if (replyDraft?.messageId === messageId) {
          setReplyDraft(null);
        }
      } catch (error) {
        console.warn(`[${logLabelRef.current}] delete failed`, error);
        setComposerError(tChat('messageDeleteFailed'));
        throw error;
      }
    },
    [
      editDraft?.messageId,
      redactRoomEvent,
      refreshRoomMessages,
      replyDraft?.messageId,
      roomId,
      tChat,
    ],
  );

  const handleToggleReaction = React.useCallback(
    async (messageId: string, emoji: string) => {
      if (!roomId) return;
      setComposerError(null);
      try {
        await toggleReaction({
          roomId,
          targetEventId: messageId,
          key: emoji,
        });
        refreshRoomMessages(roomId);
      } catch (error) {
        console.warn(`[${logLabelRef.current}] reaction failed`, error);
        setComposerError(tChat('reactionToggleFailed'));
      }
    },
    [refreshRoomMessages, roomId, tChat, toggleReaction],
  );

  const resolveTypingName = React.useCallback(
    (userId: string) =>
      pickUserVisibleMemberLabel(
        userId,
        mentionLabelByUserId.get(userId),
        resolveMemberLabel(userId),
      ) || tChat('unknownMember'),
    [mentionLabelByUserId, resolveMemberLabel, tChat],
  );

  const { typingPeers, setComposerTyping } = useChatRoomTyping({
    client: client ?? null,
    roomId,
    resolveName: resolveTypingName,
    unknownLabel: tChat('unknownMember'),
  });

  const sendMessage = React.useCallback(async () => {
    const trimmed = input.trim();
    const attachments = draftAttachments;
    if (!trimmed && attachments.length === 0) return;
    const targetRoom = roomIdRef.current ?? roomId ?? (await ensureRoom());
    if (!targetRoom) return;
    const replyToEventId = replyDraft?.messageId;
    const editTargetEventId = editDraft?.messageId;
    const savedReply = replyDraft;
    const savedEdit = editDraft;
    const savedInput = input;
    const savedAttachments = attachments;
    // The room this message goes to: the active room can be replaced (another
    // member's room was stored first) while the send waits for sync.
    let sendRoom = targetRoom;
    const threadChanged = () => threadKeyRef.current !== threadKey;
    /** The message being edited or replied to is not in the room that is active now. */
    const draftTargetLost = () => {
      const eventId = editTargetEventId ?? replyToEventId;
      if (!eventId) return false;
      if (threadChanged()) return true;
      if (sendRoom === targetRoom) return false;
      return !clientRef.current?.getRoom(sendRoom)?.findEventById(eventId);
    };
    setComposerError(null);
    setComposerTyping(false);
    setInput('');
    setDraftAttachments([]);
    try {
      const { wirePlain, mentionUserIds } = wireComposerPlainForMatrixSend(
        savedInput,
        mentionSanitizedLabelToUserId,
      );
      await waitForSyncedRoom(() => {
        sendRoom = roomIdRef.current ?? targetRoom;
        // The owner has not yet said which room it keeps.
        if (
          (pendingPersistenceRef.current || awaitingLinkRef.current) &&
          persistedRoomRef.current !== sendRoom
        ) {
          return false;
        }
        return Boolean(clientRef.current?.getRoom(sendRoom));
      });
      if (threadChanged() || draftTargetLost()) {
        throw new Error('Discussion changed before the message was sent');
      }
      if (editTargetEventId) {
        if (savedAttachments.length > 0) {
          throw new Error(tChat('editAttachmentsNotSupported'));
        }
        await editRoomMessage({
          roomId: sendRoom,
          targetEventId: editTargetEventId,
          message: wirePlain,
          mentionUserIds,
        });
        setMessages((prev) =>
          prev.map((message) =>
            message.id === editTargetEventId
              ? { ...message, content: wirePlain, edited: true }
              : message,
          ),
        );
      } else {
        await sendMatrixMessage({
          roomId: sendRoom,
          message: wirePlain,
          mentionUserIds,
          ...(replyToEventId ? { replyToEventId } : {}),
          ...(savedAttachments.length > 0
            ? {
                attachments: savedAttachments.map((attachment) => ({
                  file: attachment.file,
                  kind: (attachment.kind === 'image'
                    ? 'image'
                    : attachment.kind === 'audio'
                    ? 'audio'
                    : 'file') as 'image' | 'audio' | 'file',
                  spoiler: attachment.spoiler,
                })),
              }
            : {}),
        });
        if (persistedRoomRef.current !== sendRoom) {
          try {
            const kept = await persistRoomId(sendRoom);
            if (kept) {
              persistedRoomRef.current = kept;
              setSavedRoomId(kept);
            }
          } catch (error) {
            console.warn(
              `[${logLabelRef.current}] failed to store the room before the agent`,
              error,
            );
          }
        }
        if (mentionUserIds.length > 0) {
          void ensureRoomMembers(sendRoom, mentionUserIds).then((failed) => {
            if (roomIdRef.current !== sendRoom) return;
            const room = client?.getRoom(sendRoom);
            const missed = mentionUserIds.filter(
              (id) =>
                failed.includes(id) &&
                room?.getMember(id)?.membership !== 'join',
            );
            if (missed.length === 0) return;
            setComposerError(
              tChat('discussionMentionNotNotified', {
                names: missed.map(resolveTypingName).join(', '),
              }),
            );
          });
        }
        if (agentReplies) {
          await inviteMatrixAgentIfNeeded(client, sendRoom, mentionUserIds);
          requestMatrixAgentReply({
            authToken,
            roomId: sendRoom,
            mentionUserIds,
            context: { ...agentContext, spaceSlug },
          });
        }
      }
      refreshRoomMessages(sendRoom);
      disposeDraftAttachmentUrls(savedAttachments);
      setReplyDraft(null);
      setEditDraft(null);
    } catch (error) {
      console.warn(`[${logLabelRef.current}] send failed`, error);
      setInput(savedInput);
      setDraftAttachments(savedAttachments);
      // Keep the text, but not a link to a message the active room does not have.
      const targetLost = draftTargetLost();
      setReplyDraft(targetLost ? null : savedReply);
      setEditDraft(targetLost ? null : savedEdit);
      setComposerError(tChat('sendFailed'));
    }
  }, [
    agentContext,
    agentReplies,
    authToken,
    client,
    draftAttachments,
    ensureRoomMembers,
    editDraft,
    editRoomMessage,
    ensureRoom,
    input,
    mentionSanitizedLabelToUserId,
    persistRoomId,
    refreshRoomMessages,
    replyDraft,
    resolveTypingName,
    roomId,
    sendMatrixMessage,
    setComposerTyping,
    spaceSlug,
    tChat,
    threadKey,
  ]);

  if (provisionError) {
    return (
      <p className="text-1 text-error-11" role="alert">
        {provisionError}
      </p>
    );
  }

  return (
    <AgentMentionLabelProvider value={agentLabel}>
      <div className={messagesClassName ?? 'flex h-[22rem] min-h-0 flex-col'}>
        <HumanChatPanelMessages
          messages={panelMessages}
          roomId={roomId}
          currentUserId={currentUserId}
          currentUserAvatarUrl={currentUserAvatarUrl}
          welcomeText={welcomeText}
          welcomeSenderName={welcomeSenderName}
          welcomeMark={
            roomType === HYPHA_ROOM_TYPES.context ? 'context' : undefined
          }
          onReply={handleReplyToMessage}
          onJumpToOriginalMessage={(eventId) => {
            const id = eventId.trim();
            if (!id) return;
            setScrollToEventId(null);
            requestAnimationFrame(() => setScrollToEventId(id));
          }}
          scrollTargetEventId={scrollToEventId}
          onConsumedScrollTarget={() => setScrollToEventId(null)}
          onScrollTargetNotFound={(eventId) => {
            const targetRoomId = roomId?.trim();
            if (!targetRoomId) {
              setScrollToEventId(null);
              return;
            }
            void (async () => {
              const token = backfillTokenRef.current;
              let hasMore = true;
              for (let attempt = 0; attempt < 12 && hasMore; attempt += 1) {
                let result;
                try {
                  result = await loadRoomHistoryRef.current(targetRoomId, {
                    force: true,
                    maxBatches: 3,
                  });
                } catch {
                  if (backfillTokenRef.current !== token) return;
                  setScrollToEventId(null);
                  return;
                }
                if (backfillTokenRef.current !== token) return;
                hasMore = result.hasMoreOlder;
                refreshRoomMessages(targetRoomId);
                // Wait for React to commit the refreshed rows before DOM lookup.
                await new Promise<void>((resolve) => {
                  requestAnimationFrame(() =>
                    requestAnimationFrame(() => resolve()),
                  );
                });
                if (backfillTokenRef.current !== token) return;
                const escaped =
                  typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
                    ? CSS.escape(eventId)
                    : eventId.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
                if (
                  document.querySelector(
                    `[data-matrix-event-id="${escaped}"]`,
                  ) != null
                ) {
                  // Keep the target set so the child can consume/jump.
                  setScrollToEventId(eventId);
                  return;
                }
                if (!hasMore) break;
              }
              if (backfillTokenRef.current !== token) return;
              setScrollToEventId(null);
            })();
          }}
          onEditMessage={handleEditMessage}
          onDeleteMessage={handleDeleteMessage}
          onToggleReaction={handleToggleReaction}
          resolveReactionReactorLabel={resolveMemberLabel}
          resolveMatrixMemberLabel={resolveMemberLabel}
          resolveSenderDisplayLabel={resolveMemberLabel}
        />
        {Boolean(roomId) && isLoading && panelMessages.length === 0 ? (
          <p className="px-1 py-3 text-1 text-neutral-11">{connectingLabel}</p>
        ) : null}
        {emptyHint && !isLoading && panelMessages.length === 0 ? (
          <div className="px-1 py-3">{emptyHint}</div>
        ) : null}
      </div>
      {composerError ? (
        <p className="text-1 text-error-11" role="alert">
          {composerError}
        </p>
      ) : null}
      <div className={composerClassName}>
        <HumanChatPanelTypingIndicator peers={typingPeers} />
        <HumanChatPanelChatBar
          value={input}
          onChange={(next) => {
            setComposerError(null);
            setInput(next);
            setComposerTyping(
              next.trim().length > 0 || draftAttachments.length > 0,
            );
          }}
          onSend={sendMessage}
          placeholder={placeholder}
          mentionCandidates={mentionCandidates}
          mentionPickerEnabled={mentionCandidates.length > 0}
          getMentionComposerLabel={getMentionComposerLabel}
          draftAttachments={draftAttachments}
          onDraftAttachmentsChange={setDraftAttachments}
          composerLocked={false}
          composerLockedMessage={connectingLabel}
          replyPreview={
            replyDraft
              ? {
                  authorLabel: replyDraft.authorLabel,
                  excerpt: replyDraft.excerpt,
                  sourceUserId: replyDraft.sourceUserId,
                  isYou: replyDraft.isYou,
                  onDismiss: () => setReplyDraft(null),
                }
              : undefined
          }
          editPreview={
            editDraft
              ? {
                  excerpt: editDraft.excerpt,
                  onDismiss: () => {
                    setEditDraft(null);
                    setInput('');
                    disposeDraftAttachmentUrls(draftAttachmentsRef.current);
                    setDraftAttachments([]);
                    setComposerError(null);
                  },
                }
              : undefined
          }
        />
      </div>
    </AgentMentionLabelProvider>
  );
}
