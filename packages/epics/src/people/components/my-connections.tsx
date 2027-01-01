'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import useSWR from 'swr';
import {
  useAuthentication,
  useIsSigningOut,
} from '@hypha-platform/authentication';
import {
  ClientEvent,
  Direction,
  EventType,
  MatrixEventEvent,
  NotificationCountType,
  RoomEvent,
  RoomStateEvent,
  SyncState,
  type EventTimeline,
  type MatrixClient,
  type MatrixEvent,
  type Room,
} from 'matrix-js-sdk';
import {
  GROUP_ROOM_ARCHIVED_STATE,
  GROUP_ROOM_CREATOR_STATE,
  HYPHA_ROOM_TYPES,
  conversationActivityTs,
  countCommaSeparatedNames,
  isArchivedGroupRoom,
  isGroupCreateContent,
  isSpaceContextSectionKey,
  peopleConversationKindForListing,
  readCreateContent,
  resolveConversationCacheEntry,
  readRoomNameState,
  looksLikeTechnicalMatrixDisplayName,
  matrixMemberDisplayLabel,
  matrixUserIdToCanonicalPrivySub,
  pickUserVisibleMemberLabel,
  sortConversationsByLastMessage,
  visibleMatrixMemberName,
  useJwt,
  useMatrix,
  useSpaceBySlug,
  useMatrixUserIdsByPersonIds,
  usePeopleBySubs,
  type MemberIntelligence,
  POLL,
} from '@hypha-platform/core/client';
import { listBoundChatRoomIdsAmongAction } from '@hypha-platform/core/matrix/server/actions';
import {
  resolveSpaceNounLabel,
  sanitizeSpaceNoun,
} from '@hypha-platform/core/space/screen-layout';
import { Badge, Button, Image } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import {
  ArrowUpRight,
  Compass,
  Circle,
  FileText,
  Globe,
  Globe2,
  KanbanSquare,
  Radio,
  Scroll,
  Search,
  Target,
  Users,
  X,
} from 'lucide-react';

import { ExpandableToolbarSearch } from '../../common/expandable-toolbar-search';
import { countIncomingUnreadMessages } from '../../common/human-chat-panel/conversation-unread-count';
import { playMessageReceiveSoundForEvent } from '../../common/human-chat-panel/message-receive-sound';
import { contentMentionsMatrixUser } from '../../../../core/src/matrix/mentions';
import { useBootHold } from '../../common/use-boot-hold';
import { useEnergyGatedSWRKey } from '../../common/use-after-idle';
import { useAppLayoutMode } from '../../common/use-app-layout-mode';
import { messagesScopeSpaceLabel } from './messages-scope-label';
import { useHumanChatPanel } from '../../common/human-chat-panel-context';
import { scrollMainColumnTo } from '../../common/main-column-scroll';
import { useChainScrollAtEdge } from '../../common/chain-scroll-at-edge';
import {
  CONVERSATION_UNREAD_EVENT,
  notifyConversationUnreadChanged,
} from './conversation-unread-event';
import {
  MemberHomePeople,
  type MemberHomeOpenChat,
} from './member-home-people';
import {
  eventContentIsSignalThread,
  isHyphaBot,
  isRememberedSignalThreadRoom,
  looksLikeHyphaBot,
  facesWithProfiles,
  groupRowsForConnections,
  conversationsMatchingSearch,
  listedConversationIsOpen,
  listedConversationOpenTarget,
  readRememberedPersonDirectRoom,
  rememberPersonDirectRoom,
  membersForGroupPicker,
  conversationsVisibleInSection,
  enrichSearchMembers,
  messagesInboxEmptyStillLoading,
  messagesPeopleListReady,
  isPeopleListGroup,
  isRememberedBoundChatRoom,
  isRememberedGroupChatRoom,
  messagePreview,
  previewForInboxDisplay,
  senderFirstName,
  rememberGroupChatMembers,
  rememberBoundChatRooms,
  rememberGroupChatRooms,
  rememberedGroupChatMemberIds,
  rememberSignalThreadRooms,
  subscribeSignalThreadRooms,
  applyResolvedPeerTitles,
  conversationPeerSubs,
  mergeDirectoryPeople,
  fetchMessageDirectorySearch,
  personRowsFromDmRooms,
  nextSelectedMembers,
  resolvedMatrixIdsForGroup,
  visibleMemberRowsAfterTitleResolve,
  STALE_CONNECTION_MS,
  connectionActivityTs,
  collectDirectPairRoomHints,
  conversationUnreadTotal,
  orphanedDirectRoomIds,
  readRememberedDirectRoom,
  suggestConnections,
  supersededDirectRoomIds,
  peopleMatchingSearch,
  type ConnectionSuggestion,
  type ConversationRow,
  type GroupFace,
  type MemberRow,
  type NewcomerCandidate,
} from './member-connections';
import {
  MessagesInboxFilters,
  MessagesInboxMobileTabs,
  MobileMessagesScopeChoice,
  SpaceInboxCategories,
} from './messages-inbox-filters';
import {
  messagesListSpaceSlug,
  useMobileMessagesScope,
  writeMobileMessagesScope,
} from './mobile-messages-scope';
import {
  channelRowsFromSnapshots,
  channelDisplayName,
  directInboxPlace,
  inboxCoherenceSlug,
  inboxContextHref,
  inboxContextLine,
  inboxFilterCounts,
  memberConversationInSpace,
  messagesScopeCounts,
  mobileInboxTabCounts,
  isInboxDirectConversation,
  inboxListWindow,
  INBOX_LIST_PAGE,
  isInboxFilter,
  peopleInboxKind,
  resolveInboxPlace,
  rowMatchesInboxFilter,
  rowMatchesMobileInboxTab,
  type InboxChannelKind,
  type InboxContext,
  type InboxFilter,
  type JoinedChannelSnapshot,
  type MobileInboxTab,
} from './messages-inbox';
import {
  clearInboxListSnapshot,
  keepPaintedInboxRows,
  readInboxListSnapshot,
  writeInboxListSnapshot,
} from './messages-inbox-snapshot';
import { GroupFaces } from './group-faces';
import { MemberHomeMark } from './member-home-mark';
import { PersonAvatar } from './person-avatar';
import { createBoundRoomLookup } from './bound-room-lookup';
import {
  resolveChatPanelCapabilities,
  type ChatPanelCapabilities,
} from '../../common/chat-panel-inputs';

/** Matches the first page returned for the home. Each click asks for one more. */
const CONNECTIONS_PAGE = 12;
/** Suggestions look past the first page, up to the intelligence cap. */
const SUGGESTION_POOL = 120;
/** Same client budget as Home — past the server 12s race, before the function limit. */
const HOME_INTELLIGENCE_TIMEOUT_MS = 20_000;

/** Privy access tokens are JWTs; `sub` is the member id (`did:privy:…`). */
function readJwtSubject(token: string): string | null {
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
    const pad = normalized.length % 4;
    const padded = pad ? `${normalized}${'='.repeat(4 - pad)}` : normalized;
    const parsed = JSON.parse(atob(padded)) as { sub?: unknown };
    return typeof parsed.sub === 'string' && parsed.sub.trim()
      ? parsed.sub.trim()
      : null;
  } catch {
    return null;
  }
}

function sameMemberHome(
  left: MemberIntelligence | null | undefined,
  right: MemberIntelligence | null | undefined,
) {
  if (left === right) return true;
  if (left == null || right == null) return left == null && right == null;
  return JSON.stringify(left) === JSON.stringify(right);
}

type ConnectionPerson = MemberIntelligence['connections'][number];
type ConnectionMemberRow = MemberRow<ConnectionPerson>;

function botUserId() {
  return process.env.NEXT_PUBLIC_MATRIX_BOT_USER_ID?.trim() || null;
}

/** Sidebar snippets only need the recent window, the way a DM list does. */
const PREVIEW_TAIL = 24;
/** People on screen are built before the browser paints. */
const SYNC_ROOM_BUDGET = 16;
/** Recent DMs from m.direct, so priority chats are tappable without Load more. */
const PRIORITY_DM_BUDGET = 64;
/** Everyone else fills while the browser is idle. */
const IDLE_ROOM_CHUNK = 8;
/** One short history pull so a quiet channel still shows its last line. */
const CHANNEL_PREVIEW_SCROLLBACK = 30;
/** Space requests so channel preview backfill does not trip homeserver 429s. */
const CHANNEL_PREVIEW_STAGGER_MS = 350;

function eventsForPreview(room: Room): MatrixEvent[] {
  const live = room.getLiveTimeline().getEvents();
  const tail = live.length > PREVIEW_TAIL ? live.slice(-PREVIEW_TAIL) : live;
  let pending: MatrixEvent[] = [];
  try {
    if (typeof room.getPendingEvents === 'function') {
      pending = room.getPendingEvents();
    }
  } catch {
    pending = [];
  }
  if (pending.length === 0) return tail;
  const seen = new Set(
    tail
      .map((event) => event.getId())
      .filter((id): id is string => Boolean(id)),
  );
  return [
    ...tail,
    ...pending.filter((event) => {
      const id = event.getId();
      return !id || !seen.has(id);
    }),
  ];
}

function avatarHttp(client: MatrixClient, mxc: string | null | undefined) {
  if (!mxc) return undefined;
  return client.mxcUrlToHttp(mxc, 80, 80, 'crop') ?? undefined;
}

function lastRoomMessage(room: Room, selfId: string | null) {
  const events = eventsForPreview(room);
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (!event || event.isRedacted()) continue;
    // Encrypted events stay `m.room.encrypted` until decrypt. Skip them and
    // keep walking so an older clear message still previews.
    if (event.getType() !== EventType.RoomMessage) continue;
    const content = event.getContent() as { body?: unknown } | undefined;
    const body = typeof content?.body === 'string' ? content.body : '';
    const preview = messagePreview(body, (matrixUserId) => {
      const member = room.getMember(matrixUserId);
      if (!member) return '';
      const label = matrixMemberDisplayLabel(member, matrixUserId);
      if (looksLikeTechnicalMatrixDisplayName(label, matrixUserId)) return '';
      return label;
    });
    if (!preview) continue;
    const sender = event.getSender();
    return {
      preview,
      mine: Boolean(selfId && sender === selfId),
      ts: conversationActivityTs(event.getTs()),
      sender,
    };
  }
  return {
    preview: '',
    mine: false,
    ts: null,
    sender: null,
  };
}

function withSenderName<
  T extends {
    faces?: readonly unknown[];
    inbox?: { kind: string };
    senderUserId?: string | null;
    roomId?: string | null;
    searchMembers?: readonly { name: string; userId?: string }[];
    senderName?: string;
  },
>(
  row: T,
  peopleBySub: {
    get(
      key: string,
    ): { name?: string | null; nickname?: string | null } | undefined;
  },
  client: MatrixClient | null,
): T {
  const shared =
    Boolean(row.faces) || (row.inbox != null && row.inbox.kind !== 'dm');
  if (!shared) return row;
  const mxid = row.senderUserId?.trim();
  if (!mxid) return { ...row, senderName: undefined };
  const sub = matrixUserIdToCanonicalPrivySub(mxid);
  const person = sub ? peopleBySub.get(sub) : undefined;
  const listed = row.searchMembers?.find(
    (member) => member.userId?.trim().toLowerCase() === mxid.toLowerCase(),
  );
  const member = row.roomId
    ? client?.getRoom(row.roomId)?.getMember(mxid)
    : null;
  const senderName = senderFirstName({
    profileName: person?.name,
    profileNickname: person?.nickname,
    memberName: listed?.name,
    matrixLabel: member ? matrixMemberDisplayLabel(member, mxid) : '',
    senderUserId: mxid,
  });
  return { ...row, senderName: senderName || undefined };
}

function debugRoomsEnabled() {
  if (typeof window === 'undefined') return false;
  try {
    return (
      new URLSearchParams(window.location.search).get('debugRooms') === '1'
    );
  } catch {
    return false;
  }
}

function logDroppedRoom(room: Room, details: Record<string, unknown>): null {
  if (debugRoomsEnabled()) {
    console.debug('[debugRooms] dropped', {
      roomId: room.roomId,
      roomName: room.name,
      roomType: room.getType() ?? null,
      membership: room.getMyMembership(),
      ...details,
    });
  }
  return null;
}

export type RoomListingInspection = {
  roomId: string;
  name: string;
  nameState: string | null;
  roomType: string | null;
  membership: string;
  loadedHumanCount: number;
  summaryJoinedCount: number;
  othersCount: number;
  titleMemberHint: number;
  rememberedHumanCount: number;
  archived: boolean;
  createdAsGroup: boolean;
  kind: 'group' | 'person' | null;
  listed: boolean;
  cached: boolean;
  reason: string;
};

function inspectBase(room: Room, client: MatrixClient) {
  const membership = room.getMyMembership() || '';
  const roomType = room.getType() ?? null;
  const botId = botUserId();
  const selfId = client.getUserId();
  const knownMembers = room
    .getMembers()
    .filter(
      (member) =>
        member.membership === 'join' || member.membership === 'invite',
    );
  const members = (
    knownMembers.length > 0 ? knownMembers : room.getJoinedMembers()
  ).filter((member) => {
    if (!member.userId) return false;
    if (member.userId === botId) return false;
    return !isHyphaBot(member.userId, member.name || member.rawDisplayName);
  });
  const others = members.filter((member) => member.userId !== selfId);
  const nameState = readRoomNameState(room);
  const titleMemberHint = countCommaSeparatedNames(
    nameState || room.name || '',
  );
  const rememberedHumanCount =
    rememberedGroupChatMemberIds(room.roomId).length + (selfId ? 1 : 0);
  const createdAsGroup = isGroupCreateContent(readCreateContent(room));
  const archived = isArchivedGroupRoom(room);
  return {
    membership,
    roomType,
    members,
    others,
    nameState,
    titleMemberHint,
    rememberedHumanCount,
    createdAsGroup,
    archived,
    selfId,
    loadedHumanCount: members.length,
    summaryJoinedCount: room.getJoinedMemberCount?.() ?? members.length,
  };
}

function inspectionFrom(
  room: Room,
  base: ReturnType<typeof inspectBase>,
  reason: string,
  kind: 'group' | 'person' | null,
  listed: boolean,
): RoomListingInspection {
  return {
    roomId: room.roomId,
    name: (base.nameState || room.name || '').trim(),
    nameState: base.nameState,
    roomType: base.roomType,
    membership: base.membership,
    loadedHumanCount: base.loadedHumanCount,
    summaryJoinedCount: base.summaryJoinedCount,
    othersCount: base.others.length,
    titleMemberHint: base.titleMemberHint,
    rememberedHumanCount: base.rememberedHumanCount,
    archived: base.archived,
    createdAsGroup: base.createdAsGroup,
    kind,
    listed,
    cached: false,
    reason,
  };
}

function classifyConversationRoom(
  client: MatrixClient,
  room: Room,
): { row: ConversationRow | null; inspection: RoomListingInspection } {
  const base = inspectBase(room, client);
  const drop = (reason: string, kind: 'group' | 'person' | null = null) => ({
    row: null as ConversationRow | null,
    inspection: inspectionFrom(room, base, reason, kind, false),
  });
  if (base.membership !== 'join') {
    return drop('not-joined');
  }
  if (isRememberedBoundChatRoom(room.roomId)) {
    const typed = base.roomType?.trim() || null;
    // Untyped people groups can be cached as bound by mistake. Only trust
    // the cache for other Hypha room types (space, signal, …).
    if (
      typed &&
      typed.startsWith('io.hypha.room.') &&
      typed !== HYPHA_ROOM_TYPES.dm &&
      typed !== HYPHA_ROOM_TYPES.group
    ) {
      return drop('space-or-signal');
    }
  }
  // Space, signal, proposal, public, network and ecosystem rooms are not
  // private conversations, whoever is in them.
  if (
    base.roomType?.startsWith('io.hypha.room.') &&
    base.roomType !== HYPHA_ROOM_TYPES.dm &&
    base.roomType !== HYPHA_ROOM_TYPES.group
  ) {
    return drop('hypha-typed');
  }
  const overrideName = conversationTitleOverrides.get(room.roomId)?.trim();
  const kind = peopleConversationKindForListing({
    roomType: base.roomType,
    loadedHumanCount: base.loadedHumanCount,
    summaryJoinedCount: base.summaryJoinedCount,
    createdAsGroup: base.createdAsGroup,
    hasRoomName: Boolean(base.nameState) || base.titleMemberHint > 2,
    titleMemberHint: base.titleMemberHint,
    rememberedHumanCount: base.rememberedHumanCount,
    rememberedAsGroup: isRememberedGroupChatRoom(room.roomId),
  });
  if (
    !base.roomType &&
    (base.nameState || base.titleMemberHint > 1) &&
    base.members.length < 3 &&
    typeof room.loadMembersIfNeeded === 'function'
  ) {
    void room.loadMembersIfNeeded().catch(() => undefined);
  }
  // Group-typed rooms stay listed before lazy members arrive. Person chats
  // still need the other human so they can attach to a directory row.
  if (base.others.length === 0 && kind !== 'group') {
    return drop('no-other-members', kind);
  }
  // Untyped rooms that are not groups are dropped. If they were also in
  // m.direct they used to become `person` and then vanish from the list.
  if (!kind) {
    return drop('not-people-conversation');
  }
  const other = base.others.length === 1 ? base.others[0] : undefined;
  const personLabel =
    kind === 'person' && other
      ? pickUserVisibleMemberLabel(
          other.userId,
          other.name,
          other.user?.displayName,
          other.rawDisplayName,
        )
      : null;
  const name =
    overrideName ||
    (kind === 'person' ? personLabel : base.nameState || room.name) ||
    (kind === 'person' ? '' : room.name || base.nameState) ||
    '';
  if (overrideName && room.name.trim() === overrideName) {
    conversationTitleOverrides.delete(room.roomId);
  }
  if (
    isHyphaBot(other?.userId, name) ||
    looksLikeHyphaBot(room.name) ||
    looksLikeHyphaBot(name)
  ) {
    return drop('bot', kind);
  }
  const mxc =
    kind === 'person'
      ? other?.getMxcAvatarUrl() || room.getMxcAvatarUrl()
      : room.getMxcAvatarUrl();
  const faces =
    kind === 'group'
      ? base.others.slice(0, 2).map((member) => ({
          name: visibleMatrixMemberName(
            member.userId,
            member.name,
            member.rawDisplayName,
          ),
          userId: member.userId,
          avatarUrl: avatarHttp(
            client,
            member.getMxcAvatarUrl() ||
              client.getUser(member.userId)?.avatarUrl,
          ),
        }))
      : undefined;
  // The signal marker sits on a recent message. The older history is not
  // needed to decide whether this room belongs in the people list.
  const timeline = room.getLiveTimeline().getEvents();
  const tail =
    timeline.length > PREVIEW_TAIL ? timeline.slice(-PREVIEW_TAIL) : timeline;
  const signalMarkerInTimeline = tail.some(
    (event) =>
      event.getType() === EventType.RoomMessage &&
      eventContentIsSignalThread(
        event.getContent() as Record<string, unknown> | null,
      ),
  );
  const signalThread =
    isRememberedSignalThreadRoom(room.roomId) || signalMarkerInTimeline;
  if (signalThread) {
    rememberSignalThreadRooms([room.roomId], { quiet: true });
    return drop('signal', kind);
  }
  const last = lastRoomMessage(room, base.selfId);
  // Always walk real incoming messages. The SDK notification total still
  // counts hidden call/signal notices, which inflated the Messages badge.
  const unread = countIncomingUnreadMessages(room, base.selfId, isHyphaBot);
  const searchMembers =
    kind === 'group'
      ? base.others.map((member) => ({
          name: visibleMatrixMemberName(
            member.userId,
            member.name,
            member.rawDisplayName,
          ),
          userId: member.userId,
        }))
      : undefined;

  const row: ConversationRow = {
    roomId: room.roomId,
    name: name.trim(),
    avatarUrl: avatarHttp(client, mxc),
    preview: last.preview,
    mine: last.mine,
    senderUserId: last.sender,
    lastTs: last.ts ?? (kind === 'group' ? groupFallbackTimestamp(room) : null),
    unread,
    memberCount: base.members.length,
    otherUserId: other?.userId ?? null,
    roomType: room.getType() ?? null,
    faces,
    groupChat: kind === 'group' && isRememberedGroupChatRoom(room.roomId),
    kind,
    archived: base.archived,
    searchMembers,
  };
  if (kind === 'group' && !isPeopleListGroup(row)) {
    return drop('not-people-group', kind);
  }
  return {
    row,
    inspection: inspectionFrom(
      room,
      base,
      base.archived ? 'listed-archived' : 'listed',
      kind,
      true,
    ),
  };
}

function conversationRowFromRoom(
  client: MatrixClient,
  room: Room,
): ConversationRow | null {
  const { row, inspection } = classifyConversationRoom(client, room);
  if (!row) {
    logDroppedRoom(room, inspection);
  }
  return row;
}

/** Every joined or invited room, with the Messages-list filter reason. */
export function inspectJoinedAndInvitedRooms(
  client: MatrixClient,
): RoomListingInspection[] {
  return client
    .getRooms()
    .filter((room) => {
      const membership = room.getMyMembership();
      return membership === 'join' || membership === 'invite';
    })
    .map((room) => {
      if (room.getMyMembership() === 'join') {
        cachedConversation(client, room);
      }
      const inspection = classifyConversationRoom(client, room).inspection;
      return {
        ...inspection,
        cached: Boolean(conversationCache.get(room.roomId)?.row),
      };
    })
    .sort((left, right) => left.name.localeCompare(right.name));
}

function logRoomListingDump(client: MatrixClient) {
  if (!debugRoomsEnabled()) return;
  console.info('[debugRooms] joined and invited rooms', {
    rooms: inspectJoinedAndInvitedRooms(client),
  });
}

function groupFallbackTimestamp(room: Room): number | null {
  const create = room.currentState?.getStateEvents?.('m.room.create', '');
  const event = Array.isArray(create) ? create[0] : create;
  const createdTs =
    event && typeof event.getTs === 'function' ? event.getTs() : 0;
  if (createdTs > 0) return createdTs;
  if (typeof room.getLastActiveTimestamp === 'function') {
    const active = room.getLastActiveTimestamp();
    if (active > 0) return active;
  }
  return null;
}

function sortConversationRows(rows: ConversationRow[]) {
  return sortConversationsByLastMessage(rows);
}

function sameConversationRows(
  left: readonly ConversationRow[],
  right: readonly ConversationRow[],
) {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    const current = left[index];
    const next = right[index];
    if (!current || !next) return false;
    if (
      current.roomId !== next.roomId ||
      current.preview !== next.preview ||
      current.lastTs !== next.lastTs ||
      current.unread !== next.unread ||
      current.mine !== next.mine ||
      current.name !== next.name ||
      current.archived !== next.archived
    ) {
      return false;
    }
  }
  return true;
}

type CachedConversation = { stamp: string; row: ConversationRow | null };

/**
 * One summary per room, shared by the people list and the nav badge.
 * Discord and Element keep the sidebar on that summary: they do not walk
 * every channel's history, and a new message rewrites only that one row.
 * The people currently listed are summarised first; the rest wait for idle time.
 */
const conversationCache = new Map<string, CachedConversation>();
const conversationTitleOverrides = new Map<string, string>();
const conversationListeners = new Set<() => void>();
let conversationClient: MatrixClient | null = null;
let listeningClient: MatrixClient | null = null;
let conversationQueue: string[] = [];
let conversationPump: number | null = null;
let conversationPumpIdle = false;
let conversationNotifyQueued = false;
let releaseSignalRooms: (() => void) | null = null;
/** Event already receipted in an earlier pair room, so a refresh does not send it again. */
const supersededReadEventIds = new Map<string, string>();
let supersededReadTimer = 0;

function latestReceiptEvent(room: Room) {
  const events = room.getLiveTimeline().getEvents();
  // Prefer the latest room message so every earlier unread line is covered.
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (!event) continue;
    if (event.getType() !== EventType.RoomMessage) continue;
    const id = event.getId();
    if (!id || id.startsWith('~')) continue;
    if (event.status) continue;
    return event;
  }
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (!event) continue;
    const id = event.getId();
    if (!id || id.startsWith('~')) continue;
    if (event.status) continue;
    return event;
  }
  return null;
}

function clearLocalUnread(room: Room) {
  if (typeof room.setUnreadNotificationCount !== 'function') return;
  room.setUnreadNotificationCount(NotificationCountType.Total, 0);
  room.setUnreadNotificationCount(NotificationCountType.Highlight, 0);
}

function scheduleSupersededDirectRead() {
  if (typeof window === 'undefined' || supersededReadTimer) return;
  supersededReadTimer = window.setTimeout(() => {
    supersededReadTimer = 0;
    void markSupersededDirectRoomsRead();
  }, 400);
}

function directPairHintsFromClient(client: MatrixClient) {
  const selfId = client.getUserId();
  const botId = botUserId();
  const rooms = client
    .getRooms()
    .filter((room) => room.getType() === HYPHA_ROOM_TYPES.dm)
    .map((room) => {
      let members: {
        userId: string;
        name?: string;
        rawDisplayName?: string;
      }[] = [];
      try {
        members = room.getJoinedMembers();
      } catch {
        members = [];
      }
      const others = members
        .filter((member) => {
          if (!member.userId || member.userId === selfId) return false;
          if (member.userId === botId) return false;
          return !isHyphaBot(
            member.userId,
            member.name || member.rawDisplayName,
          );
        })
        .map((member) => member.userId);
      const signalThread =
        isRememberedSignalThreadRoom(room.roomId) ||
        room
          .getLiveTimeline()
          .getEvents()
          .slice(-12)
          .some(
            (event) =>
              event.getType() === EventType.RoomMessage &&
              eventContentIsSignalThread(
                event.getContent() as Record<string, unknown> | null,
              ),
          );
      return {
        roomId: room.roomId,
        membership: room.getMyMembership(),
        lastTs:
          typeof room.getLastActiveTimestamp === 'function'
            ? room.getLastActiveTimestamp()
            : 0,
        otherUserIds: others,
        signalThread,
      };
    });
  return collectDirectPairRoomHints(rooms);
}

function rememberedRoomByOther(client: MatrixClient) {
  const selfId = client.getUserId();
  const map = new Map<string, string>();
  if (!selfId) return map;
  for (const hint of directPairHintsFromClient(client)) {
    const key = hint.otherUserId.toLowerCase();
    if (map.has(key)) continue;
    const remembered = readRememberedDirectRoom(selfId, hint.otherUserId);
    if (remembered) map.set(key, remembered);
  }
  return map;
}

function orphanDirectRoomIdsForClient(client: MatrixClient) {
  const rows: ConversationRow[] = [];
  for (const room of client.getRooms()) {
    const row = conversationCache.get(room.roomId)?.row;
    if (row) rows.push(row);
  }
  return [
    ...new Set([
      ...supersededDirectRoomIds(rows),
      ...orphanedDirectRoomIds(
        directPairHintsFromClient(client),
        rememberedRoomByOther(client),
      ),
    ]),
  ];
}

async function markSupersededDirectRoomsRead() {
  const client = conversationClient;
  if (!client) return;
  let marked = false;
  for (const roomId of orphanDirectRoomIdsForClient(client)) {
    const cachedUnread = conversationCache.get(roomId)?.row?.unread ?? 0;
    const room = client.getRoom(roomId);
    if (!room || room.getMyMembership() !== 'join') continue;
    const syncUnread =
      typeof room.getUnreadNotificationCount === 'function'
        ? room.getUnreadNotificationCount(NotificationCountType.Total)
        : 0;
    const incomingUnread = countIncomingUnreadMessages(
      room,
      client.getUserId(),
      isHyphaBot,
    );
    if (cachedUnread <= 0 && syncUnread <= 0 && incomingUnread <= 0) continue;
    const event = latestReceiptEvent(room);
    const eventId = event?.getId();
    if (!event || !eventId) continue;
    if (
      supersededReadEventIds.get(roomId) === eventId &&
      syncUnread <= 0 &&
      incomingUnread <= 0
    ) {
      continue;
    }
    supersededReadEventIds.set(roomId, eventId);
    try {
      await client.setRoomReadMarkers(roomId, eventId, event);
      clearLocalUnread(room);
      conversationCache.delete(roomId);
      marked = true;
    } catch (error) {
      supersededReadEventIds.delete(roomId);
      console.warn('Failed to mark an earlier direct room read', error);
    }
  }
  if (marked) notifyConversationUnreadChanged();
}

function roomStamp(room: Room, selfId: string | null) {
  const events = room.getLiveTimeline().getEvents();
  const last = events[events.length - 1];
  let clear = 0;
  const start = Math.max(0, events.length - PREVIEW_TAIL);
  for (let index = start; index < events.length; index += 1) {
    if (events[index]?.getType() === EventType.RoomMessage) clear += 1;
  }
  const receipt = selfId ? room.getEventReadUpTo(selfId, false) ?? '' : '';
  return [
    room.getMyMembership(),
    events.length,
    last?.getId() ?? '',
    last?.getTs() ?? 0,
    clear,
    receipt,
    room.getType() ?? '',
    readRoomNameState(room) ?? '',
    room.getJoinedMemberCount?.() ?? 0,
    room.getMembers?.().length ?? 0,
    isArchivedGroupRoom(room) ? '1' : '0',
    room.name || '',
    isRememberedGroupChatRoom(room.roomId) ? '1' : '0',
    isRememberedBoundChatRoom(room.roomId) ? '1' : '0',
    isRememberedSignalThreadRoom(room.roomId) ? '1' : '0',
    conversationTitleOverrides.get(room.roomId) ?? '',
    rememberedGroupChatMemberIds(room.roomId).join(','),
  ].join(':');
}

function cachedConversation(client: MatrixClient, room: Room) {
  const stamp = roomStamp(room, client.getUserId());
  const entry = resolveConversationCacheEntry(
    conversationCache.get(room.roomId),
    stamp,
    () => conversationRowFromRoom(client, room),
  );
  conversationCache.set(room.roomId, entry);
  return entry;
}

function conversationIsFresh(client: MatrixClient, room: Room) {
  const hit = conversationCache.get(room.roomId);
  if (!hit) return false;
  return hit.stamp === roomStamp(room, client.getUserId());
}

function recentDirectRoomIds(client: MatrixClient): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  const add = (roomId: string | undefined) => {
    const id = roomId?.trim();
    if (!id || seen.has(id)) return;
    const room = client.getRoom(id);
    if (room?.getMyMembership() !== 'join') return;
    if (room.getType() !== HYPHA_ROOM_TYPES.dm) return;
    seen.add(id);
    ordered.push(id);
  };
  const direct = client.getAccountData(EventType.Direct)?.getContent() as
    | Record<string, string[] | undefined>
    | undefined;
  if (direct) {
    for (const roomIds of Object.values(direct)) {
      if (!Array.isArray(roomIds)) continue;
      for (const roomId of roomIds) add(roomId);
    }
  }
  const recent: { id: string; ts: number }[] = [];
  for (const room of client.getRooms()) {
    if (seen.has(room.roomId)) continue;
    if (room.getMyMembership() !== 'join') continue;
    if (room.getType() !== HYPHA_ROOM_TYPES.dm) continue;
    recent.push({
      id: room.roomId,
      ts:
        typeof room.getLastActiveTimestamp === 'function'
          ? room.getLastActiveTimestamp()
          : 0,
    });
  }
  recent.sort((left, right) => right.ts - left.ts);
  for (const item of recent) add(item.id);
  return ordered;
}

function pumpPriorityConversationRooms(
  client: MatrixClient,
  front: readonly string[],
) {
  enqueueConversationRooms(client, front);
  pumpConversationRooms(
    Math.min(PRIORITY_DM_BUDGET, Math.max(SYNC_ROOM_BUDGET, front.length, 1)),
  );
}

function peopleGroupRoomIds(client: MatrixClient): string[] {
  const ids: string[] = [];
  for (const room of client.getRooms()) {
    const membership = room.getMyMembership();
    if (membership !== 'join') continue;
    if (room.getType() === HYPHA_ROOM_TYPES.group) {
      ids.push(room.roomId);
      continue;
    }
    if (isGroupCreateContent(readCreateContent(room))) {
      ids.push(room.roomId);
      continue;
    }
    if (isRememberedGroupChatRoom(room.roomId)) {
      ids.push(room.roomId);
      continue;
    }
    if (
      !room.getType() &&
      (readRoomNameState(room) || countCommaSeparatedNames(room.name) > 2)
    ) {
      ids.push(room.roomId);
    }
  }
  return ids;
}

function priorityRoomIds(
  client: MatrixClient,
  matrixUserIds: readonly string[],
) {
  const wanted = new Set(matrixUserIds.map((id) => id.toLowerCase()));
  const found = new Map<string, string>();
  const direct = client.getAccountData(EventType.Direct)?.getContent() as
    | Record<string, string[] | undefined>
    | undefined;
  if (direct) {
    for (const matrixUserId of matrixUserIds) {
      const roomIds = direct[matrixUserId];
      if (!Array.isArray(roomIds)) continue;
      for (let index = roomIds.length - 1; index >= 0; index -= 1) {
        const room = client.getRoom(roomIds[index] ?? '');
        if (room?.getMyMembership() !== 'join') continue;
        if (room.getType() !== HYPHA_ROOM_TYPES.dm) continue;
        found.set(matrixUserId.toLowerCase(), room.roomId);
        break;
      }
    }
  }
  if (found.size < wanted.size) {
    const selfId = client.getUserId();
    for (const room of client.getRooms()) {
      if (room.getMyMembership() !== 'join') continue;
      if (room.getType() !== HYPHA_ROOM_TYPES.dm) continue;
      const joined =
        typeof room.getJoinedMemberCount === 'function'
          ? room.getJoinedMemberCount()
          : null;
      if (joined != null && joined > 2) continue;
      let members: { userId: string }[] = [];
      try {
        members = room.getJoinedMembers();
      } catch {
        continue;
      }
      const others = members.filter(
        (member) => member.userId && member.userId !== selfId,
      );
      if (others.length !== 1) continue;
      const key = others[0]?.userId.toLowerCase();
      if (!key || !wanted.has(key) || found.has(key)) continue;
      found.set(key, room.roomId);
    }
  }
  const ordered: string[] = [];
  const seen = new Set<string>();
  for (const matrixUserId of matrixUserIds) {
    const roomId = found.get(matrixUserId.toLowerCase());
    if (!roomId || seen.has(roomId)) continue;
    seen.add(roomId);
    ordered.push(roomId);
  }
  return ordered;
}

function cancelConversationPump() {
  if (conversationPump == null) return;
  if (conversationPumpIdle && typeof cancelIdleCallback === 'function') {
    cancelIdleCallback(conversationPump);
  } else {
    window.clearTimeout(conversationPump);
  }
  conversationPump = null;
}

function notifyConversationListeners() {
  if (conversationNotifyQueued) return;
  conversationNotifyQueued = true;
  queueMicrotask(() => {
    conversationNotifyQueued = false;
    for (const listener of conversationListeners) listener();
    scheduleSupersededDirectRead();
  });
}

function enqueueConversationRooms(
  client: MatrixClient,
  front: readonly string[],
) {
  const needed: string[] = [];
  for (const roomId of front) {
    const room = client.getRoom(roomId);
    if (!room || conversationIsFresh(client, room)) continue;
    needed.push(roomId);
  }
  const neededSet = new Set(needed);
  const rest = conversationQueue.filter((roomId) => !neededSet.has(roomId));
  const queued = new Set<string>([...needed, ...rest]);
  const pending: { id: string; ts: number }[] = [];
  for (const room of client.getRooms()) {
    if (queued.has(room.roomId)) continue;
    if (conversationIsFresh(client, room)) continue;
    pending.push({
      id: room.roomId,
      ts:
        typeof room.getLastActiveTimestamp === 'function'
          ? room.getLastActiveTimestamp()
          : 0,
    });
  }
  pending.sort((left, right) => right.ts - left.ts);
  conversationQueue = [...needed, ...rest, ...pending.map((item) => item.id)];
}

function scheduleConversationPump() {
  if (conversationPump != null || conversationQueue.length === 0) return;
  if (typeof window === 'undefined') return;
  const run = () => {
    conversationPump = null;
    pumpConversationRooms(IDLE_ROOM_CHUNK);
  };
  if (typeof requestIdleCallback === 'function') {
    conversationPumpIdle = true;
    conversationPump = requestIdleCallback(run, { timeout: 400 });
  } else {
    conversationPumpIdle = false;
    conversationPump = window.setTimeout(run, 32);
  }
}

function pumpConversationRooms(limit: number) {
  const client = conversationClient;
  if (!client) return;
  let done = 0;
  while (limit > 0 && conversationQueue.length > 0 && done < limit) {
    const roomId = conversationQueue.shift();
    if (!roomId) break;
    const room = client.getRoom(roomId);
    if (!room || conversationIsFresh(client, room)) continue;
    cachedConversation(client, room);
    done += 1;
  }
  if (done > 0 || conversationQueue.length === 0) {
    notifyConversationListeners();
  }
  scheduleConversationPump();
}

function refreshConversationRoom(room: Room | undefined) {
  const client = conversationClient;
  if (!client || !room) return;
  conversationQueue = conversationQueue.filter((id) => id !== room.roomId);
  conversationCache.delete(room.roomId);
  cachedConversation(client, room);
  notifyConversationListeners();
}

let conversationBoundLookupToken: string | null = null;

// Module-level on purpose: every attachConversationList caller and the single
// Sync listener share one in-flight guard and one failure memory.
const boundRoomLookup = createBoundRoomLookup({
  lookup: (roomIds, authToken) =>
    listBoundChatRoomIdsAmongAction(roomIds, { authToken }),
  onBound: (ids) => {
    rememberBoundChatRooms(ids);
    const client = conversationClient;
    let changed = false;
    for (const id of ids) {
      if (!conversationCache.has(id)) continue;
      conversationCache.delete(id);
      const room = client?.getRoom(id);
      if (client && room) cachedConversation(client, room);
      changed = true;
    }
    if (changed) notifyConversationListeners();
  },
  onError: (error) => console.warn('Failed to check bound chat rooms', error),
});

function setConversationBoundLookupToken(token: string | null | undefined) {
  conversationBoundLookupToken = token?.trim() || null;
}

function refreshBoundChatRooms(client: MatrixClient) {
  const authToken = conversationBoundLookupToken;
  if (!authToken) return;
  void boundRoomLookup.refresh(
    client.getRooms().map((room) => room.roomId),
    authToken,
  );
}

function onConversationSync() {
  const client = conversationClient;
  if (!client) return;
  refreshBoundChatRooms(client);
  logRoomListingDump(client);
  enqueueConversationRooms(client, peopleGroupRoomIds(client));
  // Summarise enough rooms on this tick that last-message order is already
  // correct before the list paints. The idle pump finishes any remainder.
  pumpConversationRooms(SYNC_ROOM_BUDGET);
  scheduleConversationPump();
  notifyConversationListeners();
}

function onConversationState(event: MatrixEvent) {
  const type = event.getType();
  if (
    type !== EventType.RoomName &&
    type !== GROUP_ROOM_ARCHIVED_STATE &&
    type !== GROUP_ROOM_CREATOR_STATE
  ) {
    return;
  }
  const roomId = event.getRoomId();
  if (!roomId || !conversationClient) return;
  refreshConversationRoom(conversationClient.getRoom(roomId) ?? undefined);
}

function onConversationTimeline(
  event: MatrixEvent,
  room?: Room,
  toStartOfTimeline?: boolean,
  _removed?: boolean,
  data?: { liveEvent?: boolean },
) {
  if (toStartOfTimeline) return;
  refreshConversationRoom(room);
  // Notification chime for new messages in any room — not only the open chat.
  // History / sync catch-up sets liveEvent=false; opening a thread must stay silent.
  playMessageReceiveSoundForEvent(event, conversationClient?.getUserId(), {
    toStartOfTimeline,
    liveEvent: data?.liveEvent,
    room,
  });
}

function onConversationReceipt(_event: MatrixEvent, room?: Room) {
  refreshConversationRoom(room);
}

function onConversationMembership(room?: Room) {
  refreshConversationRoom(room);
}

function onConversationDecrypted(event: MatrixEvent) {
  const roomId = event.getRoomId();
  if (!roomId || !conversationClient) return;
  const room = conversationClient.getRoom(roomId) ?? undefined;
  refreshConversationRoom(room);
  // Encrypted live messages become RoomMessage only after decrypt.
  // requireRecent: opening a room must not chime for old ciphertext catch-up.
  playMessageReceiveSoundForEvent(event, conversationClient.getUserId(), {
    room,
    requireRecent: true,
  });
}

function onConversationSignals() {
  const client = conversationClient;
  if (!client) return;
  for (const room of client.getRooms()) {
    if (!isRememberedSignalThreadRoom(room.roomId)) continue;
    conversationCache.delete(room.roomId);
    cachedConversation(client, room);
  }
  notifyConversationListeners();
}

function onConversationUnreadEvent() {
  const client = conversationClient;
  if (!client) return;
  enqueueConversationRooms(client, []);
  pumpConversationRooms(IDLE_ROOM_CHUNK);
}

function listenForConversationRows(client: MatrixClient) {
  if (listeningClient === client) return;
  if (listeningClient) stopListeningForConversationRows(listeningClient);
  listeningClient = client;
  client.on(ClientEvent.Sync, onConversationSync);
  client.on(RoomEvent.Timeline, onConversationTimeline);
  client.on(RoomEvent.Receipt, onConversationReceipt);
  client.on(RoomEvent.MyMembership, onConversationMembership);
  client.on(RoomStateEvent.Events, onConversationState);
  client.on(MatrixEventEvent.Decrypted, onConversationDecrypted);
  window.addEventListener(CONVERSATION_UNREAD_EVENT, onConversationUnreadEvent);
  releaseSignalRooms = subscribeSignalThreadRooms(onConversationSignals);
}

function stopListeningForConversationRows(client: MatrixClient) {
  client.removeListener(ClientEvent.Sync, onConversationSync);
  client.removeListener(RoomEvent.Timeline, onConversationTimeline);
  client.removeListener(RoomEvent.Receipt, onConversationReceipt);
  client.removeListener(RoomEvent.MyMembership, onConversationMembership);
  client.removeListener(RoomStateEvent.Events, onConversationState);
  client.removeListener(MatrixEventEvent.Decrypted, onConversationDecrypted);
  window.removeEventListener(
    CONVERSATION_UNREAD_EVENT,
    onConversationUnreadEvent,
  );
  releaseSignalRooms?.();
  releaseSignalRooms = null;
  cancelConversationPump();
  if (listeningClient === client) listeningClient = null;
}

function useConversationClient(client: MatrixClient) {
  if (conversationClient === client) return;
  if (listeningClient) stopListeningForConversationRows(listeningClient);
  conversationClient = client;
  boundRoomLookup.reset();
  conversationCache.clear();
  conversationTitleOverrides.clear();
  supersededReadEventIds.clear();
  if (supersededReadTimer) {
    window.clearTimeout(supersededReadTimer);
    supersededReadTimer = 0;
  }
  conversationQueue = [];
  cancelConversationPump();
}

/**
 * True while any joined room has not been summarised yet. Judged from the
 * cache itself, so there is no gap between the first sync and the queue filling.
 */
export function conversationRowsPending(client: MatrixClient) {
  if (conversationQueue.length > 0 || conversationPump != null) return true;
  return client
    .getRooms()
    .some(
      (room) =>
        room.getMyMembership() === 'join' && !conversationIsFresh(client, room),
    );
}

/** Apply a group rename to the list immediately, before Matrix echoes `m.room.name`. */
export function applyConversationRoomTitle(roomId: string, name: string) {
  const id = roomId.trim();
  const title = name.trim();
  if (!id || !title) return;
  rememberGroupChatRooms([id]);
  conversationTitleOverrides.set(id, title);
  const client = conversationClient;
  if (!client) {
    notifyConversationListeners();
    return;
  }
  conversationCache.delete(id);
  const room = client.getRoom(id);
  if (room) cachedConversation(client, room);
  notifyConversationListeners();
}

export function conversationRowsSnapshot(client: MatrixClient) {
  const rows: ConversationRow[] = [];
  for (const room of client.getRooms()) {
    if (room.getMyMembership() !== 'join') continue;
    const row = cachedConversation(client, room).row;
    if (row) rows.push(row);
  }
  return sortConversationRows(rows);
}

export function conversationUnreadSnapshot(client: MatrixClient) {
  const rows: ConversationRow[] = [];
  for (const room of client.getRooms()) {
    if (room.getMyMembership() !== 'join') continue;
    const row = conversationCache.get(room.roomId)?.row;
    if (row) rows.push(row);
  }
  return conversationUnreadTotal(
    rows,
    orphanedDirectRoomIds(
      directPairHintsFromClient(client),
      rememberedRoomByOther(client),
    ),
  );
}

/** Keep a listener on the shared room summaries and fill any room still missing. */
export function attachConversationList(
  client: MatrixClient,
  onChange: () => void,
) {
  useConversationClient(client);
  conversationListeners.add(onChange);
  listenForConversationRows(client);
  refreshBoundChatRooms(client);
  logRoomListingDump(client);
  pumpPriorityConversationRooms(client, [
    ...peopleGroupRoomIds(client),
    ...recentDirectRoomIds(client),
  ]);
  scheduleConversationPump();
  onChange();
  return () => {
    conversationListeners.delete(onChange);
    if (conversationListeners.size === 0 && listeningClient) {
      stopListeningForConversationRows(listeningClient);
    }
  };
}

/** Move these people's direct rooms to the front and build them immediately. */
export function prioritizeConversationRooms(
  client: MatrixClient,
  matrixUserIds: readonly string[] = [],
) {
  useConversationClient(client);
  const roomIds = [
    ...peopleGroupRoomIds(client),
    ...priorityRoomIds(client, matrixUserIds),
    ...recentDirectRoomIds(client),
  ];
  if (roomIds.length === 0) return;
  pumpPriorityConversationRooms(client, roomIds);
}

export function readConversationRows(client: MatrixClient): ConversationRow[] {
  useConversationClient(client);
  const rows: ConversationRow[] = [];
  for (const room of client.getRooms()) {
    if (room.getMyMembership() !== 'join') continue;
    const row = cachedConversation(client, room).row;
    if (row) rows.push(row);
  }
  return sortConversationRows(rows);
}

export function sumConversationUnread(client: MatrixClient | null) {
  if (!client) return 0;
  return conversationUnreadSnapshot(client);
}

export { notifyConversationUnreadChanged };

/**
 * Unread total for the Messages nav badge: typed DMs/groups plus space /
 * signal / proposal / ecosystem channels that All messages would list.
 * Follows Matrix receipts live so the badge updates when a message arrives —
 * not only after opening Messages.
 *
 * The total is the signed-in member's. The chat session it is read from lives
 * until the sign-in session has ended, a second or two after the member asked
 * to sign out, so the total does not go by that session alone: it is zero from
 * the moment a sign-out starts, and zero without the member's own token.
 */
export function useMessagesScreenCount() {
  const { client } = useMatrix();
  const { jwt } = useJwt();
  const signingOut = useIsSigningOut();
  const { data: inboxContext } = useSWR<InboxContext>(
    jwt ? ['/api/v1/people/me/message-inbox-context', jwt, 'nav-badge'] : null,
    async ([url, token]) => {
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      // Throw so SWR keeps the last good context instead of zeroing signal
      // unreads on a transient non-OK response.
      if (!response.ok) {
        throw new Error(`message-inbox-context ${response.status}`);
      }
      return (await response.json()) as InboxContext;
    },
    { refreshInterval: POLL.SLOW },
  );
  const context = inboxContext ?? EMPTY_INBOX_CONTEXT;
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!client) {
      setCount(0);
      return;
    }
    let timer = 0;
    let stopped = false;
    const publish = () => {
      timer = 0;
      if (stopped) return;
      const next = messagesScreenUnreadSnapshot(client, context);
      setCount((prev) => (prev === next ? prev : next));
    };
    // Coalesce, but do not keep postponing: the total should climb as each
    // chunk of rooms is summarised, not after the last person in the backlog.
    const schedule = () => {
      if (timer) return;
      timer = window.setTimeout(publish, 150);
    };
    const unsubscribe = attachConversationList(client, schedule);
    publish();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [client, context]);

  return signingOut || !jwt ? 0 : count;
}

export function useConversationUnreadCount() {
  const { client } = useMatrix();
  const signingOut = useIsSigningOut();
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!client) {
      setCount(0);
      return;
    }
    let timer = 0;
    let stopped = false;
    const publish = () => {
      timer = 0;
      if (stopped) return;
      const next = conversationUnreadSnapshot(client);
      setCount((prev) => (prev === next ? prev : next));
    };
    const schedule = () => {
      if (timer) return;
      timer = window.setTimeout(publish, 150);
    };
    const unsubscribe = attachConversationList(client, schedule);
    publish();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [client]);

  return signingOut ? 0 : count;
}

function formatWhen(ts: number, locale: string, justNow: string) {
  const minutes = Math.round((Date.now() - ts) / 60000);
  if (minutes < 1) return justNow;
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  if (minutes < 60) return relative.format(-minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (hours < 24) return relative.format(-hours, 'hour');
  const days = Math.round(hours / 24);
  if (days < 7) return relative.format(-days, 'day');
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
  }).format(ts);
}

const INBOX_CHANNEL_TYPES = new Set<string>([
  HYPHA_ROOM_TYPES.space,
  HYPHA_ROOM_TYPES.spacePublic,
  HYPHA_ROOM_TYPES.signal,
  HYPHA_ROOM_TYPES.pipeline,
  HYPHA_ROOM_TYPES.proposal,
  HYPHA_ROOM_TYPES.context,
  HYPHA_ROOM_TYPES.quest,
  HYPHA_ROOM_TYPES.ecosystem,
  HYPHA_ROOM_TYPES.network,
]);

const INBOX_FILTER_KEY = 'hypha.messages-inbox-filter';

const EMPTY_INBOX_CONTEXT: InboxContext = {
  spaces: [],
  signals: [],
  proposals: [],
  contexts: [],
  quests: [],
  pipelines: [],
};

function roomAliases(room: Room): string[] {
  const aliased = room as Room & {
    getCanonicalAlias?: () => string | null | undefined;
    getAltAliases?: () => readonly string[] | null | undefined;
  };
  const aliases: string[] = [];
  const canonical = aliased.getCanonicalAlias?.()?.trim();
  if (canonical) aliases.push(canonical);
  for (const alias of aliased.getAltAliases?.() ?? []) {
    if (typeof alias === 'string' && alias.trim()) aliases.push(alias.trim());
  }
  return aliases;
}

const SIGNAL_TEAM_BODY_MARKER = '[hypha:signal-team]';
const SIGNAL_TEAM_REQUEST_BODY_MARKER = '[hypha:signal-team-request]';

function isSignalTeamNoticeBody(body: string): boolean {
  return (
    body.startsWith(SIGNAL_TEAM_BODY_MARKER) ||
    body.startsWith(SIGNAL_TEAM_REQUEST_BODY_MARKER)
  );
}

/** Events already in memory. Does not paginate or create anything. */
function loadedRoomEvents(room: Room): MatrixEvent[] {
  const collected: MatrixEvent[] = [];
  const seen = new Set<string>();
  let timeline: EventTimeline | null = room.getLiveTimeline();
  for (let hop = 0; timeline && hop < 6; hop += 1) {
    for (const event of timeline.getEvents()) {
      const id = event.getId();
      if (id) {
        if (seen.has(id)) continue;
        seen.add(id);
      }
      collected.push(event);
    }
    const previous = timeline.getNeighbouringTimeline(Direction.Backward);
    timeline = previous && previous !== timeline ? previous : null;
  }
  return collected;
}

/**
 * Time of the latest real message already loaded. Team bookkeeping notices
 * are not conversation, so they do not keep a quiet channel on screen.
 */
function latestChannelMessage(
  room: Room,
  selfId: string | null,
): {
  preview: string;
  mine: boolean;
  ts: number | null;
  sender: string | null;
  /** Live timeline still has older pages — a blank preview is not “empty”. */
  hasOlderMessages: boolean;
} {
  const liveTimeline = room.getLiveTimeline();
  const hasOlderMessages =
    typeof liveTimeline?.getPaginationToken === 'function' &&
    Boolean(liveTimeline.getPaginationToken(Direction.Backward));
  const events = loadedRoomEvents(room);
  let best: {
    preview: string;
    mine: boolean;
    ts: number;
    sender: string | null;
  } | null = null;
  let encryptedTs = 0;
  for (const event of events) {
    if (!event || event.isRedacted()) continue;
    const ts = event.getTs() || 0;
    const type = event.getType();
    // A new message can still be encrypted when the list is built. Its time
    // is enough to keep the channel; the words appear once it decrypts.
    if (type === 'm.room.encrypted') {
      if (ts > encryptedTs) encryptedTs = ts;
      continue;
    }
    if (type !== EventType.RoomMessage) continue;
    const content = event.getContent() as { body?: unknown } | undefined;
    const body = typeof content?.body === 'string' ? content.body.trim() : '';
    if (!body || isSignalTeamNoticeBody(body)) continue;
    if (best && ts <= best.ts) continue;
    const preview = messagePreview(body, (matrixUserId) => {
      const member = room.getMember(matrixUserId);
      if (!member) return '';
      const label = matrixMemberDisplayLabel(member, matrixUserId);
      if (looksLikeTechnicalMatrixDisplayName(label, matrixUserId)) return '';
      return label;
    });
    const sender = event.getSender() ?? null;
    const activity = conversationActivityTs(ts);
    if (!activity) continue;
    best = {
      preview,
      mine: Boolean(selfId && sender === selfId),
      ts: activity,
      sender,
    };
  }
  if (best) return { ...best, hasOlderMessages };
  if (encryptedTs > 0) {
    return {
      preview: '',
      mine: false,
      ts: encryptedTs,
      sender: null,
      hasOlderMessages,
    };
  }
  const notified =
    typeof room.getUnreadNotificationCount === 'function'
      ? room.getUnreadNotificationCount(NotificationCountType.Total)
      : 0;
  if (notified > 0) {
    const active =
      typeof room.getLastActiveTimestamp === 'function'
        ? room.getLastActiveTimestamp()
        : 0;
    return {
      preview: '',
      mine: false,
      ts: active > 0 ? active : Date.now(),
      sender: null,
      hasOlderMessages,
    };
  }
  // A busy room can fill the loaded timeline with joins. The latest message
  // is then older than what is in memory, and a null time would hide it.
  if (hasOlderMessages) {
    const active =
      typeof room.getLastActiveTimestamp === 'function'
        ? room.getLastActiveTimestamp()
        : 0;
    if (active > 0) {
      return {
        preview: '',
        mine: false,
        ts: active,
        sender: null,
        hasOlderMessages,
      };
    }
  }
  return {
    preview: '',
    mine: false,
    ts: null,
    sender: null,
    hasOlderMessages,
  };
}

function signalMembershipHint(
  room: Room,
  selfId: string | null,
): { onSignalTeam: boolean; mentioned: boolean } {
  if (!selfId) return { onSignalTeam: false, mentioned: false };
  let team: { ts: number; members: string[]; owner: string | null } | null =
    null;
  let mentioned = false;
  for (const event of loadedRoomEvents(room)) {
    if (event.isRedacted() || event.getType() !== EventType.RoomMessage) {
      continue;
    }
    const content = event.getContent() as Record<string, unknown> | undefined;
    if (!content) continue;
    const body = typeof content.body === 'string' ? content.body.trim() : '';
    const msgtype =
      typeof content.msgtype === 'string' ? content.msgtype.trim() : '';
    if (
      body.startsWith(SIGNAL_TEAM_BODY_MARKER) ||
      msgtype === 'io.hypha.signal.team.v1'
    ) {
      const members = Array.isArray(content.memberMatrixUserIds)
        ? content.memberMatrixUserIds.filter(
            (id): id is string =>
              typeof id === 'string' && id.trim().length > 0,
          )
        : [];
      const owner =
        typeof content.ownerMatrixUserId === 'string'
          ? content.ownerMatrixUserId.trim()
          : null;
      const ts = event.getTs() || 0;
      if (!team || ts >= team.ts) team = { ts, members, owner };
    }
    if (!mentioned && contentMentionsMatrixUser(content, selfId)) {
      mentioned = true;
    }
  }
  const onSignalTeam = Boolean(
    team &&
      (team.owner === selfId ||
        team.members.some((id) => id.trim() === selfId)),
  );
  return { onSignalTeam, mentioned };
}

/** Channels that belong to one item; their thread links back to it. */
const ITEM_THREAD_KINDS: ReadonlySet<string> = new Set([
  'signal',
  'quest',
  'proposal',
  'pipeline',
  'context',
]);

/** Joined space, signal, ecosystem, and network rooms. Direct chats stay out. */
function joinedChannelSnapshots(client: MatrixClient): JoinedChannelSnapshot[] {
  const selfId = client.getUserId();
  const snapshots: JoinedChannelSnapshot[] = [];
  for (const room of client.getRooms()) {
    if (room.getMyMembership() !== 'join') continue;
    const roomType = room.getType()?.trim() || '';
    // Older Hypha, ecosystem, and network rooms have no create-event type.
    // They stay in the snapshot so an alias or a stored room id can name them.
    // A typed direct or group room is not a channel. Proposal rooms are.
    if (roomType && !INBOX_CHANNEL_TYPES.has(roomType)) continue;
    const named = (readRoomNameState(room) || room.name || '').trim();
    const last = latestChannelMessage(room, selfId);
    const signal =
      roomType === HYPHA_ROOM_TYPES.signal
        ? signalMembershipHint(room, selfId)
        : { onSignalTeam: false, mentioned: false };
    snapshots.push({
      roomId: room.roomId,
      roomType,
      name: looksLikeTechnicalMatrixDisplayName(named, room.roomId)
        ? ''
        : named,
      aliases: roomAliases(room),
      preview: last.preview,
      mine: last.mine,
      senderUserId: last.sender,
      lastTs: last.ts,
      unread: countIncomingUnreadMessages(room, selfId, isHyphaBot),
      onSignalTeam: signal.onSignalTeam,
      mentioned: signal.mentioned,
      hasOlderMessages: last.hasOlderMessages,
    });
  }
  snapshots.sort((left, right) => left.roomId.localeCompare(right.roomId));
  return snapshots;
}

/** Same unread total as All messages: people list + relevant channel rows. */
function messagesScreenUnreadSnapshot(
  client: MatrixClient,
  context: InboxContext,
) {
  const channelUnread = channelRowsFromSnapshots(
    joinedChannelSnapshots(client),
    context,
    '',
  ).reduce((sum, row) => sum + (row.unread > 0 ? row.unread : 0), 0);
  return conversationUnreadSnapshot(client) + channelUnread;
}

const channelPreviewAttempted = new Set<string>();
let channelPreviewBackfillInFlight = false;

/**
 * Visible channel rows with a timestamp but no readable line yet: pull a short
 * scrollback once so "No messages yet" is not lying about an empty timeline.
 */
async function backfillChannelPreviews(
  client: MatrixClient,
  roomIds: readonly string[],
): Promise<boolean> {
  const needed = roomIds.filter((roomId) => {
    if (!roomId || channelPreviewAttempted.has(roomId)) return false;
    const room = client.getRoom(roomId);
    if (!room || room.getMyMembership() !== 'join') return false;
    return !latestChannelMessage(room, client.getUserId()).preview;
  });
  if (needed.length === 0) return false;
  if (channelPreviewBackfillInFlight) return true;
  channelPreviewBackfillInFlight = true;
  let changed = false;
  try {
    for (const roomId of needed) {
      channelPreviewAttempted.add(roomId);
      const room = client.getRoom(roomId);
      if (!room) continue;
      try {
        await client.scrollback(room, CHANNEL_PREVIEW_SCROLLBACK);
        changed = true;
      } catch {
        // Keep the row; a later sync or open may still fill the preview.
      }
      await new Promise((resolve) =>
        window.setTimeout(resolve, CHANNEL_PREVIEW_STAGGER_MS),
      );
    }
  } finally {
    channelPreviewBackfillInFlight = false;
  }
  if (changed) notifyConversationListeners();
  return false;
}

function sameChannelSnapshots(
  current: readonly JoinedChannelSnapshot[],
  next: readonly JoinedChannelSnapshot[],
) {
  if (current.length !== next.length) return false;
  for (let index = 0; index < current.length; index += 1) {
    const left = current[index];
    const right = next[index];
    if (!left || !right) return false;
    if (
      left.roomId !== right.roomId ||
      left.roomType !== right.roomType ||
      left.name !== right.name ||
      left.preview !== right.preview ||
      left.senderUserId !== right.senderUserId ||
      left.mine !== right.mine ||
      left.unread !== right.unread ||
      left.lastTs !== right.lastTs ||
      left.onSignalTeam !== right.onSignalTeam ||
      left.mentioned !== right.mentioned ||
      Boolean(left.hasOlderMessages) !== Boolean(right.hasOlderMessages)
    ) {
      return false;
    }
  }
  return true;
}

export function MyConnections({
  section = 'messages',
  spaceSlug,
  embedded = false,
  capabilities,
}: {
  /** Messages is the conversation list. Suggestions and Archived are their own screens. */
  section?: 'messages' | 'suggestions' | 'archived';
  /** When set, this is one space's messages: direct and groups, plus its channels. */
  spaceSlug?: string;
  /**
   * Compact stack for the narrow right panel: unified All messages only (no
   * filter tabs), scrolling inside the panel instead of the page `lg` layout.
   */
  embedded?: boolean;
  /** Features this list may leave out (the scope choice, new conversations and search). */
  capabilities?: Partial<ChatPanelCapabilities>;
}) {
  const { everywhereScope, newConversation, networkPeopleSearch } =
    resolveChatPanelCapabilities(capabilities);
  const t = useTranslations('Connections');
  const tChat = useTranslations('MemberHome');
  const tCommon = useTranslations('Common');
  const locale = useLocale();
  const {
    user,
    isAuthenticated,
    isLoading: isAuthLoading,
  } = useAuthentication();
  const { jwt, isLoadingJwt } = useJwt();
  const memberId = user?.id ?? null;
  const inboxAccountId = memberId == null ? null : String(memberId);
  const jwtSubject = jwt ? readJwtSubject(jwt) : null;
  const jwtRef = useRef(jwt);
  const jwtOwnerRef = useRef<string | null>(null);
  const keepHomeKey = useRef(false);
  // Same ownership gate as Home so Messages reuses the shell/full SWR cache.
  if (jwt && jwtSubject && memberId && jwtSubject === memberId) {
    jwtRef.current = jwt;
    jwtOwnerRef.current = jwtSubject;
    keepHomeKey.current = true;
  }
  useLayoutEffect(() => {
    if (!jwt || !jwtSubject || !memberId || jwtSubject !== memberId) return;
    jwtRef.current = jwt;
    jwtOwnerRef.current = jwtSubject;
    keepHomeKey.current = true;
  }, [jwt, jwtSubject, memberId]);
  const tokenOwner = jwtSubject ?? jwtOwnerRef.current;
  const homeKeyReady =
    Boolean(memberId) &&
    Boolean(tokenOwner) &&
    tokenOwner === memberId &&
    (Boolean(jwt) || keepHomeKey.current);
  const fetchHome = useCallback(
    async (scope: 'shell' | 'full') => {
      const token = jwtRef.current;
      if (!token || jwtOwnerRef.current !== memberId) {
        throw new Error('Access token not ready');
      }
      const url =
        scope === 'shell'
          ? '/api/v1/people/me/intelligence?scope=shell'
          : '/api/v1/people/me/intelligence';
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(HOME_INTELLIGENCE_TIMEOUT_MS),
      });
      if (response.status === 404) return null;
      if (!response.ok) {
        throw new Error('Failed to load home');
      }
      return (await response.json()) as MemberIntelligence;
    },
    [memberId],
  );
  const {
    client,
    isMatrixAvailable,
    isConnecting,
    createRoom,
    ensureRoomMembers,
  } = useMatrix();
  useEffect(() => {
    setConversationBoundLookupToken(jwt);
    if (client && jwt?.trim()) refreshBoundChatRooms(client);
  }, [client, jwt]);
  const {
    openCoherenceChat,
    coherenceRoomId,
    coherencePeerPerson,
    coherenceChannel,
    coherenceSpaceSlug,
    coherenceSlug,
    coherenceTitle,
  } = useHumanChatPanel();
  const searchParams = useSearchParams();
  const debugRooms = searchParams.get('debugRooms') === '1';
  const openedDirectChatRef = useRef<string | null>(null);
  const openChatRef = useRef<MemberHomeOpenChat | null>(null);
  /** After a filter tap, open the first row once the filtered list is ready. */
  const pendingSelectFirstInboxRef = useRef(false);
  const openInboxRowRef = useRef<
    ((row: ConnectionMemberRow) => void | Promise<void>) | null
  >(null);
  const inboxFiltersRef = useRef<HTMLDivElement | null>(null);
  const chainFilterScroll = useChainScrollAtEdge();
  const setInboxFiltersRef = useCallback(
    (node: HTMLDivElement | null) => {
      inboxFiltersRef.current = node;
      chainFilterScroll(node);
    },
    [chainFilterScroll],
  );
  const inboxListRef = useRef<HTMLUListElement | null>(null);
  const inboxEndRef = useRef<HTMLLIElement | null>(null);
  const inboxNavReady = useRef(false);
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<ConversationRow[]>([]);
  const [channels, setChannels] = useState<JoinedChannelSnapshot[]>([]);
  const restoredInboxAccount = useRef<string | null>(null);
  const skipSnapshotWrite = useRef(false);
  const inboxAccountIdRef = useRef(inboxAccountId);
  inboxAccountIdRef.current = inboxAccountId;
  const rowsOwnerRef = useRef<{
    accountId: string;
    matrixUserId: string;
  } | null>(null);
  /** Matrix user id of the account just left. Its client must not save rows for the new account. */
  const retiredMatrixUserIdRef = useRef<string | null>(null);
  const activeListClientRef = useRef<MatrixClient | null>(null);
  useLayoutEffect(() => {
    if (!inboxAccountId || restoredInboxAccount.current === inboxAccountId) {
      return;
    }
    const switchingAccount = restoredInboxAccount.current != null;
    restoredInboxAccount.current = inboxAccountId;
    skipSnapshotWrite.current = switchingAccount;
    const snapshot = readInboxListSnapshot(inboxAccountId);
    if (switchingAccount) {
      setRows(snapshot.rows);
      setChannels(snapshot.channels);
      return;
    }
    if (snapshot.rows.length > 0) {
      setRows((current) => (current.length > 0 ? current : snapshot.rows));
    }
    if (snapshot.channels.length > 0) {
      setChannels((current) =>
        current.length > 0 ? current : snapshot.channels,
      );
    }
  }, [inboxAccountId]);
  // Direct skips the all-channels merge on open (faster first paint).
  const [inboxFilter, setInboxFilter] = useState<InboxFilter>('direct');
  const [mobileTab, setMobileTab] = useState<MobileInboxTab>('all');
  const [spaceTab, setSpaceTab] = useState<MobileInboxTab>('all');
  const spaceInbox = Boolean(spaceSlug?.trim());
  const { space: scopeSpace } = useSpaceBySlug(spaceSlug?.trim() ?? '');
  const storedNoun = sanitizeSpaceNoun(
    spaceInbox ? scopeSpace?.screenLayout?.noun : null,
  );
  // Empty string marks a missing custom word. A saved word is kept even
  // when it is spelled "space" or "espace".
  const customWord =
    storedNoun.kind === 'other'
      ? resolveSpaceNounLabel(storedNoun, locale, {
          space: '',
          community: '',
          organisation: '',
          ecosystem: '',
        })
      : '';
  const scopeSpaceLabel = messagesScopeSpaceLabel({
    kind: storedNoun.kind,
    customWord,
    locale,
    labels: {
      space: t('inbox.scopeSpace'),
      community: t('inbox.scopeCommunity'),
      organisation: t('inbox.scopeOrganisation'),
      ecosystem: t('inbox.scopeEcosystem'),
      custom: (noun) => t('inbox.scopeCustom', { noun }),
    },
  });
  const messagesScope = useMobileMessagesScope();
  const layoutMode = useAppLayoutMode();
  const [isLargeInbox, setIsLargeInbox] = useState(false);
  const [inboxLayoutReady, setInboxLayoutReady] = useState(false);
  useLayoutEffect(() => {
    const media = window.matchMedia('(min-width: 64rem)');
    const apply = () => {
      setIsLargeInbox(media.matches);
      setInboxLayoutReady(true);
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, []);
  // Phone, and Focus on iPad and web: the space screen and the side panel
  // share one scope. Expanded and Complete on a wide screen stay on this space.
  const scopeApplies =
    everywhereScope &&
    inboxLayoutReady &&
    (!isLargeInbox || layoutMode === 'focus');
  const listSpaceSlug = messagesListSpaceSlug({
    spaceSlug,
    scope: messagesScope,
    choiceApplies: scopeApplies,
  });
  const [inboxVisibleCount, setInboxVisibleCount] = useState(INBOX_LIST_PAGE);
  /** Below the side-by-side layout, a channel tap replaces the menu with its messages. */
  const [inboxChannelOpen, setInboxChannelOpen] = useState(false);
  const [synced, setSynced] = useState(false);
  const [initialSyncComplete, setInitialSyncComplete] = useState(false);
  const syncedClientRef = useRef<typeof client>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedById, setSelectedById] = useState<
    Map<number, ConnectionMemberRow>
  >(() => new Map());
  const selected = useMemo(() => new Set(selectedById.keys()), [selectedById]);
  const [picking, setPicking] = useState(false);
  const [starting, setStarting] = useState(false);
  const [pendingGroups, setPendingGroups] = useState<ConversationRow[]>([]);
  const [directory, setDirectory] = useState<ConnectionPerson[] | null>(null);
  const [searchDirectory, setSearchDirectory] = useState<
    ConnectionPerson[] | null
  >(null);
  const [searching, setSearching] = useState(false);
  /** The people search itself failed, which is not the same as no match. */
  const [searchFailed, setSearchFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const [directoryComplete, setDirectoryComplete] = useState(false);
  const fullDirectoryRequested = useRef(false);

  const [listSettled, setListSettled] = useState(false);
  // Same SWR keys as Home so a prior /home visit fills this without refetch.
  // Shell + full run in parallel here; Direct list does not wait on either.
  const shellKey = useEnergyGatedSWRKey(
    homeKeyReady
      ? (['/api/v1/people/me/intelligence', memberId, 'shell'] as const)
      : null,
  );
  const { data: shell } = useSWR<MemberIntelligence | null>(
    shellKey,
    () => fetchHome('shell'),
    {
      revalidateOnFocus: false,
      refreshInterval: 0,
      keepPreviousData: false,
      isPaused: () => !jwtRef.current || jwtOwnerRef.current !== memberId,
      compare: sameMemberHome,
    },
  );
  const [deferFullHome, setDeferFullHome] = useState(
    () => section === 'messages',
  );
  useEffect(() => {
    if (section !== 'messages') {
      setDeferFullHome(false);
      return;
    }
    const timer = window.setTimeout(() => setDeferFullHome(false), 2000);
    return () => window.clearTimeout(timer);
  }, [section]);
  const fullKey = useEnergyGatedSWRKey(
    homeKeyReady && !deferFullHome
      ? (['/api/v1/people/me/intelligence', memberId, 'full'] as const)
      : null,
  );
  const { data: full, error: fullError } = useSWR<MemberIntelligence | null>(
    fullKey,
    () => fetchHome('full'),
    {
      revalidateOnFocus: false,
      refreshInterval: 0,
      keepPreviousData: false,
      isPaused: () => !jwtRef.current || jwtOwnerRef.current !== memberId,
      compare: sameMemberHome,
    },
  );
  const homeRaw = full === undefined ? shell : full;
  const home =
    homeRaw?.partial && fullError
      ? { ...homeRaw, partial: false }
      : homeRaw ?? null;
  const joinedChannelRoomKey = useMemo(() => {
    const ids = channels
      .map((row) => row.roomId.trim())
      .filter(Boolean)
      .sort();
    return ids.slice(0, 500).join(',');
  }, [channels]);
  const { data: inboxContext } = useSWR<InboxContext>(
    section === 'messages' && jwt
      ? ['/api/v1/people/me/message-inbox-context', jwt, joinedChannelRoomKey]
      : null,
    async ([url, token, rooms]) => {
      const roomIds =
        typeof rooms === 'string' && rooms.length > 0 ? rooms.split(',') : [];
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ rooms: roomIds }),
      });
      // Keep the last good labels/logos — returning EMPTY on error (or while a
      // rooms= key change refetches) paints kind glyphs over space marks.
      if (!response.ok) {
        throw new Error(`message-inbox-context ${response.status}`);
      }
      return (await response.json()) as InboxContext;
    },
    { keepPreviousData: true },
  );
  // Pipeline rooms are typed in Matrix, so they appear in the list before the
  // inbox context returns spaceSlug/dealId. Re-open with that metadata so the
  // composer is not stuck without a space (and join/ensure can run).
  useEffect(() => {
    if (section !== 'messages') return;
    if (coherenceChannel !== 'pipeline') return;
    const roomId = coherenceRoomId?.trim();
    if (!roomId || !inboxContext) return;
    const needsSpace = !coherenceSpaceSlug?.trim();
    const needsDeal =
      !coherenceSlug?.trim() ||
      !Number.isInteger(Number.parseInt(coherenceSlug, 10)) ||
      Number.parseInt(coherenceSlug, 10) <= 0;
    if (!needsSpace && !needsDeal) return;
    const snapshot = channels.find((row) => row.roomId.trim() === roomId);
    if (!snapshot) return;
    const place = resolveInboxPlace(snapshot, inboxContext);
    if (place?.kind !== 'pipeline') return;
    const spaceSlug = place.spaceSlug?.trim();
    const dealId = place.pipelineDealId;
    if (
      !spaceSlug ||
      dealId == null ||
      !Number.isInteger(dealId) ||
      dealId <= 0
    ) {
      return;
    }
    openCoherenceChat(
      roomId,
      coherenceTitle?.trim() ||
        channelDisplayName(snapshot, place, t('inbox.networkTitle')),
      String(dealId),
      null,
      spaceSlug,
      { channel: 'pipeline' },
    );
  }, [
    channels,
    coherenceChannel,
    coherenceRoomId,
    coherenceSlug,
    coherenceSpaceSlug,
    coherenceTitle,
    inboxContext,
    openCoherenceChat,
    section,
    t,
  ]);
  useEffect(() => {
    try {
      const stored = window.sessionStorage.getItem(INBOX_FILTER_KEY);
      if (isInboxFilter(stored)) setInboxFilter(stored);
    } catch {
      // Private mode can block session storage. The default filter still works.
    }
  }, []);
  useEffect(() => {
    if (!inboxNavReady.current) {
      inboxNavReady.current = true;
      return;
    }
    scrollMainColumnTo(0);
    if (window.matchMedia('(min-width: 64rem)').matches) return;
    const target = inboxChannelOpen
      ? inboxListRef.current
      : inboxFiltersRef.current;
    target?.scrollTo({ top: 0 });
  }, [inboxChannelOpen]);

  const connections =
    directory && directory.length >= (home?.connections.length ?? 0)
      ? directory
      : home?.connections ?? [];
  const connectionTotal = Math.max(
    home?.counts.connections ?? 0,
    connections.length,
  );
  const hasMorePeople =
    !directoryComplete && connections.length < connectionTotal;
  const needle = query.trim().toLowerCase();
  const wantsFullDirectory =
    section === 'suggestions' || picking || Boolean(query.trim());
  const directoryPeople = mergeDirectoryPeople(
    connections,
    needle || picking ? searchDirectory : null,
  );
  const peerSubs = useMemo(() => {
    const fromChannels = channels.flatMap((channel) => {
      const sub = channel.senderUserId
        ? matrixUserIdToCanonicalPrivySub(channel.senderUserId)
        : null;
      return sub ? [sub] : [];
    });
    return [...new Set([...conversationPeerSubs(rows), ...fromChannels])];
  }, [channels, rows]);
  const {
    peopleBySub,
    pendingSubs,
    isLoading: peopleBySubLoading,
  } = usePeopleBySubs({
    subs: peerSubs,
  });
  const peerPersonIds = useMemo(() => {
    const ids: number[] = [];
    for (const person of peopleBySub.values()) {
      if (typeof person.id === 'number' && person.id > 0) ids.push(person.id);
    }
    return ids;
  }, [peopleBySub]);
  const { personIdToMatrixUserId, isLoading: matrixIdsLoading } =
    useMatrixUserIdsByPersonIds({
      personIds: [
        ...directoryPeople.map((person) => person.id),
        ...peerPersonIds,
        ...[...selectedById.keys()].filter((id) => id > 0),
        ...(home?.person.id != null ? [home.person.id] : []),
      ],
    });
  const matrixIdsRef = useRef(personIdToMatrixUserId);
  matrixIdsRef.current = personIdToMatrixUserId;
  const visibleMatrixKey = useMemo(
    () =>
      Object.values(personIdToMatrixUserId)
        .filter((id): id is string => Boolean(id))
        .sort()
        .join('\n'),
    [personIdToMatrixUserId],
  );

  useEffect(() => {
    const chat = searchParams.get('chat')?.trim();
    if (!chat || searchParams.get('signal')?.trim()) return;
    const key = `${chat}:${searchParams.get('msg')?.trim() ?? ''}`;
    if (openedDirectChatRef.current === key) return;
    openedDirectChatRef.current = key;
    openCoherenceChat(chat, '', '', null, null);
  }, [openCoherenceChat, searchParams]);

  const ensuredGroupRoomsRef = useRef(new Set<string>());

  useEffect(() => {
    if (!client) return;
    const targets = new Map<string, string[]>();
    const add = (roomId: string, extra: readonly (string | undefined)[]) => {
      const id = roomId.trim();
      if (!id) return;
      const known = targets.get(id) ?? rememberedGroupChatMemberIds(id);
      targets.set(id, [
        ...known,
        ...extra.flatMap((userId) => {
          const trimmed = userId?.trim();
          return trimmed ? [trimmed] : [];
        }),
      ]);
    };
    for (const row of rows) {
      if (!isPeopleListGroup(row)) continue;
      if (client.getRoom(row.roomId)?.getCanonicalAlias()?.trim()) continue;
      add(
        row.roomId,
        (row.faces ?? []).map((face) => face.userId),
      );
    }
    for (const group of pendingGroups) {
      add(
        group.roomId,
        (group.faces ?? []).map((face) => face.userId),
      );
    }
    let cancelled = false;
    void (async () => {
      for (const [roomId, memberIds] of targets) {
        if (cancelled || ensuredGroupRoomsRef.current.has(roomId)) continue;
        ensuredGroupRoomsRef.current.add(roomId);
        await ensureRoomMembers(roomId, memberIds);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client, ensureRoomMembers, pendingGroups, rows]);

  useEffect(() => {
    const term = query.trim();
    setSearchFailed(false);
    if (!term || !jwt) {
      setSearchDirectory(null);
      setSearching(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setSearching(true);
      void (async () => {
        try {
          const result = await fetchMessageDirectorySearch(
            term,
            {
              headers: { Authorization: `Bearer ${jwt}` },
              signal: controller.signal,
            },
            { network: networkPeopleSearch },
          );
          if (!controller.signal.aborted) {
            setSearchDirectory(result.people);
            setSearchFailed(result.failed);
          }
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') {
            return;
          }
        } finally {
          if (!controller.signal.aborted) setSearching(false);
        }
      })();
    }, 200);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [jwt, networkPeopleSearch, query]);

  useEffect(() => {
    if (!wantsFullDirectory || !jwt || fullDirectoryRequested.current) {
      return;
    }
    if (home == null) return;
    if (directoryComplete || connections.length >= connectionTotal) {
      fullDirectoryRequested.current = true;
      return;
    }
    fullDirectoryRequested.current = true;
    const controller = new AbortController();
    let succeeded = false;
    void (async () => {
      try {
        const response = await fetch(
          `/api/v1/people/me/intelligence?connections=${SUGGESTION_POOL}`,
          {
            headers: { Authorization: `Bearer ${jwt}` },
            signal: controller.signal,
          },
        );
        if (!response.ok) {
          fullDirectoryRequested.current = false;
          return;
        }
        const body = (await response.json()) as MemberIntelligence;
        if (controller.signal.aborted) return;
        const page = body.connections ?? [];
        if (page.length === 0) {
          setDirectoryComplete(true);
          succeeded = true;
          return;
        }
        setDirectory(page);
        if (page.length >= (body.counts?.connections ?? connectionTotal)) {
          setDirectoryComplete(true);
        }
        succeeded = true;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        fullDirectoryRequested.current = false;
      }
    })();
    return () => {
      controller.abort();
      if (!succeeded) fullDirectoryRequested.current = false;
    };
  }, [
    connectionTotal,
    connections.length,
    directoryComplete,
    home,
    jwt,
    wantsFullDirectory,
  ]);

  useEffect(() => {
    if (syncedClientRef.current !== client) {
      syncedClientRef.current = client;
      setInitialSyncComplete(false);
    }
    if (!client) {
      // A reconnect, or a token that is still loading, keeps the painted
      // list. Only a confirmed sign-out drops it.
      const signedOut =
        !isAuthLoading && !isLoadingJwt && !isAuthenticated && !isConnecting;
      if (signedOut) {
        setRows([]);
        setChannels([]);
        setSynced(false);
        setInitialSyncComplete(false);
        setListSettled(false);
        clearInboxListSnapshot();
        restoredInboxAccount.current = null;
        rowsOwnerRef.current = null;
        retiredMatrixUserIdRef.current = null;
      }
      return;
    }
    activeListClientRef.current = client;
    const liveSyncReady = () => {
      const state = client.getSyncState();
      return (
        state === SyncState.Prepared ||
        (typeof client.isInitialSyncComplete === 'function' &&
          client.isInitialSyncComplete())
      );
    };
    const unsubscribe = attachConversationList(client, () => {
      if (activeListClientRef.current !== client) return;
      const accountId = inboxAccountIdRef.current;
      const matrixUserId = client.getUserId() ?? '';
      if (!accountId || !matrixUserId) return;
      const owner = rowsOwnerRef.current;
      if (owner && owner.accountId !== accountId) {
        retiredMatrixUserIdRef.current = owner.matrixUserId;
        rowsOwnerRef.current = null;
        return;
      }
      if (matrixUserId === retiredMatrixUserIdRef.current) return;
      if (owner && owner.matrixUserId !== matrixUserId) return;
      rowsOwnerRef.current = { accountId, matrixUserId };
      const ready = liveSyncReady();
      setRows((current) => {
        const next = keepPaintedInboxRows(
          current,
          conversationRowsSnapshot(client),
          ready,
        );
        return sameConversationRows(current, next) ? current : [...next];
      });
      setChannels((current) => {
        const next = keepPaintedInboxRows(
          current,
          joinedChannelSnapshots(client),
          ready,
        );
        return sameChannelSnapshots(current, next) ? current : [...next];
      });
      const state = client.getSyncState();
      // Catchup is the IndexedDB restore path — treat it like Syncing so an
      // empty store can leave the skeleton once initial sync finishes. Rooms
      // already in the store paint earlier via hasMatrixConversations.
      if (
        state === SyncState.Prepared ||
        state === SyncState.Syncing ||
        state === SyncState.Catchup
      ) {
        setSynced(true);
      }
      if (
        state === SyncState.Prepared ||
        (typeof client.isInitialSyncComplete === 'function' &&
          client.isInitialSyncComplete())
      ) {
        setInitialSyncComplete(true);
      }
    });
    return () => {
      if (activeListClientRef.current === client) {
        activeListClientRef.current = null;
      }
      unsubscribe();
    };
  }, [
    client,
    isAuthenticated,
    isAuthLoading,
    isConnecting,
    isLoadingJwt,
    isMatrixAvailable,
  ]);

  useEffect(() => {
    if (!client) return;
    const ids = Object.values(matrixIdsRef.current).filter((id): id is string =>
      Boolean(id),
    );
    prioritizeConversationRooms(client, ids);
  }, [client, visibleMatrixKey]);

  useEffect(() => {
    rememberSignalThreadRooms(
      (home?.signals ?? []).map((signal) => signal.roomId),
    );
  }, [home?.signals]);

  const members = useMemo(
    () =>
      personRowsFromDmRooms(
        directoryPeople,
        rows,
        personIdToMatrixUserId,
        home?.person.id ?? null,
        t('someone'),
        directoryPeople,
        peopleBySub,
      ),
    [
      directoryPeople,
      home?.person.id,
      peopleBySub,
      personIdToMatrixUserId,
      rows,
      t,
    ],
  );

  const reachOut = useMemo(() => {
    if (!synced) return [];
    const newcomers: NewcomerCandidate[] = [];
    const seen = new Set<number>();
    for (const signal of home?.networkSignals ?? []) {
      const id = signal.creatorId;
      const name = signal.creatorName?.trim();
      if (id == null || !name || seen.has(id)) continue;
      seen.add(id);
      newcomers.push({
        id,
        name,
        avatarUrl: signal.creatorAvatarUrl,
        spaceTitle: signal.spaceTitle,
        spaceSlug: signal.spaceSlug,
        score: signal.relevance?.score ?? 0,
      });
    }
    return suggestConnections(
      members.map((row) => ({
        ...row,
        lastTs: connectionActivityTs(row.lastTs, row.preview),
      })),
      newcomers,
      Date.now(),
      STALE_CONNECTION_MS,
    );
  }, [home?.networkSignals, members, synced]);
  /** Suggestions search: start a chat with anyone matching the name, even with no thread yet. */
  const suggestionCards = useMemo((): ConnectionSuggestion[] => {
    if (!needle) return reachOut;
    const selfId = home?.person.id ?? null;
    const hits = peopleMatchingSearch(
      directoryPeople,
      searchDirectory,
      needle,
    ).filter((person) => person.id > 0 && person.id !== selfId);
    return hits.map((person) => {
      const name =
        [person.name, person.surname].filter(Boolean).join(' ').trim() ||
        person.nickname?.trim() ||
        t('someone');
      const existing = members.find((row) => row.person.id === person.id);
      return {
        key: `search-${person.id}`,
        kind: 'meet' as const,
        name,
        avatarUrl: person.avatarUrl ?? undefined,
        roomId: existing?.roomId ?? null,
        lastTs: existing
          ? connectionActivityTs(existing.lastTs, existing.preview)
          : null,
        person: {
          id: person.id,
          slug: person.slug,
          name: person.name,
          surname: person.surname,
          nickname: person.nickname,
          avatarUrl: person.avatarUrl,
        },
        sharedSpaceCount: person.sharedSpaceCount ?? 0,
        spaceTitle: null,
      };
    });
  }, [
    directoryPeople,
    home?.person.id,
    members,
    needle,
    reachOut,
    searchDirectory,
    t,
  ]);
  const reachOutIds = useMemo(
    () => suggestionCards.map((card) => card.person.id),
    [suggestionCards],
  );

  // Keep pending titles visible while peer profiles load — do not tie this to
  // listSettled, or an early PEOPLE AROUND paint drops everyone as titlePending.
  const titlesLoading = peopleBySubLoading || (peerSubs.length > 0 && !jwt);
  const hasMatrixConversations =
    rows.some((row) => row.kind === 'person' || row.kind === 'group') ||
    channels.length > 0 ||
    pendingGroups.length > 0;
  const dataReady = messagesPeopleListReady({
    isMatrixAvailable,
    isConnecting,
    synced,
    initialSyncComplete,
    hasMatrixConversations,
  });
  useEffect(() => {
    if (dataReady && isMatrixAvailable) setListSettled(true);
  }, [dataReady, isMatrixAvailable]);
  const listLoading =
    !listSettled && !dataReady && rows.length === 0 && channels.length === 0;
  const messagesHolding =
    section === 'messages' &&
    listLoading &&
    (isAuthLoading || isLoadingJwt || isAuthenticated || isConnecting);
  useBootHold('messages-list', messagesHolding);
  useEffect(() => {
    if (!listSettled || !inboxAccountId || !client) return;
    if (restoredInboxAccount.current !== inboxAccountId) return;
    const owner = rowsOwnerRef.current;
    const matrixUserId = client.getUserId() ?? '';
    if (
      !owner ||
      owner.accountId !== inboxAccountId ||
      owner.matrixUserId !== matrixUserId
    ) {
      return;
    }
    if (skipSnapshotWrite.current) {
      skipSnapshotWrite.current = false;
      return;
    }
    writeInboxListSnapshot(
      {
        rows,
        channels: [...channels].sort(
          (left, right) => (right.lastTs ?? 0) - (left.lastTs ?? 0),
        ),
      },
      inboxAccountId,
    );
  }, [channels, client, inboxAccountId, listSettled, rows]);
  const resolvedMembers = useMemo(
    () =>
      applyResolvedPeerTitles(
        members,
        rows,
        peopleBySub,
        personIdToMatrixUserId,
        {
          loading: titlesLoading,
          pendingSubs,
          hideUnresolved: true,
        },
      ),
    [
      members,
      pendingSubs,
      peopleBySub,
      personIdToMatrixUserId,
      rows,
      titlesLoading,
    ],
  );
  const titledMembers = useMemo(
    () => visibleMemberRowsAfterTitleResolve(resolvedMembers, titlesLoading),
    [resolvedMembers, titlesLoading],
  );

  const people = useMemo(() => {
    const profiles = new Map<string, { name: string; avatarUrl?: string }>();
    const mentionNames = new Map<string, string>();
    const rememberName = (mxid: string, name: string) => {
      const clean = name.trim();
      const id = mxid.trim();
      if (!id || !clean) return;
      if (looksLikeTechnicalMatrixDisplayName(clean, id)) return;
      mentionNames.set(id.toLowerCase(), clean);
      const local = id.replace(/^@/, '').split(':')[0]?.toLowerCase();
      if (local) mentionNames.set(local, clean);
    };
    for (const row of resolvedMembers) {
      const mxid =
        personIdToMatrixUserId[row.person.id] ||
        rows.find((room) => room.roomId === row.roomId)?.otherUserId;
      if (!mxid) continue;
      const avatar = row.avatarUrl || row.person.avatarUrl || undefined;
      profiles.set(mxid.toLowerCase(), {
        name: row.name,
        avatarUrl: avatar || undefined,
      });
      rememberName(mxid, row.name);
    }
    if (home?.person) {
      const mxid = personIdToMatrixUserId[home.person.id];
      const selfName = [home.person.name, home.person.surname]
        .filter(Boolean)
        .join(' ')
        .trim();
      if (mxid && selfName) rememberName(mxid, selfName);
    }
    const liveGroupIds = new Set(
      rows.filter((row) => row.kind === 'group').map((row) => row.roomId),
    );
    const peopleByMxid = new Map<
      string,
      {
        name?: string | null;
        nickname?: string | null;
        slug?: string | null;
      }
    >();
    for (const row of rows) {
      if (row.kind !== 'group') continue;
      for (const member of row.searchMembers ?? []) {
        const mxid = member.userId?.trim();
        if (!mxid) continue;
        const sub = matrixUserIdToCanonicalPrivySub(mxid);
        const person = sub ? peopleBySub.get(sub) : undefined;
        if (!person) continue;
        const name =
          [person.name, person.surname].filter(Boolean).join(' ').trim() ||
          person.nickname?.trim() ||
          '';
        peopleByMxid.set(mxid.toLowerCase(), {
          name,
          nickname: person.nickname,
          slug: person.slug,
        });
      }
    }
    const conversations = [
      ...rows.map((row) => {
        if (row.kind !== 'group') return row;
        const pending = pendingGroups.find(
          (group) => group.roomId === row.roomId,
        );
        const faces =
          row.faces && row.faces.length >= 2 ? row.faces : pending?.faces;
        return {
          ...row,
          name: row.name.trim() || pending?.name || row.name,
          faces: facesWithProfiles(faces, profiles),
          lastTs: row.lastTs,
          searchMembers: enrichSearchMembers(
            row.searchMembers,
            profiles,
            resolvedMembers,
            personIdToMatrixUserId,
            peopleByMxid,
          ),
        };
      }),
      ...pendingGroups
        .filter((group) => !liveGroupIds.has(group.roomId))
        .map((group) => ({
          ...group,
          name:
            conversationTitleOverrides.get(group.roomId)?.trim() || group.name,
          faces: facesWithProfiles(group.faces, profiles),
          archived: isArchivedGroupRoom(client?.getRoom(group.roomId)),
        })),
    ];
    for (const [mxid, profile] of peopleByMxid) {
      if (profile.name) rememberName(mxid, profile.name);
    }
    for (const row of conversations) {
      for (const face of row.faces ?? []) {
        if (face.userId && face.name) rememberName(face.userId, face.name);
      }
      for (const member of row.searchMembers ?? []) {
        if (member.userId && member.name)
          rememberName(member.userId, member.name);
      }
    }
    const groups = picking
      ? []
      : groupRowsForConnections<ConnectionPerson>(conversations, t('someone'));
    const listedGroups = conversationsVisibleInSection(
      groups,
      section === 'archived' ? 'archived' : 'messages',
    );
    const matchingGroups = conversationsMatchingSearch(listedGroups, needle);
    const matchingMembers = conversationsMatchingSearch(
      membersForGroupPicker(titledMembers, picking),
      needle,
    );
    const source =
      section === 'archived'
        ? matchingGroups
        : [...matchingGroups, ...matchingMembers];
    const named = source.map((row) => {
      const preview = previewForInboxDisplay(row.preview, mentionNames);
      return withSenderName(
        {
          ...row,
          preview,
        },
        peopleBySub,
        client,
      );
    });
    return sortConversationsByLastMessage(named);
  }, [
    client,
    home?.person,
    needle,
    pendingGroups,
    peopleBySub,
    personIdToMatrixUserId,
    picking,
    resolvedMembers,
    rows,
    section,
    t,
    titledMembers,
  ]);
  const inboxMentionNames = useMemo(() => {
    const mentionNames = new Map<string, string>();
    const rememberName = (mxid: string, name: string) => {
      const clean = name.trim();
      const id = mxid.trim();
      if (!id || !clean) return;
      if (looksLikeTechnicalMatrixDisplayName(clean, id)) return;
      mentionNames.set(id.toLowerCase(), clean);
      const local = id.replace(/^@/, '').split(':')[0]?.toLowerCase();
      if (local) mentionNames.set(local, clean);
    };
    for (const [personId, mxid] of Object.entries(personIdToMatrixUserId)) {
      if (!mxid) continue;
      const id = Number(personId);
      const fromDirectory = directoryPeople.find((person) => person.id === id);
      const sub = matrixUserIdToCanonicalPrivySub(mxid);
      const fromSub = sub ? peopleBySub.get(sub) : undefined;
      const person = fromDirectory ?? fromSub;
      if (!person) continue;
      const name =
        [person.name, person.surname].filter(Boolean).join(' ').trim() ||
        person.nickname?.trim() ||
        '';
      if (name) rememberName(mxid, name);
    }
    for (const channel of channels) {
      const mxid = channel.senderUserId?.trim();
      if (!mxid) continue;
      const room = client?.getRoom(channel.roomId);
      const member = room?.getMember(mxid);
      if (!member) continue;
      const label = matrixMemberDisplayLabel(member, mxid);
      if (label) rememberName(mxid, label);
    }
    return mentionNames;
  }, [channels, client, directoryPeople, peopleBySub, personIdToMatrixUserId]);
  const inboxView = useMemo(() => {
    const directAll = people.map((row) =>
      row.inbox
        ? row
        : { ...row, inbox: directInboxPlace(peopleInboxKind(row)) },
    );
    // Joined DMs/groups only — directory people without a room are not
    // conversations and must not make Direct/All read "12" by default.
    const directConversations = directAll.filter(isInboxDirectConversation);
    // Search and the group picker still need roomless directory rows.
    const directForList =
      picking || needle.length > 0 ? directAll : directConversations;
    const channelRowsAll =
      section === 'messages' && !picking
        ? (
            channelRowsFromSnapshots(
              channels,
              inboxContext ?? EMPTY_INBOX_CONTEXT,
              t('inbox.networkTitle'),
            ) as ConnectionMemberRow[]
          ).map((row) =>
            withSenderName(
              {
                ...row,
                preview: previewForInboxDisplay(row.preview, inboxMentionNames),
              },
              peopleBySub,
              client,
            ),
          )
        : [];
    const channelRows =
      needle.length > 0
        ? conversationsMatchingSearch(channelRowsAll, needle)
        : channelRowsAll;
    const inThisSpace = (row: {
      inbox?: {
        kind: InboxChannelKind;
        spaceSlug?: string | null;
        ecosystemSlug?: string | null;
      } | null;
    }) =>
      !listSpaceSlug ||
      (row.inbox != null &&
        memberConversationInSpace(row.inbox, listSpaceSlug));
    const scopedDirectConversations = directConversations.filter(inThisSpace);
    const scopedDirectForList = directForList.filter(inThisSpace);
    const scopedChannelRows = channelRows.filter(inThisSpace);
    const scopedChannelRowsAll = channelRowsAll.filter(inThisSpace);
    const countedRows = [
      ...scopedDirectConversations.map((row) => ({
        kind: row.inbox?.kind ?? peopleInboxKind(row),
        unread: row.unread,
      })),
      ...scopedChannelRows.flatMap((row) =>
        row.inbox ? [{ kind: row.inbox.kind, unread: row.unread }] : [],
      ),
    ];
    // Filter menu visibility ignores the search box so a selected group does
    // not disappear when the query matches none of its conversations.
    const listedRows = [
      ...scopedDirectConversations.map((row) => ({
        kind: row.inbox?.kind ?? peopleInboxKind(row),
        unread: row.unread,
      })),
      ...scopedChannelRowsAll.flatMap((row) =>
        row.inbox ? [{ kind: row.inbox.kind, unread: row.unread }] : [],
      ),
    ];
    const counts = inboxFilterCounts(countedRows);
    const listedCounts = inboxFilterCounts(listedRows);
    const tabCounts = mobileInboxTabCounts(countedRows);
    // Scope totals ignore the current Everywhere/this-space choice so both
    // sides of the control stay filled while you switch. Use the unfiltered
    // channel list so search does not shrink the scope numbers (same idea as
    // listedRows for category badges).
    const scopeCountRows = [
      ...directConversations.map((row) => ({
        kind: row.inbox?.kind ?? peopleInboxKind(row),
        spaceSlug: row.inbox?.spaceSlug,
        ecosystemSlug: row.inbox?.ecosystemSlug,
      })),
      ...channelRowsAll.flatMap((row) =>
        row.inbox
          ? [
              {
                kind: row.inbox.kind,
                spaceSlug: row.inbox.spaceSlug,
                ecosystemSlug: row.inbox.ecosystemSlug,
              },
            ]
          : [],
      ),
    ];
    const scopeCounts = messagesScopeCounts(
      scopeCountRows,
      spaceSlug?.trim() ?? '',
    );
    // Right-panel dock: always the unified All list (no filter tabs).
    if (embedded && section === 'messages' && !picking) {
      const scopedDirect = listSpaceSlug ? scopedDirectForList : directForList;
      const scopedChannels = listSpaceSlug ? scopedChannelRows : channelRows;
      return {
        rows: sortConversationsByLastMessage([
          ...scopedDirect,
          ...scopedChannels,
        ]),
        counts,
        listedCounts,
        tabCounts,
        scopeCounts,
      };
    }
    if (listSpaceSlug && section === 'messages' && !picking) {
      if (spaceTab === 'all') {
        return {
          rows: sortConversationsByLastMessage([
            ...scopedDirectForList,
            ...scopedChannelRows,
          ]),
          counts,
          listedCounts,
          tabCounts,
          scopeCounts,
        };
      }
      if (spaceTab === 'channels') {
        return {
          rows: sortConversationsByLastMessage(
            scopedChannelRows.filter(
              (row) =>
                row.inbox != null &&
                rowMatchesMobileInboxTab(row.inbox.kind, 'channels'),
            ),
          ),
          counts,
          listedCounts,
          tabCounts,
          scopeCounts,
        };
      }
      const peopleRows =
        spaceTab === 'direct' && needle.length > 0
          ? scopedDirectForList
          : scopedDirectConversations;
      return {
        rows: sortConversationsByLastMessage(
          peopleRows.filter((row) =>
            rowMatchesMobileInboxTab(
              row.inbox?.kind ?? peopleInboxKind(row),
              spaceTab,
            ),
          ),
        ),
        counts,
        listedCounts,
        tabCounts,
        scopeCounts,
      };
    }
    if (section === 'messages' && !picking && !isLargeInbox) {
      if (mobileTab === 'all') {
        return {
          rows: sortConversationsByLastMessage([
            ...directForList,
            ...channelRows,
          ]),
          counts,
          listedCounts,
          tabCounts,
          scopeCounts,
        };
      }
      if (mobileTab === 'channels') {
        return {
          rows: sortConversationsByLastMessage(
            channelRows.filter(
              (row) =>
                row.inbox != null &&
                rowMatchesMobileInboxTab(row.inbox.kind, 'channels'),
            ),
          ),
          counts,
          listedCounts,
          tabCounts,
          scopeCounts,
        };
      }
      const peopleRows =
        mobileTab === 'direct' && needle.length > 0
          ? directForList
          : directConversations;
      return {
        rows: sortConversationsByLastMessage(
          peopleRows.filter((row) =>
            rowMatchesMobileInboxTab(
              row.inbox?.kind ?? peopleInboxKind(row),
              mobileTab,
            ),
          ),
        ),
        counts,
        listedCounts,
        tabCounts,
        scopeCounts,
      };
    }
    if (section !== 'messages' || picking || inboxFilter === 'direct') {
      return {
        rows: scopedDirectForList,
        counts,
        listedCounts,
        tabCounts,
        scopeCounts,
      };
    }
    if (inboxFilter === 'all') {
      return {
        rows: sortConversationsByLastMessage([
          ...scopedDirectForList,
          ...scopedChannelRows,
        ]),
        counts,
        listedCounts,
        tabCounts,
        scopeCounts,
      };
    }
    return {
      rows: sortConversationsByLastMessage(
        scopedChannelRows.filter(
          (row) =>
            row.inbox != null &&
            rowMatchesInboxFilter(row.inbox.kind, inboxFilter),
        ),
      ),
      counts,
      listedCounts,
      tabCounts,
      scopeCounts,
    };
  }, [
    channels,
    client,
    embedded,
    inboxContext,
    inboxFilter,
    isLargeInbox,
    listSpaceSlug,
    mobileTab,
    spaceTab,
    inboxMentionNames,
    needle,
    people,
    peopleBySub,
    picking,
    section,
    spaceSlug,
    t,
  ]);
  function selectInboxFilter(next: InboxFilter) {
    if (picking) {
      setPicking(false);
      setSelectedById(new Map());
      setQuery('');
    }
    pendingSelectFirstInboxRef.current = next !== inboxFilter;
    setInboxFilter(next);
    setInboxVisibleCount(INBOX_LIST_PAGE);
    setInboxChannelOpen(true);
    try {
      window.sessionStorage.setItem(INBOX_FILTER_KEY, next);
    } catch {
      // The choice still applies for this visit.
    }
  }

  // Desktop / iPad (lg+): select the first conversation in the new filter so
  // the side-by-side chat panel matches the list. Mobile stays on the list —
  // auto-opening would skip the list and jump into fullscreen chat.
  useEffect(() => {
    if (!pendingSelectFirstInboxRef.current) return;
    if (section !== 'messages' || picking) return;
    if (
      typeof window === 'undefined' ||
      !window.matchMedia('(min-width: 64rem)').matches
    ) {
      pendingSelectFirstInboxRef.current = false;
      return;
    }
    const first = inboxView.rows[0];
    if (!first) return;
    pendingSelectFirstInboxRef.current = false;
    void openInboxRowRef.current?.(first);
  }, [inboxFilter, inboxView.rows, picking, section]);

  // Newest chats stay first, so a new message lands in this first screen.
  // Filter badges and the nav count still use every row, including ones
  // waiting until the list scrolls to the end.
  const pagingInbox = section === 'messages' && !picking && needle.length === 0;
  const inboxWindow = pagingInbox
    ? inboxListWindow(inboxView.rows, inboxVisibleCount)
    : null;
  const shownRows = inboxWindow
    ? inboxWindow.rows
    : section === 'messages' && !picking
    ? inboxView.rows
    : people;
  // Store paint can ready the list via a channel while Direct still has no
  // rows — keep the skeleton until initial sync before claiming empty.
  const messagesEmptyPending =
    section === 'messages' &&
    !picking &&
    !needle &&
    messagesInboxEmptyStillLoading({
      shownRowCount: shownRows.length,
      initialSyncComplete,
    });
  const missingChannelPreviewIds = useMemo(() => {
    if (section !== 'messages' || picking) return [] as string[];
    return shownRows
      .filter(
        (row) =>
          row.inbox &&
          row.inbox.kind !== 'dm' &&
          row.inbox.kind !== 'group' &&
          row.roomId &&
          !row.preview.trim() &&
          row.lastTs != null &&
          !channelPreviewAttempted.has(row.roomId),
      )
      .map((row) => row.roomId as string)
      .slice(0, IDLE_ROOM_CHUNK);
  }, [picking, section, shownRows]);
  const [channelPreviewsPending, setChannelPreviewsPending] = useState(false);
  useEffect(() => {
    if (
      !client ||
      listLoading ||
      !initialSyncComplete ||
      missingChannelPreviewIds.length === 0
    ) {
      setChannelPreviewsPending(false);
      return;
    }
    if (channelPreviewBackfillInFlight) {
      setChannelPreviewsPending(true);
      return;
    }
    let cancelled = false;
    setChannelPreviewsPending(true);
    void backfillChannelPreviews(client, missingChannelPreviewIds).finally(
      () => {
        if (!cancelled) setChannelPreviewsPending(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [client, initialSyncComplete, listLoading, missingChannelPreviewIds]);
  const hasMoreInboxRows = inboxWindow?.hasMore ?? false;
  const canLoadMoreInbox =
    !moreFailed &&
    (hasMoreInboxRows ||
      (hasMorePeople &&
        !needle &&
        section !== 'archived' &&
        (picking ||
          (listSpaceSlug
            ? spaceTab === 'all' || spaceTab === 'direct'
            : isLargeInbox
            ? inboxFilter === 'all' || inboxFilter === 'direct'
            : mobileTab === 'all' || mobileTab === 'direct'))));
  useEffect(() => {
    const root = inboxListRef.current;
    if (!root || section !== 'messages' || picking) return;
    const row = root.querySelector<HTMLElement>(
      '[data-active-conversation="true"]',
    );
    if (!row) return;
    const rootRect = root.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    if (rowRect.top < rootRect.top) {
      root.scrollTop -= rootRect.top - rowRect.top;
    } else if (rowRect.bottom > rootRect.bottom) {
      root.scrollTop += rowRect.bottom - rootRect.bottom;
    }
  }, [
    coherencePeerPerson?.id,
    coherenceRoomId,
    inboxChannelOpen,
    inboxFilter,
    picking,
    section,
    shownRows,
  ]);
  const headingTab = listSpaceSlug ? spaceTab : mobileTab;
  const listTitle =
    section === 'archived'
      ? t('tabs.archived')
      : section === 'messages' && !picking
      ? embedded || (!isLargeInbox && headingTab === 'all')
        ? t('inbox.allTitle')
        : isLargeInbox
        ? t(`inbox.${inboxFilter}Title`)
        : headingTab === 'groups'
        ? t('groups')
        : headingTab === 'channels'
        ? t('inbox.roomsTitle')
        : headingTab === 'direct'
        ? t('inbox.directTitle')
        : t('inbox.allTitle')
      : t('people');
  const showChannelTags = section === 'messages' && !picking;
  const selectedPeople = useMemo(
    () => [...selectedById.values()],
    [selectedById],
  );
  const roomDiagnostics = useMemo(
    () => (debugRooms && client ? inspectJoinedAndInvitedRooms(client) : []),
    [client, debugRooms, rows, synced],
  );

  const loadMoreInbox = useCallback(() => {
    if (hasMoreInboxRows) {
      setInboxVisibleCount((current) => current + INBOX_LIST_PAGE);
      return;
    }
    if (loadingMore || !jwt || !hasMorePeople) return;
    void loadMorePeople();
  }, [hasMoreInboxRows, hasMorePeople, jwt, loadingMore]);

  useEffect(() => {
    if (listLoading || !canLoadMoreInbox) return;
    const root = inboxListRef.current;
    const sentinel = inboxEndRef.current;
    if (!root || !sentinel) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        loadMoreInbox();
      },
      { root, rootMargin: '160px 0px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [
    canLoadMoreInbox,
    listLoading,
    loadMoreInbox,
    loadingMore,
    shownRows.length,
  ]);

  async function loadMorePeople() {
    if (loadingMore || !jwt || !hasMorePeople) return;
    setLoadingMore(true);
    setMoreFailed(false);
    const next = Math.min(
      connections.length + CONNECTIONS_PAGE,
      connectionTotal,
    );
    try {
      const response = await fetch(
        `/api/v1/people/me/intelligence?connections=${next}&scope=shell`,
        { headers: { Authorization: `Bearer ${jwt}` } },
      );
      if (!response.ok) {
        setMoreFailed(true);
        return;
      }
      const body = (await response.json()) as MemberIntelligence;
      const page = body.connections ?? [];
      const total = body.counts?.connections ?? connectionTotal;
      if (page.length <= connections.length) {
        if (connections.length < total) {
          setMoreFailed(true);
          return;
        }
        setDirectoryComplete(true);
        return;
      }
      setDirectory(page);
      if (page.length >= (body.counts?.connections ?? connectionTotal)) {
        setDirectoryComplete(true);
      }
    } catch {
      setMoreFailed(true);
    } finally {
      setLoadingMore(false);
    }
  }

  function toggleSelected(row: ConnectionMemberRow) {
    setSelectedById((current) => nextSelectedMembers(current, row));
  }

  function exitPicking() {
    setPicking(false);
    setSelectedById(new Map());
    setQuery('');
  }

  async function openMember(row: ConnectionMemberRow) {
    // A click chooses this row. Desktop otherwise opens the first row of a
    // filter that just changed, and that open can land after the click.
    pendingSelectFirstInboxRef.current = false;
    if (picking) {
      toggleSelected(row);
      return;
    }
    if (
      row.inbox &&
      row.inbox.kind !== 'dm' &&
      row.inbox.kind !== 'group' &&
      row.roomId
    ) {
      const spaceSlug =
        row.inbox.kind === 'network'
          ? null
          : row.inbox.spaceSlug || row.inbox.ecosystemSlug;
      openCoherenceChat(
        row.roomId,
        row.name,
        inboxCoherenceSlug(row.inbox),
        null,
        spaceSlug,
        {
          public: row.inbox.kind === 'space-public',
          channel: row.inbox.kind,
          // Room chats get no link on the panel logo; items do.
          itemHref: ITEM_THREAD_KINDS.has(row.inbox.kind)
            ? inboxContextHref(locale, row.inbox)
            : null,
          contextSectionKey:
            row.inbox.kind === 'context' &&
            row.inbox.contextSectionKey &&
            isSpaceContextSectionKey(row.inbox.contextSectionKey)
              ? row.inbox.contextSectionKey
              : null,
        },
      );
      return;
    }
    setNotice(null);
    const target = listedConversationOpenTarget(row, {
      rooms: rows,
      personIdToMatrixUserId,
      peopleBySub,
      rememberedRoomId: readRememberedPersonDirectRoom(row.person.id),
    });
    if (target?.kind === 'listed-room') {
      rememberPersonDirectRoom(row.person.id, target.roomId);
      openCoherenceChat(target.roomId, target.title, '', null, null, {
        peerPerson:
          target.peerSlug || row.person.id > 0
            ? {
                slug: target.peerSlug || row.person.slug?.trim() || '',
                id: row.person.id > 0 ? row.person.id : undefined,
              }
            : null,
      });
      return;
    }
    if (!target) {
      setNotice(tChat('matrixUnavailable'));
      return;
    }
    const openChat = openChatRef.current;
    if (!openChat) {
      setNotice(tChat('matrixUnavailable'));
      return;
    }
    await openChat({
      id: row.person.id,
      slug: row.person.slug,
      name: row.person.name,
      surname: row.person.surname,
      nickname: row.person.nickname,
      avatarUrl: row.person.avatarUrl,
    });
  }
  openInboxRowRef.current = openMember;

  const groupMemberIds = resolvedMatrixIdsForGroup(
    selectedPeople,
    personIdToMatrixUserId,
  );
  const canStartGroup =
    selectedPeople.length >= 2 &&
    !starting &&
    !matrixIdsLoading &&
    groupMemberIds != null;

  async function startGroupChat() {
    if (selectedPeople.length < 2 || starting) return;
    const memberIds = resolvedMatrixIdsForGroup(
      selectedPeople,
      personIdToMatrixUserId,
    );
    if (!memberIds) {
      setNotice(tChat('matrixFailed'));
      return;
    }
    setStarting(true);
    setNotice(null);
    const requester = [home?.person.name, home?.person.surname]
      .filter(Boolean)
      .join(' ')
      .trim();
    const title = [requester, ...selectedPeople.map((row) => row.name)]
      .filter(Boolean)
      .join(', ');
    const faces = selectedPeople.slice(0, 2).map((row) => ({
      name: row.name,
      avatarUrl: row.avatarUrl,
    }));
    try {
      const { roomId } = await createRoom(title, {
        roomType: HYPHA_ROOM_TYPES.group,
      });
      rememberGroupChatMembers(roomId, memberIds);
      await ensureRoomMembers(roomId, memberIds);
      setPendingGroups((current) => [
        {
          roomId,
          name: title,
          preview: '',
          mine: false,
          lastTs: Date.now(),
          unread: 0,
          memberCount: selectedPeople.length + 1,
          otherUserId: null,
          kind: 'group',
          groupChat: true,
          faces,
        },
        ...current.filter((group) => group.roomId !== roomId),
      ]);
      rememberGroupChatRooms([roomId]);
      openCoherenceChat(roomId, title, '', null, null);
      exitPicking();
    } catch {
      setNotice(tChat('matrixFailed'));
    } finally {
      setStarting(false);
    }
  }

  async function openReachOut(card: ConnectionSuggestion) {
    setNotice(null);
    if (!card.person) {
      if (!card.roomId) return;
      openCoherenceChat(card.roomId, card.name, '', null, null);
      return;
    }
    const openChat = openChatRef.current;
    if (!openChat) {
      setNotice(tChat('matrixUnavailable'));
      return;
    }
    await openChat({
      id: card.person.id,
      slug: card.person.slug,
      name: card.person.name,
      surname: card.person.surname,
      nickname: card.person.nickname,
      avatarUrl: card.person.avatarUrl,
    });
  }

  return (
    <div
      className={cn(
        'flex min-w-0 flex-col',
        embedded ? 'min-h-0 flex-1 gap-4 overflow-hidden' : 'gap-6',
      )}
    >
      <MemberHomePeople
        people={connections}
        extraPersonIds={[...reachOutIds, ...peerPersonIds]}
        chatSpaceSlug={home?.chatSpaceSlug ?? null}
        fallbackName={t('someone')}
        onOpenChatReady={(openChat) => {
          openChatRef.current = openChat;
        }}
      />

      {section === 'suggestions' ? (
        <section className="flex flex-col gap-3" aria-label={t('reachOut')}>
          <p className="text-2 text-muted-foreground">{t('suggestSentence')}</p>
          <div className="relative min-w-0 w-full">
            <label className="relative min-w-0 w-full max-sm:hidden">
              <span className="sr-only">{t('searchMembers')}</span>
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-neutral-9"
                strokeWidth={1.5}
                aria-hidden
              />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') return;
                  event.stopPropagation();
                }}
                placeholder={t('searchMembers')}
                className="h-10 w-full rounded-none border border-border bg-background pr-3 pl-10 text-2 text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:ring-0"
              />
            </label>
            <ExpandableToolbarSearch
              mobileOnly
              value={query}
              onChange={setQuery}
              placeholder={t('searchMembers')}
              ariaLabel={t('searchMembers')}
            />
          </div>
          {searching && needle ? (
            <p className="text-2 text-muted-foreground">{t('loading')}</p>
          ) : suggestionCards.length === 0 ? (
            searchFailed && needle ? (
              <p className="text-2 text-error-11" role="alert">
                {t('peopleSearchFailed')}
              </p>
            ) : (
              <p className="text-2 text-muted-foreground">
                {needle ? t('noMembersMatchSearch') : t('suggestionsEmpty')}
              </p>
            )
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {suggestionCards.map((card) => (
                <button
                  key={card.key}
                  type="button"
                  onClick={() => void openReachOut(card)}
                  className="flex min-w-0 flex-col items-start gap-2 rounded-none border border-border p-3 text-left hover:bg-accent-2"
                >
                  <PersonAvatar
                    size="chat"
                    shape="circle"
                    avatarSrc={card.avatarUrl}
                    userName={card.name}
                    personId={card.person.id}
                  />
                  <span className="w-full truncate text-2 text-foreground">
                    {card.name}
                  </span>
                  <span className="text-1 text-foreground">
                    {needle
                      ? t('startConversation')
                      : card.kind === 'reconnect'
                      ? t('longTimeNoSee')
                      : t('worthMeeting')}
                  </span>
                  <span className="w-full truncate text-1 text-muted-foreground">
                    {needle
                      ? card.lastTs
                        ? formatWhen(card.lastTs, locale, t('justNow'))
                        : t('noMessage')
                      : card.kind === 'reconnect'
                      ? card.lastTs
                        ? formatWhen(card.lastTs, locale, t('justNow'))
                        : t('noMessage')
                      : card.spaceTitle
                      ? card.spaceTitle
                      : card.sharedSpaceCount > 0
                      ? t('sharedCount', { count: card.sharedSpaceCount })
                      : t('noMessage')}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {section === 'messages' || section === 'archived' ? (
        <div
          className={cn(
            'flex min-h-0 min-w-0 flex-1 flex-col gap-6',
            section === 'messages' &&
              (embedded
                ? 'min-h-0 flex-1 gap-4 overflow-hidden'
                : 'min-h-0 flex-1 gap-4 lg:flex-row lg:items-start lg:gap-6'),
          )}
        >
          {section === 'messages' && !embedded ? (
            <div
              ref={setInboxFiltersRef}
              data-messages-filters=""
              className={cn(
                // Same sticky edge as the conversation list. Page scroll and
                // the list's own scroll are unchanged. The unread counts stay
                // in view instead of leaving with the page. Cap + overflow are
                // a CSS fallback; MessagesViewportLock then matches the list.
                'narrow-scrollbar w-full shrink-0 lg:sticky lg:top-[calc(var(--menu-top-height,4.5rem)+0.75rem)] lg:z-10 lg:flex-none lg:max-h-[calc(100dvh-var(--menu-top-height,4.5rem)-0.75rem)] lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:bg-page-background',
                // Phone uses MessagesInboxMobileTabs for both inboxes. The
                // sidebar stays for lg+ only.
                // The scope control needs both labels on one line. The space
                // menu alone is narrower; widen it while that control is showing.
                listSpaceSlug && !scopeApplies
                  ? 'hidden lg:block lg:w-56'
                  : 'hidden lg:block lg:w-80',
              )}
            >
              {section === 'messages' &&
              !picking &&
              spaceInbox &&
              scopeApplies ? (
                <div className="mb-3">
                  <MobileMessagesScopeChoice
                    value={messagesScope}
                    onChange={writeMobileMessagesScope}
                    spaceLabel={scopeSpaceLabel}
                    counts={inboxView.scopeCounts}
                  />
                </div>
              ) : null}
              {listSpaceSlug ? (
                <SpaceInboxCategories
                  value={spaceTab}
                  counts={inboxView.tabCounts}
                  onChange={(next) => {
                    setSpaceTab(next);
                    setInboxVisibleCount(INBOX_LIST_PAGE);
                  }}
                />
              ) : (
                <MessagesInboxFilters
                  value={inboxFilter}
                  counts={inboxView.counts}
                  listedCounts={inboxView.listedCounts}
                  onChange={selectInboxFilter}
                />
              )}
            </div>
          ) : null}
          <div
            data-messages-list-frame=""
            className={cn(
              'flex min-h-0 min-w-0 flex-1 flex-col gap-3',
              embedded
                ? 'overflow-hidden'
                : 'overflow-visible lg:overflow-hidden lg:sticky lg:top-[calc(var(--menu-top-height,4.5rem)+0.75rem)]',
            )}
          >
            <div
              className={cn(
                'flex min-h-0 flex-1 flex-col gap-3',
                embedded && 'overflow-hidden',
              )}
            >
              <div className="flex shrink-0 flex-col gap-3">
                {section === 'messages' &&
                !picking &&
                spaceInbox &&
                scopeApplies &&
                (embedded || !isLargeInbox) ? (
                  <MobileMessagesScopeChoice
                    value={messagesScope}
                    onChange={writeMobileMessagesScope}
                    spaceLabel={scopeSpaceLabel}
                    counts={inboxView.scopeCounts}
                  />
                ) : null}
                {section === 'messages' && !picking && !embedded ? (
                  <MessagesInboxMobileTabs
                    value={listSpaceSlug ? spaceTab : mobileTab}
                    counts={inboxView.tabCounts}
                    onChange={(next) => {
                      if (listSpaceSlug) {
                        setSpaceTab(next);
                      } else {
                        setMobileTab(next);
                      }
                      setInboxVisibleCount(INBOX_LIST_PAGE);
                    }}
                  />
                ) : null}
                {newConversation ? (
                  <div className="relative flex items-center gap-2">
                    <label className="relative min-w-0 flex-1 max-sm:hidden">
                      <span className="sr-only">{t('search')}</span>
                      <Search
                        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-neutral-9"
                        strokeWidth={1.5}
                        aria-hidden
                      />
                      <input
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Escape') return;
                          event.stopPropagation();
                        }}
                        placeholder={t('search')}
                        className="h-10 w-full rounded-none border border-border bg-background pr-3 pl-10 text-2 text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:ring-0"
                      />
                    </label>
                    <ExpandableToolbarSearch
                      mobileOnly
                      value={query}
                      onChange={setQuery}
                      placeholder={t('search')}
                      ariaLabel={t('search')}
                    />
                    {section === 'archived' ? null : picking ? (
                      <Button
                        type="button"
                        variant="outline"
                        colorVariant="neutral"
                        className="shrink-0"
                        onClick={exitPicking}
                      >
                        {t('cancelPick')}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        colorVariant="neutral"
                        className="shrink-0 gap-1.5 max-lg:tracking-[0.06em] max-lg:uppercase"
                        disabled={!isMatrixAvailable || people.length < 2}
                        onClick={() => setPicking(true)}
                      >
                        <Users
                          className="size-3.5"
                          strokeWidth={1.5}
                          aria-hidden
                        />
                        {t('groupCall')}
                      </Button>
                    )}
                  </div>
                ) : null}

                {picking && selectedPeople.length > 0 ? (
                  <div
                    className="flex gap-3 overflow-x-auto py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                    aria-label={t('selectedCount', {
                      count: selectedPeople.length,
                    })}
                  >
                    {selectedPeople.map((row) => (
                      <button
                        key={row.person.id}
                        type="button"
                        className="flex w-16 shrink-0 flex-col items-center gap-1 text-center"
                        aria-label={t('removeSelected', { name: row.name })}
                        onClick={() => toggleSelected(row)}
                      >
                        <span className="relative inline-flex">
                          <PersonAvatar
                            size="chat"
                            shape="circle"
                            avatarSrc={row.avatarUrl}
                            userName={row.name}
                            personId={row.person.id}
                          />
                          <span
                            className="absolute -top-0.5 -right-0.5 grid size-4 place-items-center rounded-full bg-foreground text-background"
                            aria-hidden
                          >
                            <X className="size-2.5" strokeWidth={2.5} />
                          </span>
                        </span>
                        <span className="w-full truncate text-1 text-neutral-11">
                          {row.name.split(' ')[0] || row.name}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : null}

                {picking ? (
                  <div className="flex items-center justify-between gap-3">
                    <p className="min-w-0 flex-1 truncate text-1 text-neutral-11">
                      {selectedPeople.length > 0
                        ? t('selectedCount', { count: selectedPeople.length })
                        : t('pickMembers')}
                    </p>
                    <Button
                      type="button"
                      disabled={!canStartGroup}
                      className="shrink-0 gap-1.5"
                      onClick={() => void startGroupChat()}
                    >
                      <Users
                        className="size-3.5"
                        strokeWidth={1.5}
                        aria-hidden
                      />
                      {t('startGroupCall')}
                    </Button>
                  </div>
                ) : null}
              </div>

              {notice ? (
                <p className="text-1 text-error-11" role="alert">
                  {notice}
                </p>
              ) : null}

              {debugRooms ? (
                <div
                  className="overflow-x-auto border border-border bg-muted/30 p-3 text-[11px] leading-4 text-muted-foreground"
                  data-testid="debug-rooms"
                >
                  <p className="mb-2 font-medium text-foreground">
                    debugRooms ({roomDiagnostics.length})
                  </p>
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-border">
                        <th className="py-1 pr-2">reason</th>
                        <th className="py-1 pr-2">cache</th>
                        <th className="py-1 pr-2">membership</th>
                        <th className="py-1 pr-2">type</th>
                        <th className="py-1 pr-2">members</th>
                        <th className="py-1 pr-2">name</th>
                        <th className="py-1">roomId</th>
                      </tr>
                    </thead>
                    <tbody>
                      {roomDiagnostics.map((room) => (
                        <tr
                          key={room.roomId}
                          className="border-b border-border/60"
                        >
                          <td className="py-1 pr-2 whitespace-nowrap">
                            {room.reason}
                          </td>
                          <td className="py-1 pr-2">
                            {room.cached ? 'row' : 'missing'}
                          </td>
                          <td className="py-1 pr-2">{room.membership}</td>
                          <td className="py-1 pr-2">{room.roomType || '—'}</td>
                          <td className="py-1 pr-2 whitespace-nowrap">
                            {room.loadedHumanCount}/{room.summaryJoinedCount} o
                            {room.othersCount}
                            {room.archived ? ' archived' : ''}
                          </td>
                          <td className="py-1 pr-2">{room.name || '—'}</td>
                          <td className="py-1 break-all">{room.roomId}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}

              {!isMatrixAvailable && !isConnecting && !notice ? (
                <p className="text-2 text-muted-foreground">
                  {tChat('matrixUnavailable')}
                </p>
              ) : null}

              <div className="flex min-h-0 flex-1 flex-col gap-3">
                {listLoading || messagesEmptyPending ? (
                  <MemberListSkeleton
                    title={
                      section === 'archived' ? t('tabs.archived') : t('people')
                    }
                    loadingLabel={t('loading')}
                  />
                ) : null}

                {!listLoading &&
                !messagesEmptyPending &&
                section === 'archived' &&
                isMatrixAvailable &&
                people.length === 0 &&
                !searching ? (
                  <p className="text-2 text-muted-foreground">
                    {needle ? t('noMembersMatchSearch') : t('archivedEmpty')}
                  </p>
                ) : null}

                {!listLoading &&
                !messagesEmptyPending &&
                section !== 'archived' &&
                isMatrixAvailable &&
                shownRows.length === 0 &&
                !searching &&
                !(searchFailed && needle) &&
                // Direct/Messages empty is Matrix-driven. Suggestions wait for
                // intelligence so "reach out" does not flash empty then fill.
                (section === 'messages' || home != null) ? (
                  <p className="text-2 text-muted-foreground">
                    {needle
                      ? picking || section === 'messages'
                        ? t('noMembersMatchSearch')
                        : t('noMatches')
                      : showChannelTags &&
                        (listSpaceSlug
                          ? spaceTab !== 'direct'
                          : isLargeInbox
                          ? inboxFilter !== 'direct'
                          : mobileTab !== 'direct')
                      ? t('inbox.empty')
                      : t('empty')}
                  </p>
                ) : null}

                {/* Said whether or not some of the visitor's own
                    conversations match: people are missing either way. */}
                {section !== 'archived' && searchFailed && needle ? (
                  <p className="text-2 text-error-11" role="alert">
                    {t('peopleSearchFailed')}
                  </p>
                ) : null}

                {!listLoading &&
                !messagesEmptyPending &&
                shownRows.length > 0 ? (
                  <MemberList
                    title={listTitle}
                    rows={shownRows}
                    showChannelTags={showChannelTags}
                    personIdToMatrixUserId={personIdToMatrixUserId}
                    locale={locale}
                    justNow={t('justNow')}
                    noMessage={t('noMessage')}
                    archivedLabel={t('tabs.archived')}
                    previewLoading={
                      !initialSyncComplete || channelPreviewsPending
                    }
                    loadingLabel={t('loading')}
                    youLabel={(message) => t('youWrote', { message })}
                    unreadLabel={(count) => t('unread', { count })}
                    selectLabel={(name) => t('selectMember', { name })}
                    picking={picking}
                    selected={selected}
                    activeRoomId={coherenceRoomId}
                    activePersonId={coherencePeerPerson?.id ?? null}
                    openLookup={{
                      rooms: rows,
                      personIdToMatrixUserId,
                      peopleBySub,
                    }}
                    onOpen={(row) => void openMember(row)}
                    scrollRef={inboxListRef}
                    compactScroll={embedded}
                    footer={
                      canLoadMoreInbox ? (
                        <li
                          ref={inboxEndRef}
                          className="h-px w-full list-none"
                          aria-hidden
                        />
                      ) : null
                    }
                  />
                ) : null}

                {moreFailed ? (
                  <div className="flex shrink-0 flex-col items-center gap-2">
                    <p
                      className="text-center text-1 text-error-11"
                      role="alert"
                    >
                      {t('loadMoreFailed')}
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      colorVariant="neutral"
                      disabled={loadingMore}
                      onClick={() => {
                        setMoreFailed(false);
                        void loadMorePeople();
                      }}
                    >
                      {tCommon('loadMore')}
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

const MEMBER_LIST_SKELETON_ROWS = 6;
const INBOX_FILTER_SKELETON_ROWS = 6;

export function MessagesPeopleListSkeleton() {
  const t = useTranslations('Connections');
  return <MemberListSkeleton title={t('people')} loadingLabel={t('loading')} />;
}

/**
 * Full Messages shell while auth / Suspense resolve — filters + list — so the
 * page title does not sit alone on a white canvas for a frame.
 */
export function MessagesInboxShellSkeleton() {
  const t = useTranslations('Connections');
  const loadingLabel = t('loading');
  return (
    <div
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 lg:flex-row lg:items-start lg:gap-6"
      role="status"
      aria-busy="true"
      aria-label={loadingLabel}
      data-testid="messages-inbox-shell-loader"
    >
      <div
        className="hidden w-full shrink-0 overflow-hidden rounded-none border border-border bg-background lg:block lg:w-80"
        aria-hidden
      >
        {Array.from({ length: INBOX_FILTER_SKELETON_ROWS }, (_, index) => (
          <div
            key={index}
            className="flex items-start gap-3 border-b border-border px-4 py-4 last:border-b-0"
          >
            <span className="mt-0.5 size-4 shrink-0 animate-pulse rounded-sm bg-neutral-5" />
            <span className="min-w-0 flex-1">
              <span className="block h-4 w-28 max-w-[70%] animate-pulse rounded-sm bg-neutral-5" />
              <span className="mt-2 block h-3 w-40 max-w-full animate-pulse rounded-sm bg-neutral-5" />
            </span>
          </div>
        ))}
      </div>
      <div className="min-h-0 min-w-0 flex-1">
        <MemberListSkeleton title={t('people')} loadingLabel={loadingLabel} />
      </div>
    </div>
  );
}

function MemberListSkeleton({
  title,
  loadingLabel,
}: {
  title: string;
  loadingLabel: string;
}) {
  return (
    <section
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-none border border-border bg-background"
      role="status"
      aria-busy="true"
      aria-label={loadingLabel}
      data-testid="messages-people-loader"
    >
      <h2 className="shrink-0 border-b border-border px-4 py-3 text-1 tracking-[0.12em] text-neutral-11 uppercase">
        {title}
      </h2>
      <ul className="min-h-0 flex-1 overflow-y-auto" aria-hidden>
        {Array.from({ length: MEMBER_LIST_SKELETON_ROWS }, (_, index) => (
          <li
            key={index}
            className="flex items-center gap-3 border-b border-border px-4 py-3 last:border-b-0"
          >
            <span className="size-10 shrink-0 animate-pulse rounded-full bg-neutral-5" />
            <span className="min-w-0 flex-1">
              <span className="my-0.5 block h-4 w-32 max-w-[60%] animate-pulse rounded-sm bg-neutral-5" />
              <span className="mt-1.5 block h-3 w-40 max-w-full animate-pulse rounded-sm bg-neutral-5" />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const CHANNEL_MARK_ICONS: Partial<Record<InboxChannelKind, typeof Circle>> = {
  space: Circle,
  'space-public': Globe,
  signal: Radio,
  pipeline: KanbanSquare,
  quest: Scroll,
  proposal: FileText,
  context: Compass,
  ecosystem: Target,
  network: Globe2,
};

const SIGNAL_TYPE_KEYS = new Set([
  'Need',
  'Resource',
  'Opportunity',
  'Insight',
  'Tension',
  'Risk',
  'Action',
  'Bug',
  'Impact',
  'Trend',
  'Proposal',
]);

function channelTagKey(kind: InboxChannelKind) {
  switch (kind) {
    case 'dm':
      return 'inbox.tagDm';
    case 'group':
      return 'inbox.tagGroup';
    case 'space':
      return 'inbox.tagSpace';
    case 'space-public':
      return 'inbox.tagSpacePublic';
    case 'signal':
      return 'inbox.tagSignal';
    case 'pipeline':
      return 'inbox.tagPipeline';
    case 'quest':
      return 'inbox.tagQuest';
    case 'proposal':
      return 'inbox.tagProposal';
    case 'context':
      return 'inbox.tagContext';
    case 'ecosystem':
      return 'inbox.tagEcosystem';
    case 'network':
      return 'inbox.tagNetwork';
  }
}

function MemberList({
  title,
  rows,
  personIdToMatrixUserId,
  locale,
  justNow,
  noMessage,
  archivedLabel,
  previewLoading,
  loadingLabel,
  youLabel,
  unreadLabel,
  selectLabel,
  picking,
  selected,
  activeRoomId = null,
  activePersonId = null,
  openLookup,
  onOpen,
  showChannelTags = false,
  scrollRef,
  compactScroll = false,
  footer = null,
}: {
  title: string;
  rows: ConnectionMemberRow[];
  personIdToMatrixUserId: Readonly<Record<number, string>>;
  locale: string;
  justNow: string;
  noMessage: string;
  archivedLabel: string;
  /** Channel history or sync is still filling in — show a skeleton, not "empty". */
  previewLoading: boolean;
  loadingLabel: string;
  youLabel: (message: string) => string;
  unreadLabel: (count: number) => string;
  selectLabel: (name: string) => string;
  picking: boolean;
  selected: Set<number>;
  activeRoomId?: string | null;
  activePersonId?: number | null;
  openLookup?: Parameters<typeof listedConversationIsOpen>[2];
  onOpen: (row: ConnectionMemberRow) => void;
  showChannelTags?: boolean;
  /** Scrollport for the conversation rows. The title stays fixed above it. */
  scrollRef?: Ref<HTMLUListElement>;
  /** Always scroll inside the list (narrow panel), not only at `lg`. */
  compactScroll?: boolean;
  footer?: ReactNode;
}) {
  const tInbox = useTranslations('Connections');
  const tTypes = useTranslations('CoherenceTab.types');
  const chainScroll = useChainScrollAtEdge();
  const setListRef = useCallback(
    (node: HTMLUListElement | null) => {
      chainScroll(node);
      if (typeof scrollRef === 'function') scrollRef(node);
      else if (scrollRef) scrollRef.current = node;
    },
    [chainScroll, scrollRef],
  );
  return (
    <section
      className={cn(
        'flex min-h-0 flex-1 flex-col rounded-none border border-border bg-background',
        compactScroll
          ? 'overflow-hidden'
          : 'overflow-visible lg:overflow-hidden',
      )}
    >
      <h2 className="shrink-0 border-b border-border px-4 py-3 text-1 tracking-[0.12em] text-neutral-11 uppercase">
        {title}
      </h2>
      <ul
        ref={setListRef}
        className={cn(
          'narrow-scrollbar min-h-0 flex-1',
          compactScroll
            ? 'overflow-y-auto overscroll-contain'
            : 'overflow-visible lg:overflow-y-auto lg:overscroll-contain',
        )}
      >
        {rows.map((row) => {
          const previewText = previewForInboxDisplay(row.preview);
          const loadingPreview =
            previewLoading &&
            Boolean(row.roomId) &&
            !previewText &&
            row.lastTs != null;
          const preview = previewText
            ? row.mine
              ? youLabel(previewText)
              : row.senderName
              ? tInbox('theyWrote', {
                  name: row.senderName,
                  message: previewText,
                })
              : previewText
            : noMessage;
          const when = row.lastTs
            ? formatWhen(row.lastTs, locale, justNow)
            : '';
          const checked = selected.has(row.person.id);
          const active =
            !picking &&
            listedConversationIsOpen(
              row,
              { roomId: activeRoomId, personId: activePersonId },
              openLookup,
            );
          const ChannelIcon = row.inbox
            ? CHANNEL_MARK_ICONS[row.inbox.kind]
            : undefined;
          const contextHref =
            showChannelTags && !picking && ChannelIcon
              ? inboxContextHref(locale, row.inbox)
              : null;
          const signalType =
            row.inbox?.signalType && SIGNAL_TYPE_KEYS.has(row.inbox.signalType)
              ? tTypes(row.inbox.signalType as 'Need')
              : row.inbox?.signalType ?? null;
          const context =
            showChannelTags && row.inbox
              ? inboxContextLine(row.inbox, signalType)
              : null;
          return (
            <li
              key={row.roomId ?? row.person.id}
              data-active-conversation={active ? 'true' : undefined}
              className="relative border-b border-border last:border-b-0"
            >
              <button
                type="button"
                onClick={() => onOpen(row)}
                aria-pressed={picking ? checked : undefined}
                aria-current={active ? 'true' : undefined}
                aria-label={picking ? selectLabel(row.name) : undefined}
                data-active={active ? 'true' : undefined}
                className={cn(
                  'group/row flex w-full min-w-0 items-center gap-3 px-4 py-3 text-left hover:bg-accent-2',
                  active && 'bg-accent-2',
                  picking && checked && 'bg-accent-2/60',
                )}
              >
                {picking ? (
                  <span
                    role="presentation"
                    className={cn(
                      'grid size-5 shrink-0 place-items-center rounded-full border border-neutral-8',
                      checked && 'border-foreground bg-foreground',
                    )}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      onOpen(row);
                    }}
                  >
                    {checked ? (
                      <span className="size-2 rounded-full bg-background" />
                    ) : null}
                  </span>
                ) : null}
                {showChannelTags && ChannelIcon ? (
                  <span className="relative size-10 shrink-0">
                    <span className="grid size-full place-items-center overflow-hidden rounded-full border border-border bg-background text-foreground">
                      {row.inbox?.kind === 'network' ? (
                        <MemberHomeMark className="h-6 w-6" />
                      ) : row.logoUrl?.trim() ? (
                        <Image
                          className="aspect-square h-full w-full object-cover"
                          width={40}
                          height={40}
                          src={row.logoUrl.trim()}
                          alt=""
                          aria-hidden
                        />
                      ) : ChannelIcon ? (
                        // Channel mark while the space logo is missing or still
                        // catching up — never the legacy Hypha placeholder.
                        <ChannelIcon
                          className="size-5 text-muted-foreground"
                          strokeWidth={1.5}
                          aria-hidden
                        />
                      ) : (
                        <span
                          className="block size-full bg-neutral-5"
                          aria-hidden
                        />
                      )}
                    </span>
                    {contextHref ? (
                      <span className="pointer-events-none absolute top-0 right-0 grid size-3.5 place-items-center rounded-bl-md bg-background text-foreground">
                        <ArrowUpRight
                          className="size-2.5"
                          strokeWidth={1.75}
                          aria-hidden
                        />
                      </span>
                    ) : null}
                  </span>
                ) : row.faces && row.faces.length > 0 ? (
                  <GroupFaces faces={row.faces} />
                ) : (
                  <PersonAvatar
                    size="chat"
                    shape="circle"
                    avatarSrc={row.avatarUrl}
                    userName={row.name}
                    personId={row.person.id}
                    matrixUserId={
                      personIdToMatrixUserId[row.person.id] ??
                      openLookup?.rooms?.find(
                        (room) => room.roomId === row.roomId,
                      )?.otherUserId ??
                      undefined
                    }
                  />
                )}
                <span className="min-w-0 flex-1 pr-2">
                  <span className="flex items-baseline justify-between gap-3">
                    {row.titlePending ? (
                      <span
                        role="status"
                        aria-busy="true"
                        aria-label={loadingLabel}
                        className="my-0.5 block h-4 w-32 max-w-[60%] animate-pulse rounded-sm bg-neutral-5"
                      />
                    ) : (
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className={cn(
                            'min-w-0 truncate text-2 text-foreground',
                            row.unread > 0 && 'font-semibold',
                          )}
                        >
                          {row.name}
                        </span>
                        {row.archived ? (
                          <Badge
                            variant="outline"
                            colorVariant="neutral"
                            size={1}
                            className="shrink-0"
                            data-testid="archived-conversation-badge"
                          >
                            {archivedLabel}
                          </Badge>
                        ) : null}
                      </span>
                    )}
                    {when ? (
                      <span className="shrink-0 text-1 text-muted-foreground">
                        {when}
                      </span>
                    ) : null}
                  </span>
                  {showChannelTags && row.inbox ? (
                    <span className="mt-1.5 flex min-w-0 items-center gap-2">
                      <span className="inline-flex shrink-0 items-center gap-1 border border-border px-1.5 py-0.5 text-1 leading-none text-foreground">
                        {ChannelIcon ? (
                          <ChannelIcon
                            className="size-3 shrink-0"
                            strokeWidth={1.5}
                            aria-hidden
                          />
                        ) : null}
                        {tInbox(channelTagKey(row.inbox.kind))}
                      </span>
                      {context ? (
                        <span className="min-w-0 truncate text-1 text-muted-foreground">
                          {context}
                        </span>
                      ) : null}
                    </span>
                  ) : null}
                  <span className="mt-0.5 flex items-center justify-between gap-3">
                    {loadingPreview ? (
                      <span
                        role="status"
                        aria-busy="true"
                        aria-label={loadingLabel}
                        className="my-0.5 block h-3 w-40 max-w-full animate-pulse rounded-sm bg-neutral-5"
                      />
                    ) : (
                      <span className="min-w-0 flex-1 truncate text-1 text-muted-foreground">
                        {preview}
                      </span>
                    )}
                    {row.unread > 0 ? (
                      <span
                        className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-foreground px-1.5 text-[10px] leading-none text-background"
                        aria-label={unreadLabel(row.unread)}
                      >
                        {row.unread > 99 ? '99+' : row.unread}
                      </span>
                    ) : null}
                  </span>
                </span>
              </button>
              {contextHref && ChannelIcon ? (
                <Link
                  href={contextHref}
                  scroll={false}
                  aria-label={tInbox('inbox.openContext', { name: row.name })}
                  className="absolute top-1/2 left-4 z-10 size-10 -translate-y-1/2 focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                />
              ) : null}
            </li>
          );
        })}
        {footer}
      </ul>
    </section>
  );
}
