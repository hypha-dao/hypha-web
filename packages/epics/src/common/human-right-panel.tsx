'use client';

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { toCallBackgroundEffectControl } from './human-chat-panel/human-chat-panel-call-background-effect-menu';
import { toCallCameraDeviceControl } from './human-chat-panel/human-chat-panel-call-camera-menu';
import {
  toCallMicrophoneDeviceControl,
  toCallSpeakerDeviceControl,
} from './human-chat-panel/human-chat-panel-call-audio-device-menu';
import {
  ClientEvent,
  MatrixEventEvent,
  RoomStateEvent,
  UserEvent,
  type MatrixClient,
  type MatrixEvent,
  type Room,
} from 'matrix-js-sdk';
import { useFormatter, useTimeZone, useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  SidebarHeader,
  SidebarContent,
  SidebarFooter,
  useSidebar,
  Skeleton,
  useIsMobile,
  usePrefersCoarsePointer,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { useAuthentication } from '@hypha-platform/authentication';
import useSWR from 'swr';
import {
  HYPHA_ROOM_TYPES,
  acceptEnsuredPublicRoomId,
  isSpacePublicRoomType,
  useMatrix,
  waitForAcceptedPublicRoomId,
  useCoherenceMutationsWeb2Rsc,
  useDeals,
  useEnsureDealRoom,
  useEnsureQuestRoom,
  parseQuestDraftChatSlug,
  useHookRegistry,
  useJwt,
  useMatrixUserIdsByPrivySubs,
  useMatrixUserIdsByPersonIds,
  useMe,
  usePeopleBySubs,
  useOrganisationSpacesBySingleSlug,
  useSpaceBySlug,
  useSpaceMutationsWeb2Rsc,
  useSpacesBySlugs,
  Message,
  firstLineForReplyPreview,
  stripMatrixReplyFallback,
  RoomEvent,
  EventType,
  MatrixUploadTimeoutError,
  SendMessageCancelledError,
  SendMessagePartialFailureError,
  isMatrixRateLimitedError,
  getMessageReplaceTargetEventId,
  isRedactedRoomMessageEvent,
  type MessageReaction,
  type Person,
  isArchivedGroupRoom,
  looksLikeTechnicalSpaceMemoryName,
  type SignalTeamNotice,
  requestRemoteGroupCallLeave,
  calledSpecialistIds,
  applySignalCreatorToChatAuthor,
  isSignalDescriptionAnchorMessage,
  usePersonById,
  headingForSectionKey,
  QUEST_HELPER_AUTHOR_ID,
  QUEST_HELPER_NAME,
  MatrixRoomMembersOnlyError,
} from '@hypha-platform/core/client';
import {
  isChatPanelAudioFile,
  isChatPanelVideoFile,
} from './human-chat-panel/chat-panel-media-types';
import { matrixMemberAvatarSquare } from './human-chat-panel/matrix-member-avatar';
import { resolvePanelCallSpaceSlug } from './human-chat-panel/resolve-panel-call-space-slug';
import { UseMembers } from '../spaces';
import { useSpaceMembersAndDelegates } from '../spaces/hooks/use-space-members-and-delegates';
import {
  UserSpaceState,
  useUserSpaceState,
} from '../spaces/hooks/use-user-space-state.web3.rpc';
import { useSpaceDiscoverability } from '../spaces/hooks/use-space-discoverability';
import {
  checkAccess,
  canInteractInSpace,
} from '../spaces/utils/transparency-access';
import { SpaceAccessDenied } from '../spaces/components/space-access-denied';
import { resolveSpaceDisplayLogoUrl } from '../spaces/utils/resolve-space-display-logo-url';
import { OptimizedAvatarImage } from './optimized-avatar-image';
import { useMemberIntelligence } from './member-intelligence-swr';
import { Empty } from './empty';
import { notifyConversationUnreadChanged } from '../people/components/conversation-unread-event';
import {
  rememberPersonDirectRoom,
  rememberSignalThreadRooms,
} from '../people/components/member-connections';
import {
  openOrEnsurePersonRoom,
  OpenPersonRoomFailure,
} from '../people/components/open-person-room';
import { getRootSpace } from './get-root-space';

import {
  HumanChatPanelHeader,
  HumanChatPanelGroupMenu,
  HumanChatPanelLoader,
  HumanChatPanelMessages,
  HumanChatPanelChatBar,
  HumanChatPanelErrorBoundary,
  HumanChatPanelTabs,
  HumanChatPanelMembers,
  HumanChatPanelMentionTab,
  HumanChatPanelCallToolbar,
  HumanChatPanelCallBanner,
  HumanChatPanelCallJoinStrip,
  HumanChatPanelConnectionBanner,
  HumanChatPanelCallStage,
  HumanChatPanelScreenshareTakeoverDialog,
  type ChatDraftAttachment,
  type ChatMentionAgentIcon,
  type ChatMentionCandidate,
  type ChatPanelAttachmentMedia,
} from './human-chat-panel';
import { HumanChatPanelTypingIndicator } from './human-chat-panel/human-chat-panel-typing-indicator';
import {
  isSignalCallThread,
  isSignalThreadJoin,
} from './human-chat-panel/signal-thread-join';
import {
  openSignalRoom,
  openSignalThreadRoom,
} from './human-chat-panel/signal-room';
import { useChatRoomTyping } from './human-chat-panel/use-chat-room-typing';
import type { ChatPanelTab } from './human-chat-panel';
import { useQuestHelperEnabled } from './action-capabilities';
import { useHumanChatPanel } from './human-chat-panel-context';
import { planQuestChannelJoin } from './quest-channel-join';
import {
  applyConversationRoomTitle,
  MyConnections,
} from '../people/components/my-connections';
import { GroupFaces } from '../people/components/group-faces';
import type { GroupFace } from '../people/components/member-connections';
import { PersonAvatar } from '../people/components/person-avatar';
import { MemberHomeMark } from '../people/components/member-home-mark';
import {
  chatRoomAliasLocalpart,
  computeAggregateUnreadMentionCount,
  computeHumanChatUnreadState,
  ECOSYSTEM_CHAT_ALIAS_PREFIX,
  findJoinedRoomIdByAliasLocalpart,
  PUBLIC_CHAT_ALIAS_PREFIX,
  unreadNotificationBadgeForRoom,
} from './human-chat-panel/matrix-chat-unread';
import {
  isHyphaBotMatrixIdentity,
  looksLikePlaceholderMemberLabel,
  looksLikeTechnicalMatrixDisplayName,
  matrixMemberDisplayLabel,
  matrixUserIdToCanonicalPrivySub,
  pickUserVisibleMemberLabel,
  shortenMatrixIdForDisplay,
  uniqueCanonicalPrivySubsFromMxids,
  visibleMatrixMemberName,
} from './human-chat-panel/matrix-room-member-display';
import { useTimelinePeople } from './human-chat-panel/use-timeline-people';
import type { Locale } from '@hypha-platform/i18n';
import { getActiveTabFromPath } from './get-active-tab-from-path';
import { buildDialogHref } from '../notifications/dialog-url';
import {
  ChatPanelInputsProvider,
  chatLocationSignalSlug,
  chatLocationSpaceSlug,
  isChatCoherenceBoard,
  isChatMessagesPage,
  isChatNetworkPage,
  isChatNetworkShell,
  resolveChatPanelCapabilities,
  useChatPanelInputs,
  type ChatPanelInputs,
} from './chat-panel-inputs';
import {
  shouldDelaySpaceSignalReset,
  shouldPreserveDirectMessageOnSpaceLeave,
} from './human-chat-route-transition';
import { useCallJoinChime } from './human-chat-panel/use-call-join-chime';
import { useCallJoinInvitation } from './human-chat-panel/use-call-join-invitation';
import { HumanChatPanelCallJoinInvitation } from './human-chat-panel/human-chat-panel-call-join-invitation';
import { shouldShowCallScaleWarning } from './human-chat-panel/call-scale-warning';
import { resolveSignalDeepLinkWithRetry } from './human-chat-panel/resolve-signal-deep-link';
import { openSignalThreadSlug } from './signal-page-slug';
import {
  useCallMembershipRegistry,
  type CallElsewhereEntry,
} from './human-chat-panel/use-call-membership-registry';
import { HumanChatPanelElsewhereCallIndicator } from './human-chat-panel/human-chat-panel-elsewhere-call-indicator';
import { getCoherenceBySlug } from '@hypha-platform/core/coherence/server/web3';
import { SpaceContextSidePanel } from '../space-context/components/space-context-chat-panel';
import { useSpaceContextSectionAgent } from '../space-context/hooks/use-space-context-section-agent';
import { SpaceQuestSidePanel } from '../space-quests/components/space-quest-chat-panel';
import {
  QuestDiscussionHelper,
  appendQuestHelperMessages,
  questHelperTimelineRows,
  type QuestHelperThread,
} from '../space-quests/components/quest-discussion-helper';
import {
  QUEST_HELPER_MENTION_ID,
  withQuestHelperMention,
} from '../space-quests/utils/quest-helper-mention';
import { AgentMentionLabelProvider } from './human-chat-panel/agent-mention-label-context';
import { matrixRoomShortLabel } from './human-chat-panel/matrix-chat-unread';
import {
  dmOtherHumanMembers,
  dmPeerMatrixUserId,
  messageIsReadByPeer,
  peerReadUpToEventId,
} from './human-chat-panel/matrix-chat-receipts';
import { isPeopleGroupChatRoom } from './human-chat-panel/people-group-room';
import { messagesChannelGlyph } from './human-chat-panel/messages-channel-glyph';
import { chatHeaderSpaceName } from './human-chat-panel/chat-header-space-name';
import { peerLastSeenFormatParts } from './human-chat-panel/format-peer-last-seen';
import {
  peerLastSeenLine,
  readMemberPresenceDetail,
  type MemberPresenceDetail,
} from '../people/components/member-presence';
import {
  replaceMxidsWithComposerMentionTokens,
  replaceMxidsWithVisibleMentionLabels,
  sanitizeMentionDisplayLabel,
  wireComposerPlainForMatrixSend,
} from './human-chat-panel/human-chat-display-mention';
import { setSignalSearchParam } from './human-chat-panel/human-chat-message-link';
import {
  channelSyncsSignalQuery,
  readLiveSignalSlugFromUrl,
  pickSignalDeepLinkTarget,
  shouldWriteOpenChatToSignalUrl,
} from '../coherence/lib/signal-deep-link-dom';
import { useGlobalCallDock } from './global-call-dock-api';
import { useScreenshareTabAudioPrompt } from './human-chat-panel/use-screenshare-tab-audio-prompt';
import {
  inviteMatrixAgentIfNeeded,
  requestMatrixAgentReply,
  matrixAgentSkills,
  withMatrixAgentMention,
} from './human-chat-panel/matrix-agent-mention';
import {
  buildSpaceRosterMentionCandidates,
  mentionCandidatesForPersonTeam,
} from './human-chat-panel/build-space-roster-mention-candidates';
import {
  dealChatTeamPersonIds,
  pipelineDealLookupSpaceSlug,
} from '../pipeline/lib/deal-detail-chat';
import {
  directConversationEmptyWelcomeKey,
  directConversationWelcomeName,
} from './human-chat-panel/direct-conversation-welcome';
import {
  callAppliesToCurrentChatRoom as chatRoomOwnsCallSession,
  hasHumanTimelineMessages,
  matchedDirectRoomId,
  PersonPanelCallAborted,
  personPanelCallSelectionMatches,
  personPanelCallSelectionOf,
  planPersonPanelCall,
  runPersonPanelCallPlan,
  shouldLeaveCallOnPersonPanelRefuse,
  shouldRefusePersonPanelCall,
} from './human-chat-panel/person-panel-call';
import {
  assertEnsuredSignalCallRoom,
  planSignalThreadCall,
  runSignalThreadCallPlan,
  showSignalCallToolbar,
  signalCallChromeAllowed,
  SignalThreadCallAborted,
  shareSignalRoomRequest,
  signalCallRoomIsOwned,
} from './human-chat-panel/signal-thread-call';
import {
  coherenceJoinTargetKey,
  shouldResetCoherenceTimeline,
  shouldRestartCoherenceJoin,
} from './human-chat-panel/coherence-join-target';
import {
  keepVisibleMemberLabel,
  shouldRefreshMemberLabelsAfterIdle,
} from './human-chat-panel/member-label-refresh';
import {
  dedupeTimelineMessages,
  mergeTimelineForPersistence,
  timelineMessagesForPersistence,
} from './human-chat-panel/timeline-message-dedupe';
import {
  asTimelineDate,
  sortMessagesChronologically,
  upsertTimelineMessages,
} from './human-chat-panel/human-chat-timeline-order';

function personRosterLabel(
  p: {
    name?: string | null;
    surname?: string | null;
    nickname?: string | null;
  },
  unknownLabel: string,
): string {
  const full = [p.name, p.surname].filter(Boolean).join(' ').trim();
  if (full) return full;
  if (p.nickname?.trim()) return p.nickname.trim();
  return unknownLabel;
}

function disposeDraftAttachmentUrls(drafts: ChatDraftAttachment[]) {
  for (const a of drafts) {
    if (a.previewUrl?.startsWith('blob:')) {
      URL.revokeObjectURL(a.previewUrl);
    }
  }
}

/** Live URL query — `useSearchParams()` can lag behind `history.replaceState`. */
function readLiveSearchParam(key: string): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get(key)?.trim() ?? null;
}

function readSignalDeepLinkSlug(
  searchParams: ReturnType<typeof useSearchParams> | null,
): string | null {
  if (typeof window !== 'undefined') {
    return readLiveSignalSlugFromUrl();
  }
  return searchParams?.get('signal')?.trim() ?? null;
}

function resolveCallRecordingRoomTitle(
  client: ReturnType<typeof useMatrix>['client'],
  roomId: string | null | undefined,
  spaceTitle?: string | null,
): string | undefined {
  const rid = roomId?.trim();
  if (client && rid) {
    const room = client.getRoom(rid);
    if (room) {
      const label = matrixRoomShortLabel(room).trim();
      if (label && !looksLikeTechnicalSpaceMemoryName(label)) {
        return label;
      }
    }
  }
  const title = spaceTitle?.trim();
  if (title && !looksLikeTechnicalSpaceMemoryName(title)) {
    return title;
  }
  return undefined;
}

/** Sanitized labels shared by multiple members need a disambiguated composer token + map key. */
function computeDuplicateSanitizedDisplayKeys(
  mentionLabelByUserId: ReadonlyMap<string, string>,
): Set<string> {
  const counts = new Map<string, number>();
  for (const label of mentionLabelByUserId.values()) {
    const k = sanitizeMentionDisplayLabel(label);
    if (!k) continue;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const dup = new Set<string>();
  for (const [k, n] of counts) {
    if (n > 1) dup.add(k);
  }
  return dup;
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
    stem.length <= 26 ? stem : `${stem.slice(0, 12)}…${stem.slice(-8)}`;
  key = sanitizeMentionDisplayLabel(`${displayLabel} (${short})`);
  if (!key) return sanitizeMentionDisplayLabel(userId);
  return key;
}

type UIMessage = {
  id: string;
  role: 'user' | 'member';
  /** True for non-Matrix rows (e.g. welcome); disables reply/reactions. */
  isSynthetic?: boolean;
  /**
   * False while Matrix still holds a local echo / failed send. Omitted on
   * synthetic rows. Receipt ticks require this to be true (or omitted).
   */
  sendAcknowledged?: boolean;
  /** Optimistic row while uploads run (cleared when send completes or fails). */
  sendPending?: {
    attachmentCount: number;
    captionPreview: string;
    uploadedCount?: number;
  };
  parts?: Array<
    { type: 'text'; text: string } | { type: string; [k: string]: unknown }
  >;
  /** Matrix file/image attachment (timeline); first slot when `mediaSlots` is set. */
  media?: ChatPanelAttachmentMedia;
  /** All attachment slots for one Matrix message (bundle). */
  mediaSlots?: ChatPanelAttachmentMedia[];
  senderName?: string;
  avatarUrl?: string;
  /** Matrix event time (origin_server_ts), for header timestamp */
  timestamp?: Date;
  /** True when the Matrix root was edited (`m.replace`). */
  edited?: boolean;
  /** MSC3952 intentional mentions on this event (`m.mentions.user_ids`). */
  mentionedUserIds?: string[];
  /** Matrix custom HTML for visible body (when sent with formatting). */
  formattedContentHtml?: string;
  /** MXID of the message author (for reply target resolution). */
  senderMatrixId?: string;
  /** Specialist who answered an @AI Agents mention. */
  agentSpecialistId?: string;
  reactions?: Array<{
    emoji: string;
    count: number;
    includesCurrentUser?: boolean;
    reactorUserIds?: string[];
  }>;
  replyTo?: {
    /** Matrix event id of the quoted message (scroll target). */
    eventId?: string;
    authorLabel: string;
    excerpt?: string;
    /** Quoted author MXID when known (for label refresh). */
    sourceUserId?: string;
    /** Matrix avatar thumbnail for reply header */
    authorAvatarUrl?: string;
  };
};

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
  /** Editing a bundled / media Matrix message (caption + attachments). */
  editMediaMode?: boolean;
};

const ROOM_STORAGE_KEY = 'hypha-chat-room-';
/** Marks the dashboard network room in `joinedRef` without matching any space slug. */
const NETWORK_JOINED_SENTINEL = '__hypha_network__';

const SESSION_ROOM_TO_SPACE_PREFIX = 'hypha-room-to-space-';
const SESSION_ROOM_TO_COHERENCE_SLUG_PREFIX = 'hypha-room-to-coherence-slug-';
const SESSION_ROOM_TO_COHERENCE_TITLE_PREFIX = 'hypha-room-to-coherence-title-';
const SESSION_ROOM_TO_COHERENCE_SPACE_PREFIX = 'hypha-room-to-coherence-space-';
const COHERENCE_ROOM_REVERSE_PREFIX = 'hypha-room-id-to-coherence-';
const CHAT_HISTORY_SESSION_PREFIX = 'hypha-chat-history-v1-';
const CHAT_REDACTED_SESSION_PREFIX = 'hypha-chat-redacted-v1-';
const CHAT_HISTORY_MAX_ITEMS = 250;
/** Messages mounted when a conversation opens. The rest stay behind "load older". */
const OPEN_THREAD_TAIL = 16;
const CHAT_COMPOSER_DRAFT_PREFIX = 'hypha-chat-composer-draft-v1-';
const CHAT_COMPOSER_DRAFT_MAX = 8000;
const SIGNAL_TEAM_EVENT_BODY_MARKER = '[hypha:signal-team]';
const SIGNAL_TEAM_REQUEST_EVENT_BODY_MARKER = '[hypha:signal-team-request]';

function toUserFriendlySignalSystemBody(body: string): string {
  const trimmed = body.trim();
  const withoutMarker = trimmed
    .replace(SIGNAL_TEAM_EVENT_BODY_MARKER, '')
    .replace(SIGNAL_TEAM_REQUEST_EVENT_BODY_MARKER, '')
    .trim();
  if (!withoutMarker) return 'Signal team updated';
  if (withoutMarker === 'signal team members updated') {
    return 'Signal team updated';
  }
  if (withoutMarker === 'signal team access requested') {
    return 'Signal team access requested';
  }
  if (withoutMarker === 'signal team access approved') {
    return 'Signal team access approved';
  }
  return withoutMarker;
}

type SignalTeamNoticeFormatter = (notice: SignalTeamNotice) => string;

function formatMatrixUserIdForSignalNotice(userId: string): string {
  const trimmed = userId.trim();
  return trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
}

function createSignalTeamNoticeFormatter(
  t: (key: string, values?: Record<string, string>) => string,
): SignalTeamNoticeFormatter {
  return (notice) => {
    switch (notice.kind) {
      case 'access_requested':
        return t('signalTeamAccessRequested');
      case 'access_approved':
        return t('signalTeamAccessApproved');
      case 'members_updated':
        return t('signalTeamUpdated');
      case 'updated': {
        const added = notice.addedMemberMatrixUserIds.map(
          formatMatrixUserIdForSignalNotice,
        );
        const removed = notice.removedMemberMatrixUserIds.map(
          formatMatrixUserIdForSignalNotice,
        );
        const parts: string[] = [];
        if (added.length > 0) {
          parts.push(
            t('signalTeamAddedMembers', { members: added.join(', ') }),
          );
        }
        if (removed.length > 0) {
          parts.push(
            t('signalTeamRemovedMembers', { members: removed.join(', ') }),
          );
        }
        if (parts.length === 0) return t('signalTeamUpdated');
        return `${t('signalTeamUpdated')}: ${parts.join('; ')}`;
      }
    }
  };
}

type PersistedUIMessage = Omit<UIMessage, 'timestamp'> & {
  timestamp?: string;
};

function readRedactedChatIds(roomId: string): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.sessionStorage.getItem(
      `${CHAT_REDACTED_SESSION_PREFIX}${roomId}`,
    );
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed.filter(
        (id): id is string => typeof id === 'string' && id.length > 0,
      ),
    );
  } catch {
    return new Set();
  }
}

function rememberRedactedChatMessage(roomId: string, messageId: string): void {
  const id = messageId.trim();
  if (typeof window === 'undefined' || !id) return;
  try {
    const ids = readRedactedChatIds(roomId);
    ids.add(id);
    window.sessionStorage.setItem(
      `${CHAT_REDACTED_SESSION_PREFIX}${roomId}`,
      JSON.stringify([...ids].slice(-500)),
    );
  } catch {
    // ignore
  }
}

function forgetRedactedChatMessage(roomId: string, messageId: string): void {
  const id = messageId.trim();
  if (typeof window === 'undefined' || !id) return;
  try {
    const ids = readRedactedChatIds(roomId);
    if (!ids.delete(id)) return;
    const key = `${CHAT_REDACTED_SESSION_PREFIX}${roomId}`;
    if (ids.size === 0) {
      window.sessionStorage.removeItem(key);
      return;
    }
    window.sessionStorage.setItem(key, JSON.stringify([...ids]));
  } catch {
    // ignore
  }
}

function withoutRedactedMessages(
  roomId: string,
  messages: UIMessage[],
): UIMessage[] {
  const redacted = readRedactedChatIds(roomId);
  if (redacted.size === 0) return messages;
  return messages.filter((message) => !redacted.has(message.id));
}

function readPersistedChatHistory(roomId: string): UIMessage[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(
      `${CHAT_HISTORY_SESSION_PREFIX}${roomId}`,
    );
    if (!raw) return [];
    const parsed = JSON.parse(raw) as PersistedUIMessage[];
    if (!Array.isArray(parsed)) return [];
    return withoutRedactedMessages(
      roomId,
      dedupeTimelineMessages(
        parsed.slice(-CHAT_HISTORY_MAX_ITEMS).map((m) => ({
          ...m,
          timestamp: m.timestamp ? new Date(m.timestamp) : undefined,
        })),
      ),
    );
  } catch {
    return [];
  }
}

function writePersistedChatHistory(
  roomId: string,
  messages: UIMessage[],
): void {
  if (typeof window === 'undefined') return;
  try {
    if (messages.length === 0) {
      const existing = window.sessionStorage.getItem(
        `${CHAT_HISTORY_SESSION_PREFIX}${roomId}`,
      );
      if (existing && existing !== '[]') return;
    }
    const incoming = withoutRedactedMessages(
      roomId,
      timelineMessagesForPersistence(messages),
    );
    // Echoes alone must not wipe a good transcript from the last visit.
    if (incoming.length === 0) {
      if (messages.length > 0) return;
    }
    // The open path only keeps a screenful in React state. Merge so that
    // short list does not erase older messages already stored for this room.
    // The same event id keeps the Matrix copy, so a removed caption is not
    // restored from the cache.
    const stored = readPersistedChatHistory(roomId);
    const safe =
      stored.length > 0
        ? timelineMessagesForPersistence(
            sortMessagesChronologically(
              mergeTimelineForPersistence(incoming, stored),
            ),
          )
        : incoming;
    const payload: PersistedUIMessage[] = safe
      .slice(-CHAT_HISTORY_MAX_ITEMS)
      .map((m) => ({
        ...m,
        timestamp: asTimelineDate(m.timestamp)?.toISOString(),
      }));
    window.sessionStorage.setItem(
      `${CHAT_HISTORY_SESSION_PREFIX}${roomId}`,
      JSON.stringify(payload),
    );
  } catch {
    // ignore
  }
}

/** Write a transcript after a confirmed redaction, including an empty one. */
function commitStoredChatHistory(roomId: string, messages: UIMessage[]): void {
  if (typeof window === 'undefined') return;
  try {
    const safe = timelineMessagesForPersistence(
      sortMessagesChronologically(dedupeTimelineMessages(messages)),
    );
    const payload: PersistedUIMessage[] = safe
      .slice(-CHAT_HISTORY_MAX_ITEMS)
      .map((message) => ({
        ...message,
        timestamp: asTimelineDate(message.timestamp)?.toISOString(),
      }));
    window.sessionStorage.setItem(
      `${CHAT_HISTORY_SESSION_PREFIX}${roomId}`,
      JSON.stringify(payload),
    );
  } catch {
    // ignore
  }
}

function readComposerDraft(roomId: string): string {
  if (typeof window === 'undefined') return '';
  try {
    return (
      window.sessionStorage.getItem(`${CHAT_COMPOSER_DRAFT_PREFIX}${roomId}`) ??
      ''
    );
  } catch {
    return '';
  }
}

function writeComposerDraft(roomId: string, text: string): void {
  if (typeof window === 'undefined') return;
  try {
    const key = `${CHAT_COMPOSER_DRAFT_PREFIX}${roomId}`;
    const clipped = text.slice(0, CHAT_COMPOSER_DRAFT_MAX);
    if (!clipped.trim()) {
      window.sessionStorage.removeItem(key);
      return;
    }
    window.sessionStorage.setItem(key, clipped);
  } catch {
    // ignore
  }
}

function clearComposerDraft(roomId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(`${CHAT_COMPOSER_DRAFT_PREFIX}${roomId}`);
  } catch {
    // ignore
  }
}

/** Reverse map for navigating from Matrix room id → DHO space slug (localStorage). */
function readRoomIdToSpaceSlugFromStorage(): Map<string, string> {
  const m = new Map<string, string>();
  if (typeof window === 'undefined') return m;
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key?.startsWith(ROOM_STORAGE_KEY)) continue;
      const slug = key.slice(ROOM_STORAGE_KEY.length);
      if (!slug) continue;
      const rid = window.localStorage.getItem(key)?.trim();
      if (rid) m.set(rid, slug);
    }
  } catch {
    // ignore
  }
  return m;
}

function rememberRoomToSpaceSlugSession(roomId: string, slug: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      `${SESSION_ROOM_TO_SPACE_PREFIX}${roomId}`,
      slug,
    );
  } catch {
    // ignore
  }
}

function rememberRoomToCoherenceSession(
  roomId: string,
  slug: string,
  title?: string | null,
  spaceSlug?: string | null,
): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      `${SESSION_ROOM_TO_COHERENCE_SLUG_PREFIX}${roomId}`,
      slug,
    );
    if (title?.trim()) {
      window.sessionStorage.setItem(
        `${SESSION_ROOM_TO_COHERENCE_TITLE_PREFIX}${roomId}`,
        title.trim(),
      );
    }
    if (spaceSlug?.trim()) {
      window.sessionStorage.setItem(
        `${SESSION_ROOM_TO_COHERENCE_SPACE_PREFIX}${roomId}`,
        spaceSlug.trim(),
      );
    }
    window.localStorage.setItem(
      `${COHERENCE_ROOM_REVERSE_PREFIX}${roomId}`,
      JSON.stringify({
        slug,
        title: title?.trim() || null,
        spaceSlug: spaceSlug?.trim() || null,
      }),
    );
  } catch {
    // ignore
  }
}

function readRoomToCoherenceSession(roomId: string): {
  slug: string | null;
  title: string | null;
  spaceSlug: string | null;
} {
  if (typeof window === 'undefined') {
    return { slug: null, title: null, spaceSlug: null };
  }
  try {
    const slug = window.sessionStorage
      .getItem(`${SESSION_ROOM_TO_COHERENCE_SLUG_PREFIX}${roomId}`)
      ?.trim();
    const title = window.sessionStorage
      .getItem(`${SESSION_ROOM_TO_COHERENCE_TITLE_PREFIX}${roomId}`)
      ?.trim();
    const spaceSlug = window.sessionStorage
      .getItem(`${SESSION_ROOM_TO_COHERENCE_SPACE_PREFIX}${roomId}`)
      ?.trim();
    if (slug) {
      return { slug, title: title || null, spaceSlug: spaceSlug || null };
    }
    const persisted = window.localStorage
      .getItem(`${COHERENCE_ROOM_REVERSE_PREFIX}${roomId}`)
      ?.trim();
    if (persisted) {
      const parsed = JSON.parse(persisted) as {
        slug?: string;
        title?: string | null;
        spaceSlug?: string | null;
      };
      const persistedSlug = parsed.slug?.trim();
      if (persistedSlug) {
        return {
          slug: persistedSlug,
          title: parsed.title?.trim() || null,
          spaceSlug: parsed.spaceSlug?.trim() || null,
        };
      }
    }
    return { slug: null, title: null, spaceSlug: null };
  } catch {
    return { slug: null, title: null, spaceSlug: null };
  }
}

/**
 * Get a persisted room ID for a space slug from localStorage.
 */
function getStoredRoomId(spaceSlug: string): string | null {
  try {
    return localStorage.getItem(`${ROOM_STORAGE_KEY}${spaceSlug}`);
  } catch {
    return null;
  }
}

function storeRoomId(spaceSlug: string, roomId: string): void {
  try {
    localStorage.setItem(`${ROOM_STORAGE_KEY}${spaceSlug}`, roomId);
  } catch {
    // localStorage not available
  }
}

function clearStoredRoomId(spaceSlug: string): void {
  try {
    localStorage.removeItem(`${ROOM_STORAGE_KEY}${spaceSlug}`);
  } catch {
    // localStorage not available
  }
}

/**
 * Header space mark. Never paint `DEFAULT_SPACE_AVATAR_IMAGE` (legacy Hypha
 * glyph) while the space query is still in flight — that was the one-frame
 * flash when opening signal / proposal / room chats from Messages.
 */
function HeaderSpaceLogoMark({
  logoUrl,
  loading,
}: {
  logoUrl: string | null;
  loading: boolean;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = logoUrl?.trim() || null;
  const showImage = Boolean(src && src !== failedSrc);
  if (showImage && src) {
    return (
      <OptimizedAvatarImage
        src={src}
        alt=""
        pixelSize={36}
        className="h-full w-full rounded-full border border-border object-cover"
        onError={() => setFailedSrc(src)}
      />
    );
  }
  return (
    <span
      className={cn(
        'block h-full w-full rounded-full border border-border bg-neutral-5',
        loading && 'animate-pulse',
      )}
      aria-hidden
    />
  );
}

/**
 * Convert a Matrix Message to the UIMessage format expected by panel components.
 */
function toUIMessage(
  msg: Message,
  currentUserId: string | null | undefined,
  resolveMemberLabel: (userId: string | undefined) => string,
  currentUserAvatarUrl?: string,
  resolveMemberAvatar?: (userId: string | undefined) => string | undefined,
  roomIdForAvatars?: string | null,
  clientForAvatars?: MatrixClient | null,
  formatSignalTeamNotice?: SignalTeamNoticeFormatter,
  systemSenderLabel?: string,
): UIMessage {
  const resolveAvatarForUser = (userId: string | undefined) => {
    if (!userId) return undefined;
    // Agent replies use a square initials tile in the bubble. Do not attach
    // the bot's profile photo or a space logo as if it were a person.
    if (isHyphaBotMatrixIdentity(userId)) return undefined;
    return (
      resolveMemberAvatar?.(userId) ??
      matrixMemberAvatarSquare(
        clientForAvatars ?? null,
        roomIdForAvatars ?? null,
        userId,
        96,
      )
    );
  };

  const isCurrentUser = currentUserId ? msg.sender === currentUserId : false;

  const isMedia =
    msg.msgtype === 'm.file' ||
    msg.msgtype === 'm.image' ||
    msg.msgtype === 'm.audio';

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

  let replyTo: UIMessage['replyTo'];
  if (msg.inReplyToEventId) {
    const authorLabel = resolveMemberLabel(msg.inReplyToSender);
    const excerpt =
      msg.inReplyToBodyPreview != null && msg.inReplyToBodyPreview !== ''
        ? msg.inReplyToBodyPreview
        : undefined;
    const replyAuthorId = msg.inReplyToSender;
    const replyAvatar =
      currentUserId &&
      replyAuthorId &&
      replyAuthorId === currentUserId &&
      currentUserAvatarUrl
        ? currentUserAvatarUrl
        : resolveAvatarForUser(replyAuthorId);
    replyTo = {
      eventId: msg.inReplyToEventId,
      authorLabel,
      excerpt,
      sourceUserId: msg.inReplyToSender,
      authorAvatarUrl: replyAvatar,
    };
  }

  const reactions =
    msg.reactions?.map((r: MessageReaction) => ({
      emoji: r.key,
      count: r.count,
      includesCurrentUser: r.includesCurrentUser,
      reactorUserIds: r.reactorUserIds,
    })) ?? undefined;

  const mediaSingle =
    isMedia && msg.msgtype
      ? {
          msgtype: msg.msgtype as 'm.file' | 'm.image' | 'm.audio',
          mxcUrl: msg.mxcUrl,
          filename: msg.filename ?? msg.content,
          mediaInfo: msg.mediaInfo,
          spoiler: msg.spoiler,
        }
      : undefined;

  const mediaSlots: ChatPanelAttachmentMedia[] | undefined =
    isMedia && msg.msgtype && msg.mediaBundle && msg.mediaBundle.length > 1
      ? msg.mediaBundle.map((b) => ({
          msgtype: b.msgtype,
          mxcUrl: b.mxcUrl,
          filename: b.filename ?? '',
          mediaInfo: b.mediaInfo,
          spoiler: b.spoiler,
        }))
      : undefined;

  const media = mediaSingle;
  const normalizedTextContent = isMedia
    ? msg.content
    : msg.signalTeamNotice && formatSignalTeamNotice
    ? formatSignalTeamNotice(msg.signalTeamNotice)
    : toUserFriendlySignalSystemBody(msg.content);

  const memberAvatar =
    !isCurrentUser && msg.sender ? resolveAvatarForUser(msg.sender) : undefined;

  if (msg.signalTeamNotice) {
    const noticeText =
      formatSignalTeamNotice?.(msg.signalTeamNotice) ??
      toUserFriendlySignalSystemBody(msg.content);
    return {
      id: msg.id,
      role: 'member',
      isSynthetic: true,
      parts: [{ type: 'text', text: noticeText }],
      senderName: systemSenderLabel,
      timestamp: msg.timestamp,
    };
  }

  return {
    id: msg.id,
    role: isCurrentUser ? 'user' : 'member',
    isSynthetic: false,
    ...(msg.sendAcknowledged === false ? { sendAcknowledged: false } : {}),
    parts: isMedia
      ? captionForMedia
        ? [{ type: 'text', text: captionForMedia }]
        : []
      : [{ type: 'text', text: normalizedTextContent }],
    media,
    mediaSlots,
    formattedContentHtml:
      isMedia && !captionForMedia ? undefined : msg.formattedContentHtml,
    senderName: isCurrentUser
      ? undefined
      : msg.agentSpecialistId === QUEST_HELPER_AUTHOR_ID
      ? QUEST_HELPER_NAME
      : resolveMemberLabel(msg.sender),
    senderMatrixId: msg.sender,
    ...(msg.agentSpecialistId
      ? { agentSpecialistId: msg.agentSpecialistId }
      : {}),
    avatarUrl: isCurrentUser ? currentUserAvatarUrl : memberAvatar,
    timestamp: msg.timestamp,
    ...(msg.edited ? { edited: true } : {}),
    reactions,
    replyTo,
    ...(msg.mentionedUserIds?.length
      ? { mentionedUserIds: msg.mentionedUserIds }
      : {}),
  };
}

/**
 * Empty `File` used only as a composer metadata carrier for existing Matrix
 * slots (content stays on the homeserver via MXC).
 */
function dummyEditFile(filename: string, mime?: string): File {
  return new File([], filename || 'attachment', {
    type: mime || 'application/octet-stream',
  });
}

function buildEditMediaDraftAttachments(
  m: UIMessage,
  previewForMxc: (mxc: string) => string | null,
): ChatDraftAttachment[] {
  const slots: NonNullable<UIMessage['media']>[] = [];
  if (m.media?.mxcUrl) {
    slots.push(m.media);
  }
  if (m.mediaSlots && m.mediaSlots.length > 1) {
    for (const s of m.mediaSlots.slice(1)) {
      if (s.mxcUrl) slots.push(s);
    }
  }
  const out: ChatDraftAttachment[] = [];
  for (const slot of slots) {
    const mxc = slot.mxcUrl!;
    const thumb = previewForMxc(mxc) ?? EDIT_IMAGE_PLACEHOLDER;
    const isVid = slot.msgtype === 'm.file' && isChatPanelVideoFile(slot);
    const isAud = isChatPanelAudioFile(slot);
    const kind: ChatDraftAttachment['kind'] =
      slot.msgtype === 'm.image'
        ? 'image'
        : isAud
        ? 'audio'
        : isVid
        ? 'video'
        : 'file';
    out.push({
      id: newChatDraftAttachmentId(),
      file: dummyEditFile(
        slot.filename ?? 'attachment',
        slot.mediaInfo?.mimetype,
      ),
      kind,
      previewUrl: thumb || mxc,
      spoiler: Boolean(slot.spoiler),
      editSlot: {
        mxcUrl: mxc,
        msgtype: slot.msgtype,
        filename: slot.filename,
        mediaInfo: slot.mediaInfo,
        spoiler: slot.spoiler,
      },
    });
  }
  return out;
}

const EDIT_IMAGE_PLACEHOLDER =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

function newChatDraftAttachmentId(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function getMessagePlainText(m: UIMessage): string {
  const textParts =
    m.parts?.filter(
      (p): p is { type: 'text'; text: string } => p.type === 'text',
    ) ?? [];
  const fromParts = textParts.map((p) => p.text).join('');
  if (fromParts.trim()) return fromParts;
  if (m.mediaSlots && m.mediaSlots.length > 0) {
    const names = m.mediaSlots
      .map((s) => s.filename)
      .filter(Boolean) as string[];
    if (names.length) return names.join(', ');
  }
  if (m.media?.filename) return m.media.filename;
  return '';
}

const COHERENCE_ROOM_JOIN_TIMEOUT_MS = 20_000;
const MENTION_DELIVERY_NOTICE_DISMISS_MS = 8_000;

function promiseWithTimeout<T>(
  promise: Promise<T>,
  ms: number,
  message: string,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(message));
    }, ms);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timer);
        reject(error);
      },
    );
  });
}

type HumanRightPanelBodyProps = {
  useMembers: UseMembers;
};

type HumanRightPanelProps = HumanRightPanelBodyProps & ChatPanelInputs;

/**
 * Right panel host: a Space Context section or Quest draft when selected,
 * else chat. The page around it passes its location, links and features.
 */
export function HumanRightPanel({
  location,
  routes,
  capabilities,
  ...props
}: HumanRightPanelProps) {
  const inputs = useMemo(
    () => ({
      location,
      routes,
      capabilities: resolveChatPanelCapabilities(capabilities),
    }),
    [location, routes, capabilities],
  );
  return (
    <ChatPanelInputsProvider value={inputs}>
      <HumanRightPanelBody {...props} />
    </ChatPanelInputsProvider>
  );
}

function HumanRightPanelBody(props: HumanRightPanelBodyProps) {
  const { location } = useChatPanelInputs();
  const {
    spaceContextSection,
    closeSpaceContextSection,
    spaceQuestDraft,
    questChatRequested,
    closeHumanChatPanel,
    coherenceChannel,
  } = useHumanChatPanel();
  const routeSpaceSlug = chatLocationSpaceSlug(location);
  const section =
    spaceContextSection?.spaceSlug === routeSpaceSlug
      ? spaceContextSection
      : null;
  const questDraft =
    questChatRequested &&
    spaceQuestDraft?.spaceSlug === routeSpaceSlug &&
    coherenceChannel !== 'quest'
      ? spaceQuestDraft
      : null;

  useEffect(() => {
    if (spaceContextSection && !section) closeSpaceContextSection();
  }, [closeSpaceContextSection, section, spaceContextSection]);

  if (questDraft) {
    return (
      <SpaceQuestSidePanel
        session={questDraft}
        useMembers={props.useMembers}
        onClose={closeHumanChatPanel}
      />
    );
  }

  if (section) {
    return (
      <SpaceContextSidePanel
        spaceSlug={section.spaceSlug}
        sectionKey={section.sectionKey}
        readOnly={section.readOnly}
        proposeHref={section.proposeHref}
        onClose={closeSpaceContextSection}
      />
    );
  }
  return <HumanChatRightPanel {...props} />;
}

function HumanChatRightPanel({ useMembers }: HumanRightPanelBodyProps) {
  const t = useTranslations('HumanChatPanel');
  const tCommon = useTranslations('Common');
  const tSpaces = useTranslations('Spaces');
  const tMember = useTranslations('MemberHome');
  const tConnections = useTranslations('Connections');
  const formatter = useFormatter();
  const timeZone = useTimeZone();
  const isMobile = useIsMobile() ?? false;
  const prefersCoarsePointer = usePrefersCoarsePointer() ?? false;
  const isTouchCallChrome = isMobile || prefersCoarsePointer;
  // Where the panel is, from the page around it. The current address is
  // read only to update this page's own query string.
  const {
    location,
    routes,
    capabilities: chatCapabilities,
  } = useChatPanelInputs();
  const pathname = usePathname() ?? '';
  const locale = location.locale as Locale;
  const isConnectionsPage = isChatMessagesPage(location);
  const onNetworkShell = isChatNetworkShell(location);
  const onNetworkPage = isChatNetworkPage(location);
  const signalPageSlug = chatLocationSignalSlug(location);
  const onCoherenceBoard = isChatCoherenceBoard(location);
  const router = useRouter();
  const searchParams = useSearchParams();
  const routeSpaceSlug = chatLocationSpaceSlug(location);

  const matrix = useMatrix();
  const {
    client,
    isMatrixAvailable,
    isConnecting,
    isAuthenticated: isMatrixAuthenticated,
    connectionStatus,
    retryMatrixConnection,
    connectionRetryFailed,
    refreshSession,
    sessionRefreshFailedDuringCall,
    markRoomRead,
  } = matrix;

  // Store matrix methods in a ref to avoid infinite re-render loops.
  const matrixRef = useRef(matrix);
  matrixRef.current = matrix;

  const {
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
    open,
    closeCoherenceChat,
    openCoherenceChat,
    openHumanChatPanel,
    closeHumanChatPanel,
    pendingSpaceRoom,
    clearPendingSpaceRoom,
    setUnreadMentionCount,
  } = useHumanChatPanel();
  const chatModeRef = useRef(mode);
  chatModeRef.current = mode;
  // A Context section room opened from Messages is answered by that section's
  // agent, the same one its Context tab discussion uses.
  const contextSectionKey =
    mode === 'coherence' && coherenceChannel === 'context'
      ? coherenceContextSectionKey
      : null;
  const contextSectionAgent = useSpaceContextSectionAgent(
    contextSectionKey,
    coherenceTitle?.trim() ||
      (contextSectionKey ? headingForSectionKey(contextSectionKey) : ''),
  );
  const agentMentionLabel =
    contextSectionAgent?.label ?? t('agentMentionLabel');
  // Person-to-person rooms (PM / group) have a title and no signal slug — never
  // inherit a space from the route or a leftover home slug. Map public chat
  // also opens with an empty signal slug; it is not a DM and must still load
  // the selected space so `spaces.chatRoomId` can be checked — prefer the
  // opened space over the current DHO route. Messages channel rows pass
  // `coherenceChannel` so space / ecosystem / network are not treated as DMs.
  const isDirectConversation =
    mode === 'coherence' &&
    !coherencePublic &&
    !coherenceSlug?.trim() &&
    !coherenceChannel;
  const signalCallThread = isSignalCallThread({
    coherenceSlug,
    spaceSlug: coherenceSpaceSlug,
    isPublic: coherencePublic,
    channel: coherenceChannel,
  });
  const isStartConversation = isDirectConversation && !coherenceRoomId?.trim();
  // Shared network room for Network and the member shell pages when no channel
  // is selected (Home / Messages / Wallet / My Spaces). A DM or inbox channel
  // stays in coherence mode and does not hit this path. DHO routes keep their
  // own space chat. The panel unmounts when closed on these shell pages, so
  // this does not call ensureNetworkRoom in the background.
  const isNetworkSpaceChat = onNetworkShell && mode === 'space';
  // Network page space-mode is only the shared network room — never inherit a
  // leftover DHO slug (route or coherence) or space/ecosystem tabs appear with
  // that space's timeline under the Network chrome.
  const spaceSlug = isDirectConversation
    ? undefined
    : isNetworkSpaceChat
    ? undefined
    : coherencePublic
    ? coherenceSpaceSlug?.trim() || routeSpaceSlug || undefined
    : routeSpaceSlug || coherenceSpaceSlug?.trim() || undefined;
  const isPipelineThread = coherenceChannel === 'pipeline';
  const pipelineDealId = Number.parseInt(coherenceSlug?.trim() ?? '', 10);
  const { deals: pipelineDeals } = useDeals({
    spaceSlug: pipelineDealLookupSpaceSlug({
      isPipelineThread,
      pipelineDealId,
      coherenceSpaceSlug,
      spaceSlug,
    }),
  });
  const pipelineDeal = useMemo(() => {
    if (
      !isPipelineThread ||
      !Number.isInteger(pipelineDealId) ||
      pipelineDealId <= 0
    ) {
      return null;
    }
    return pipelineDeals.find((item) => item.id === pipelineDealId) ?? null;
  }, [isPipelineThread, pipelineDealId, pipelineDeals]);
  const pipelineTeamPersonIds = useMemo(
    () => (pipelineDeal ? dealChatTeamPersonIds(pipelineDeal) : []),
    [pipelineDeal],
  );
  const [spaceRoom, setSpaceRoom] = useState<
    'messages' | 'space' | 'ecosystem' | 'public'
  >('messages');
  const showingSpaceMessagesList =
    mode === 'space' && spaceRoom === 'messages' && Boolean(spaceSlug?.trim());
  /** Last `?spaceChat=` deep link applied for this pathname (avoid re-entry). */
  const appliedSpaceChatRef = useRef<string | null>(null);
  // #2955: calls use the channel's own space for a Messages channel, not the browsed page's.
  // The display `spaceSlug` above is unchanged.
  const callSpaceSlug = resolvePanelCallSpaceSlug({
    mode,
    isDirectConversation,
    isNetworkSpaceChat,
    coherenceSpaceSlug,
    routeSpaceSlug,
    coherencePublic,
  });
  const { jwt: authToken, isLoadingJwt } = useJwt();
  const { useSendNotifications } = useHookRegistry();
  const { notifyCallStarted } = useSendNotifications({
    authToken,
  });
  const { person: me } = useMe();
  const signalCreatorLookupSlug =
    mode === 'coherence' && (!coherenceChannel || coherenceChannel === 'signal')
      ? coherenceSlug?.trim() || ''
      : '';
  const { data: openSignalForCreator } = useSWR(
    signalCreatorLookupSlug
      ? [signalCreatorLookupSlug, 'signal-creator-attribution']
      : null,
    ([slug]) => getCoherenceBySlug({ slug }),
    { revalidateOnFocus: false },
  );
  const { person: signalCreatorPerson } = usePersonById({
    id: openSignalForCreator?.creatorId ?? undefined,
  });
  const { space, isLoading: isSpaceLoading } = useSpaceBySlug(spaceSlug ?? '');
  const { spaces: organisationSpaces, isLoading: isOrganisationLoading } =
    useOrganisationSpacesBySingleSlug(spaceSlug ?? '');
  const rootSpace = useMemo(() => {
    if (!space) return undefined;
    if (space.parentId == null) return space;
    if (isOrganisationLoading) return undefined;
    const root = getRootSpace(space, organisationSpaces ?? []);
    if (!root || (root.id === space.id && space.parentId != null)) {
      return undefined;
    }
    return root;
  }, [isOrganisationLoading, organisationSpaces, space]);
  const effectiveSpaceWeb3Id = space?.web3SpaceId ?? undefined;
  const { persons: spaceMembersResult, isLoading: isSpaceRosterLoading } =
    useSpaceMembersAndDelegates({
      spaceSlug,
      web3SpaceId: effectiveSpaceWeb3Id,
      useMembers,
    });
  const spaceMembers = useMemo(
    () => spaceMembersResult ?? [],
    [spaceMembersResult],
  );
  const welcomePartner = useMemo(() => {
    if (mode === 'coherence') {
      return directConversationWelcomeName({
        mode,
        coherenceSlug,
        coherenceTitle,
      });
    }
    const names = spaceMembers
      .filter((person) => person.id !== me?.id)
      .map((person) => personRosterLabel(person, ''))
      .filter((name) => name.length > 0)
      .sort((left, right) => left.localeCompare(right));
    const named = names.find((name) => name.includes(' '));
    return named ?? names[0] ?? null;
  }, [coherenceSlug, coherenceTitle, me?.id, mode, spaceMembers]);
  const { access: spaceActivityAccess, isLoading: isDiscoverabilityLoading } =
    useSpaceDiscoverability({
      spaceId: effectiveSpaceWeb3Id ? BigInt(effectiveSpaceWeb3Id) : undefined,
    });
  const { userState: userSpaceState, isLoading: isUserSpaceStateLoading } =
    useUserSpaceState({
      spaceSlug,
      space,
      spaceId: effectiveSpaceWeb3Id,
    });
  const { updateSpaceBySlug } = useSpaceMutationsWeb2Rsc(authToken);
  const { ensureSignalRoom } = useCoherenceMutationsWeb2Rsc(authToken);
  const ensureDealRoom = useEnsureDealRoom();
  const { ensureQuestRoom, ensureQuestDraftRoom } = useEnsureQuestRoom();

  const hasSpaceActivityAccess = checkAccess(
    spaceActivityAccess,
    userSpaceState,
  );
  const isSpaceMember = canInteractInSpace(userSpaceState);
  const blockSpaceChatForActivityAccess =
    mode === 'space' &&
    Boolean(spaceSlug?.trim()) &&
    !isUserSpaceStateLoading &&
    !isDiscoverabilityLoading &&
    !hasSpaceActivityAccess;
  // Dashboard chat has no space. Membership still gates space / ecosystem /
  // signal / pipeline rooms once we know which space they belong to. Skip the
  // gate while `spaceSlug` is still missing (Messages can open a typed channel
  // before inbox context fills the slug) — fail open so the composer is not
  // locked empty. Network stays open to visitors.
  const blockSpaceChatForMembership =
    !isDirectConversation &&
    !coherencePublic &&
    coherenceChannel !== 'network' &&
    !(mode === 'space' && spaceRoom === 'public') &&
    (mode === 'space' || mode === 'coherence') &&
    Boolean(spaceSlug?.trim()) &&
    (isUserSpaceStateLoading || !isSpaceMember);
  const showMembershipAccessGate =
    blockSpaceChatForMembership && !isUserSpaceStateLoading;

  const authTokenRef = useRef(authToken);
  authTokenRef.current = authToken;
  const updateSpaceBySlugRef = useRef(updateSpaceBySlug);
  updateSpaceBySlugRef.current = updateSpaceBySlug;
  const ensureSignalRoomRef = useRef(ensureSignalRoom);
  ensureSignalRoomRef.current = ensureSignalRoom;
  const ensureDealRoomRef = useRef(ensureDealRoom);
  ensureDealRoomRef.current = ensureDealRoom;
  const ensureQuestRoomRef = useRef(ensureQuestRoom);
  ensureQuestRoomRef.current = ensureQuestRoom;
  const ensureQuestDraftRoomRef = useRef(ensureQuestDraftRoom);
  ensureQuestDraftRoomRef.current = ensureQuestDraftRoom;
  const {
    open: sidebarOpen,
    isMobile: isSidebarMobile,
    setOpenMobile,
  } = useSidebar();
  const { isAuthenticated, isLoading: isAuthLoading } = useAuthentication();

  const currentUserAvatarUrl = me?.avatarUrl;
  const currentUserAvatarUrlRef = useRef(currentUserAvatarUrl);
  currentUserAvatarUrlRef.current = currentUserAvatarUrl;

  const [input, setInput] = useState('');
  const inputRef = useRef(input);
  // Keystrokes update this ref without rendering the thread. Do not copy
  // `input` back over it on each render — that wiped the draft before send.
  /**
   * Bumped only when the draft is replaced from outside the composer
   * (send, room switch, edit). Keystrokes stay in the composer so the
   * thread does not re-render on every character.
   */
  const [composerResetId, setComposerResetId] = useState(0);
  const replaceComposerText = useCallback((next: string) => {
    inputRef.current = next;
    setInput(next);
    setComposerResetId((id) => id + 1);
  }, []);
  /** Room whose composer draft is currently loaded into `input`. */
  const draftRoomIdRef = useRef<string | null>(null);
  /** Skip one persist after restore so an empty pre-restore input cannot wipe storage. */
  const skipDraftPersistRef = useRef(false);
  /** Hypha-resolved names from the mention picker (may differ from Matrix fallback displayLabel). */
  const [mentionDisplayOverride, setMentionDisplayOverride] = useState<
    Record<string, string>
  >({});

  const [draftAttachments, setDraftAttachments] = useState<
    ChatDraftAttachment[]
  >([]);
  const draftAttachmentsRef = useRef(draftAttachments);
  draftAttachmentsRef.current = draftAttachments;
  /** Latest in-flight send; used so error recovery does not clobber edits from a newer send. */
  const sendOperationTokenRef = useRef<symbol | null>(null);
  const sendAbortControllerRef = useRef<AbortController | null>(null);
  const [messages, setMessages] = useState<UIMessage[]>([]);
  const helperAcceptRef = useRef<(text: string) => boolean>(() => false);
  const questHelperEnabled = useQuestHelperEnabled();
  const [helperMessages, setHelperMessages] = useState<
    QuestHelperThread['messages'] | null
  >(null);
  const [helperTyping, setHelperTyping] = useState(false);
  const onHelperThread = useCallback((thread: QuestHelperThread | null) => {
    helperAcceptRef.current = thread?.accept ?? (() => false);
    setHelperMessages(thread?.messages ?? null);
    setHelperTyping(Boolean(thread?.typing));
  }, []);
  /** Coalesce Matrix timeline bursts into one React commit per frame (sync backfills). */
  const timelineFlushRafRef = useRef<number | null>(null);
  const pendingTimelineRedactIdsRef = useRef<Set<string>>(new Set());
  /** Deletes that have not been confirmed. They hide the row, but are not stored as redactions. */
  const optimisticDeleteIdsRef = useRef<Set<string>>(new Set());
  const pendingTimelineMessagesRef = useRef<Map<string, Message>>(new Map());
  const [replyDraft, setReplyDraft] = useState<ReplyDraft | null>(null);
  const [editDraft, setEditDraft] = useState<EditDraft | null>(null);
  const replyDraftRef = useRef(replyDraft);
  replyDraftRef.current = replyDraft;
  const editDraftRef = useRef(editDraft);
  editDraftRef.current = editDraft;
  const [roomId, setRoomId] = useState<string | null>(null);
  const [groupTitle, setGroupTitle] = useState<string | null>(null);

  // Keep unsent composer text per room across channel switches and navigation.
  useEffect(() => {
    const prev = draftRoomIdRef.current;
    const next = roomId?.trim() || null;
    const leftRoom = Boolean(prev && prev !== next);
    if (leftRoom && prev) {
      if (!editDraftRef.current) {
        // Typing already persists; only flush a non-empty box here so a
        // room-switch `replaceComposerText('')` cannot wipe a draft already on disk.
        const text = inputRef.current;
        if (text.trim()) writeComposerDraft(prev, text);
      }
      // The image and the edit belong to the room you left. Leaving them
      // here makes that send look like a message in every channel.
      disposeDraftAttachmentUrls(draftAttachmentsRef.current);
      setDraftAttachments([]);
      setEditDraft(null);
      setReplyDraft(null);
    }
    draftRoomIdRef.current = next;
    if (prev === next) return;
    if (!next) {
      skipDraftPersistRef.current = true;
      replaceComposerText('');
      return;
    }
    if (!leftRoom && editDraftRef.current) return;
    skipDraftPersistRef.current = true;
    replaceComposerText(readComposerDraft(next));
  }, [roomId]);

  useEffect(() => {
    if (skipDraftPersistRef.current) {
      skipDraftPersistRef.current = false;
      return;
    }
    const rid = roomId?.trim();
    if (!rid || editDraft) return;
    writeComposerDraft(rid, input);
  }, [editDraft, input, roomId]);

  useEffect(() => {
    return () => {
      const rid = draftRoomIdRef.current;
      if (rid && !editDraftRef.current) {
        const text = inputRef.current;
        if (text.trim()) writeComposerDraft(rid, text);
      }
    };
  }, []);

  useEffect(() => {
    setGroupTitle(null);
  }, [coherenceRoomId]);

  const [isJoining, setIsJoining] = useState(false);
  /** Room id the `messages` array belongs to — hide timeline when it disagrees with `roomId`. */
  const [paintedRoomId, setPaintedRoomId] = useState<string | null>(null);
  const [hasMoreOlderMessages, setHasMoreOlderMessages] = useState(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const [autoLoadOlderPaused, setAutoLoadOlderPaused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reactionError, setReactionError] = useState<string | null>(null);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ChatPanelTab>('chat');
  const [scrollToEventId, setScrollToEventId] = useState<string | null>(null);
  const [mentionNavigationNotice, setMentionNavigationNotice] = useState<
    string | null
  >(null);
  /** Mentioned people who could not be pulled into a signal thread. */
  const [mentionDeliveryNotice, setMentionDeliveryNotice] = useState<
    string | null
  >(null);
  /** Shown in timeline after a short delay while large attachment sends run. */
  const [sendingPending, setSendingPending] = useState<null | {
    id: string;
    roomId: string;
    attachmentCount: number;
    captionPreview: string;
    uploadedCount?: number;
  }>(null);
  const joinedRef = useRef<string | null>(null);
  // Bumped whenever the panel switches target (mode / room / start-conversation).
  // In-flight join catches must not paint "Failed to join…" on a newer shell.
  const joinEpochRef = useRef(0);
  /** Set once a coherence room is open, so a later flag change does not rejoin. */
  const settledCoherenceTargetRef = useRef<string | null>(null);
  /** One server request per signal at a time; nothing is kept after it settles (#2837). */
  const signalRoomInFlightRef = useRef(new Map<string, Promise<string>>());

  useEffect(() => {
    if (!isStartConversation) return;
    // Opening Start-a-conversation must not keep a previous room id — the
    // call toolbar would start a live session in that leftover room. Also
    // drop a stale join error from a prior space/network/coherence attempt.
    joinEpochRef.current += 1;
    roomIdRef.current = null;
    setRoomId(null);
    setMessages([]);
    setError(null);
    setIsJoining(false);
  }, [isStartConversation, coherenceTitle]);

  /**
   * The signal's discussion room, joined: the stored room, or one the server links now only if
   * the signal still has none (#2837). Never a room this browser picked.
   */
  const getSignalRoom = useCallback(
    (slug: string) =>
      shareSignalRoomRequest(
        signalRoomInFlightRef.current,
        slug,
        () =>
          openSignalRoom({
            slug,
            ensure: (signalSlug) =>
              ensureSignalRoomRef.current({ slug: signalSlug }),
            join: (id) => matrixRef.current.joinRoom(id),
            hasRoom: (id) => Boolean(matrixRef.current.client?.getRoom(id)),
          }),
        COHERENCE_ROOM_JOIN_TIMEOUT_MS,
      ),
    [],
  );

  /** The pipeline item's room: the stored one, or one the server links now. */
  const getDealRoom = useCallback((spaceSlug: string, dealId: number) => {
    const key = `${spaceSlug.trim()}:${dealId}`;
    return shareSignalRoomRequest(
      signalRoomInFlightRef.current,
      key,
      () =>
        openSignalRoom({
          slug: String(dealId),
          ensure: () => ensureDealRoomRef.current({ spaceSlug, dealId }),
          join: (id) => matrixRef.current.joinRoom(id),
          hasRoom: (id) => Boolean(matrixRef.current.client?.getRoom(id)),
        }),
      COHERENCE_ROOM_JOIN_TIMEOUT_MS,
    );
  }, []);

  /** The quest's discussion room: the stored one, or one the server links now. */
  const getQuestRoom = useCallback((spaceSlug: string, questSlug: string) => {
    const key = `quest:${spaceSlug.trim()}:${questSlug.trim()}`;
    return shareSignalRoomRequest(
      signalRoomInFlightRef.current,
      key,
      () =>
        openSignalRoom({
          slug: questSlug,
          ensure: () => ensureQuestRoomRef.current({ spaceSlug, questSlug }),
          join: (id) => matrixRef.current.joinRoom(id),
        }),
      COHERENCE_ROOM_JOIN_TIMEOUT_MS,
    );
  }, []);

  /** The draft's discussion room: the stored one, or one the server links now. */
  const getQuestDraftRoom = useCallback(
    (spaceSlug: string, draftId: number) => {
      const key = `quest-draft:${spaceSlug.trim()}:${draftId}`;
      return shareSignalRoomRequest(
        signalRoomInFlightRef.current,
        key,
        () =>
          openSignalRoom({
            slug: String(draftId),
            ensure: () =>
              ensureQuestDraftRoomRef.current({ spaceSlug, draftId }),
            join: (id) => matrixRef.current.joinRoom(id),
          }),
        COHERENCE_ROOM_JOIN_TIMEOUT_MS,
      );
    },
    [],
  );

  useEffect(() => {
    setMentionDisplayOverride({});
    setHasMoreOlderMessages(false);
    setLoadingOlderMessages(false);
    setAutoLoadOlderPaused(false);
  }, [roomId]);

  const [unreadBump, setUnreadBump] = useState(0);
  const [dmPeerPresence, setDmPeerPresence] =
    useState<MemberPresenceDetail | null>(null);
  const [aggregateMentionBump, setAggregateMentionBump] = useState(0);
  const lastAutoMarkReadAtRef = useRef(0);
  /** False while the open thread is scrolled up, so history must not count as read. */
  const timelineAtBottomRef = useRef(true);
  const handleTimelineAtBottomChange = useCallback((atBottom: boolean) => {
    timelineAtBottomRef.current = atBottom;
  }, []);
  const currentUserId = client?.getUserId?.() ?? null;
  const currentUserIdRef = useRef(currentUserId);
  currentUserIdRef.current = currentUserId;
  const roomIdRef = useRef(roomId);
  roomIdRef.current = roomId;
  const matrixClientRef = useRef(client);
  matrixClientRef.current = client;
  const resetChatStateOnAuthDrop = useCallback(() => {
    const activeRoomId = roomIdRef.current;
    if (activeRoomId) {
      matrixRef.current.unregisterRoomListener(activeRoomId);
    }
    joinedRef.current = null;
    openingTimelineRoomIdRef.current = null;
    messagesRoomIdRef.current = null;
    roomIdRef.current = null;
    setRoomId(null);
    setMessages([]);
    setPaintedRoomId(null);
    replaceComposerText('');
    disposeDraftAttachmentUrls(draftAttachmentsRef.current);
    setDraftAttachments([]);
    setReplyDraft(null);
    setEditDraft(null);
    setError(null);
    setReactionError(null);
    setComposerError(null);
    setDeleteError(null);
    setSendingPending(null);
  }, []);

  useEffect(() => {
    if (isAuthLoading) return;
    if (isAuthenticated) return;
    resetChatStateOnAuthDrop();
  }, [isAuthLoading, isAuthenticated, resetChatStateOnAuthDrop]);

  useEffect(() => {
    if (!isMatrixAvailable) return;
    if (isMatrixAuthenticated) return;
    resetChatStateOnAuthDrop();
  }, [isMatrixAvailable, isMatrixAuthenticated, resetChatStateOnAuthDrop]);

  const {
    bindRoomContext,
    activeRoomId: callSessionRoomId,
    callState: spaceCallState,
    errorCode: spaceCallError,
    callKind: spaceCallKind,
    startAudioForRoom,
    startVideoForRoom,
    refreshCall: refreshSpaceCall,
    selfStaleCallPresence: spaceCallSelfStalePresence,
    selfPresenceChecked: spaceCallSelfPresenceChecked,
    leave: leaveSpaceCall,
    setMicrophoneMuted: setSpaceCallMicMuted,
    setCameraMuted: setSpaceCallCameraMuted,
    participantSummary: spaceCallParticipantSummary,
    roomGroupCallDeviceCount: spaceCallRoomGroupDeviceCount,
    othersInRoomCallCount: spaceCallOthersInRoom,
    inCallUserIdsForRoster: spaceCallInCallUserIds,
    showRoomCallInProgress: spaceCallShowJoinStrip,
    isMicrophoneMuted: spaceCallMicMuted,
    isLocalVideoMuted: spaceCallVideoMuted,
    isScreensharing: spaceCallScreensharing,
    remoteScreenshareActive: spaceCallRemoteScreenshareActive,
    room: spaceCallRoom,
    feedVersion: spaceCallFeedVersion,
    screenshareErrorCode: spaceCallScreenshareError,
    screenshareTabAudioMissing: spaceCallScreenshareTabAudioMissing,
    dismissScreenshareTabAudioHint: dismissSpaceCallScreenshareTabAudioHint,
    retryScreenshareWithTabAudio: retrySpaceCallScreenshareWithTabAudio,
    cameraAccessBlocked: spaceCallCameraAccessBlocked,
    dismissCameraAccessBlocked: dismissSpaceCallCameraAccessBlocked,
    cameraDevices: spaceCallCameraDevices,
    selectedCameraDeviceId: spaceCallSelectedCameraDeviceId,
    cameraSwitching: spaceCallCameraSwitching,
    setCameraDevice: setSpaceCallCameraDevice,
    refreshCameraDevices: refreshSpaceCallCameraDevices,
    cameraDeviceNotice: spaceCallCameraDeviceNotice,
    dismissCameraDeviceNotice: dismissSpaceCallCameraDeviceNotice,
    microphoneDevices: spaceCallMicrophoneDevices,
    selectedMicrophoneDeviceId: spaceCallSelectedMicrophoneDeviceId,
    microphoneSwitching: spaceCallMicrophoneSwitching,
    setMicrophoneDevice: setSpaceCallMicrophoneDevice,
    refreshMicrophoneDevices: refreshSpaceCallMicrophoneDevices,
    microphoneDeviceNotice: spaceCallMicrophoneDeviceNotice,
    dismissMicrophoneDeviceNotice: dismissSpaceCallMicrophoneDeviceNotice,
    speakerSelectionSupported: spaceCallSpeakerSelectionSupported,
    speakerDevices: spaceCallSpeakerDevices,
    selectedSpeakerDeviceId: spaceCallSelectedSpeakerDeviceId,
    setSpeakerDevice: setSpaceCallSpeakerDevice,
    refreshSpeakerDevices: refreshSpaceCallSpeakerDevices,
    captureMode: spaceCallCaptureMode,
    capturePreference: spaceCallCapturePreference,
    capturePreferenceSelected: spaceCallCapturePreferenceSelected,
    setCapturePreference: setSpaceCallCapturePreference,
    startCapture: startSpaceCallCapture,
    pauseCapture: pauseSpaceCallCapture,
    resumeCapture: resumeSpaceCallCapture,
    stopCapture: stopSpaceCallCapture,
    recordingStatus: spaceCallRecordingStatus,
    recordingError: spaceCallRecordingError,
    recordingWarning: spaceCallRecordingWarning,
    canRetryRecordingUpload: spaceCallCanRetryRecordingUpload,
    retryRecordingUpload: retrySpaceCallRecordingUpload,
    captureConsent: spaceCallCaptureConsent,
    dismissScreenshareError: dismissSpaceCallScreenshareError,
    screenshareTakeoverIncoming: spaceCallScreenshareTakeoverIncoming,
    screenshareTakeoverPendingId: spaceCallScreenshareTakeoverPendingId,
    screenshareTakeoverDenied: spaceCallScreenshareTakeoverDenied,
    approveScreenshareTakeover: approveSpaceCallScreenshareTakeover,
    denyScreenshareTakeover: denySpaceCallScreenshareTakeover,
    cancelScreenshareTakeoverRequest: cancelSpaceCallScreenshareTakeoverRequest,
    dismissScreenshareTakeoverPrompt: dismissSpaceCallScreenshareTakeoverPrompt,
    activeSpeakerKey: spaceCallActiveSpeakerKey,
    toggleScreensharing: toggleSpaceCallScreensharing,
    setScreensharingEnabled: setSpaceCallScreensharingEnabled,
    voiceProcessingPreset: spaceCallVoiceProcessingPreset,
    setVoiceProcessingPreset: setSpaceCallVoiceProcessingPreset,
    unsupportedVoiceProcessingConstraints:
      spaceCallUnsupportedVoiceProcessingConstraints,
    backgroundEffect: spaceCallBackgroundEffect,
    setBackgroundEffect: setSpaceCallBackgroundEffect,
    backgroundEffectStatus: spaceCallBackgroundEffectStatus,
    backgroundEffectSlow: spaceCallBackgroundEffectSlow,
    backgroundEffectSupported: spaceCallBackgroundEffectSupported,
    spaceBackgroundImage: spaceCallSpaceBackgroundImage,
    callSpaceLogoUrl: spaceCallSpaceLogoUrl,
    backgroundUploads: spaceCallBackgroundUploads,
    onBackgroundMenuOpen: onSpaceCallBackgroundMenuOpen,
    tabBackgroundWhileInCall: spaceCallTabBackground,
    retryFromError: retrySpaceCall,
    dismissCallError: dismissSpaceCallError,
    remoteMediaStall: spaceCallRemoteMediaStall,
    remoteMediaWarming: spaceCallRemoteMediaWarming,
    turnServerUnavailable: spaceCallTurnServerUnavailable,
    dismissTurnServerUnavailableBanner: dismissSpaceCallTurnServerUnavailable,
    dismissRemoteMediaStallBanner: dismissSpaceCallRemoteMediaStall,
    retryRemoteMediaConnection: retrySpaceCallRemoteMedia,
    showFloatingDock,
    canSendCallReactions,
    localHandRaised,
    localMood,
    localEmojiCapped,
    sendReaction,
    sendMood,
    toggleRaiseHand,
    localAway,
    toggleAway,
    raisedHands,
    getTileReactions,
    isAttentionShown,
    getAttentionOrder,
    isAway,
    reactionsVersion,
    getCallEnergy,
  } = useGlobalCallDock();
  const hasHumanMessages = hasHumanTimelineMessages(messages);
  const refusePersonPanelCall = shouldRefusePersonPanelCall({
    isDirectConversation,
    roomId,
    coherenceRoomId,
    hasHumanMessages,
  });
  useEffect(() => {
    if (!refusePersonPanelCall) return;
    if (shouldLeaveCallOnPersonPanelRefuse(callSessionRoomId, roomId)) {
      void leaveSpaceCall();
    }
    dismissSpaceCallError();
  }, [
    callSessionRoomId,
    dismissSpaceCallError,
    leaveSpaceCall,
    refusePersonPanelCall,
    roomId,
  ]);
  useEffect(() => {
    // Pair the room with the call's space (see `callSpaceSlug`), not the route's.
    // The shared network room binds no space (as before).
    const activeSpaceSlug = isNetworkSpaceChat
      ? null
      : callSpaceSlug?.trim() || null;
    const activeAuthToken = authToken?.trim() || null;
    const activeRoomId = roomId?.trim() || null;
    const canonicalRoomId =
      mode === 'space' ? space?.chatRoomId?.trim() || null : null;
    const bindRoomId = activeRoomId ?? canonicalRoomId;
    if (bindRoomId && !refusePersonPanelCall) {
      bindRoomContext(bindRoomId, activeSpaceSlug, activeAuthToken);
      return;
    }
    if (!showFloatingDock) {
      bindRoomContext(null, null, null);
    }
  }, [
    authToken,
    bindRoomContext,
    mode,
    roomId,
    showFloatingDock,
    refusePersonPanelCall,
    space?.chatRoomId,
    callSpaceSlug,
    isNetworkSpaceChat,
  ]);

  const inSpaceCall =
    spaceCallState === 'connected' ||
    spaceCallState === 'connecting' ||
    spaceCallState === 'awaiting_media' ||
    spaceCallState === 'initializing';

  /**
   * #2456: right after opening/switching to a room, `spaceCallSelfPresenceChecked` is briefly
   * false while the Matrix room object syncs locally — until then we can't reliably tell whether
   * this user already holds a live session elsewhere.
   */
  const callUiEnabled = useMemo(
    () =>
      chatCapabilities.calls &&
      signalCallChromeAllowed({
        isMatrixAvailable,
        isMatrixAuthenticated,
        isSpaceMember,
        isDirectConversation,
        roomId,
        isStartConversation,
        isSignalCallThread: signalCallThread,
        blockSpaceChatForMembership,
      }),
    [
      roomId,
      isMatrixAvailable,
      isMatrixAuthenticated,
      isSpaceMember,
      isDirectConversation,
      isStartConversation,
      signalCallThread,
      blockSpaceChatForMembership,
      chatCapabilities.calls,
    ],
  );

  /**
   * #2456: whether it's safe to let the user *start a brand-new* call session from this room —
   * distinct from `callUiEnabled`, which only gates whether call chrome shows at all. A premature
   * click before the self-stale-presence check has run could either fail with a misleading "call
   * server not ready" error, or start a genuine duplicate session. Rather than hiding the whole
   * sidebar call chrome (banner/join-strip/alerts) while this settles, only the toolbar's
   * "start a call" buttons wait for it, showing a skeleton in the meantime — see
   * `showSidebarCallChrome` usage at the toolbar render site below.
   */
  const callActionsChecked = inSpaceCall || spaceCallSelfPresenceChecked;

  const callAppliesToCurrentChatRoom = useMemo(
    () => chatRoomOwnsCallSession(roomId, callSessionRoomId),
    [callSessionRoomId, roomId],
  );

  /** Banner, join strip, and toolbar for the chat room that owns the active session. */
  const showSidebarCallChrome = callUiEnabled && callAppliesToCurrentChatRoom;
  /** In-chat video tiles stay in the floating dock once a session is active. */
  const showSidebarCallVideo = showSidebarCallChrome && !showFloatingDock;

  const spaceCallToolbarJoinHint =
    callUiEnabled &&
    (spaceCallShowJoinStrip || spaceCallRoomGroupDeviceCount > 0);
  /**
   * Only excludes the user's own actively-bound call room — the room currently being
   * viewed is *not* excluded here (unlike the top-nav trigger / earlier version of this
   * call), because this single result now drives two different views below: the "elsewhere"
   * avatar list (which does exclude the viewed room) and the "there's a call in this room but
   * I'm bound elsewhere" banner (which needs exactly the viewed room, when present). See
   * #2424 QA notes, 2026-08-04.
   */
  const otherActiveCallEntries = useCallMembershipRegistry({
    excludeRoomIds: [callSessionRoomId],
    getAccessToken: async () => authTokenRef.current,
    hasAccessToken: Boolean(authToken),
  });
  const elsewhereCallEntries = useMemo(
    () =>
      chatCapabilities.calls
        ? otherActiveCallEntries.filter((entry) => entry.roomId !== roomId)
        : [],
    [chatCapabilities.calls, otherActiveCallEntries, roomId],
  );
  /** The room currently being viewed has its own active call, separate from whichever call
   * (if any) the user is actively bound to elsewhere. */
  const currentRoomActiveCall = useMemo(
    () =>
      chatCapabilities.calls
        ? otherActiveCallEntries.find((entry) => entry.roomId === roomId) ??
          null
        : null,
    [chatCapabilities.calls, otherActiveCallEntries, roomId],
  );

  const { resolvedTheme } = useTheme();
  const elsewhereCallSpaceSlugs = useMemo(
    () =>
      Array.from(
        new Set(
          elsewhereCallEntries
            .map((entry) => entry.spaceSlug?.trim())
            .filter((slug): slug is string => Boolean(slug)),
        ),
      ),
    [elsewhereCallEntries],
  );
  const { spaces: elsewhereCallSpacesData } = useSpacesBySlugs(
    elsewhereCallSpaceSlugs,
    false,
  );
  /** Avatar images for the cross-context indicator — same source as the recent-spaces
   * sidebar (`ai-left-panel.tsx`): batch-fetched space records, resolved logo URL with
   * a first-letter fallback while the fetch is in flight or if no logo is set. */
  const elsewhereCallEntriesWithAvatar = useMemo(
    () =>
      elsewhereCallEntries.map((entry) => ({
        ...entry,
        avatarUrl: resolveSpaceDisplayLogoUrl(
          elsewhereCallSpacesData.find(
            (space) => space.slug === entry.spaceSlug,
          ),
          resolvedTheme === 'dark' ? 'dark' : 'light',
        ),
      })),
    [elsewhereCallEntries, elsewhereCallSpacesData, resolvedTheme],
  );

  const handleSelectElsewhereCall = useCallback(
    (entry: CallElsewhereEntry) => {
      const target =
        entry.kind === 'signal' && entry.signalSlug
          ? routes.signal(entry.spaceSlug, entry.signalSlug)
          : routes.spaceOverview(entry.spaceSlug);
      routes.navigate(target);
      openHumanChatPanel();
      setActiveTab('chat');
    },
    [routes, openHumanChatPanel, setActiveTab],
  );

  const sessionRestoring =
    isAuthLoading ||
    isLoadingJwt ||
    (isAuthenticated && !isMatrixAvailable && isConnecting);
  const showAuthedUi = !isAuthLoading && isAuthenticated;
  const showAuthPrompt = !sessionRestoring && !isAuthenticated;
  const showPanelInteractionPrompt =
    hasSpaceActivityAccess &&
    !isUserSpaceStateLoading &&
    showMembershipAccessGate;
  const sidebarContentRef = useRef<HTMLDivElement | null>(null);
  const sidebarWidthBeforeAuthPromptRef = useRef<string | null>(null);

  useEffect(() => {
    const contentEl = sidebarContentRef.current;
    if (!contentEl) return;
    const providerEl = contentEl.closest(
      '[data-sidebar="wrapper"]',
    ) as HTMLElement | null;
    if (!providerEl) return;
    const restoreSidebarWidth = () => {
      if (sidebarWidthBeforeAuthPromptRef.current != null) {
        const previous = sidebarWidthBeforeAuthPromptRef.current;
        if (previous) {
          providerEl.style.setProperty('--sidebar-width', previous);
        } else {
          providerEl.style.removeProperty('--sidebar-width');
        }
        sidebarWidthBeforeAuthPromptRef.current = null;
      }
    };

    // Keep mobile behavior untouched; only normalize desktop unauthenticated width.
    if (isSidebarMobile || !sidebarOpen) {
      restoreSidebarWidth();
      return;
    }

    if (showAuthPrompt) {
      if (sidebarWidthBeforeAuthPromptRef.current == null) {
        sidebarWidthBeforeAuthPromptRef.current =
          providerEl.style.getPropertyValue('--sidebar-width') || '';
      }
      providerEl.style.setProperty('--sidebar-width', '320px');
      return restoreSidebarWidth;
    }

    restoreSidebarWidth();
    return restoreSidebarWidth;
  }, [isSidebarMobile, showAuthPrompt, sidebarOpen]);

  const spaceCallShowJoinUi = useMemo(
    () =>
      showSidebarCallChrome &&
      spaceCallShowJoinStrip &&
      spaceCallRoomGroupDeviceCount > 0 &&
      !inSpaceCall,
    [
      showSidebarCallChrome,
      spaceCallShowJoinStrip,
      spaceCallRoomGroupDeviceCount,
      inSpaceCall,
    ],
  );
  /**
   * #2456 D2c/D2e: the join-strip's *own* render gate — unlike `spaceCallShowJoinUi` above
   * (which also drives the join chime/invitation, deliberately left unwidened: a lone stale
   * self-presence with nobody else in the room isn't "someone joined," so it shouldn't chime),
   * this also covers the case where the only "call in progress" signal is the local user's own
   * stale presence.
   */
  const spaceCallShowRefreshUi =
    spaceCallShowJoinUi ||
    (showSidebarCallChrome &&
      spaceCallShowJoinStrip &&
      spaceCallSelfStalePresence &&
      !inSpaceCall);

  const spaceCallShowJoinChime = spaceCallShowJoinUi;

  const joinChimeNotification = useMemo(
    () => ({
      title: t('callJoinNotificationTitle'),
      body: t('callJoinNotificationBody', {
        count: spaceCallRoomGroupDeviceCount,
      }),
    }),
    [t, spaceCallRoomGroupDeviceCount],
  );

  // Slug of the open thread only when it is known to be a signal's. A
  // proposal thread with no channel would link to a signal page that does
  // not exist.
  const openSignalSlug = openSignalThreadSlug({
    inCoherenceMode: mode === 'coherence',
    slug: coherenceSlug,
    channel: coherenceChannel,
    itemHref: coherenceItemHref,
  });

  const callJoinNotificationTarget = useMemo(() => {
    // #2955: link to the call's space (a Messages channel's own space), not the browsed page.
    const slug = callSpaceSlug?.trim();
    const rid = roomId?.trim();
    if (!slug || !rid) return null;
    return {
      lang: locale,
      spaceSlug: slug,
      roomId: rid,
      signalSlug: openSignalSlug,
    };
  }, [callSpaceSlug, roomId, locale, openSignalSlug]);

  const { joinAlertSoundEnabled, setJoinAlertSoundEnabled } = useCallJoinChime({
    callUiEnabled,
    roomId,
    showJoinOpportunity: spaceCallShowJoinChime,
    roomCallDeviceCount: spaceCallRoomGroupDeviceCount,
    notification: joinChimeNotification,
    notificationTarget: callJoinNotificationTarget,
    openJoin: routes.openCallJoin,
    matrixSessionReady: isMatrixAuthenticated && Boolean(client),
  });

  const showJoinInvitationOpportunity = spaceCallShowJoinUi;
  const {
    open: joinInviteOpen,
    dismiss: dismissJoinInvite,
    setOpen: setJoinInviteOpen,
  } = useCallJoinInvitation({
    roomId,
    showJoinOpportunity: showJoinInvitationOpportunity,
  });
  const showCallScaleWarning = shouldShowCallScaleWarning(
    spaceCallRoomGroupDeviceCount,
  );
  const [signalDeepLinkNotice, setSignalDeepLinkNotice] = useState<
    string | null
  >(null);
  const signalDeepLinkEpochRef = useRef(0);
  /** Slugs that 404'd this visit — do not put them back into `?signal=`. */
  const rejectedSignalSlugsRef = useRef(new Set<string>());
  const previousSignalChatSlugRef = useRef<string | null | undefined>(
    undefined,
  );
  const previousSignalUrlSlugRef = useRef<string | null | undefined>(undefined);
  const previousSignalChoiceRef = useRef<string | null>(null);
  /**
   * Back from a space signal closes the panel. The thread stays mounted until
   * the sidebar finishes sliding away, so the space room does not appear in
   * its place. Cleared before mode returns to space.
   */
  const signalDismissUntilClosedRef = useRef(false);
  const signalDismissTimerRef = useRef<number | null>(null);

  /** Leave signal/coherence chat without the deep-link effect re-opening from `?signal=`. */
  const exitCoherenceChat = useCallback(() => {
    signalDeepLinkEpochRef.current += 1;
    // Drop any in-flight room open so a late resolve cannot reopen the panel.
    joinEpochRef.current += 1;
    setSignalDeepLinkNotice(null);
    setIsJoining(false);

    const hasSignalDeepLink =
      Boolean(readLiveSearchParam('signal')) ||
      Boolean(searchParams?.get('signal')?.trim()) ||
      Boolean(readLiveSearchParam('msg')) ||
      Boolean(searchParams?.get('msg')?.trim());
    if (hasSignalDeepLink) {
      const next = new URLSearchParams(searchParams?.toString() ?? '');
      next.delete('signal');
      next.delete('msg');
      const qs = next.toString();
      const cleaned = qs ? `${pathname}?${qs}` : pathname;
      if (typeof window !== 'undefined') {
        window.history.replaceState(window.history.state, '', cleaned);
      }
      router.replace(cleaned, { scroll: false });
    }

    // Messages already closes the panel. On a space signals screen, back must
    // do the same — not fall through to the space room. The top-right chat
    // icon still opens space channels once mode returns to space.
    if (
      shouldDelaySpaceSignalReset({
        coherenceSlug,
        routeSpaceSlug,
        isConnectionsPage,
        sidebarOpen,
      })
    ) {
      if (signalDismissTimerRef.current != null) {
        window.clearTimeout(signalDismissTimerRef.current);
      }
      signalDismissUntilClosedRef.current = true;
      closeHumanChatPanel();
      setOpenMobile(false);
      // duration-300 on the offcanvas sidebar. Reset after it is off screen.
      signalDismissTimerRef.current = window.setTimeout(() => {
        signalDismissTimerRef.current = null;
        signalDismissUntilClosedRef.current = false;
        closeCoherenceChat();
      }, 320);
      return;
    }

    if (signalDismissTimerRef.current != null) {
      window.clearTimeout(signalDismissTimerRef.current);
      signalDismissTimerRef.current = null;
    }
    signalDismissUntilClosedRef.current = false;
    closeCoherenceChat();
    if (isConnectionsPage) {
      closeHumanChatPanel();
      setOpenMobile(false);
    }
  }, [
    closeCoherenceChat,
    closeHumanChatPanel,
    coherenceSlug,
    isConnectionsPage,
    pathname,
    routeSpaceSlug,
    router,
    searchParams,
    setOpenMobile,
    sidebarOpen,
  ]);

  const pendingCallStartNotifyRef = useRef(false);
  const callStartedNotifyRoomRef = useRef<string | null>(null);

  const markPendingCallStartNotify = useCallback(() => {
    if (!spaceCallShowJoinStrip) {
      pendingCallStartNotifyRef.current = true;
    }
  }, [spaceCallShowJoinStrip]);

  const spaceCallBusyJoining =
    spaceCallState === 'initializing' ||
    spaceCallState === 'awaiting_media' ||
    spaceCallState === 'connecting';

  const resolveCallLaunchContext = useCallback(() => {
    const isSignalChannel =
      mode === 'coherence' &&
      (!coherenceChannel || coherenceChannel === 'signal');
    return mode === 'coherence' && coherenceTitle?.trim()
      ? {
          signalTitle: coherenceTitle.trim(),
          signalSlug: isSignalChannel
            ? coherenceSlug?.trim() || undefined
            : undefined,
          roomTitle: coherenceTitle.trim(),
        }
      : (() => {
          const roomTitle = resolveCallRecordingRoomTitle(
            client,
            roomId,
            space?.title,
          );
          return roomTitle ? { roomTitle } : undefined;
        })();
  }, [
    client,
    coherenceChannel,
    coherenceSlug,
    coherenceTitle,
    mode,
    roomId,
    space?.title,
  ]);

  const peerPersonId =
    isDirectConversation &&
    coherencePeerPerson?.id &&
    coherencePeerPerson.id > 0
      ? coherencePeerPerson.id
      : null;
  const { person: dmPeerPerson, isLoading: dmPeerPersonLoading } =
    usePersonById({
      id: peerPersonId ?? undefined,
    });
  const peerPersonIds = useMemo(
    () => (peerPersonId ? [peerPersonId] : []),
    [peerPersonId],
  );
  const {
    personIdToMatrixUserId: peerPersonIdToMatrixUserId,
    isLoading: peerMatrixIdsLoading,
  } = useMatrixUserIdsByPersonIds({
    personIds: peerPersonIds,
  });
  const peerMatrixIdsRef = useRef(peerPersonIdToMatrixUserId);
  peerMatrixIdsRef.current = peerPersonIdToMatrixUserId;
  const peerMatrixIdsLoadingRef = useRef(peerMatrixIdsLoading);
  peerMatrixIdsLoadingRef.current = peerMatrixIdsLoading;
  const personPanelCallEnsureGenerationRef = useRef(0);
  const signalThreadCallGenerationRef = useRef(0);
  const coherenceSlugRef = useRef(coherenceSlug);
  coherenceSlugRef.current = coherenceSlug;
  const coherenceChannelRef = useRef(coherenceChannel);
  coherenceChannelRef.current = coherenceChannel;
  const personPanelCallSelectionRef = useRef(
    personPanelCallSelectionOf({
      personId: peerPersonId,
      title: coherenceTitle,
      roomId,
      coherenceRoomId,
    }),
  );
  personPanelCallSelectionRef.current = personPanelCallSelectionOf({
    personId: peerPersonId,
    title: coherenceTitle,
    roomId,
    coherenceRoomId,
  });

  const refusePersonPanelCallStart = useCallback(() => {
    setError(tMember('matrixPersonUnavailable'));
    if (shouldLeaveCallOnPersonPanelRefuse(callSessionRoomId, roomId)) {
      void leaveSpaceCall();
    }
    dismissSpaceCallError();
  }, [
    callSessionRoomId,
    dismissSpaceCallError,
    leaveSpaceCall,
    roomId,
    tMember,
  ]);

  const waitForPeerMatrixUserId = useCallback(async (personId: number) => {
    let sawLoading = peerMatrixIdsLoadingRef.current;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const mxid = peerMatrixIdsRef.current[personId]?.trim();
      if (mxid) return mxid;
      if (peerMatrixIdsLoadingRef.current) sawLoading = true;
      if (sawLoading && !peerMatrixIdsLoadingRef.current) return null;
      await new Promise((resolve) => window.setTimeout(resolve, 100));
    }
    return peerMatrixIdsRef.current[personId]?.trim() || null;
  }, []);

  const bindEnsuredPersonPanelRoom = useCallback(
    (ensuredRoomId: string) => {
      const title = coherenceTitle?.trim() || '';
      openCoherenceChat(ensuredRoomId, title, '', null, null, {
        peerPerson: coherencePeerPerson,
      });
      setRoomId(ensuredRoomId);
      bindRoomContext(ensuredRoomId, null, authToken?.trim() || null);
    },
    [
      authToken,
      bindRoomContext,
      coherencePeerPerson,
      coherenceTitle,
      openCoherenceChat,
    ],
  );

  const ensurePersonPanelCallRoom = useCallback(
    async (isSelectionCurrent: () => boolean) => {
      const personId = peerPersonId;
      const title = coherenceTitle?.trim() || '';
      const matched = matchedDirectRoomId(roomId, coherenceRoomId);
      if (personId) {
        try {
          const ensured = await openOrEnsurePersonRoom({
            getMatrix: () => matrixRef.current,
            personId,
            title,
            waitForMatrixUserId: waitForPeerMatrixUserId,
          });
          if (!isSelectionCurrent()) throw new PersonPanelCallAborted();
          rememberPersonDirectRoom(personId, ensured);
          bindEnsuredPersonPanelRoom(ensured);
          return ensured;
        } catch (error) {
          if (error instanceof PersonPanelCallAborted) throw error;
          if (!matched) throw error;
        }
      }
      if (matched) {
        try {
          await matrixRef.current.joinRoom(matched);
        } catch {
          // Already joined; the ids already agree so this is a real current DM.
        }
        if (!isSelectionCurrent()) throw new PersonPanelCallAborted();
        bindEnsuredPersonPanelRoom(matched);
        return matched;
      }
      throw new Error('Person panel call has no DM room to ensure');
    },
    [
      bindEnsuredPersonPanelRoom,
      coherenceRoomId,
      coherenceTitle,
      peerPersonId,
      roomId,
      waitForPeerMatrixUserId,
    ],
  );

  const launchPersonPanelCall = useCallback(
    (kind: 'audio' | 'video', targetRoomId: string) => {
      const callRoomId = targetRoomId.trim();
      if (!callRoomId) return;
      if (inSpaceCall) return;
      markPendingCallStartNotify();
      const launchContext = resolveCallLaunchContext();
      if (spaceCallSelfStalePresence) {
        refreshSpaceCall(
          kind,
          callRoomId,
          callSpaceSlug,
          undefined,
          authToken,
          launchContext,
        );
        return;
      }
      const start = kind === 'audio' ? startAudioForRoom : startVideoForRoom;
      void start(
        callRoomId,
        callSpaceSlug,
        undefined,
        authToken,
        launchContext,
      );
    },
    [
      authToken,
      callSpaceSlug,
      inSpaceCall,
      markPendingCallStartNotify,
      refreshSpaceCall,
      resolveCallLaunchContext,
      spaceCallSelfStalePresence,
      startAudioForRoom,
      startVideoForRoom,
    ],
  );

  const startPersonPanelCall = useCallback(
    (kind: 'audio' | 'video') => {
      const plan = planPersonPanelCall({
        isDirectConversation,
        roomId,
        coherenceRoomId,
        hasHumanMessages,
      });
      const generation = ++personPanelCallEnsureGenerationRef.current;
      const started = personPanelCallSelectionRef.current;
      const isSelectionCurrent = () =>
        personPanelCallEnsureGenerationRef.current === generation &&
        personPanelCallSelectionMatches(
          started,
          personPanelCallSelectionRef.current,
        );
      void runPersonPanelCallPlan({
        plan,
        ensureRoom: () => ensurePersonPanelCallRoom(isSelectionCurrent),
        isSelectionCurrent,
        onRefuse: refusePersonPanelCallStart,
        onStart: (targetRoomId) => {
          if (!isSelectionCurrent()) return;
          launchPersonPanelCall(kind, targetRoomId);
        },
      }).catch((error) => {
        if (error instanceof PersonPanelCallAborted) return;
        if (
          error instanceof OpenPersonRoomFailure &&
          error.code === 'no-matrix-id'
        ) {
          setError(tMember('matrixPersonUnavailable'));
          return;
        }
        setError(tMember('callFailed'));
      });
    },
    [
      coherenceRoomId,
      ensurePersonPanelCallRoom,
      hasHumanMessages,
      isDirectConversation,
      launchPersonPanelCall,
      refusePersonPanelCallStart,
      roomId,
      tMember,
    ],
  );

  const startSignalThreadCall = useCallback(
    (kind: 'audio' | 'video') => {
      if (blockSpaceChatForMembership) return;
      const slug = coherenceSlug?.trim() || '';
      const spaceRoomId =
        space?.chatRoomId?.trim() ||
        (coherenceSpaceSlug?.trim()
          ? getStoredRoomId(coherenceSpaceSlug.trim())
          : null);
      const coherenceId = coherenceRoomId?.trim() || '';
      const plan = planSignalThreadCall({
        isSignalThread: signalCallThread,
        signalSlug: slug,
        coherenceRoomId,
        coherenceRoomType: coherenceId
          ? matrixClientRef.current?.getRoom(coherenceId)?.getType() ?? null
          : null,
        ownedRoomType: HYPHA_ROOM_TYPES.signal,
        spaceRoomId,
      });
      if (plan.action === 'refuse') {
        if (plan.reason === 'other-room') {
          // The stored room is known to be another chat; it is never replaced (#2837).
          console.warn(
            '[HumanRightPanel] Signal call refused: the stored room is another chat',
            { signalSlug: slug, roomId: coherenceId },
          );
          setError(t('failedToJoinRoom'));
        }
        return;
      }
      const generation = ++signalThreadCallGenerationRef.current;
      const startedSlug = slug;
      const isCurrent = () =>
        signalThreadCallGenerationRef.current === generation &&
        (coherenceSlugRef.current?.trim() || '') === startedSlug;
      void runSignalThreadCallPlan({
        plan,
        currentRoomId: roomId,
        isCurrent,
        ensureRoom: async () => {
          if (!isCurrent()) throw new SignalThreadCallAborted();
          if (blockSpaceChatForMembership) {
            throw new Error('Signal call requires space membership');
          }
          // The server returns the signal's room: the one it linked now, or the one another
          // request linked first (#2837). It is checked, never replaced.
          const signalRoom = await getSignalRoom(startedSlug);
          if (!isCurrent()) throw new SignalThreadCallAborted();
          const room = assertEnsuredSignalCallRoom({
            roomId: signalRoom,
            spaceRoomId,
            ownedRoomType: HYPHA_ROOM_TYPES.signal,
            readRoom: (id) => {
              const known = matrixClientRef.current?.getRoom(id);
              return known ? { type: known.getType() ?? null } : null;
            },
          });
          openCoherenceChat(
            room,
            coherenceTitle || '',
            startedSlug,
            coherenceDescription,
            coherenceSpaceSlug,
            { channel: coherenceChannel, itemHref: coherenceItemHref },
          );
          roomIdRef.current = room;
          setRoomId(room);
          return room;
        },
        joinRoom: async (target) => {
          const joined = await matrixRef.current.joinRoom(target);
          if (!isCurrent()) throw new SignalThreadCallAborted();
          const id = (joined || target).trim();
          // The kind of a room this client had not synced is only known after the join.
          if (
            !signalCallRoomIsOwned(
              matrixClientRef.current?.getRoom(id)?.getType(),
              HYPHA_ROOM_TYPES.signal,
            )
          ) {
            throw new Error('Signal call must not use another chat');
          }
          roomIdRef.current = id;
          setRoomId(id);
        },
        onStart: (target) => {
          if (!isCurrent()) return;
          launchPersonPanelCall(kind, target);
        },
      }).catch((error) => {
        if (error instanceof SignalThreadCallAborted) return;
        if (!isCurrent()) return;
        console.warn('[HumanRightPanel] Signal call did not start:', {
          signalSlug: startedSlug,
          error,
        });
        setError(t('failedToJoinRoom'));
      });
    },
    [
      blockSpaceChatForMembership,
      coherenceDescription,
      coherenceRoomId,
      coherenceSlug,
      coherenceSpaceSlug,
      coherenceTitle,
      getSignalRoom,
      launchPersonPanelCall,
      openCoherenceChat,
      roomId,
      signalCallThread,
      space?.chatRoomId,
      t,
    ],
  );

  const handleCallAudio = useCallback(() => {
    if (signalCallThread) {
      startSignalThreadCall('audio');
      return;
    }
    startPersonPanelCall('audio');
  }, [signalCallThread, startPersonPanelCall, startSignalThreadCall]);

  const handleCallVideo = useCallback(() => {
    if (signalCallThread) {
      startSignalThreadCall('video');
      return;
    }
    startPersonPanelCall('video');
  }, [signalCallThread, startPersonPanelCall, startSignalThreadCall]);

  /**
   * "Join this room's call instead" — for the case where the room being viewed has its own
   * active call but the user is already bound to a call in a *different* room.
   * `startAudioForRoom`/`startVideoForRoom` silently no-op while pinned to another room
   * (see `global-call-dock-context.tsx`), so the old call must actually end first. But
   * `callSessionRoomId` only clears via a `useEffect` reacting to `call.callState === 'idle'`,
   * not synchronously when `leave()`'s promise resolves — awaiting the promise and then
   * immediately calling `handleCallAudio`/`handleCallVideo` would race that and likely fail
   * on the first click. Instead, record the intent and let an effect fire the join once
   * `callSessionRoomId` has actually cleared.
   */
  const [pendingCallSwitch, setPendingCallSwitch] = useState<{
    kind: 'audio' | 'video';
    roomId: string;
  } | null>(null);

  const handleJoinCurrentRoomCallInstead = useCallback(
    (kind: 'audio' | 'video') => {
      if (callSessionRoomId && callSessionRoomId !== roomId) {
        const targetRoomId = roomId;
        if (!targetRoomId) return;
        setPendingCallSwitch({ kind, roomId: targetRoomId });
        leaveSpaceCall().catch(() => {
          setPendingCallSwitch((prev) =>
            prev && prev.roomId === targetRoomId ? null : prev,
          );
        });
        return;
      }
      if (kind === 'audio') {
        handleCallAudio();
      } else {
        handleCallVideo();
      }
    },
    [
      callSessionRoomId,
      roomId,
      leaveSpaceCall,
      handleCallAudio,
      handleCallVideo,
    ],
  );

  useEffect(() => {
    if (!pendingCallSwitch) return;
    // User navigated away from the room they meant to join before the leave completed —
    // abandon the switch instead of joining whatever room happens to be open now.
    if (pendingCallSwitch.roomId !== roomId) {
      setPendingCallSwitch(null);
      return;
    }
    if (callSessionRoomId && callSessionRoomId !== roomId) return;
    const { kind } = pendingCallSwitch;
    setPendingCallSwitch(null);
    if (kind === 'audio') {
      handleCallAudio();
    } else {
      handleCallVideo();
    }
  }, [
    pendingCallSwitch,
    callSessionRoomId,
    roomId,
    handleCallAudio,
    handleCallVideo,
  ]);

  const handleCallLeave = useCallback(() => {
    void leaveSpaceCall();
  }, [leaveSpaceCall]);

  const handleCallToggleMic = useCallback(() => {
    void setSpaceCallMicMuted(!spaceCallMicMuted);
  }, [setSpaceCallMicMuted, spaceCallMicMuted]);

  const handleCallToggleCamera = useCallback(() => {
    void setSpaceCallCameraMuted(!spaceCallVideoMuted);
  }, [setSpaceCallCameraMuted, spaceCallVideoMuted]);

  const {
    onStartScreenshare: handleCallStartScreenshare,
    onStopScreenshare: handleCallStopScreenshare,
    screenshareTabAudioPromptDialog,
  } = useScreenshareTabAudioPrompt({
    isScreensharing: spaceCallScreensharing,
    remoteScreenshareActive: spaceCallRemoteScreenshareActive,
    setScreensharingEnabled: setSpaceCallScreensharingEnabled,
    toggleScreensharing: toggleSpaceCallScreensharing,
  });

  const handleCallVoiceProcessingPresetChange = useCallback(
    (preset: 'standard' | 'voice_isolation' | 'music') => {
      void setSpaceCallVoiceProcessingPreset(preset);
    },
    [setSpaceCallVoiceProcessingPreset],
  );

  const handleRetrySpaceCall = useCallback(() => {
    retrySpaceCall();
  }, [retrySpaceCall]);

  /** Bumps when Matrix room membership changes so `@` mention candidates + button state refresh without reload. */
  const [mentionMembershipEpoch, setMentionMembershipEpoch] = useState(0);
  /** Bumps on tab focus / visibility to re-resolve sender labels after idle JWT or roster revalidation. */
  const [memberLabelEpoch, setMemberLabelEpoch] = useState(0);
  const [matrixProfileLabelByUserId, setMatrixProfileLabelByUserId] = useState<
    Record<string, string>
  >({});
  const profileLookupInFlightRef = useRef<Set<string>>(new Set());
  const profileLookupAttemptedRef = useRef<Set<string>>(new Set());

  const { data: directoryHome } = useMemberIntelligence(null, {
    enabled: isDirectConversation,
  });
  const directoryPersonIds = useMemo(() => {
    if (!directoryHome) return [];
    return [
      directoryHome.person?.id,
      ...(directoryHome.connections ?? []).map((person) => person.id),
    ].filter((id): id is number => Number.isFinite(id) && id > 0);
  }, [directoryHome]);
  const { personIdToMatrixUserId: directoryMxids } =
    useMatrixUserIdsByPersonIds({
      personIds: directoryPersonIds,
    });
  const roomMemberMxids = useMemo(() => {
    if ((!isDirectConversation && !isPipelineThread) || !client || !roomId)
      return [];
    const room = client.getRoom(roomId);
    if (!room) return [];
    return room
      .getMembers()
      .map((member) => member.userId?.trim())
      .filter((id): id is string => Boolean(id));
  }, [
    client,
    isDirectConversation,
    isPipelineThread,
    mentionMembershipEpoch,
    roomId,
  ]);
  const roomMemberSubs = useMemo(
    () => uniqueCanonicalPrivySubsFromMxids(roomMemberMxids),
    [roomMemberMxids],
  );
  const { peopleBySub: roomPeopleBySub } = usePeopleBySubs({
    subs: isDirectConversation || isPipelineThread ? roomMemberSubs : [],
  });
  const roomPersonByMxid = useMemo(() => {
    const byMxid = new Map<
      string,
      {
        label: string;
        nickname: string | null;
        slug: string | null;
        avatarUrl: string | null;
      }
    >();
    for (const userId of roomMemberMxids) {
      const sub = matrixUserIdToCanonicalPrivySub(userId);
      const person = sub ? roomPeopleBySub.get(sub) : undefined;
      if (!person) continue;
      const label =
        [person.name, person.surname].filter(Boolean).join(' ').trim() ||
        person.nickname?.trim() ||
        '';
      if (!label) continue;
      byMxid.set(userId, {
        label,
        nickname: person.nickname,
        slug: person.slug,
        avatarUrl: person.avatarUrl,
      });
    }
    return byMxid;
  }, [roomMemberMxids, roomPeopleBySub]);
  const directoryLabelByMxid = useMemo(() => {
    const labels = new Map<string, string>();
    const setLabel = (mxid: string, label: string) => {
      labels.set(mxid, label);
      labels.set(mxid.toLowerCase(), label);
    };
    for (const [userId, profile] of roomPersonByMxid) {
      setLabel(userId, profile.label);
    }
    if (!directoryHome) return labels;
    const people = [
      directoryHome.person,
      ...(directoryHome.connections ?? []),
    ].filter((person): person is NonNullable<typeof person> => Boolean(person));
    for (const person of people) {
      const mxid = directoryMxids[person.id]?.trim();
      const label =
        [person.name, person.surname].filter(Boolean).join(' ').trim() ||
        person.nickname?.trim();
      if (mxid && label) setLabel(mxid, label);
    }
    return labels;
  }, [directoryHome, directoryMxids, roomPersonByMxid]);

  const rosterSubs = useMemo(
    () =>
      spaceMembers
        .map((p) => p.sub?.trim())
        .filter((s): s is string => Boolean(s)),
    [spaceMembers],
  );
  const rosterPersonIds = useMemo(
    () => [
      ...new Set([
        ...spaceMembers
          .map((p) => p.id)
          .filter((id): id is number => Number.isFinite(id) && id > 0),
        ...pipelineTeamPersonIds,
      ]),
    ],
    [pipelineTeamPersonIds, spaceMembers],
  );

  const { subToMatrixUserId } = useMatrixUserIdsByPrivySubs({
    privySubs: rosterSubs,
  });
  const { personIdToMatrixUserId, isLoading: rosterMatrixIdsLoading } =
    useMatrixUserIdsByPersonIds({
      personIds: rosterPersonIds,
    });

  /** Same source as `@` mention labels: Hypha roster wins over Matrix bridge displaynames. */
  const matrixUserIdToPersonLabel = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of spaceMembers) {
      let mxid = personIdToMatrixUserId[p.id]?.trim();
      if (!mxid) {
        const sub = p.sub?.trim();
        if (sub) mxid = subToMatrixUserId[sub]?.trim();
      }
      if (!mxid) continue;
      m.set(mxid, personRosterLabel(p, t('unknownMember')));
    }
    return m;
  }, [spaceMembers, personIdToMatrixUserId, subToMatrixUserId, t]);

  /** Hypha profile photos keyed by Matrix MXID — preferred over Matrix MXC avatars in the timeline. */
  const matrixUserIdToPersonAvatar = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of spaceMembers) {
      const url = p.avatarUrl?.trim();
      if (!url) continue;
      let mxid = personIdToMatrixUserId[p.id]?.trim();
      if (!mxid) {
        const sub = p.sub?.trim();
        if (sub) mxid = subToMatrixUserId[sub]?.trim();
      }
      if (!mxid) continue;
      m.set(mxid, url);
      m.set(mxid.toLowerCase(), url);
    }
    return m;
  }, [spaceMembers, personIdToMatrixUserId, subToMatrixUserId]);

  /** Fallback roster lookup using Matrix localpart == Privy sub (same `useMembers` roster source as chat Members tab). */
  const personLabelByPrivySub = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of spaceMembers) {
      const sub = p.sub?.trim();
      if (!sub) continue;
      m.set(sub, personRosterLabel(p, t('unknownMember')));
    }
    return m;
  }, [spaceMembers, t]);

  const personAvatarByPrivySub = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of spaceMembers) {
      const sub = p.sub?.trim();
      const url = p.avatarUrl?.trim();
      if (!sub || !url) continue;
      m.set(sub, url);
    }
    return m;
  }, [spaceMembers]);

  /**
   * Roster ids that already have a real name. "Unknown" is not a name — those
   * people still go through the timeline lookup.
   */
  const namedRosterMatrixUserIds = useMemo(() => {
    const ids = new Set<string>();
    const unknownMemberLabel = t('unknownMember');
    for (const [id, label] of matrixUserIdToPersonLabel) {
      if (looksLikePlaceholderMemberLabel(label, unknownMemberLabel)) continue;
      if (!pickUserVisibleMemberLabel(id, label)) continue;
      ids.add(id);
      ids.add(id.toLowerCase());
    }
    return ids;
  }, [matrixUserIdToPersonLabel, t]);
  const namedRosterSubs = useMemo(() => {
    const subs = new Set<string>();
    const unknownMemberLabel = t('unknownMember');
    for (const [sub, label] of personLabelByPrivySub) {
      if (looksLikePlaceholderMemberLabel(label, unknownMemberLabel)) continue;
      subs.add(sub);
    }
    return subs;
  }, [personLabelByPrivySub, t]);

  // The roster above only holds the space this thread was opened for. People
  // from outside it who wrote or are mentioned here, and everyone when the
  // thread has no space, are named from their Hypha profile instead. It waits
  // for the roster, so a space chat does not ask for the members it is about
  // to know.
  const rosterSettled =
    !spaceSlug?.trim() ||
    (!isSpaceLoading && !isSpaceRosterLoading && !rosterMatrixIdsLoading);
  const timelinePeopleBySub = useTimelinePeople({
    messages,
    enabled: !isDirectConversation && !isPipelineThread && rosterSettled,
    currentUserId,
    namedMatrixUserIds: namedRosterMatrixUserIds,
    namedSubs: namedRosterSubs,
  });

  const matrixLocalpartToPrivySub = useCallback(
    (userId: string): string | null => {
      return matrixUserIdToCanonicalPrivySub(userId);
    },
    [],
  );

  const resolveMemberLabel = useCallback(
    (userId: string | undefined) => {
      if (!userId) return t('unknownMember');
      if (isHyphaBotMatrixIdentity(userId)) {
        return agentMentionLabel;
      }
      if (currentUserId && userId === currentUserId) {
        const full = [me?.name, me?.surname].filter(Boolean).join(' ').trim();
        return full || t('you');
      }
      // 1:1 DM opened from Messages already has the peer Person by id.
      // Match via personId→MXID (multi-env link lookup) — Person.sub is stripped.
      if (peerPersonId && dmPeerPerson) {
        const peerMxid = peerPersonIdToMatrixUserId[peerPersonId]?.trim();
        if (
          peerMxid &&
          (userId === peerMxid ||
            userId.toLowerCase() === peerMxid.toLowerCase())
        ) {
          const fromPeer = personRosterLabel(dmPeerPerson, '');
          if (fromPeer) return fromPeer;
        }
      }
      const directoryLabel =
        directoryLabelByMxid.get(userId)?.trim() ||
        directoryLabelByMxid.get(userId.toLowerCase())?.trim();
      if (directoryLabel) return directoryLabel;
      const unknownMemberLabel = t('unknownMember');
      const rosterLabel =
        matrixUserIdToPersonLabel.get(userId)?.trim() ||
        matrixUserIdToPersonLabel.get(userId.toLowerCase())?.trim();
      const visibleRoster = pickUserVisibleMemberLabel(userId, rosterLabel);
      if (
        visibleRoster &&
        !looksLikePlaceholderMemberLabel(visibleRoster, unknownMemberLabel)
      ) {
        return visibleRoster;
      }
      const localpartSub = matrixLocalpartToPrivySub(userId);
      if (localpartSub) {
        const fromRoom = roomPeopleBySub.get(localpartSub);
        if (fromRoom) {
          const roomLabel = personRosterLabel(fromRoom, '');
          if (roomLabel) return roomLabel;
        }
        const rosterBySub = personLabelByPrivySub.get(localpartSub)?.trim();
        const visibleBySub = pickUserVisibleMemberLabel(userId, rosterBySub);
        if (
          visibleBySub &&
          !looksLikePlaceholderMemberLabel(visibleBySub, unknownMemberLabel)
        ) {
          return visibleBySub;
        }
        const fromTimeline = timelinePeopleBySub.get(localpartSub)?.label;
        if (fromTimeline) return fromTimeline;
      }
      const profileLabel = matrixProfileLabelByUserId[userId]?.trim();
      if (
        profileLabel &&
        !looksLikeTechnicalMatrixDisplayName(profileLabel, userId)
      ) {
        return profileLabel;
      }
      if (roomId && client) {
        const room = client.getRoom(roomId);
        const member = room?.getMember(userId);
        if (member) {
          const fromMatrix = matrixMemberDisplayLabel(member, userId);
          if (!looksLikeTechnicalMatrixDisplayName(fromMatrix, userId)) {
            return fromMatrix;
          }
        }
      }
      return (
        visibleMatrixMemberName(userId, profileLabel) || t('unknownMember')
      );
    },
    [
      agentMentionLabel,
      client,
      currentUserId,
      directoryLabelByMxid,
      dmPeerPerson,
      matrixLocalpartToPrivySub,
      matrixProfileLabelByUserId,
      matrixUserIdToPersonLabel,
      me?.name,
      me?.surname,
      peerPersonId,
      peerPersonIdToMatrixUserId,
      personLabelByPrivySub,
      roomId,
      roomPeopleBySub,
      t,
      timelinePeopleBySub,
    ],
  );

  /** Hypha `Person.avatarUrl` first — Matrix MXC is only a fallback in `toUIMessage`. */
  const resolveMemberAvatar = useCallback(
    (userId: string | undefined) => {
      if (!userId) return undefined;
      if (currentUserId && userId === currentUserId) {
        return currentUserAvatarUrl?.trim() || undefined;
      }
      if (peerPersonId && dmPeerPerson) {
        const peerMxid = peerPersonIdToMatrixUserId[peerPersonId]?.trim();
        const peerAvatar = dmPeerPerson.avatarUrl?.trim();
        if (
          peerAvatar &&
          peerMxid &&
          (userId === peerMxid ||
            userId.toLowerCase() === peerMxid.toLowerCase())
        ) {
          return peerAvatar;
        }
      }
      const fromRoster = matrixUserIdToPersonAvatar.get(userId)?.trim();
      if (fromRoster) return fromRoster;
      // Case-insensitive MXID key (Messages `facesWithProfiles` lowercases).
      const fromRosterCi = matrixUserIdToPersonAvatar
        .get(userId.toLowerCase())
        ?.trim();
      if (fromRosterCi) return fromRosterCi;
      const localpartSub = matrixLocalpartToPrivySub(userId);
      if (localpartSub) {
        // DM / group peers are often not on the open space roster — use the
        // room-member Hypha profiles Messages already loads for faces.
        const fromRoom = roomPeopleBySub.get(localpartSub)?.avatarUrl?.trim();
        if (fromRoom) return fromRoom;
        const bySub = personAvatarByPrivySub.get(localpartSub)?.trim();
        if (bySub) return bySub;
        const fromTimeline = timelinePeopleBySub.get(localpartSub)?.avatarUrl;
        if (fromTimeline) return fromTimeline;
      }
      return undefined;
    },
    [
      currentUserAvatarUrl,
      currentUserId,
      dmPeerPerson,
      matrixLocalpartToPrivySub,
      matrixUserIdToPersonAvatar,
      peerPersonId,
      peerPersonIdToMatrixUserId,
      personAvatarByPrivySub,
      roomPeopleBySub,
      timelinePeopleBySub,
    ],
  );

  const rawMentionCandidates = useMemo((): ChatMentionCandidate[] => {
    const roomMemberCandidates = (): ChatMentionCandidate[] => {
      if (!client || !roomId) return [];
      const room = client.getRoom(roomId);
      if (!room) return [];
      const list: ChatMentionCandidate[] = [];
      for (const member of room.getMembers()) {
        const membership = member.membership;
        if (membership !== 'join' && membership !== 'invite') continue;
        const userId = member.userId?.trim();
        if (!userId) continue;
        if (currentUserId && userId === currentUserId) continue;
        const profile = roomPersonByMxid.get(userId);
        list.push({
          userId,
          displayLabel:
            directoryLabelByMxid.get(userId) ||
            profile?.label ||
            matrixMemberDisplayLabel(member, userId),
          nickname: profile?.nickname,
          slug: profile?.slug,
          avatarUrl: profile?.avatarUrl ?? undefined,
          profileLoaded: Boolean(profile),
        });
      }
      return list;
    };
    // PM / group chat: only people actually in this Matrix room — never the
    // space roster (that wrongly lets you @ people who are not in the DM).
    if (isDirectConversation) {
      const list = roomMemberCandidates();
      list.sort((left, right) =>
        left.displayLabel.localeCompare(right.displayLabel, undefined, {
          sensitivity: 'base',
        }),
      );
      return list;
    }
    // Pipeline thread: the current card team only. Room join/invite is
    // used to fill a Matrix id or label for those people, never to add
    // former teammates who are still in the room.
    if (isPipelineThread) {
      return mentionCandidatesForPersonTeam({
        spaceMembers,
        teamPersonIds: pipelineTeamPersonIds,
        personIdToMatrixUserId,
        extraCandidates: roomMemberCandidates(),
        currentUserId,
        unknownLabel: t('unknownMember'),
      });
    }
    const candidates = buildSpaceRosterMentionCandidates({
      spaceMembers,
      personIdToMatrixUserId,
      unknownLabel: t('unknownMember'),
    });
    if (!currentUserId) return candidates;
    return candidates.filter((candidate) => candidate.userId !== currentUserId);
  }, [
    client,
    currentUserId,
    directoryLabelByMxid,
    isDirectConversation,
    isPipelineThread,
    pipelineTeamPersonIds,
    roomPersonByMxid,
    mentionMembershipEpoch,
    personIdToMatrixUserId,
    roomId,
    spaceMembers,
    t,
  ]);

  useEffect(() => {
    if (!client || rawMentionCandidates.length === 0) return;
    const unresolved = rawMentionCandidates.filter((candidate) => {
      if (profileLookupAttemptedRef.current.has(candidate.userId)) return false;
      if (matrixProfileLabelByUserId[candidate.userId]) return false;
      if (matrixUserIdToCanonicalPrivySub(candidate.userId)) return false;
      if (matrixUserIdToPersonLabel.has(candidate.userId)) return false;
      return looksLikeTechnicalMatrixDisplayName(
        candidate.displayLabel,
        candidate.userId,
      );
    });
    if (unresolved.length === 0) return;

    const batch = unresolved.slice(0, 3);
    for (const candidate of batch) {
      const userId = candidate.userId;
      if (profileLookupInFlightRef.current.has(userId)) continue;
      if (profileLookupAttemptedRef.current.has(userId)) continue;
      profileLookupInFlightRef.current.add(userId);
      profileLookupAttemptedRef.current.add(userId);
      void client
        .getProfileInfo(userId)
        .then((profile) => {
          const displayName =
            typeof profile?.displayname === 'string'
              ? profile.displayname.trim()
              : '';
          if (
            !displayName ||
            looksLikeTechnicalMatrixDisplayName(displayName, userId)
          ) {
            return;
          }
          setMatrixProfileLabelByUserId((prev) => {
            if (prev[userId] === displayName) return prev;
            return { ...prev, [userId]: displayName };
          });
        })
        .catch(() => {
          // Best-effort lookup; keep existing fallback when unavailable.
        })
        .finally(() => {
          profileLookupInFlightRef.current.delete(userId);
        });
    }
  }, [
    client,
    rawMentionCandidates,
    matrixProfileLabelByUserId,
    matrixUserIdToPersonLabel,
  ]);

  const mergeMentionDisplayLabel = useCallback(
    (userId: string, displayLabel: string) => {
      const trimmedLabel = displayLabel.trim();
      if (!trimmedLabel) return;
      setMentionDisplayOverride((prev) => {
        if (prev[userId] === trimmedLabel) return prev;
        return { ...prev, [userId]: trimmedLabel };
      });
    },
    [],
  );

  const isSignalThread =
    mode === 'coherence' &&
    Boolean(coherenceSlug?.trim()) &&
    (!coherenceChannel || coherenceChannel === 'signal');
  useEffect(() => {
    setActiveTab((tab) =>
      tab === (isSignalThread ? 'members' : 'mentions') ? 'chat' : tab,
    );
  }, [isSignalThread]);
  const archivedGroup =
    isDirectConversation &&
    isArchivedGroupRoom(client?.getRoom(roomId ?? undefined));
  const chatComposerLocked =
    isJoining || blockSpaceChatForMembership || archivedGroup;
  const chatComposerLockedMessage = blockSpaceChatForMembership
    ? tCommon('joinSpaceToUse')
    : archivedGroup
    ? t('archivedGroupReadOnly')
    : isJoining
    ? t('connectionReconnectingDescription')
    : undefined;

  useEffect(() => {
    if (spaceCallState !== 'connected') return;
    if (!pendingCallStartNotifyRef.current) return;
    if (!callUiEnabled || !roomId?.trim() || !callSpaceSlug || !authToken) {
      return;
    }

    const stableRoomId = roomId.trim();
    if (callStartedNotifyRoomRef.current === stableRoomId) return;

    pendingCallStartNotifyRef.current = false;
    callStartedNotifyRoomRef.current = stableRoomId;

    const lang = locale;
    const target = callJoinNotificationTarget;
    const deepLink = routes.callJoinLink(
      target?.spaceSlug?.trim() && target.lang?.trim()
        ? target
        : {
            lang,
            spaceSlug: callSpaceSlug,
            roomId: stableRoomId,
            signalSlug: openSignalSlug,
          },
    );
    const actorDisplayName =
      [me?.name, me?.surname].filter(Boolean).join(' ').trim() ||
      me?.nickname?.trim() ||
      t('you');
    const contextLabel =
      mode === 'coherence'
        ? coherenceTitle?.trim() || coherenceSlug?.trim() || space?.title
        : space?.title?.trim() || callSpaceSlug;

    void notifyCallStarted({
      actorSlug: me?.slug,
      actorDisplayName,
      spaceSlug: callSpaceSlug,
      contextLabel,
      scope: 'space_members',
      url: deepLink,
    }).catch((notifyErr) => {
      console.warn(
        '[HumanRightPanel] Call-start notification dispatch failed:',
        notifyErr,
      );
    });
  }, [
    authToken,
    callJoinNotificationTarget,
    callUiEnabled,
    coherenceChannel,
    coherenceItemHref,
    openSignalSlug,
    coherenceSlug,
    coherenceTitle,
    me?.name,
    me?.nickname,
    me?.slug,
    me?.surname,
    mode,
    notifyCallStarted,
    locale,
    roomId,
    routes,
    space?.title,
    spaceCallState,
    callSpaceSlug,
    t,
  ]);

  useEffect(() => {
    if (
      spaceCallState === 'idle' ||
      spaceCallState === 'error' ||
      spaceCallState === 'disconnecting'
    ) {
      pendingCallStartNotifyRef.current = false;
      callStartedNotifyRoomRef.current = null;
    }
  }, [spaceCallState]);

  const mentionCandidates = useMemo((): ChatMentionCandidate[] => {
    const networkRoom = isNetworkSpaceChat || coherenceChannel === 'network';
    const agentIcon: ChatMentionAgentIcon =
      coherenceChannel === 'context'
        ? { kind: 'context' }
        : networkRoom || isDirectConversation || !spaceSlug?.trim()
        ? { kind: 'network' }
        : {
            kind: 'space',
            logoUrl: resolveSpaceDisplayLogoUrl(
              space,
              resolvedTheme === 'dark' ? 'dark' : 'light',
            ),
          };
    // One "AI Agents" row, as in Signals. A Context room still answers as its
    // section specialist; that name is the reply label, not a tag target.
    // Quest Helper is a second row, only while that coach is in this room.
    const roster = rawMentionCandidates;
    return withQuestHelperMention(
      withMatrixAgentMention(
        roster,
        t('agentMentionLabel'),
        contextSectionAgent?.skills ?? matrixAgentSkills(t),
        agentIcon,
      ),
      coherenceChannel === 'quest' && helperMessages != null,
      agentIcon,
    );
  }, [
    coherenceChannel,
    contextSectionAgent,
    currentUserId,
    helperMessages,
    isDirectConversation,
    isNetworkSpaceChat,
    rawMentionCandidates,
    resolvedTheme,
    space,
    spaceSlug,
    t,
  ]);

  const mentionLabelByUserId = useMemo(
    () =>
      new Map(
        mentionCandidates.map((candidate) => {
          const o = mentionDisplayOverride[candidate.userId];
          if (o?.trim()) return [candidate.userId, o] as const;
          // AI Agents keeps its picker label — resolveMemberLabel falls back to the
          // Matrix localpart (e.g. hypha_bot_preview) for the bot MXID.
          if (candidate.rowKey === 'agent') {
            const agentLabel = candidate.displayLabel?.trim();
            if (agentLabel) return [candidate.userId, agentLabel] as const;
          }
          const resolved = resolveMemberLabel(candidate.userId)?.trim();
          if (resolved) return [candidate.userId, resolved] as const;
          return [
            candidate.userId,
            candidate.displayLabel?.trim() || '',
          ] as const;
        }),
      ),
    [mentionCandidates, mentionDisplayOverride, resolveMemberLabel],
  );

  /**
   * The picker's rows. Without agent replies nothing would answer a mention of
   * AI Agents, so the picker does not offer it; its label stays known above,
   * so a mention already in the room still reads as a name.
   */
  const composerMentionCandidates = useMemo(
    () =>
      mentionCandidates
        .filter(
          (candidate) =>
            chatCapabilities.agentReplies || candidate.rowKey !== 'agent',
        )
        .map((candidate) => {
          if (candidate.agentIcon || candidate.rowKey === 'agent') {
            return candidate;
          }
          const resolved = mentionLabelByUserId.get(candidate.userId)?.trim();
          if (!resolved || resolved === candidate.displayLabel) {
            return candidate;
          }
          return { ...candidate, displayLabel: resolved };
        }),
    [chatCapabilities.agentReplies, mentionCandidates, mentionLabelByUserId],
  );

  const duplicateSanitizedDisplayKeys = useMemo(
    () => computeDuplicateSanitizedDisplayKeys(mentionLabelByUserId),
    [mentionLabelByUserId],
  );

  /** Sanitized display label → MXID for converting composer `@Name` tokens before Matrix send. */
  const mentionSanitizedLabelToUserId = useMemo(() => {
    const m = new Map<string, string>();
    for (const [userId, label] of mentionLabelByUserId) {
      if (userId === QUEST_HELPER_MENTION_ID) continue;
      const key = disambiguatedMentionTokenKey(
        userId,
        label,
        duplicateSanitizedDisplayKeys,
      );
      if (!key) continue;
      m.set(key, userId);
    }
    return m;
  }, [mentionLabelByUserId, duplicateSanitizedDisplayKeys]);

  /** Composer tokens for edit use the same disambiguated keys as the send map. */
  const mentionComposerTokenLabelByUserId = useMemo(
    () =>
      new Map(
        [...mentionLabelByUserId].map(([userId, label]) => [
          userId,
          disambiguatedMentionTokenKey(
            userId,
            label,
            duplicateSanitizedDisplayKeys,
          ),
        ]),
      ),
    [mentionLabelByUserId, duplicateSanitizedDisplayKeys],
  );

  const getMentionComposerLabel = useCallback(
    (member: ChatMentionCandidate, resolvedComposerLabel?: string) => {
      const label =
        resolvedComposerLabel?.trim() ||
        mentionLabelByUserId.get(member.userId)?.trim() ||
        member.displayLabel;
      /** Include this pick's effective label when counting duplicates (resolved name can collide). */
      const effectiveLabels = new Map(mentionLabelByUserId);
      effectiveLabels.set(member.userId, label);
      const dupForPick = computeDuplicateSanitizedDisplayKeys(effectiveLabels);
      return (
        disambiguatedMentionTokenKey(member.userId, label, dupForPick) || label
      );
    },
    [mentionLabelByUserId],
  );

  const resolveMentionMemberLabel = useCallback(
    (userId: string | undefined) => {
      const id = userId?.trim();
      if (!id) return t('unknownMember');
      const mentionLabel = mentionLabelByUserId.get(id)?.trim();
      const resolved = resolveMemberLabel(id);
      return pickUserVisibleMemberLabel(id, mentionLabel, resolved) ?? '';
    },
    [mentionLabelByUserId, resolveMemberLabel, t],
  );

  /** Same roster merge as pills — timeline sender/reply headers use this first. */
  const resolveSenderDisplayLabel = useCallback(
    (matrixUserId: string | undefined) => {
      const id = matrixUserId?.trim();
      if (!id) return t('unknownMember');
      return resolveMentionMemberLabel(id);
    },
    [resolveMentionMemberLabel, t],
  );

  const messagesRoomIdRef = useRef<string | null>(null);
  /** Room the coherence/space join effect is currently opening — drop stale paints. */
  const openingTimelineRoomIdRef = useRef<string | null>(null);
  const syncRoomMessages = useCallback(
    (targetRoomId: string, limit?: number) => {
      const wanted = openingTimelineRoomIdRef.current?.trim() || '';
      const committed = roomIdRef.current?.trim() || '';
      const target = targetRoomId.trim();
      if (!target) return;
      // Never paint another room's timeline (HE → HUMAI, space ↔ network).
      // Mid-switch both refs may be empty — drop every paint until a target locks.
      if (wanted) {
        if (wanted !== target) return;
      } else if (committed) {
        if (committed !== target) return;
      } else {
        return;
      }
      const existing = matrixRef.current.getRoomMessages(target, limit);
      if (!existing) return;
      setMessages((prev) => {
        if (
          existing.length === 0 &&
          prev.length > 0 &&
          messagesRoomIdRef.current === target
        ) {
          return prev;
        }
        const previousRoom = messagesRoomIdRef.current;
        messagesRoomIdRef.current = target;
        const next = sortMessagesChronologically(
          existing.map((m) =>
            toUIMessage(
              m,
              currentUserIdRef.current,
              resolveMemberLabelRef.current,
              currentUserAvatarUrlRef.current,
              resolveMemberAvatarRef.current,
              target,
              matrixRef.current.client ?? null,
              formatSignalTeamNoticeRef.current,
              systemSenderLabelRef.current,
            ),
          ),
        );
        if (previousRoom && previousRoom !== target) return next;
        const stillSending = prev.filter(
          (row) =>
            row.id.startsWith('~hypha-outgoing') &&
            !next.some((item) => item.id === row.id),
        );
        if (stillSending.length === 0) return next;
        return sortMessagesChronologically([...next, ...stillSending]);
      });
      setPaintedRoomId(target);
    },
    [],
  );

  /**
   * Paint whatever timeline we already have, then fill history without leaving
   * the "start a conversation" welcome up while /sync or scrollback is still due.
   */
  const revealRoomTimeline = useCallback(
    async (targetRoomId: string, isCancelled: () => boolean) => {
      const messageCount = () => {
        try {
          return (
            matrixRef.current.getRoomMessages(targetRoomId, 1)?.length ?? 0
          );
        } catch {
          return 0;
        }
      };
      const paint = (limit?: number) => {
        try {
          syncRoomMessages(targetRoomId, limit);
        } catch (error) {
          console.warn('[HumanRightPanel] Timeline not ready to paint:', error);
        }
      };

      // The recent tail is enough to show the thread. Mapping a fully paged
      // timeline here is what made a switch sit blank for a few seconds.
      paint(OPEN_THREAD_TAIL);
      if (messageCount() > 0 && !isCancelled()) setIsJoining(false);
      // Signal threads page back to the start so the bubbles and the comment
      // count see the same history. A direct or group chat only needs the tail.
      const openedChannel = coherenceChannelRef.current;
      const pageWholeHistory =
        chatModeRef.current === 'coherence' &&
        Boolean(coherenceSlugRef.current?.trim()) &&
        (!openedChannel ||
          openedChannel === 'signal' ||
          openedChannel === 'quest');
      if (pageWholeHistory) {
        const deadline = Date.now() + 12000;
        let hasMoreOlder = true;
        while (!isCancelled() && hasMoreOlder && Date.now() < deadline) {
          let historyResult: { hasMoreOlder: boolean; addedEvents: number };
          try {
            historyResult = await matrixRef.current.loadRoomHistory(
              targetRoomId,
              { pageSize: 50, maxBatches: 4 },
            );
          } catch (error) {
            if (!isCancelled()) {
              console.warn(
                '[HumanRightPanel] Signal chat history load failed:',
                error,
              );
            }
            break;
          }
          if (isCancelled()) return;
          hasMoreOlder = historyResult.hasMoreOlder;
          paint();
          if (messageCount() > 0) setIsJoining(false);
          if (!hasMoreOlder) break;
          if (historyResult.addedEvents === 0) {
            if (messageCount() > 0) break;
            await new Promise((resolve) => window.setTimeout(resolve, 300));
          }
        }
        if (isCancelled()) return;
        setHasMoreOlderMessages(hasMoreOlder);
        setIsJoining(false);
        return;
      }
      if (messageCount() > 0) {
        if (!isCancelled()) setIsJoining(false);
        // Let the tail paint before scrollback. Replacing it with the whole
        // in-memory timeline was the multi-second pause on each switch.
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        });
        if (isCancelled()) return;
        try {
          const historyResult = await matrixRef.current.loadRoomHistory(
            targetRoomId,
            { pageSize: 30, maxBatches: 1 },
          );
          if (isCancelled()) return;
          const remembered = readPersistedChatHistory(targetRoomId).length;
          const inMemory =
            matrixRef.current.getRoomMessages(
              targetRoomId,
              OPEN_THREAD_TAIL + 1,
            )?.length ?? 0;
          setHasMoreOlderMessages(
            historyResult.hasMoreOlder ||
              remembered > OPEN_THREAD_TAIL ||
              inMemory > OPEN_THREAD_TAIL,
          );
        } catch (error) {
          if (!isCancelled()) {
            console.warn(
              '[HumanRightPanel] Background chat history load failed:',
              error,
            );
          }
        }
        return;
      }

      const deadline = Date.now() + 8000;
      let hasMoreOlder = true;
      while (!isCancelled() && Date.now() < deadline) {
        try {
          const historyResult = await matrixRef.current.loadRoomHistory(
            targetRoomId,
            { pageSize: 30, maxBatches: 1 },
          );
          hasMoreOlder = historyResult.hasMoreOlder;
          paint(OPEN_THREAD_TAIL);
          if (messageCount() > 0 || !hasMoreOlder) break;
        } catch (error) {
          if (messageCount() > 0) break;
          console.warn('[HumanRightPanel] Waiting for chat history:', error);
        }
        await new Promise((resolve) => window.setTimeout(resolve, 300));
      }
      if (isCancelled()) return;
      setHasMoreOlderMessages(hasMoreOlder);
      setIsJoining(false);
    },
    [syncRoomMessages],
  );

  const handleLoadOlderMessages = useCallback(
    async (source: 'auto' | 'manual' = 'manual') => {
      const targetRoomId = roomId?.trim();
      if (!targetRoomId || loadingOlderMessages || !hasMoreOlderMessages) {
        return;
      }
      const requestRoomId = targetRoomId;
      const stillThisRoom = () => roomIdRef.current?.trim() === requestRoomId;
      setLoadingOlderMessages(true);
      try {
        const result = await matrixRef.current.loadRoomHistory(requestRoomId, {
          force: true,
          maxBatches: 5,
        });
        if (!stillThisRoom()) return;
        // The stored transcript stays at 250. The open thread can grow past
        // that when someone asks for older messages.
        const nextLimit = Math.max(OPEN_THREAD_TAIL, messages.length) + 40;
        syncRoomMessages(requestRoomId, nextLimit);
        if (!stillThisRoom()) return;
        const cached = readPersistedChatHistory(requestRoomId);
        let matrixIds: string[] = [];
        try {
          matrixIds = (
            matrixRef.current.getRoomMessages(requestRoomId, nextLimit) ?? []
          )
            .map((row) => row.id)
            .filter((id): id is string => Boolean(id));
        } catch {
          matrixIds = [];
        }
        const mergedIds = new Set<string>();
        for (const row of cached) {
          if (row.id) mergedIds.add(row.id);
        }
        for (const id of matrixIds) mergedIds.add(id);
        setMessages((prev) => {
          if (roomIdRef.current?.trim() !== requestRoomId) return prev;
          const byId = new Map<string, UIMessage>();
          for (const row of cached) {
            if (row.id) byId.set(row.id, row);
          }
          for (const row of prev) {
            if (row.id) byId.set(row.id, row);
          }
          return sortMessagesChronologically([...byId.values()]).slice(
            -nextLimit,
          );
        });
        setHasMoreOlderMessages(
          result.hasMoreOlder || mergedIds.size > nextLimit,
        );
        if (
          source === 'auto' &&
          result.addedEvents === 0 &&
          result.hasMoreOlder
        ) {
          setAutoLoadOlderPaused(true);
        } else if (result.addedEvents > 0) {
          setAutoLoadOlderPaused(false);
        }
        return result;
      } catch (err) {
        console.warn(
          '[HumanRightPanel] Failed to load older chat history:',
          err,
        );
        if (stillThisRoom() && source === 'auto') {
          setAutoLoadOlderPaused(true);
        }
        return undefined;
      } finally {
        if (stillThisRoom()) setLoadingOlderMessages(false);
      }
    },
    [
      hasMoreOlderMessages,
      loadingOlderMessages,
      messages.length,
      roomId,
      syncRoomMessages,
    ],
  );

  /** `@` when there is anyone to mention (joined members and/or roster-linked MXIDs). */
  const mentionPickerEnabled =
    chatCapabilities.mentions && composerMentionCandidates.length > 0;
  useEffect(() => {
    if ((!isDirectConversation && !isPipelineThread) || !client || !roomId)
      return;
    const room = client.getRoom(roomId);
    if (!room) return;
    let cancelled = false;
    void room.loadMembersIfNeeded().then(() => {
      if (!cancelled) setMentionMembershipEpoch((n) => n + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [client, isDirectConversation, isPipelineThread, roomId]);

  useEffect(() => {
    if (!client || !roomId) return;
    const room = client.getRoom(roomId);
    if (!room) return;
    const parentRoomId =
      mode === 'coherence' && !isPipelineThread
        ? space?.chatRoomId?.trim()
        : undefined;

    const bumpMembership = (...args: unknown[]) => {
      const state = args[1] as { roomId?: string } | undefined;
      const changedRoomId = state?.roomId?.trim();
      if (!changedRoomId) return;
      if (changedRoomId !== roomId && changedRoomId !== parentRoomId) return;
      setMentionMembershipEpoch((n) => n + 1);
    };

    client.on(RoomStateEvent.Members, bumpMembership);
    client.on(RoomStateEvent.NewMember, bumpMembership);

    return () => {
      client.off(RoomStateEvent.Members, bumpMembership);
      client.off(RoomStateEvent.NewMember, bumpMembership);
    };
  }, [client, isPipelineThread, mode, roomId, space?.chatRoomId]);

  const resolveMemberLabelRef = useRef(resolveMemberLabel);
  resolveMemberLabelRef.current = resolveMemberLabel;
  const resolveMemberAvatarRef = useRef(resolveMemberAvatar);
  resolveMemberAvatarRef.current = resolveMemberAvatar;
  const formatSignalTeamNotice = useMemo(
    () => createSignalTeamNoticeFormatter(t),
    [t],
  );
  const formatSignalTeamNoticeRef = useRef(formatSignalTeamNotice);
  formatSignalTeamNoticeRef.current = formatSignalTeamNotice;
  const systemSenderLabel = t('systemSender');
  const systemSenderLabelRef = useRef(systemSenderLabel);
  systemSenderLabelRef.current = systemSenderLabel;

  useEffect(() => {
    if (!roomId || !client) return;
    setMessages((prev) => {
      const next = prev.map((m) => {
        const sid = m.senderMatrixId?.trim();
        const isSelfRow = Boolean(
          currentUserIdRef.current && sid && sid === currentUserIdRef.current,
        );

        /**
         * On cold load, `client.getUserId()` can be null when we first map
         * Matrix events to UI — own messages are misclassified as `member` and
         * get a technical Matrix/Privy display label. Re-sync when Matrix id arrives.
         */
        let nextRole = m.role;
        let newSenderName = m.senderName;
        let nextMemberAvatar = m.avatarUrl;
        if (isSelfRow) {
          nextRole = 'user';
          newSenderName = undefined;
          nextMemberAvatar = currentUserAvatarUrlRef.current ?? m.avatarUrl;
        } else if (m.agentSpecialistId === QUEST_HELPER_AUTHOR_ID) {
          newSenderName = QUEST_HELPER_NAME;
          nextMemberAvatar = undefined;
        } else if (m.role === 'member' && sid) {
          newSenderName = keepVisibleMemberLabel(
            sid,
            resolveMemberLabelRef.current(sid),
            m.senderName,
            t('unknownMember'),
          );
          nextMemberAvatar =
            resolveMemberAvatarRef.current(sid) ??
            matrixMemberAvatarSquare(
              matrixClientRef.current,
              roomIdRef.current,
              sid,
              96,
            ) ??
            m.avatarUrl;
        }

        const newAuthorLabel =
          m.replyTo?.sourceUserId != null
            ? keepVisibleMemberLabel(
                m.replyTo.sourceUserId,
                resolveMemberLabelRef.current(m.replyTo.sourceUserId),
                m.replyTo.authorLabel,
                t('unknownMember'),
              )
            : m.replyTo?.authorLabel;

        const nextReply =
          m.replyTo?.sourceUserId != null
            ? {
                ...m.replyTo,
                authorLabel: newAuthorLabel ?? m.replyTo.authorLabel,
                authorAvatarUrl:
                  currentUserIdRef.current &&
                  m.replyTo.sourceUserId === currentUserIdRef.current &&
                  currentUserAvatarUrlRef.current
                    ? currentUserAvatarUrlRef.current
                    : resolveMemberAvatarRef.current(m.replyTo.sourceUserId) ??
                      matrixMemberAvatarSquare(
                        matrixClientRef.current,
                        roomIdRef.current,
                        m.replyTo.sourceUserId,
                        64,
                      ) ??
                      m.replyTo.authorAvatarUrl,
              }
            : m.replyTo;

        if (
          nextRole === m.role &&
          newSenderName === m.senderName &&
          nextReply?.authorLabel === m.replyTo?.authorLabel &&
          nextReply?.authorAvatarUrl === m.replyTo?.authorAvatarUrl &&
          nextMemberAvatar === m.avatarUrl
        ) {
          return m;
        }

        return {
          ...m,
          role: nextRole,
          senderName: newSenderName,
          avatarUrl: nextMemberAvatar,
          replyTo: nextReply,
        };
      });
      // Return the same array reference when nothing changed to avoid a re-render
      return next.every((m, i) => m === prev[i]) ? prev : next;
    });
  }, [
    roomId,
    client,
    currentUserId,
    currentUserAvatarUrl,
    matrixUserIdToPersonLabel,
    matrixUserIdToPersonAvatar,
    directoryLabelByMxid,
    matrixProfileLabelByUserId,
    subToMatrixUserId,
    memberLabelEpoch,
    me?.name,
    me?.surname,
    dmPeerPerson,
    roomPeopleBySub,
    timelinePeopleBySub,
    t,
  ]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    let hiddenAt = 0;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
        return;
      }
      const away = hiddenAt > 0 ? Date.now() - hiddenAt : 0;
      hiddenAt = 0;
      // A short switch was clearing profile lookups and re-reading the
      // timeline, which flashed name masks and duplicate echoes.
      if (!shouldRefreshMemberLabelsAfterIdle(away)) return;
      setMemberLabelEpoch((n) => n + 1);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Backfill avatar on self-authored messages after useMe() resolves
  useEffect(() => {
    if (!currentUserAvatarUrl) return;
    setMessages((prev) =>
      prev.map((uiMessage) =>
        uiMessage.role === 'user' && !uiMessage.avatarUrl
          ? { ...uiMessage, avatarUrl: currentUserAvatarUrl }
          : uiMessage,
      ),
    );
  }, [currentUserAvatarUrl]);

  useEffect(() => {
    return () => {
      if (signalDismissTimerRef.current != null) {
        window.clearTimeout(signalDismissTimerRef.current);
        signalDismissTimerRef.current = null;
        signalDismissUntilClosedRef.current = false;
        closeCoherenceChat();
      }
    };
  }, [closeCoherenceChat]);

  // A new discussion selected during the 320 ms dismiss delay must keep the
  // panel — cancel the pending closeCoherenceChat before it fires.
  useEffect(() => {
    if (mode !== 'coherence') return;
    if (signalDismissTimerRef.current == null) return;
    window.clearTimeout(signalDismissTimerRef.current);
    signalDismissTimerRef.current = null;
    signalDismissUntilClosedRef.current = false;
  }, [mode, coherenceOpenNonce, coherenceSlug, coherenceChannel]);

  // Track previous sidebar open state to detect close events
  const prevSidebarOpenRef = useRef(sidebarOpen);
  const prevChatModeRef = useRef(mode);
  const lastHumanChatSpaceSlugRef = useRef(routeSpaceSlug || null);
  useEffect(() => {
    if (prevSidebarOpenRef.current && !sidebarOpen && mode === 'coherence') {
      // Back from a space signal closes the panel and resets after the slide.
      // Clearing here would swap in the space room while it is still visible.
      if (!signalDismissUntilClosedRef.current) {
        exitCoherenceChat();
      }
    }
    prevSidebarOpenRef.current = sidebarOpen;
  }, [sidebarOpen, mode, exitCoherenceChat]);

  // Reset human chat when the route space changes. A direct message blanks the
  // derived space slug without leaving the page, so that must not close the PM.
  useEffect(() => {
    const nextSlug = routeSpaceSlug || null;
    const prevSlug = lastHumanChatSpaceSlugRef.current;
    if (prevSlug === nextSlug) return;
    lastHumanChatSpaceSlugRef.current = nextSlug;
    if (!prevSlug) return;

    // A direct message opened in this space stays open on Home, Messages,
    // Wallet, My Spaces, and Network, including its composer draft.
    // Space-to-space navigation still resets.
    if (
      shouldPreserveDirectMessageOnSpaceLeave({
        isDirectConversation,
        previousSpaceSlug: prevSlug,
        nextSpaceSlug: nextSlug,
        onNetworkShell,
      })
    ) {
      setSpaceRoom('space');
      return;
    }

    setSpaceRoom('space');
    exitCoherenceChat();
    resetChatStateOnAuthDrop();
  }, [
    exitCoherenceChat,
    isDirectConversation,
    onNetworkShell,
    resetChatStateOnAuthDrop,
    routeSpaceSlug,
  ]);

  // Entering a network-default shell page clears leftover DHO / coherence
  // space chrome so the shared room can join. Moving between Home, Messages,
  // Wallet, Spaces, and Network does not reset a channel the member already
  // opened. Leaving those pages (e.g. into a DHO) clears the join sentinel
  // so space chat can take over.
  const onNetworkDefaultPath = onNetworkShell;
  const wasNetworkPathRef = useRef(onNetworkDefaultPath);
  useEffect(() => {
    const wasNetwork = wasNetworkPathRef.current;
    wasNetworkPathRef.current = onNetworkDefaultPath;
    if (wasNetwork === onNetworkDefaultPath) return;
    if (isDirectConversation) return;

    if (!onNetworkDefaultPath) {
      if (joinedRef.current === NETWORK_JOINED_SENTINEL) {
        joinEpochRef.current += 1;
        const previousRoomId = roomIdRef.current?.trim();
        if (previousRoomId) {
          matrixRef.current.unregisterRoomListener(previousRoomId);
        }
        joinedRef.current = null;
        openingTimelineRoomIdRef.current = null;
        messagesRoomIdRef.current = null;
        roomIdRef.current = null;
        setRoomId(null);
        setMessages([]);
        setPaintedRoomId(null);
        setError(null);
        setIsJoining(false);
      }
      return;
    }

    joinEpochRef.current += 1;
    setSpaceRoom('space');
    if (
      mode === 'coherence' ||
      coherenceChannel ||
      coherenceSpaceSlug?.trim()
    ) {
      closeCoherenceChat();
    }
    const previousRoomId = roomIdRef.current?.trim();
    if (previousRoomId) {
      matrixRef.current.unregisterRoomListener(previousRoomId);
    }
    joinedRef.current = null;
    openingTimelineRoomIdRef.current = null;
    messagesRoomIdRef.current = null;
    roomIdRef.current = null;
    setRoomId(null);
    setMessages([]);
    setPaintedRoomId(null);
    setError(null);
    setIsJoining(false);
  }, [
    onNetworkDefaultPath,
    isDirectConversation,
    mode,
    coherenceChannel,
    coherenceSpaceSlug,
    closeCoherenceChat,
  ]);

  // Reset chat state when space changes. The dashboard network room has no slug,
  // so this must not clear it — that loop would wipe the room on every message sync.
  useEffect(() => {
    if (!spaceSlug?.trim()) return;
    const joinedKey = joinedRef.current;
    const staysForThisSpace =
      joinedKey === spaceSlug ||
      joinedKey === `ecosystem:${spaceSlug}` ||
      joinedKey === `public:${spaceSlug}`;
    if (joinedKey && !staysForThisSpace) {
      if (roomId) {
        matrixRef.current.unregisterRoomListener(roomId);
      }
      joinedRef.current = null;
      setRoomId(null);
      setMessages([]);
      replaceComposerText('');
      disposeDraftAttachmentUrls(draftAttachmentsRef.current);
      setDraftAttachments([]);
      setReplyDraft(null);
      setEditDraft(null);
      setError(null);
      setSendingPending(null);
    }
  }, [spaceSlug, roomId]);

  useEffect(() => {
    if (mode !== 'space') return;
    if (!spaceSlug?.trim()) return;
    if (isUserSpaceStateLoading) return;
    if (hasSpaceActivityAccess) return;
    // Public stays open to visitors; only member rooms need activity access.
    if (spaceRoom === 'public') return;
    if (roomId) {
      matrixRef.current.unregisterRoomListener(roomId);
    }
    joinedRef.current = null;
    setRoomId(null);
    setMessages([]);
    setReplyDraft(null);
    setEditDraft(null);
    replaceComposerText('');
    setError(null);
  }, [
    mode,
    spaceSlug,
    roomId,
    hasSpaceActivityAccess,
    isUserSpaceStateLoading,
    spaceRoom,
  ]);

  // Join space / ecosystem / public room when Matrix is ready (space mode)
  useEffect(() => {
    if (mode !== 'space') return;
    if (spaceRoom === 'messages') return;
    if (!isMatrixAvailable || !isMatrixAuthenticated) return;
    if (!spaceSlug) return;
    if (isSpaceLoading) return;
    if (isUserSpaceStateLoading) return;
    const openingPublic = spaceRoom === 'public';
    const openingEcosystem = spaceRoom === 'ecosystem';
    if (!openingPublic && !hasSpaceActivityAccess) return;
    if (
      openingEcosystem &&
      space?.parentId != null &&
      !rootSpace &&
      isOrganisationLoading
    ) {
      return;
    }
    const joinedKey = openingEcosystem
      ? `ecosystem:${spaceSlug}`
      : openingPublic
      ? `public:${spaceSlug}`
      : spaceSlug;
    if (joinedRef.current === joinedKey) return;

    const previousRoomId = roomIdRef.current?.trim();
    if (previousRoomId) {
      matrixRef.current.unregisterRoomListener(previousRoomId);
    }
    // Block mid-switch paints until init locks the real room id.
    openingTimelineRoomIdRef.current = null;
    roomIdRef.current = null;
    messagesRoomIdRef.current = null;
    setRoomId(null);
    setMessages([]);
    setPaintedRoomId(null);

    let cancelled = false;
    const joinEpoch = ++joinEpochRef.current;
    const {
      joinRoom,
      createRoom,
      client,
      ensureEcosystemRoom,
      ensurePublicRoom,
    } = matrixRef.current;

    const initRoom = async () => {
      setIsJoining(true);
      setError(null);
      try {
        let targetRoomId: string | null = null;

        if (openingEcosystem) {
          const { roomId: ecosystemRoomId } = await ensureEcosystemRoom(
            spaceSlug,
          );
          targetRoomId = ecosystemRoomId;
        } else if (openingPublic) {
          const previousRoomId = roomIdRef.current?.trim();
          if (previousRoomId) {
            matrixRef.current.unregisterRoomListener(previousRoomId);
          }
          roomIdRef.current = null;
          messagesRoomIdRef.current = null;
          setRoomId(null);
          setMessages([]);
          const memberRoomId =
            space?.chatRoomId?.trim() || getStoredRoomId(spaceSlug) || null;
          const { roomId: ensuredRoomId } = await ensurePublicRoom(
            spaceSlug,
            memberRoomId,
          );
          const acceptedPublicRoomId = await waitForAcceptedPublicRoomId({
            roomId: ensuredRoomId,
            memberRoomId,
            readRoomType: () =>
              client?.getRoom(ensuredRoomId)?.getType() ?? null,
          });
          if (!acceptedPublicRoomId) {
            throw new Error('Public channel resolved to the space channel');
          }
          targetRoomId = acceptedPublicRoomId;
        } else {
          const canonicalRoomId = space?.chatRoomId?.trim() || null;
          const storedRoomId = getStoredRoomId(spaceSlug);

          if (
            canonicalRoomId &&
            storedRoomId &&
            canonicalRoomId !== storedRoomId
          ) {
            clearStoredRoomId(spaceSlug);
          }

          targetRoomId = canonicalRoomId || storedRoomId;

          const ensureJoined = async (roomIdOrAlias: string) => {
            const canonicalId = await joinRoom(roomIdOrAlias);
            const room = client?.getRoom(canonicalId);
            if (!room) {
              throw new Error('Room not available in Matrix client after join');
            }
            return canonicalId;
          };

          if (targetRoomId) {
            try {
              targetRoomId = await ensureJoined(targetRoomId);
              storeRoomId(spaceSlug, targetRoomId);
            } catch (joinErr) {
              if (canonicalRoomId && targetRoomId === canonicalRoomId) {
                throw joinErr;
              }
              clearStoredRoomId(spaceSlug);
              targetRoomId = null;
            }
          }

          if (!targetRoomId) {
            if (canonicalRoomId) {
              throw new Error('Failed to join canonical space chat room');
            }
            if (blockSpaceChatForMembership) {
              if (!cancelled) setIsJoining(false);
              return;
            }
            const { roomId: newRoomId } = await createRoom(
              `space-${spaceSlug}`,
              { roomType: HYPHA_ROOM_TYPES.space, spaceSlug },
            );
            if (!newRoomId) {
              throw new Error('Failed to create room: empty roomId returned');
            }
            targetRoomId = newRoomId;
            storeRoomId(spaceSlug, newRoomId);
            if (authTokenRef.current) {
              try {
                await updateSpaceBySlugRef.current({
                  slug: spaceSlug,
                  chatRoomId: newRoomId,
                });
              } catch (persistErr) {
                console.warn(
                  '[HumanRightPanel] Failed to persist chat room id on space:',
                  persistErr,
                );
              }
            }
          }
        }

        if (cancelled || joinEpochRef.current !== joinEpoch || !targetRoomId)
          return;
        joinedRef.current = joinedKey;
        openingTimelineRoomIdRef.current = targetRoomId;
        roomIdRef.current = targetRoomId;
        setRoomId(targetRoomId);
        void revealRoomTimeline(
          targetRoomId,
          () => cancelled || openingTimelineRoomIdRef.current !== targetRoomId,
        );
      } catch (err) {
        if (!cancelled && joinEpochRef.current === joinEpoch) {
          console.error('[HumanRightPanel] Failed to join room:', err);
          setError(
            err instanceof MatrixRoomMembersOnlyError
              ? t('membersOnlyRoom')
              : 'Failed to join chat room',
          );
          setIsJoining(false);
        }
      }
    };

    initRoom();

    return () => {
      cancelled = true;
      setIsJoining(false);
    };
  }, [
    mode,
    isMatrixAvailable,
    isMatrixAuthenticated,
    spaceSlug,
    isSpaceLoading,
    isUserSpaceStateLoading,
    hasSpaceActivityAccess,
    space?.chatRoomId,
    space?.parentId,
    spaceRoom,
    rootSpace?.slug,
    isOrganisationLoading,
    blockSpaceChatForMembership,
    revealRoomTimeline,
  ]);

  // Home, Messages, Wallet, Spaces, and Network share one room when no
  // channel is selected. An ecosystem is a root space, so that room sits
  // beside the space chat, not beside the network. DHO routes keep their own
  // space join. The panel unmounts on the shell pages when closed, so this
  // does not poll ensureNetworkRoom in the background.
  useEffect(() => {
    if (mode !== 'space') return;
    if (!onNetworkShell) return;
    if (spaceSlug?.trim()) return;
    if (!isMatrixAvailable || !isMatrixAuthenticated) return;
    if (joinedRef.current === NETWORK_JOINED_SENTINEL) return;

    const previousRoomId = roomIdRef.current?.trim();
    if (previousRoomId) {
      matrixRef.current.unregisterRoomListener(previousRoomId);
    }
    openingTimelineRoomIdRef.current = null;
    roomIdRef.current = null;
    messagesRoomIdRef.current = null;
    setRoomId(null);
    setMessages([]);
    setPaintedRoomId(null);

    let cancelled = false;
    const joinEpoch = ++joinEpochRef.current;
    const { ensureNetworkRoom } = matrixRef.current;

    const initSharedRoom = async () => {
      setIsJoining(true);
      setError(null);
      try {
        const { roomId: targetRoomId } = await ensureNetworkRoom();
        if (cancelled || joinEpochRef.current !== joinEpoch) return;
        joinedRef.current = NETWORK_JOINED_SENTINEL;
        openingTimelineRoomIdRef.current = targetRoomId;
        roomIdRef.current = targetRoomId;
        setRoomId(targetRoomId);
        void revealRoomTimeline(
          targetRoomId,
          () => cancelled || openingTimelineRoomIdRef.current !== targetRoomId,
        );
      } catch (err) {
        if (!cancelled && joinEpochRef.current === joinEpoch) {
          console.error('[HumanRightPanel] Failed to join shared room:', err);
          setError('Failed to join chat room');
          setIsJoining(false);
        }
      }
    };

    void initSharedRoom();

    return () => {
      cancelled = true;
      setIsJoining(false);
    };
  }, [
    mode,
    onNetworkShell,
    // Re-run on every page change, so a failed join is retried on the next
    // network page.
    pathname,
    spaceSlug,
    isMatrixAvailable,
    isMatrixAuthenticated,
    revealRoomTimeline,
  ]);

  // Track previous mode to detect actual transitions (not initial mount)
  const prevModeRef = useRef(mode);
  useEffect(() => {
    const prevMode = prevModeRef.current;
    prevModeRef.current = mode;

    // Only act on actual mode transitions, not initial mount
    if (prevMode === mode) return;

    // Do not bump joinEpochRef here — space/network join effects run earlier
    // in this commit and already capture a fresh epoch; bumping again would
    // discard their successful join when returning from coherence.

    if (mode === 'coherence') {
      // Switching FROM space TO coherence — unregister space listener, clear state.
      // A settled target from the previous thread must not skip this join.
      settledCoherenceTargetRef.current = null;
      roomIdRef.current = null;
      if (roomId) {
        matrixRef.current.unregisterRoomListener(roomId);
      }
      joinedRef.current = null; // allow space room to re-init when returning
      openingTimelineRoomIdRef.current = null;
      messagesRoomIdRef.current = null;
      setMessages([]);
      setRoomId(null);
      setReplyDraft(null);
      setEditDraft(null);
      replaceComposerText('');
      setComposerError(null);
      disposeDraftAttachmentUrls(draftAttachmentsRef.current);
      setDraftAttachments([]);
      setError(null);
      setSendingPending(null);
    }

    if (mode === 'space' && prevMode === 'coherence') {
      // Switching FROM coherence TO space — clear state, space init will re-run
      settledCoherenceTargetRef.current = null;
      roomIdRef.current = null;
      setIsJoining(false);
      if (roomId) {
        matrixRef.current.unregisterRoomListener(roomId);
      }
      openingTimelineRoomIdRef.current = null;
      messagesRoomIdRef.current = null;
      setMessages([]);
      setRoomId(null);
      setReplyDraft(null);
      setEditDraft(null);
      replaceComposerText('');
      setComposerError(null);
      disposeDraftAttachmentUrls(draftAttachmentsRef.current);
      setDraftAttachments([]);
      setError(null);
      setSendingPending(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  // Join (or create) coherence room when mode switches to 'coherence'
  useEffect(() => {
    if (mode !== 'coherence' || !isMatrixAvailable || !isMatrixAuthenticated) {
      // Space join owns its own mask. A coherence join that lost Matrix
      // cannot stay on the spinner.
      if (mode === 'coherence') setIsJoining(false);
      return;
    }

    // DM shell with no room yet — do not join; a prior space/network join
    // must not leave its error on this empty Start-a-conversation view.
    if (isStartConversation) {
      settledCoherenceTargetRef.current = null;
      joinEpochRef.current += 1;
      openingTimelineRoomIdRef.current = null;
      messagesRoomIdRef.current = null;
      roomIdRef.current = null;
      setRoomId(null);
      setMessages([]);
      setPaintedRoomId(null);
      setIsJoining(false);
      setError(null);
      return;
    }

    const openingSpaceSlug = coherenceSpaceSlug?.trim() || '';
    const signalThreadJoin = isSignalThreadJoin({
      coherenceSlug,
      spaceSlug: openingSpaceSlug,
      isPublic: coherencePublic,
    });
    const intendedRoomId = coherenceRoomId?.trim() || null;
    const joinKey = coherenceJoinTargetKey({
      roomId: intendedRoomId,
      slug: coherenceSlug?.trim() ?? '',
      spaceSlug: openingSpaceSlug,
      isPublic: Boolean(coherencePublic),
      channel: coherenceChannel ?? null,
    });
    const settledKeyForRoom = (roomId: string) =>
      coherenceJoinTargetKey({
        roomId,
        slug: coherenceSlug?.trim() ?? '',
        spaceSlug: openingSpaceSlug,
        isPublic: Boolean(coherencePublic),
        channel: coherenceChannel ?? null,
      });
    if (
      !shouldRestartCoherenceJoin({
        settledKey: settledCoherenceTargetRef.current,
        joinKey,
        openRoomId: roomIdRef.current?.trim() || null,
      })
    ) {
      setIsJoining(false);
      return;
    }
    // A selected space may only know its slug until the space record loads.
    // Public map→chat also waits: we need `spaces.chatRoomId` so a misbound
    // `#hypha-public-{slug}` alias is not joined as the member room.
    // A public room already open from Messages has its own id and type, so
    // it does not wait on that space record. Don't blank the thread while
    // that record is still loading — that was a reload blink.
    const knownPublicRoomId = coherencePublic
      ? acceptEnsuredPublicRoomId(
          coherenceRoomId,
          space?.chatRoomId,
          client?.getRoom(coherenceRoomId ?? '')?.getType() ?? null,
        )
      : null;
    if (
      openingSpaceSlug &&
      isSpaceLoading &&
      (coherencePublic || (!coherenceRoomId?.trim() && !signalThreadJoin)) &&
      !knownPublicRoomId
    ) {
      return;
    }
    const resetTimeline = shouldResetCoherenceTimeline({
      intendedRoomId,
      openRoomId: roomIdRef.current?.trim() || null,
      openingRoomId: openingTimelineRoomIdRef.current?.trim() || null,
    });
    settledCoherenceTargetRef.current = null;
    if (resetTimeline) {
      const previousRoomId = roomIdRef.current?.trim();
      if (previousRoomId && previousRoomId !== intendedRoomId) {
        matrixRef.current.unregisterRoomListener(previousRoomId);
      }
      // A public id is not a send target until the member channel is ruled out.
      const deferPublicRoom =
        Boolean(coherencePublic) && Boolean(intendedRoomId);
      // Lock paints to the inbox room id immediately (before any await).
      openingTimelineRoomIdRef.current = deferPublicRoom
        ? null
        : intendedRoomId;
      if (intendedRoomId && !deferPublicRoom) {
        roomIdRef.current = intendedRoomId;
        messagesRoomIdRef.current = intendedRoomId;
        setRoomId(intendedRoomId);
        const cached = readPersistedChatHistory(intendedRoomId);
        const tail = cached.slice(-OPEN_THREAD_TAIL);
        if (tail.length > 0) {
          setMessages(tail);
          setPaintedRoomId(intendedRoomId);
          setIsJoining(false);
          if (cached.length > tail.length) setHasMoreOlderMessages(true);
        } else {
          // Drop the previous room, then paint this room's local tail.
          setMessages([]);
          setPaintedRoomId(null);
          setIsJoining(true);
          try {
            syncRoomMessages(intendedRoomId, OPEN_THREAD_TAIL);
            const ready =
              matrixRef.current.getRoomMessages(intendedRoomId, 1)?.length ?? 0;
            if (ready > 0) setIsJoining(false);
          } catch {
            // The join below still fills the thread if the store has no tail yet.
          }
        }
      } else if (deferPublicRoom) {
        roomIdRef.current = null;
        messagesRoomIdRef.current = null;
        setRoomId(null);
        setMessages([]);
        setPaintedRoomId(null);
        setIsJoining(true);
      } else {
        roomIdRef.current = null;
        messagesRoomIdRef.current = null;
        setRoomId(null);
        setMessages([]);
        setPaintedRoomId(null);
        setIsJoining(true);
      }
    } else {
      openingTimelineRoomIdRef.current =
        intendedRoomId ?? openingTimelineRoomIdRef.current;
      setIsJoining(true);
    }
    let cancelled = false;
    const joinEpoch = ++joinEpochRef.current;

    const init = async () => {
      setError(null);
      if (resetTimeline) {
        setReplyDraft(null);
        setEditDraft(null);
        replaceComposerText('');
        setComposerError(null);
        disposeDraftAttachmentUrls(draftAttachmentsRef.current);
        setDraftAttachments([]);
        setSendingPending(null);
      }
      try {
        let targetRoomId = coherenceRoomId?.trim() || null;
        const openingSpaceSlug = coherenceSpaceSlug?.trim() || '';
        if (coherencePublic) {
          const memberRoomId =
            space?.chatRoomId?.trim() ||
            (openingSpaceSlug ? getStoredRoomId(openingSpaceSlug) : null) ||
            null;
          const knownId = coherenceRoomId?.trim() || '';
          // Messages already joined this public room. Open that room. Resolving
          // the alias again can fail, or land on the member channel, and the
          // inbox row would then look like an error.
          let acceptedPublicRoomId = knownId
            ? await waitForAcceptedPublicRoomId({
                roomId: knownId,
                memberRoomId,
                readRoomType: () => client?.getRoom(knownId)?.getType() ?? null,
              })
            : null;
          if (!acceptedPublicRoomId && openingSpaceSlug) {
            const { roomId: publicRoomId } =
              await matrixRef.current.ensurePublicRoom(
                openingSpaceSlug,
                memberRoomId,
              );
            acceptedPublicRoomId = await waitForAcceptedPublicRoomId({
              roomId: publicRoomId,
              memberRoomId,
              readRoomType: () =>
                client?.getRoom(publicRoomId)?.getType() ?? null,
            });
          }
          if (!acceptedPublicRoomId) {
            throw new Error(
              openingSpaceSlug
                ? 'Public channel resolved to the space channel'
                : 'Failed to open the public room',
            );
          }
          targetRoomId = acceptedPublicRoomId;
        } else if (
          !targetRoomId &&
          openingSpaceSlug &&
          coherenceChannel !== 'quest' &&
          coherenceChannel !== 'pipeline' &&
          !signalThreadJoin
        ) {
          targetRoomId =
            space?.chatRoomId?.trim() ||
            getStoredRoomId(openingSpaceSlug) ||
            null;
        }

        // A space room must not be created as a signal room.
        // Public map→chat must not create/join `spaces.chatRoomId` either.
        // A quest discussion with no room yet must not become the space
        // channel or an empty direct-message shell.
        if (
          !targetRoomId &&
          openingSpaceSlug &&
          !coherencePublic &&
          coherenceChannel !== 'quest' &&
          coherenceChannel !== 'pipeline' &&
          !signalThreadJoin
        ) {
          if (blockSpaceChatForMembership) {
            setIsJoining(false);
            return;
          }
          console.log(
            '[HumanRightPanel] Creating Matrix room for space:',
            openingSpaceSlug,
          );
          const { roomId: newRoomId } = await promiseWithTimeout(
            matrixRef.current.createRoom(`space-${openingSpaceSlug}`, {
              roomType: HYPHA_ROOM_TYPES.space,
              spaceSlug: openingSpaceSlug,
            }),
            COHERENCE_ROOM_JOIN_TIMEOUT_MS,
            'Space room create timed out',
          );
          if (cancelled) return;
          if (!newRoomId) {
            throw new Error('Failed to create room: empty roomId returned');
          }
          targetRoomId = newRoomId;
          storeRoomId(openingSpaceSlug, newRoomId);
          if (authTokenRef.current) {
            try {
              await updateSpaceBySlugRef.current({
                slug: openingSpaceSlug,
                chatRoomId: newRoomId,
              });
              if (cancelled || joinEpochRef.current !== joinEpoch) return;
              openCoherenceChat(
                newRoomId,
                coherenceTitle || space?.title || openingSpaceSlug,
                coherenceSlug || openingSpaceSlug,
                coherenceDescription,
                openingSpaceSlug,
              );
            } catch (err) {
              console.warn(
                '[HumanRightPanel] Failed to persist chat room id on space:',
                err,
              );
            }
          }
        } else if (coherenceChannel === 'pipeline') {
          // Always go through the server open so teammates are invited even when
          // the deal already has a stored room id on this client.
          const dealId = Number.parseInt(coherenceSlug?.trim() ?? '', 10);
          if (
            !openingSpaceSlug ||
            !Number.isInteger(dealId) ||
            dealId <= 0 ||
            blockSpaceChatForMembership
          ) {
            setIsJoining(false);
            return;
          }
          const isCurrent = () =>
            !cancelled && joinEpochRef.current === joinEpoch;
          if (targetRoomId) {
            const openedRoomId = await getDealRoom(openingSpaceSlug, dealId);
            if (!isCurrent()) return;
            targetRoomId = openedRoomId;
          } else {
            targetRoomId = await openSignalThreadRoom({
              open: () => getDealRoom(openingSpaceSlug, dealId),
              isCurrent,
              onOpened: (openedRoomId) =>
                openCoherenceChat(
                  openedRoomId,
                  coherenceTitle || '',
                  String(dealId),
                  coherenceDescription,
                  openingSpaceSlug,
                  { channel: 'pipeline' },
                ),
            });
          }
          if (!targetRoomId) return;
        } else if (coherenceChannel === 'quest') {
          const draftId = parseQuestDraftChatSlug(coherenceSlug?.trim() ?? '');
          const questSlug = coherenceSlug?.trim() ?? '';
          if (
            !openingSpaceSlug ||
            blockSpaceChatForMembership ||
            (!draftId && !questSlug)
          ) {
            setIsJoining(false);
            return;
          }
          const questJoin = planQuestChannelJoin({
            roomKind: coherenceRoomKind,
            passedRoomId: targetRoomId,
          });
          if (questJoin.action === 'abort') {
            setIsJoining(false);
            return;
          }
          if (questJoin.action === 'join-passed') {
            targetRoomId = await promiseWithTimeout(
              matrixRef.current.joinRoom(questJoin.roomId),
              COHERENCE_ROOM_JOIN_TIMEOUT_MS,
              'Coherence room join timed out',
            );
          } else {
            const isCurrent = () =>
              !cancelled && joinEpochRef.current === joinEpoch;
            const openQuest = () =>
              draftId
                ? getQuestDraftRoom(openingSpaceSlug, draftId)
                : getQuestRoom(openingSpaceSlug, questSlug);
            if (targetRoomId) {
              const openedRoomId = await openQuest();
              if (!isCurrent()) return;
              targetRoomId = openedRoomId;
            } else {
              targetRoomId = await openSignalThreadRoom({
                open: openQuest,
                isCurrent,
                onOpened: (openedRoomId) =>
                  openCoherenceChat(
                    openedRoomId,
                    coherenceTitle || '',
                    questSlug,
                    coherenceDescription,
                    openingSpaceSlug,
                    { channel: 'quest' },
                  ),
              });
            }
          }
          if (!targetRoomId) return;
        } else if (!targetRoomId) {
          // If no room exists yet, only create one when we can link it back
          if (!coherenceSlug || blockSpaceChatForMembership) {
            // Cannot persist without a slug — skip room creation
            setIsJoining(false);
            return;
          }
          // The server returns the signal's room: the stored one, or one it links now only if the
          // signal still has none (#2837). When another viewer or app linked a room first, this
          // continues in that one. Full rights in a new room go to the signal's creator.
          // Any failure lands in the catch below ("failed to join"); no unlinked room is used.
          targetRoomId = await openSignalThreadRoom({
            open: () => getSignalRoom(coherenceSlug),
            isCurrent: () => !cancelled && joinEpochRef.current === joinEpoch,
            // Update context so later opens use the room without asking again.
            onOpened: (openedRoomId) =>
              openCoherenceChat(
                openedRoomId,
                coherenceTitle || '',
                coherenceSlug,
                coherenceDescription,
                coherenceSpaceSlug,
                // Filling in the room must not lose what the opener said
                // about the thread (signal tag, item link).
                { channel: coherenceChannel, itemHref: coherenceItemHref },
              ),
          });
          if (!targetRoomId) return;
        } else {
          targetRoomId = await promiseWithTimeout(
            matrixRef.current.joinRoom(targetRoomId),
            COHERENCE_ROOM_JOIN_TIMEOUT_MS,
            'Coherence room join timed out',
          );
        }

        if (cancelled || joinEpochRef.current !== joinEpoch) return;
        openingTimelineRoomIdRef.current = targetRoomId;
        roomIdRef.current = targetRoomId;
        settledCoherenceTargetRef.current = settledKeyForRoom(targetRoomId);
        setRoomId(targetRoomId);
        if (
          coherenceSlug?.trim() &&
          (!coherenceChannel || coherenceChannel === 'signal')
        ) {
          rememberSignalThreadRooms([targetRoomId], { quiet: true });
        }

        void revealRoomTimeline(
          targetRoomId,
          () => openingTimelineRoomIdRef.current !== targetRoomId,
        );
      } catch (err) {
        const knownId = coherenceRoomId?.trim();
        const recovered = knownId
          ? matrixRef.current.client?.getRoom(knownId)
          : null;
        const recoveredMemberRoomId =
          space?.chatRoomId?.trim() ||
          getStoredRoomId(openingSpaceSlug) ||
          null;
        const recoveredIsPublic =
          !coherencePublic ||
          Boolean(
            acceptEnsuredPublicRoomId(
              recovered?.roomId,
              recoveredMemberRoomId,
              recovered?.getType() ?? null,
            ),
          );
        // Joined-room recovery stays for DMs / signals. Public map→chat
        // may recover only when the joined room is not the member channel.
        if (
          !cancelled &&
          joinEpochRef.current === joinEpoch &&
          recovered &&
          recovered.getMyMembership() === 'join' &&
          recoveredIsPublic
        ) {
          console.warn(
            '[HumanRightPanel] Join reported a failure after the room was already open:',
            err,
          );
          openingTimelineRoomIdRef.current = recovered.roomId;
          roomIdRef.current = recovered.roomId;
          settledCoherenceTargetRef.current = settledKeyForRoom(
            recovered.roomId,
          );
          setRoomId(recovered.roomId);
          void revealRoomTimeline(
            recovered.roomId,
            () => openingTimelineRoomIdRef.current !== recovered.roomId,
          );
          return;
        }
        if (!cancelled && joinEpochRef.current === joinEpoch) {
          console.error(
            '[HumanRightPanel] Failed to join coherence room:',
            err,
          );
          setError(
            err instanceof MatrixRoomMembersOnlyError
              ? t('membersOnlyRoom')
              : t('failedToJoinRoom'),
          );
          setIsJoining(false);
        }
      }
    };

    init();

    return () => {
      cancelled = true;
      const opening = openingTimelineRoomIdRef.current?.trim() || '';
      const intended = intendedRoomId?.trim() || '';
      const sameRoomStillOpening = Boolean(intended) && opening === intended;
      if (resetTimeline && !sameRoomStillOpening) setIsJoining(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    mode,
    isStartConversation,
    coherenceRoomId,
    coherenceTitle,
    coherenceSlug,
    coherenceDescription,
    coherenceSpaceSlug,
    coherencePublic,
    isSpaceLoading,
    space?.chatRoomId,
    space?.title,
    isMatrixAvailable,
    isMatrixAuthenticated,
    blockSpaceChatForMembership,
    getSignalRoom,
    getDealRoom,
    revealRoomTimeline,
    coherenceChannel,
    coherenceRoomKind,
    coherenceOpenNonce,
  ]);

  // Register listener for incoming messages
  useEffect(() => {
    if (!roomId || !isMatrixAvailable) return;

    const scheduleTimelineFlush = () => {
      if (timelineFlushRafRef.current != null) return;
      timelineFlushRafRef.current = requestAnimationFrame(() => {
        timelineFlushRafRef.current = null;
        if (roomIdRef.current !== roomId) {
          pendingTimelineRedactIdsRef.current = new Set();
          pendingTimelineMessagesRef.current = new Map();
          return;
        }

        const redacts = pendingTimelineRedactIdsRef.current;
        pendingTimelineRedactIdsRef.current = new Set();
        const upserts = pendingTimelineMessagesRef.current;
        pendingTimelineMessagesRef.current = new Map();
        for (const id of redacts) upserts.delete(id);

        if (redacts.size === 0 && upserts.size === 0) return;

        setPaintedRoomId(roomId);
        setMessages((prev) => {
          let next = prev;
          if (redacts.size > 0) {
            next = next.filter((m) => !redacts.has(m.id));
          }
          const incoming: UIMessage[] = [];
          for (const message of upserts.values()) {
            incoming.push(
              toUIMessage(
                message,
                currentUserIdRef.current,
                resolveMemberLabelRef.current,
                currentUserAvatarUrlRef.current,
                resolveMemberAvatarRef.current,
                roomId,
                matrixRef.current.client ?? null,
                formatSignalTeamNoticeRef.current,
                systemSenderLabelRef.current,
              ),
            );
          }
          return upsertTimelineMessages(next, incoming);
        });

        for (const message of upserts.values()) {
          if (
            message.sender === currentUserIdRef.current &&
            message.id &&
            !String(message.id).startsWith('hypha-send-pending')
          ) {
            setSendingPending((cur) => (cur?.roomId === roomId ? null : cur));
            break;
          }
        }

        const rId = replyDraftRef.current?.messageId;
        if (rId && redacts.has(rId)) {
          setReplyDraft(null);
        }
        const eId = editDraftRef.current?.messageId;
        if (eId && redacts.has(eId)) {
          disposeDraftAttachmentUrls(draftAttachmentsRef.current);
          setDraftAttachments([]);
          replaceComposerText('');
          setEditDraft(null);
        }
      });
    };

    const { registerRoomListener, unregisterRoomListener } = matrixRef.current;

    registerRoomListener(
      roomId,
      async (message: Message) => {
        if (
          optimisticDeleteIdsRef.current.has(message.id) &&
          !message.redacted
        ) {
          pendingTimelineMessagesRef.current.delete(message.id);
          return;
        }
        if (message.redacted || readRedactedChatIds(roomId).has(message.id)) {
          rememberRedactedChatMessage(roomId, message.id);
          optimisticDeleteIdsRef.current.delete(message.id);
          pendingTimelineRedactIdsRef.current.add(message.id);
          pendingTimelineMessagesRef.current.delete(message.id);
          scheduleTimelineFlush();
          return;
        }
        // Receive chime is global (conversation timeline) — not here, so
        // opening a thread / history catch-up does not ping.
        pendingTimelineMessagesRef.current.set(message.id, message);
        scheduleTimelineFlush();
      },
      async (_pinned: string[]) => {
        // pinned messages not used in human chat panel
      },
    );

    return () => {
      if (timelineFlushRafRef.current != null) {
        cancelAnimationFrame(timelineFlushRafRef.current);
        timelineFlushRafRef.current = null;
      }
      pendingTimelineRedactIdsRef.current = new Set();
      pendingTimelineMessagesRef.current = new Map();
      unregisterRoomListener(roomId);
    };
  }, [roomId, isMatrixAvailable]);

  useEffect(() => {
    if (!roomId) return;
    const cached = readPersistedChatHistory(roomId);
    if (cached.length === 0) return;
    const tail = cached.slice(-OPEN_THREAD_TAIL);
    setMessages((prev) => (prev.length > 0 ? prev : tail));
    if (cached.length > tail.length) setHasMoreOlderMessages(true);
  }, [roomId]);

  useEffect(() => {
    if (!roomId) return;
    writePersistedChatHistory(roomId, messages);
  }, [roomId, messages]);

  // Keep message ids in sync when the SDK replaces provisional ~… ids with $… after send
  useEffect(() => {
    if (!roomId || !client) return;

    const room = client.getRoom(roomId);
    if (!room) return;

    const onLocalEchoUpdated = (
      ev: MatrixEvent,
      _r: Room,
      oldEventId?: string,
    ) => {
      if (!oldEventId) return;
      const newId = ev.getId();
      if (!newId) return;
      const acknowledged = ev.status == null;

      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== oldEventId && m.id !== newId) return m;
          if (!acknowledged) {
            return { ...m, id: newId, sendAcknowledged: false };
          }
          const { sendAcknowledged: _cleared, ...rest } = m;
          return { ...rest, id: newId };
        }),
      );
      if (oldEventId === newId) return;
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

    room.on(RoomEvent.LocalEchoUpdated, onLocalEchoUpdated);
    return () => {
      room.off(RoomEvent.LocalEchoUpdated, onLocalEchoUpdated);
    };
  }, [roomId, client]);

  const handleToggleReaction = useCallback(
    async (messageId: string, emoji: string) => {
      if (!roomId) return;
      setReactionError(null);
      try {
        await matrixRef.current.toggleReaction({
          roomId,
          targetEventId: messageId,
          key: emoji,
        });
      } catch (err) {
        console.error('[HumanRightPanel] Failed to toggle reaction:', err);
        setReactionError(t('reactionToggleFailed'));
      }
    },
    [roomId, t],
  );

  const notificationCentreHref = useMemo(
    () => buildDialogHref(pathname, searchParams),
    [pathname, searchParams],
  );

  const handleSelectMentionInRoom = useCallback((eventId: string) => {
    setActiveTab('chat');
    setScrollToEventId(null);
    requestAnimationFrame(() => setScrollToEventId(eventId));
  }, []);

  const handleConsumedScrollTarget = useCallback(() => {
    setScrollToEventId(null);
  }, []);

  const handleScrollTargetNotFound = useCallback(
    async (eventId: string) => {
      const targetRoomId = roomId?.trim();
      if (!targetRoomId) {
        setMentionNavigationNotice(t('mentionOpenFallbackMissingMessage'));
        setScrollToEventId(null);
        return;
      }

      let hasMore = hasMoreOlderMessages;
      for (let attempt = 0; attempt < 12 && hasMore; attempt += 1) {
        let result;
        try {
          result = await matrixRef.current.loadRoomHistory(targetRoomId, {
            force: true,
            maxBatches: 3,
          });
        } catch {
          if (roomIdRef.current?.trim() === targetRoomId) {
            setMentionNavigationNotice(t('mentionOpenFallbackMissingMessage'));
            setScrollToEventId(null);
          }
          return;
        }
        if (roomIdRef.current?.trim() !== targetRoomId) return;
        syncRoomMessages(targetRoomId);
        hasMore = result.hasMoreOlder;
        setHasMoreOlderMessages(hasMore);

        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        });
        if (roomIdRef.current?.trim() !== targetRoomId) return;

        const escaped =
          typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
            ? CSS.escape(eventId)
            : eventId.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
        if (
          document.querySelector(`[data-matrix-event-id="${escaped}"]`) != null
        ) {
          setScrollToEventId(eventId);
          return;
        }

        if (!hasMore) break;
      }

      if (roomIdRef.current?.trim() !== targetRoomId) return;
      setMentionNavigationNotice(t('mentionOpenFallbackMissingMessage'));
      setScrollToEventId(null);
    },
    [hasMoreOlderMessages, roomId, syncRoomMessages, t],
  );

  // An open that names a message (a mention on Home) jumps to it once the
  // room it named is the one on screen. Paging back for an older message and
  // the "message not found" notice are the same as for a mention picked here.
  useEffect(() => {
    if (mode !== 'coherence' || !coherenceScrollTarget) return;
    if (roomId?.trim() !== coherenceScrollTarget.roomId) return;
    setActiveTab('chat');
    setScrollToEventId(coherenceScrollTarget.eventId);
    consumeCoherenceScrollTarget();
  }, [coherenceScrollTarget, consumeCoherenceScrollTarget, mode, roomId]);

  const mergedMessages = useMemo(() => {
    // Never show another room's rows under the open title (HE → HUMAI).
    // Session-cache restore fills `messages` before a Matrix paint sets
    // `paintedRoomId` — keep those rows visible for the active room.
    const activeRoom = roomId?.trim() || '';
    const painted = paintedRoomId?.trim() || '';
    const timelineMessages =
      activeRoom && messages.length > 0 && (!painted || painted === activeRoom)
        ? messages
        : [];
    const withPending = (() => {
      if (!sendingPending || sendingPending.roomId !== activeRoom) {
        return timelineMessages;
      }
      const pendingRow: UIMessage = {
        id: sendingPending.id,
        role: 'user',
        isSynthetic: true,
        parts: [],
        sendPending: {
          attachmentCount: sendingPending.attachmentCount,
          captionPreview: sendingPending.captionPreview,
          uploadedCount: sendingPending.uploadedCount,
        },
        avatarUrl: currentUserAvatarUrl,
      };
      return sortMessagesChronologically([...timelineMessages, pendingRow]);
    })();
    let resolved = withPending;
    if (mode === 'coherence' && coherenceSlug?.trim()) {
      const firstTextIndex = withPending.findIndex(
        (row) => !row.isSynthetic && getMessagePlainText(row).trim().length > 0,
      );
      if (firstTextIndex >= 0) {
        const first = withPending[firstTextIndex]!;
        const attribution = applySignalCreatorToChatAuthor({
          isDescriptionAnchor: isSignalDescriptionAnchorMessage({
            isFirstChatTextMessage: true,
            messageContent: getMessagePlainText(first),
            signalDescription:
              openSignalForCreator?.description ?? coherenceDescription,
          }),
          viewerPersonId: me?.id,
          creatorId: openSignalForCreator?.creatorId,
          creatorName: [signalCreatorPerson?.name, signalCreatorPerson?.surname]
            .filter(Boolean)
            .join(' '),
          viewerName: [me?.name, me?.surname].filter(Boolean).join(' '),
        });
        if (attribution) {
          resolved = withPending.map((row, index) =>
            index === firstTextIndex
              ? {
                  ...row,
                  ...attribution,
                  senderMatrixId: undefined,
                  avatarUrl:
                    signalCreatorPerson?.avatarUrl?.trim() || row.avatarUrl,
                }
              : row,
          );
        }
      }
    }
    return dedupeTimelineMessages(resolved, currentUserId);
  }, [
    messages,
    paintedRoomId,
    roomId,
    sendingPending,
    currentUserAvatarUrl,
    currentUserId,
    mode,
    coherenceSlug,
    coherenceDescription,
    me?.id,
    me?.name,
    me?.surname,
    openSignalForCreator?.creatorId,
    openSignalForCreator?.description,
    signalCreatorPerson?.name,
    signalCreatorPerson?.surname,
    signalCreatorPerson?.avatarUrl,
  ]);

  const mergedTimeline = useMemo(() => {
    if (coherenceChannel !== 'quest' || !helperMessages?.length) {
      return mergedMessages;
    }
    return appendQuestHelperMessages(
      mergedMessages,
      questHelperTimelineRows(helperMessages),
    );
  }, [coherenceChannel, helperMessages, mergedMessages]);

  const calledAgents = useMemo(
    () => calledSpecialistIds(mergedTimeline),
    [mergedTimeline],
  );

  useEffect(() => {
    if (!client || !roomId) return;
    const room = client.getRoom(roomId);
    if (!room) return;

    /** Timeline fires very often during sync — debounce unread recompute to avoid main-thread thrash. */
    let debounce: ReturnType<typeof setTimeout> | null = null;
    const UNREAD_RECOMPUTE_MS = 400;
    const bumpUnread = () => {
      if (debounce != null) return;
      debounce = setTimeout(() => {
        debounce = null;
        setUnreadBump((n) => n + 1);
      }, UNREAD_RECOMPUTE_MS);
    };

    room.on(RoomEvent.Receipt, bumpUnread);
    room.on(RoomEvent.AccountData, bumpUnread);
    room.on(RoomEvent.UnreadNotifications, bumpUnread);
    room.on(RoomEvent.Timeline, bumpUnread);

    return () => {
      if (debounce != null) clearTimeout(debounce);
      room.off(RoomEvent.Receipt, bumpUnread);
      room.off(RoomEvent.AccountData, bumpUnread);
      room.off(RoomEvent.UnreadNotifications, bumpUnread);
      room.off(RoomEvent.Timeline, bumpUnread);
    };
  }, [client, roomId]);

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      mode !== 'space' ||
      !spaceSlug?.trim() ||
      !roomId?.trim()
    )
      return;
    rememberRoomToSpaceSlugSession(roomId, spaceSlug.trim());
  }, [mode, spaceSlug, roomId]);

  useEffect(() => {
    const pathSlug = routeSpaceSlug;
    const rid = roomId?.trim() ?? null;
    if (pathSlug && rid && mode === 'space' && typeof window !== 'undefined') {
      rememberRoomToSpaceSlugSession(rid, pathSlug);
    }
  }, [routeSpaceSlug, roomId, mode]);

  useEffect(() => {
    const rid = roomId?.trim() ?? null;
    const slug = coherenceSlug?.trim() ?? null;
    const pathSlug = routeSpaceSlug || null;
    if (
      !rid ||
      !slug ||
      mode !== 'coherence' ||
      coherenceChannel === 'quest' ||
      coherenceChannel === 'pipeline' ||
      typeof window === 'undefined'
    ) {
      return;
    }
    rememberRoomToCoherenceSession(rid, slug, coherenceTitle, pathSlug);
  }, [
    roomId,
    coherenceSlug,
    coherenceTitle,
    coherenceChannel,
    mode,
    routeSpaceSlug,
  ]);

  /**
   * Global mention badge: avoid listening to `ClientEvent.Room` — it fires on almost every
   * room/timeline update and was calling `computeAggregateUnreadMentionCount` (full timeline
   * scan per joined room) hundreds of times per second, freezing the UI and flooding DevTools.
   * Incremental sync covers new @-mentions across rooms; current-room bumps still flow via
   * `unreadBump` from timeline/receipt listeners.
   */
  useEffect(() => {
    if (!client || !currentUserId) return;
    let debounce: ReturnType<typeof setTimeout> | null = null;
    const SCHEDULE_MS = 500;
    const scheduleBump = () => {
      if (debounce != null) return;
      debounce = setTimeout(() => {
        debounce = null;
        setAggregateMentionBump((n) => n + 1);
      }, SCHEDULE_MS);
    };
    client.on(ClientEvent.Sync, scheduleBump);
    return () => {
      if (debounce != null) clearTimeout(debounce);
      client.removeListener(ClientEvent.Sync, scheduleBump);
    };
  }, [client, currentUserId]);

  const unreadChatState = useMemo(() => {
    if (!client || !roomId || !currentUserId) {
      return {
        firstUnreadMessageId: null as string | null,
        unreadNotificationCount: 0,
        unreadCountIsCapped: false,
        unreadMentionCount: 0,
        mentionCountIsCapped: false,
      };
    }
    const room = client.getRoom(roomId);
    /** `mergedMessages.length` omitted — it changed on every timeline row and re-ran a full timeline scan per sync batch. */
    return computeHumanChatUnreadState(room ?? undefined, currentUserId);
  }, [client, roomId, currentUserId, unreadBump]);

  const dmPeerUserId = useMemo(() => {
    if (!isDirectConversation || !currentUserId) {
      return null;
    }
    const room = client && roomId ? client.getRoom(roomId) : null;
    // Remembered group rooms can drop to two humans; still not a DM.
    if (room && isPeopleGroupChatRoom(room)) {
      return null;
    }
    const fromRoom = room ? dmPeerMatrixUserId(room, currentUserId) : null;
    if (fromRoom) return fromRoom;
    // Membership can lag; fall back to the opened peer only for 1:1-shaped rooms.
    if (peerPersonId) {
      const mapped = peerPersonIdToMatrixUserId[peerPersonId]?.trim();
      if (mapped) {
        if (!room) return mapped;
        if (dmOtherHumanMembers(room, currentUserId).length <= 1) {
          return mapped;
        }
      }
    }
    return null;
  }, [
    isDirectConversation,
    client,
    roomId,
    currentUserId,
    mentionMembershipEpoch,
    peerPersonId,
    peerPersonIdToMatrixUserId,
  ]);

  /** Same overlapping faces as the Messages group row — not the solo person glyph. */
  const groupChatFaces = useMemo((): GroupFace[] | null => {
    if (!isDirectConversation || !currentUserId) return null;
    const room = client && roomId ? client.getRoom(roomId) : null;
    if (!room || !isPeopleGroupChatRoom(room)) return null;
    const others = dmOtherHumanMembers(room, currentUserId).slice(0, 2);
    const faces: GroupFace[] = others.map((member) => {
      const userId = member.userId?.trim() || '';
      const sub = userId ? matrixUserIdToCanonicalPrivySub(userId) : null;
      const roomPerson = sub ? roomPeopleBySub.get(sub) : undefined;
      const hyphaName = roomPerson
        ? [roomPerson.name, roomPerson.surname]
            .filter(Boolean)
            .join(' ')
            .trim() ||
          roomPerson.nickname?.trim() ||
          ''
        : '';
      const name =
        hyphaName ||
        pickUserVisibleMemberLabel(
          userId,
          member.name,
          member.rawDisplayName,
        ) ||
        // Never use a raw MXID — Privy localparts rendered as a lone "P".
        '?';
      // Hypha room/space profile first (Messages `facesWithProfiles`), then
      // Matrix member / getUser MXC — same sources as the inbox list.
      const fromHypha = userId ? resolveMemberAvatar(userId) : undefined;
      const fromMatrix = matrixMemberAvatarSquare(client, roomId, userId, 64);
      return {
        name,
        userId: userId || undefined,
        avatarUrl: fromHypha || fromMatrix,
      };
    });
    if (faces.length >= 2) return faces;
    const viewerName = [me?.name, me?.surname].filter(Boolean).join(' ').trim();
    const titleParts = (groupTitle ?? coherenceTitle ?? '')
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    for (const name of titleParts) {
      if (faces.length >= 2) break;
      if (viewerName && name === viewerName) continue;
      if (faces.some((face) => face.name === name)) continue;
      faces.push({ name });
    }
    return faces.length > 0 ? faces : null;
  }, [
    isDirectConversation,
    currentUserId,
    client,
    roomId,
    mentionMembershipEpoch,
    resolveMemberAvatar,
    roomPeopleBySub,
    groupTitle,
    coherenceTitle,
    me?.name,
    me?.surname,
  ]);

  const dmPeerReadUpToEventId = useMemo(() => {
    if (!dmPeerUserId || !client || !roomId) return null;
    const room = client.getRoom(roomId);
    if (!room) return null;
    return peerReadUpToEventId(room, dmPeerUserId);
  }, [dmPeerUserId, client, roomId, unreadBump]);

  const isDmMessageReadByPeer = useCallback(
    (eventId: string) => {
      if (!dmPeerUserId || !client || !roomId) return false;
      const room = client.getRoom(roomId);
      if (!room) return false;
      return messageIsReadByPeer(room, dmPeerUserId, eventId);
    },
    [dmPeerUserId, client, roomId, unreadBump],
  );

  useEffect(() => {
    if (!isDirectConversation || !client || !dmPeerUserId) {
      setDmPeerPresence(null);
      return;
    }
    // Clear immediately so the previous peer's subtitle never sticks.
    setDmPeerPresence(null);
    let cancelled = false;
    let requestId = 0;
    const peerId = dmPeerUserId;
    const load = () => {
      const id = ++requestId;
      void readMemberPresenceDetail(client, peerId).then((detail) => {
        if (!cancelled && id === requestId) setDmPeerPresence(detail);
      });
    };
    load();
    const interval = window.setInterval(load, 30_000);
    const onPresence = (
      _event: unknown,
      user: { userId?: string } | undefined,
    ) => {
      if (user?.userId && user.userId !== peerId) return;
      load();
    };
    client.on(UserEvent.Presence, onPresence);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      client.removeListener(UserEvent.Presence, onPresence);
    };
  }, [isDirectConversation, client, dmPeerUserId]);

  const dmPeerPresenceDescription = useMemo(() => {
    if (!isDirectConversation) return undefined;
    const line = peerLastSeenLine(dmPeerPresence);
    if (line.kind === 'online') return t('presenceOnline');
    if (line.kind !== 'lastSeenAt') return undefined;
    const parts = peerLastSeenFormatParts(
      line.at,
      (date) =>
        formatter.dateTime(date, {
          hour: 'numeric',
          minute: '2-digit',
        }),
      (date) =>
        formatter.dateTime(date, {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        }),
      new Date(),
      timeZone,
    );
    if (parts.key === 'lastSeenToday') {
      return t('presenceLastSeenToday', { time: parts.time });
    }
    if (parts.key === 'lastSeenYesterday') {
      return t('presenceLastSeenYesterday', { time: parts.time });
    }
    if (parts.key === 'lastSeenDate') {
      return t('presenceLastSeenDate', {
        date: parts.date,
        time: parts.time,
      });
    }
    return t('presenceOnline');
  }, [isDirectConversation, dmPeerPresence, formatter, t, timeZone]);

  /** Unread badges on Space / Ecosystem / Public — joined rooms only. */
  const spaceChannelUnread = useMemo(() => {
    const empty = { count: 0, capped: false };
    if (!client || !currentUserId || mode !== 'space' || !spaceSlug?.trim()) {
      return { space: empty, ecosystem: empty, public: empty };
    }
    const spaceRoomId = space?.chatRoomId?.trim() || null;
    const ecosystemSlug =
      (rootSpace?.slug?.trim() || spaceSlug).trim() || spaceSlug;
    const ecosystemRoomId = findJoinedRoomIdByAliasLocalpart(
      client,
      chatRoomAliasLocalpart(ECOSYSTEM_CHAT_ALIAS_PREFIX, ecosystemSlug),
    );
    const publicRoomId = findJoinedRoomIdByAliasLocalpart(
      client,
      chatRoomAliasLocalpart(PUBLIC_CHAT_ALIAS_PREFIX, spaceSlug),
    );
    return {
      space: unreadNotificationBadgeForRoom(
        spaceRoomId ? client.getRoom(spaceRoomId) ?? undefined : undefined,
        currentUserId,
      ),
      ecosystem: unreadNotificationBadgeForRoom(
        ecosystemRoomId
          ? client.getRoom(ecosystemRoomId) ?? undefined
          : undefined,
        currentUserId,
      ),
      public: unreadNotificationBadgeForRoom(
        publicRoomId ? client.getRoom(publicRoomId) ?? undefined : undefined,
        currentUserId,
      ),
    };
  }, [
    client,
    currentUserId,
    mode,
    spaceSlug,
    space?.chatRoomId,
    rootSpace?.slug,
    unreadBump,
  ]);

  /** `unreadBump` intentionally omitted — it was re-running the all-rooms scan on every timeline event. */
  const aggregateMentionBadge = useMemo(() => {
    if (!client || !currentUserId) {
      return { count: 0, capped: false };
    }
    return computeAggregateUnreadMentionCount(client.getRooms(), currentUserId);
  }, [client, currentUserId, aggregateMentionBump]);

  const bellMentionCount = aggregateMentionBadge.count;

  // Keep the header "Open chat panel" trigger in sync with unread @mentions
  // even while the panel is closed (sidebar content stays mounted off-canvas).
  useEffect(() => {
    setUnreadMentionCount(bellMentionCount);
  }, [bellMentionCount, setUnreadMentionCount]);

  useEffect(() => {
    return () => {
      setUnreadMentionCount(0);
    };
  }, [setUnreadMentionCount]);

  const markRoomTimelineRead = useCallback(
    async (targetRoomId: string) => {
      if (!client || !currentUserId) return;
      const room = client.getRoom(targetRoomId);
      if (!room) return;

      const timeline = room.getLiveTimeline().getEvents();
      for (let i = timeline.length - 1; i >= 0; i--) {
        const ev = timeline[i];
        if (!ev) continue;
        if (ev.getType() !== EventType.RoomMessage) continue;
        const id = ev.getId();
        if (!id || !ev.getSender()) continue;
        if (isRedactedRoomMessageEvent(ev)) continue;
        if (getMessageReplaceTargetEventId(ev) != null) continue;
        const readUpTo = room.getEventReadUpTo(currentUserId, false);
        if (readUpTo) {
          const order = room.compareEventOrdering(readUpTo, id);
          if (order !== null && order >= 0) return;
        }
        try {
          await markRoomRead(targetRoomId, id);
          notifyConversationUnreadChanged();
          setUnreadBump((n) => n + 1);
          setAggregateMentionBump((n) => n + 1);
        } catch {
          // ignore
        }
        return;
      }
    },
    [client, currentUserId, markRoomRead],
  );

  const markChatTimelineRead = useCallback(async () => {
    if (!roomId) return;
    await markRoomTimelineRead(roomId);
  }, [markRoomTimelineRead, roomId]);

  const handleReachedTimelineBottom = useCallback(() => {
    const now = Date.now();
    if (now - lastAutoMarkReadAtRef.current < 800) return;
    lastAutoMarkReadAtRef.current = now;
    void markChatTimelineRead();
  }, [markChatTimelineRead]);

  // Viewing the latest messages is reading them. Scrolling up for history
  // must not receipt the newest event, or the unread badge disappears
  // while those messages are still off screen.
  useEffect(() => {
    if (!open || !roomId || !client) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (!timelineAtBottomRef.current) return;
      if (timer != null) return;
      timer = setTimeout(() => {
        timer = null;
        if (!timelineAtBottomRef.current) return;
        void markRoomTimelineRead(roomId);
      }, 400);
    };
    schedule();
    const room = client.getRoom(roomId);
    const onTimeline = (
      event: MatrixEvent,
      _room?: Room,
      toStartOfTimeline?: boolean,
    ) => {
      if (toStartOfTimeline) return;
      if (event.getRoomId() !== roomId) return;
      schedule();
    };
    const onDecrypted = (event: MatrixEvent) => {
      if (event.getRoomId() === roomId) schedule();
    };
    room?.on(RoomEvent.Timeline, onTimeline);
    client.on(MatrixEventEvent.Decrypted, onDecrypted);
    return () => {
      if (timer != null) clearTimeout(timer);
      room?.off(RoomEvent.Timeline, onTimeline);
      client.removeListener(MatrixEventEvent.Decrypted, onDecrypted);
    };
  }, [client, markRoomTimelineRead, open, roomId]);

  const handleMarkAsReadFromBanner = useCallback(() => {
    void markChatTimelineRead();
  }, [markChatTimelineRead]);

  useEffect(() => {
    const isPrivateMessageLink = mode === 'coherence';
    if (mode !== 'space' && !isPrivateMessageLink) return;
    /** Signal deep links (`?signal=`) are handled by the dedicated effect below. */
    if (readSignalDeepLinkSlug(searchParams)) return;
    const qpChat = searchParams?.get('chat')?.trim();
    const qpMsg = searchParams?.get('msg')?.trim();
    if (!qpMsg || !roomId) return;
    /**
     * Space: `?msg=` alone (current room) or legacy `?chat=` + `msg`.
     * Private message: `?chat=` must be this room.
     */
    const sameRoom = isPrivateMessageLink
      ? Boolean(qpChat && qpChat === roomId)
      : (!qpChat && Boolean(roomId)) || Boolean(qpChat && qpChat === roomId);
    if (!sameRoom) return;

    openHumanChatPanel();
    setActiveTab('chat');

    let cancelled = false;
    let attempts = 0;
    const maxAttempts = 120;
    let found = false;

    const stripChatQueryFromUrl = () => {
      const next = new URLSearchParams(searchParams?.toString() ?? '');
      next.delete('chat');
      next.delete('msg');
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    };

    const highlightRow = (el: HTMLElement) => {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.classList.add(
        'ring-2',
        'ring-primary',
        'rounded-sm',
        'transition-shadow',
      );
      window.setTimeout(() => {
        el.classList.remove(
          'ring-2',
          'ring-primary',
          'rounded-sm',
          'transition-shadow',
        );
      }, 2400);
      stripChatQueryFromUrl();
    };

    const tryLocate = () => {
      if (cancelled || found) return;
      attempts += 1;
      const escaped =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
          ? CSS.escape(qpMsg)
          : qpMsg.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      const el = document.querySelector(
        `[data-matrix-event-id="${escaped}"]`,
      ) as HTMLElement | null;

      if (el) {
        found = true;
        highlightRow(el);
        return;
      }

      if (attempts < maxAttempts) {
        window.requestAnimationFrame(tryLocate);
      }
    };

    window.requestAnimationFrame(tryLocate);

    return () => {
      cancelled = true;
    };
  }, [mode, roomId, pathname, router, searchParams, openHumanChatPanel]);

  useEffect(() => {
    const prevMode = prevChatModeRef.current;
    prevChatModeRef.current = mode;

    // Panel is closing on a space signal. Do not write `?signal=` back, or
    // the signals screen reopens the thread.
    if (signalDismissUntilClosedRef.current) return;

    // A signal's own page already names the signal and opens its discussion.
    // The address stays the page's own, whatever the panel shows.
    if (signalPageSlug) return;

    // Proposal, quest, space, context, ecosystem, and network chats are not
    // signal threads. Stop before the writer below, including on the coherence
    // board, or a quest slug is stored in `?signal=`. Off that board a leftover
    // `?signal=` is a deep link and would replace the room that was just
    // opened. The board owns its query, so leave that value in place.
    if (mode === 'coherence' && !channelSyncsSignalQuery(coherenceChannel)) {
      if (!onCoherenceBoard && readSignalDeepLinkSlug(searchParams)) {
        signalDeepLinkEpochRef.current += 1;
        const cleaned = setSignalSearchParam(
          pathname,
          typeof window !== 'undefined'
            ? window.location.search
            : searchParams?.toString() ?? '',
          null,
        );
        if (typeof window !== 'undefined') {
          window.history.replaceState(window.history.state, '', cleaned);
        }
        router.replace(cleaned, { scroll: false });
      }
      return;
    }

    if (mode === 'coherence' && coherenceSlug?.trim()) {
      const slug = coherenceSlug.trim();
      const currentSpace = spaceSlug?.trim();
      if (coherenceRoomId?.trim() && currentSpace) {
        const session = readRoomToCoherenceSession(coherenceRoomId);
        if (session.spaceSlug && session.spaceSlug !== currentSpace) {
          if (readSignalDeepLinkSlug(searchParams)) {
            signalDeepLinkEpochRef.current += 1;
            const cleaned = setSignalSearchParam(
              pathname,
              searchParams?.toString() ?? '',
              null,
            );
            if (typeof window !== 'undefined') {
              window.history.replaceState(window.history.state, '', cleaned);
            }
            router.replace(cleaned, { scroll: false });
          }
          return;
        }
      }
      if (readSignalDeepLinkSlug(searchParams) === slug) {
        previousSignalChatSlugRef.current = slug;
        previousSignalUrlSlugRef.current = slug;
        previousSignalChoiceRef.current = slug;
        return;
      }
      const urlSignal = readSignalDeepLinkSlug(searchParams);
      const choice = pickSignalDeepLinkTarget({
        humanChatEnabled: true,
        chatSlug: slug,
        urlSlug: urlSignal,
        previousChatSlug: previousSignalChatSlugRef.current,
        previousUrlSlug: previousSignalUrlSlugRef.current,
        previousChoice: previousSignalChoiceRef.current,
      });
      previousSignalChatSlugRef.current = slug;
      previousSignalUrlSlugRef.current = urlSignal;
      previousSignalChoiceRef.current = choice;
      if (!shouldWriteOpenChatToSignalUrl(choice, slug, urlSignal)) {
        return;
      }
      if (rejectedSignalSlugsRef.current.has(slug)) {
        return;
      }
      const href = setSignalSearchParam(
        pathname,
        typeof window !== 'undefined'
          ? window.location.search
          : searchParams?.toString() ?? '',
        slug,
      );
      if (typeof window !== 'undefined') {
        window.history.replaceState(window.history.state, '', href);
      }
      router.replace(href, { scroll: false });
      return;
    }

    if (
      prevMode === 'coherence' &&
      mode === 'space' &&
      readSignalDeepLinkSlug(searchParams)
    ) {
      const href = setSignalSearchParam(
        pathname,
        typeof window !== 'undefined'
          ? window.location.search
          : searchParams?.toString() ?? '',
        null,
      );
      if (typeof window !== 'undefined') {
        window.history.replaceState(window.history.state, '', href);
      }
      router.replace(href, { scroll: false });
    }
  }, [
    coherenceChannel,
    coherenceRoomId,
    coherenceSlug,
    mode,
    onCoherenceBoard,
    pathname,
    router,
    searchParams,
    signalPageSlug,
    spaceSlug,
  ]);

  useEffect(() => {
    if (!readSignalDeepLinkSlug(searchParams)) {
      setSignalDeepLinkNotice(null);
    }
  }, [searchParams]);

  useEffect(() => {
    if (!channelSyncsSignalQuery(coherenceChannel)) return;
    if (!spaceSlug?.trim()) return;
    const qpSignal = readSignalDeepLinkSlug(searchParams);
    const qpMsg =
      readLiveSearchParam('msg') ?? searchParams?.get('msg')?.trim() ?? null;
    if (!qpSignal) return;

    // Coherence tab owns `?signal=` via useCoherenceSignalDeepLink (select +
    // open chat). Resolving here races that path and can strip the param on a
    // transient API failure before the board selects the card. Match only the
    // tab segment so a space slug like `coherence-team` still resolves here.
    if (onCoherenceBoard) return;

    openHumanChatPanel();
    setActiveTab('chat');

    if (mode === 'coherence' && coherenceSlug?.trim() === qpSignal) {
      return;
    }

    let cancelled = false;
    const epochAtStart = signalDeepLinkEpochRef.current;
    const expectedSpaceSlug = spaceSlug.trim();

    const stripInvalidSignalFromUrl = () => {
      signalDeepLinkEpochRef.current += 1;
      const cleaned = setSignalSearchParam(
        pathname,
        searchParams?.toString() ?? '',
        null,
      );
      if (typeof window !== 'undefined') {
        window.history.replaceState(window.history.state, '', cleaned);
      }
      router.replace(cleaned, { scroll: false });
    };

    void (async () => {
      const result = await resolveSignalDeepLinkWithRetry({
        signalId: qpSignal,
        expectedSpaceSlug,
        getAuthToken: () => authTokenRef.current,
        fetchSignal: (signalId, token) => {
          const headers: HeadersInit = {};
          if (token) headers.Authorization = `Bearer ${token}`;
          return fetch(`/api/v1/signals/${encodeURIComponent(signalId)}`, {
            headers,
          });
        },
      });
      if (cancelled) return;
      if (epochAtStart !== signalDeepLinkEpochRef.current) return;
      if (spaceSlug?.trim() !== expectedSpaceSlug) return;
      if (readLiveSearchParam('signal') !== qpSignal) return;

      if (!result.ok) {
        const messageKey =
          result.reason === 'auth_not_ready'
            ? 'signalDeepLinkAuthNotReady'
            : result.reason === 'not_found'
            ? 'signalDeepLinkNotFound'
            : 'signalDeepLinkNetworkError';
        if (result.reason === 'not_found') {
          rejectedSignalSlugsRef.current.add(qpSignal);
        }
        setSignalDeepLinkNotice(t(messageKey));
        stripInvalidSignalFromUrl();
        return;
      }
      rejectedSignalSlugsRef.current.delete(result.signalSlug);

      if (result.roomId) {
        rememberRoomToCoherenceSession(
          result.roomId,
          result.signalSlug,
          result.signalTitle,
          result.spaceSlug,
        );
      }
      openCoherenceChat(
        result.roomId,
        result.signalTitle?.trim() || result.signalSlug,
        result.signalSlug,
        null,
        result.spaceSlug,
        {
          itemHref: routes.signal(result.spaceSlug, result.signalSlug),
        },
      );
      openHumanChatPanel();
      setActiveTab('chat');
      if (qpMsg) setScrollToEventId(qpMsg);
    })();

    return () => {
      cancelled = true;
    };
  }, [
    mode,
    spaceSlug,
    coherenceSlug,
    coherenceChannel,
    coherenceRoomId,
    onCoherenceBoard,
    pathname,
    routes,
    router,
    searchParams,
    openCoherenceChat,
    openHumanChatPanel,
    t,
  ]);

  useEffect(() => {
    if (!spaceSlug?.trim()) return;
    const qpJoinCall = searchParams?.get('joinCall')?.trim();
    if (qpJoinCall !== '1') return;
    if (readSignalDeepLinkSlug(searchParams)) return;

    openHumanChatPanel();
    setActiveTab('chat');

    const next = new URLSearchParams(searchParams?.toString() ?? '');
    next.delete('joinCall');
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [spaceSlug, pathname, router, searchParams, openHumanChatPanel]);

  // Header chat icon (and callers) can request a room via
  // `openHumanChatPanel({ spaceRoom })`. Apply once the panel is open.
  useEffect(() => {
    if (!open || !pendingSpaceRoom) return;
    const next = pendingSpaceRoom;
    clearPendingSpaceRoom();

    // Prefer `closeCoherenceChat` — `exitCoherenceChat` closes the panel on
    // Messages and would fight this open path.
    closeCoherenceChat();

    if (next === spaceRoom) return;

    joinedRef.current = null;
    openingTimelineRoomIdRef.current = null;
    messagesRoomIdRef.current = null;
    if (timelineFlushRafRef.current != null) {
      cancelAnimationFrame(timelineFlushRafRef.current);
      timelineFlushRafRef.current = null;
    }
    pendingTimelineRedactIdsRef.current = new Set();
    pendingTimelineMessagesRef.current = new Map();
    const currentRoomId = roomIdRef.current;
    if (currentRoomId) {
      matrixRef.current.unregisterRoomListener(currentRoomId);
    }
    roomIdRef.current = null;
    setRoomId(null);
    setMessages([]);
    setPaintedRoomId(null);
    setSpaceRoom(next);
  }, [
    clearPendingSpaceRoom,
    closeCoherenceChat,
    open,
    pendingSpaceRoom,
    spaceRoom,
  ]);

  /**
   * Messages inbox (and similar) deep-links:
   * `?spaceChat=messages|space|ecosystem|public` opens the panel on that view.
   * `?spaceChat=network` on `/{lang}/network` opens the shared network room.
   */
  useEffect(() => {
    if (readSignalDeepLinkSlug(searchParams)) return;
    const raw =
      readLiveSearchParam('spaceChat') ??
      searchParams?.get('spaceChat')?.trim() ??
      null;

    const opensNetwork = raw === 'network' && onNetworkPage;
    const opensSpaceChannel =
      Boolean(spaceSlug?.trim()) &&
      (raw === 'messages' ||
        raw === 'space' ||
        raw === 'ecosystem' ||
        raw === 'public');

    if (!opensNetwork && !opensSpaceChannel) {
      appliedSpaceChatRef.current = null;
      return;
    }
    const applyKey = `${pathname}|${raw}`;
    if (appliedSpaceChatRef.current === applyKey) return;
    appliedSpaceChatRef.current = applyKey;

    // Prefer `closeCoherenceChat` over `exitCoherenceChat` — the latter closes
    // the panel on Messages, which races opening `?spaceChat=` from the inbox.
    closeCoherenceChat();
    joinedRef.current = null;
    messagesRoomIdRef.current = null;
    if (timelineFlushRafRef.current != null) {
      cancelAnimationFrame(timelineFlushRafRef.current);
      timelineFlushRafRef.current = null;
    }
    pendingTimelineRedactIdsRef.current = new Set();
    pendingTimelineMessagesRef.current = new Map();
    const currentRoomId = roomIdRef.current;
    if (currentRoomId) {
      matrixRef.current.unregisterRoomListener(currentRoomId);
    }
    setRoomId(null);
    setMessages([]);
    if (opensSpaceChannel) {
      setSpaceRoom(raw);
    }
    openHumanChatPanel();
    setActiveTab('chat');

    const next = new URLSearchParams(searchParams?.toString() ?? '');
    next.delete('spaceChat');
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [
    spaceSlug,
    onNetworkPage,
    pathname,
    router,
    searchParams,
    openHumanChatPanel,
    closeCoherenceChat,
  ]);

  /**
   * When `?msg=` is present, retry locating the row after the timeline grows (initial effect may run
   * before messages arrive). One rAF per `messages.length` change — not merged list length tricks.
   */
  const directChatRoomId =
    mode === 'coherence' ? searchParams?.get('chat')?.trim() : undefined;
  // On a signal's own page the message is in that signal's thread, once the
  // thread shown is that signal's.
  const onOwnSignalThread =
    mode === 'coherence' &&
    !!coherenceSlug?.trim() &&
    coherenceSlug.trim() === signalPageSlug &&
    // The shown room lags a switch of thread; do not search the old one.
    (!coherenceRoomId?.trim() || coherenceRoomId.trim() === roomId);
  const deepLinkEventId =
    mode === 'space' || directChatRoomId || onOwnSignalThread
      ? searchParams?.get('msg')?.trim()
      : undefined;
  const deepLinkPagingKeyRef = useRef<string | null>(null);
  const deepLinkVisitActiveRef = useRef(false);
  const activeDeepLinkEventRef = useRef<string | null>(null);
  useEffect(() => {
    if (!deepLinkEventId || !roomId) {
      deepLinkVisitActiveRef.current = false;
      deepLinkPagingKeyRef.current = null;
      activeDeepLinkEventRef.current = null;
      return;
    }
    activeDeepLinkEventRef.current = deepLinkEventId;
    if (!deepLinkVisitActiveRef.current) {
      deepLinkPagingKeyRef.current = null;
      deepLinkVisitActiveRef.current = true;
    }
    const qpChat = searchParams?.get('chat')?.trim();
    const sameRoom = directChatRoomId
      ? qpChat === roomId
      : (!qpChat && Boolean(roomId)) || Boolean(qpChat && qpChat === roomId);
    if (!sameRoom) return;

    const targetRoomId = roomId;
    const highlight = (el: HTMLElement) => {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.classList.add(
        'ring-2',
        'ring-primary',
        'rounded-sm',
        'transition-shadow',
      );
      window.setTimeout(() => {
        el.classList.remove(
          'ring-2',
          'ring-primary',
          'rounded-sm',
          'transition-shadow',
        );
      }, 2400);
      const next = new URLSearchParams(searchParams?.toString() ?? '');
      next.delete('chat');
      next.delete('msg');
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    };
    const findRow = () => {
      const escaped =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
          ? CSS.escape(deepLinkEventId)
          : deepLinkEventId.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      return document.querySelector(
        `[data-matrix-event-id="${escaped}"]`,
      ) as HTMLElement | null;
    };

    let frameCancelled = false;
    const id = requestAnimationFrame(() => {
      if (frameCancelled) return;
      const visible = findRow();
      if (visible) {
        highlight(visible);
        return;
      }
      const pagingKey = `${targetRoomId}\n${deepLinkEventId}`;
      if (deepLinkPagingKeyRef.current === pagingKey) return;
      deepLinkPagingKeyRef.current = pagingKey;
      void (async () => {
        const hasEvent = (rows: { id: string }[] | null | undefined) =>
          rows?.some((row) => row.id === deepLinkEventId) ?? false;
        const loadedMessages = () => {
          try {
            return matrixRef.current.getRoomMessages(targetRoomId);
          } catch {
            return null;
          }
        };
        const stillThisLink = () =>
          roomIdRef.current?.trim() === targetRoomId &&
          activeDeepLinkEventRef.current === deepLinkEventId;
        let located =
          hasEvent(loadedMessages()) ||
          hasEvent(readPersistedChatHistory(targetRoomId));
        if (!located) {
          for (let attempt = 0; attempt < 12; attempt += 1) {
            if (!stillThisLink()) return;
            let result: { hasMoreOlder: boolean };
            try {
              result = await matrixRef.current.loadRoomHistory(targetRoomId, {
                force: true,
                maxBatches: 3,
              });
            } catch {
              return;
            }
            if (!stillThisLink()) return;
            located = hasEvent(loadedMessages());
            if (located || !result.hasMoreOlder) break;
          }
        }
        if (!stillThisLink()) return;
        if (hasEvent(loadedMessages())) {
          syncRoomMessages(targetRoomId);
          return;
        }
        const cached = readPersistedChatHistory(targetRoomId);
        const index = cached.findIndex((row) => row.id === deepLinkEventId);
        if (index < 0) return;
        setPaintedRoomId(targetRoomId);
        setMessages(cached.slice(index));
        setHasMoreOlderMessages(index > 0);
      })();
    });
    return () => {
      frameCancelled = true;
      cancelAnimationFrame(id);
      if (activeDeepLinkEventRef.current === deepLinkEventId) {
        activeDeepLinkEventRef.current = null;
      }
    };
  }, [
    deepLinkEventId,
    directChatRoomId,
    roomId,
    messages.length,
    mode,
    pathname,
    router,
    searchParams,
    signalPageSlug,
    syncRoomMessages,
  ]);

  const handleReplyToMessage = useCallback(
    (messageId: string) => {
      const target = messages.find((m) => m.id === messageId);
      if (!target) return;
      const authorLabel =
        target.role === 'user'
          ? t('you')
          : isHyphaBotMatrixIdentity(target.senderMatrixId, target.senderName)
          ? agentMentionLabel
          : target.role === 'member' && target.senderMatrixId
          ? resolveMemberLabel(target.senderMatrixId)
          : target.senderName ?? t('unknownMember');
      const excerpt = firstLineForReplyPreview(
        replaceMxidsWithVisibleMentionLabels(
          getMessagePlainText(target),
          mentionLabelByUserId,
          resolveMemberLabel,
        ),
      );
      setEditDraft(null);
      setReplyDraft({
        messageId,
        authorLabel,
        excerpt,
        ...(target.role === 'user' ? { isYou: true } : {}),
        ...(target.role === 'member' && target.senderMatrixId
          ? { sourceUserId: target.senderMatrixId }
          : {}),
      });
    },
    [agentMentionLabel, mentionLabelByUserId, messages, resolveMemberLabel, t],
  );

  const handleEditMessage = useCallback(
    (messageId: string) => {
      const target = messages.find((m) => m.id === messageId);
      if (!target || target.role !== 'user') return;
      const textParts =
        target.parts?.filter(
          (p): p is { type: 'text'; text: string } => p.type === 'text',
        ) ?? [];
      const plain = stripMatrixReplyFallback(
        textParts.map((p) => p.text).join(''),
      );
      setReplyDraft(null);
      disposeDraftAttachmentUrls(draftAttachmentsRef.current);
      setDraftAttachments([]);

      const hasMedia =
        Boolean(target.media?.mxcUrl) ||
        (Boolean(target.mediaSlots?.length) &&
          (target.mediaSlots?.length ?? 0) > 1);

      if (hasMedia && !client) {
        console.warn(
          '[HumanRightPanel] Cannot edit media message: Matrix client not available',
        );
        setComposerError(t('editMediaMatrixUnavailable'));
        return;
      }

      if (hasMedia && client) {
        const previewForMxc = (mxc: string) =>
          mxc.startsWith('mxc://')
            ? client.mxcUrlToHttp(mxc, 400, 300, 'scale', true, false, false) ??
              null
            : null;
        setDraftAttachments(
          buildEditMediaDraftAttachments(target, previewForMxc),
        );
        setEditDraft({
          messageId,
          excerpt: firstLineForReplyPreview(
            replaceMxidsWithVisibleMentionLabels(
              plain,
              mentionLabelByUserId,
              resolveMemberLabel,
            ),
          ),
          editMediaMode: true,
        });
        replaceComposerText(
          replaceMxidsWithComposerMentionTokens(
            plain,
            mentionComposerTokenLabelByUserId,
          ),
        );
        return;
      }

      setDraftAttachments([]);
      setEditDraft({
        messageId,
        excerpt: firstLineForReplyPreview(
          replaceMxidsWithVisibleMentionLabels(
            plain,
            mentionLabelByUserId,
            resolveMemberLabel,
          ),
        ),
      });
      replaceComposerText(
        replaceMxidsWithComposerMentionTokens(
          plain,
          mentionComposerTokenLabelByUserId,
        ),
      );
    },
    [
      messages,
      client,
      mentionComposerTokenLabelByUserId,
      mentionLabelByUserId,
      resolveMemberLabel,
      t,
    ],
  );

  const handleDeleteMessage = useCallback(
    async (messageId: string) => {
      if (!roomId) return;
      const deletedRoomId = roomId;
      const removed = messages.find((message) => message.id === messageId);
      setDeleteError(null);
      optimisticDeleteIdsRef.current.add(messageId);
      pendingTimelineMessagesRef.current.delete(messageId);
      setMessages((prev) => prev.filter((message) => message.id !== messageId));
      if (replyDraft?.messageId === messageId) {
        setReplyDraft(null);
      }
      try {
        await matrixRef.current.redactRoomEvent({
          roomId: deletedRoomId,
          eventId: messageId,
        });
        rememberRedactedChatMessage(deletedRoomId, messageId);
        optimisticDeleteIdsRef.current.delete(messageId);
        pendingTimelineRedactIdsRef.current.add(messageId);
        if (editDraftRef.current?.messageId === messageId) {
          disposeDraftAttachmentUrls(draftAttachmentsRef.current);
          setDraftAttachments([]);
          replaceComposerText('');
          setEditDraft(null);
        }
        commitStoredChatHistory(
          deletedRoomId,
          readPersistedChatHistory(deletedRoomId),
        );
      } catch (err) {
        console.error('[HumanRightPanel] Failed to delete message:', err);
        optimisticDeleteIdsRef.current.delete(messageId);
        pendingTimelineRedactIdsRef.current.delete(messageId);
        if (roomIdRef.current?.trim() !== deletedRoomId) return;
        if (removed) {
          setMessages((prev) =>
            prev.some((message) => message.id === removed.id)
              ? prev
              : upsertTimelineMessages(prev, [removed]),
          );
        }
        setDeleteError(t('messageDeleteFailed'));
      }
    },
    [messages, roomId, replyDraft?.messageId, t],
  );

  const cancelSendInFlight = useCallback(() => {
    sendAbortControllerRef.current?.abort();
  }, []);

  const { typingPeers, setComposerTyping } = useChatRoomTyping({
    client: client ?? null,
    roomId,
    resolveName: resolveMemberLabel,
    unknownLabel: t('unknownMember'),
  });

  const handleComposerChange = useCallback(
    (value: string) => {
      inputRef.current = value;
      const rid = draftRoomIdRef.current;
      if (rid && !editDraftRef.current) writeComposerDraft(rid, value);
      setComposerTyping(value.trim().length > 0);
    },
    [setComposerTyping],
  );

  const handleSend = useCallback(
    async (draft?: string) => {
      if (!roomId) return;
      if (blockSpaceChatForMembership) {
        setComposerError(tCommon('joinSpaceToUse'));
        return;
      }
      const text = draft ?? inputRef.current;
      const trimmed = text.trim();
      if (!trimmed && draftAttachments.length === 0) return;
      if (
        trimmed &&
        draftAttachments.length === 0 &&
        !replyDraft &&
        !editDraft &&
        helperAcceptRef.current(trimmed)
      ) {
        setComposerTyping(false);
        replaceComposerText('');
        clearComposerDraft(roomId);
        return;
      }
      setComposerTyping(false);
      const replyToEventId = replyDraft?.messageId;
      const editTargetEventId = editDraft?.messageId;
      const savedDraft = replyDraft;
      const savedEditDraft = editDraft;
      const savedAttachments = draftAttachments;
      sendAbortControllerRef.current?.abort();
      const abortController = new AbortController();
      sendAbortControllerRef.current = abortController;
      const signal = abortController.signal;

      const sendToken = Symbol('send');
      const sendRoomId = roomId;
      sendOperationTokenRef.current = sendToken;
      const ownsSend = () =>
        roomIdRef.current?.trim() === sendRoomId &&
        sendOperationTokenRef.current === sendToken;
      // After this send clears its token, a null token still means this visit
      // owns the composer until another send replaces it.
      const composerStillOurs = () =>
        roomIdRef.current?.trim() === sendRoomId &&
        (sendOperationTokenRef.current === sendToken ||
          sendOperationTokenRef.current == null);
      setComposerError(null);
      setMentionDeliveryNotice(null);
      replaceComposerText('');
      clearComposerDraft(roomId);
      setDraftAttachments([]);
      const pendingId =
        savedAttachments.length > 0 ? `hypha-send-pending-${Date.now()}` : null;
      const { wirePlain, mentionUserIds } = wireComposerPlainForMatrixSend(
        text,
        mentionSanitizedLabelToUserId,
      );
      if (pendingId) {
        setSendingPending({
          id: pendingId,
          roomId: sendRoomId,
          attachmentCount: savedAttachments.length,
          captionPreview: text,
          uploadedCount: 0,
        });
      }
      const optimisticId =
        !editTargetEventId && !pendingId && wirePlain.trim()
          ? `~hypha-outgoing-${Date.now()}`
          : null;
      if (optimisticId) {
        const outgoingId = optimisticId;
        setMessages((prev) =>
          sortMessagesChronologically([
            ...prev,
            {
              id: outgoingId,
              role: 'user',
              parts: [{ type: 'text', text: wirePlain }],
              timestamp: new Date(),
              sendAcknowledged: false,
            },
          ]),
        );
      }
      let mentionNotice: string | null = null;
      try {
        if (editTargetEventId) {
          if (savedEditDraft?.editMediaMode) {
            const slots = savedAttachments
              .map((a) => a.editSlot)
              .filter((s): s is NonNullable<ChatDraftAttachment['editSlot']> =>
                Boolean(s),
              );
            if (slots.length === 0) {
              throw new Error(t('editMediaRequiresAttachment'));
            }
            const newFiles = savedAttachments
              .filter((a) => !a.editSlot)
              .map((a) => ({
                file: a.file,
                kind: (a.kind === 'image'
                  ? 'image'
                  : a.kind === 'audio'
                  ? 'audio'
                  : 'file') as 'image' | 'audio' | 'file',
                spoiler: a.spoiler,
              }));
            await matrixRef.current.editRoomMessage({
              roomId,
              targetEventId: editTargetEventId,
              message: wirePlain,
              mentionUserIds,
              existingMediaSlots: slots,
              ...(newFiles.length > 0 ? { newAttachments: newFiles } : {}),
              ...(newFiles.length > 0 ? { signal } : {}),
            });
          } else {
            if (savedAttachments.length > 0) {
              throw new Error(t('editAttachmentsNotSupported'));
            }
            await matrixRef.current.editRoomMessage({
              roomId,
              targetEventId: editTargetEventId,
              message: wirePlain,
              mentionUserIds,
            });
          }
          // Timeline replace can land before replacingEventId is final; mark
          // edited immediately so the label is visible without waiting on sync.
          const caption = wirePlain.trim();
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== editTargetEventId) return m;
              const isMedia = Boolean(m.media || m.mediaSlots?.length);
              return {
                ...m,
                edited: true,
                parts: isMedia
                  ? caption
                    ? [{ type: 'text' as const, text: caption }]
                    : []
                  : [{ type: 'text' as const, text: wirePlain }],
                formattedContentHtml: undefined,
              };
            }),
          );
        } else {
          if (isSignalThread && mentionUserIds.length > 0) {
            // Signal discussions are open to the whole space: pull mentioned members
            // into the thread before sending so the server-fired mention notification
            // (which only targets joined members) and their Messages inbox see it.
            const threadRoom = matrixRef.current.client?.getRoom(roomId);
            const notJoined = mentionUserIds.filter(
              (id) => threadRoom?.getMember(id)?.membership !== 'join',
            );
            if (notJoined.length > 0) {
              // A failed join only costs that person the notification; the
              // message itself still goes out.
              let unnotified: string[];
              try {
                const failed = new Set(
                  await matrixRef.current.ensureRoomMembers(roomId, notJoined, {
                    signal,
                  }),
                );
                unnotified = notJoined.filter((id) => failed.has(id));
              } catch (joinError) {
                if (joinError instanceof SendMessageCancelledError) {
                  throw joinError;
                }
                unnotified = notJoined;
              }
              if (unnotified.length > 0) {
                mentionNotice = t('signalMentionNotNotified', {
                  names: unnotified
                    .map((id) => resolveMentionMemberLabel(id))
                    .join(', '),
                });
              }
            }
          }
          await matrixRef.current.sendMessage({
            roomId,
            message: wirePlain,
            mentionUserIds,
            signal,
            ...(replyToEventId ? { replyToEventId } : {}),
            ...(savedAttachments.length > 0
              ? {
                  attachments: savedAttachments.map((a) => ({
                    file: a.file,
                    kind: (a.kind === 'image'
                      ? 'image'
                      : a.kind === 'audio'
                      ? 'audio'
                      : 'file') as 'image' | 'audio' | 'file',
                    spoiler: a.spoiler,
                  })),
                  onUploadProgress: ({ completed, total }) => {
                    setSendingPending((cur) =>
                      cur && cur.id === pendingId
                        ? {
                            ...cur,
                            attachmentCount: total,
                            uploadedCount: completed,
                          }
                        : cur,
                    );
                  },
                }
              : {}),
          });
          // Only a delivered message from the still-current send may surface it.
          if (mentionNotice && sendOperationTokenRef.current === sendToken) {
            setMentionDeliveryNotice(mentionNotice);
          }
          // Mention notifications are server-fired (#2470) from the #2483 AS receiver watching
          // this same Matrix message — no client trigger needed here anymore.
          if (chatCapabilities.agentReplies) {
            await inviteMatrixAgentIfNeeded(
              matrixRef.current.client,
              roomId,
              mentionUserIds,
            );
            requestMatrixAgentReply({
              authToken: authTokenRef.current,
              roomId,
              mentionUserIds,
              context: isDirectConversation
                ? { kind: 'dm' }
                : contextSectionKey
                ? {
                    kind: 'space_context',
                    spaceSlug,
                    sectionKey: contextSectionKey,
                  }
                : isNetworkSpaceChat || coherenceChannel === 'network'
                ? { kind: 'network' }
                : mode === 'space' && spaceRoom === 'ecosystem'
                ? { kind: 'ecosystem', spaceSlug }
                : mode === 'space' && spaceRoom === 'public'
                ? { kind: 'public', spaceSlug }
                : coherencePublic
                ? { kind: 'public', spaceSlug }
                : coherenceChannel === 'quest'
                ? {
                    kind: 'quest',
                    spaceSlug,
                    questSlug: coherenceSlug,
                    questTitle: coherenceTitle,
                  }
                : coherenceChannel === 'pipeline'
                ? {
                    kind: 'pipeline',
                    spaceSlug,
                    dealId: coherenceSlug,
                    dealTitle: coherenceTitle,
                  }
                : mode === 'coherence' && coherenceSlug?.trim()
                ? {
                    kind: 'signal',
                    spaceSlug,
                    signalSlug: coherenceSlug,
                    signalTitle: coherenceTitle,
                  }
                : { kind: 'space', spaceSlug },
            });
          }
        }
        if (optimisticId && roomIdRef.current?.trim() === sendRoomId) {
          const deliveredId = optimisticId;
          setMessages((prev) => prev.filter((row) => row.id !== deliveredId));
        }
        setSendingPending((cur) => (cur?.id === pendingId ? null : cur));
        disposeDraftAttachmentUrls(savedAttachments);
        if (ownsSend()) {
          setReplyDraft(null);
          setEditDraft(null);
          sendOperationTokenRef.current = null;
          if (sendAbortControllerRef.current === abortController) {
            sendAbortControllerRef.current = null;
          }
        }
      } catch (err) {
        console.error('[HumanRightPanel] Failed to send message:', err);
        if (optimisticId) {
          setMessages((prev) => prev.filter((row) => row.id !== optimisticId));
        }
        if (sendOperationTokenRef.current !== sendToken) {
          disposeDraftAttachmentUrls(savedAttachments);
          setSendingPending((cur) => (cur?.id === pendingId ? null : cur));
          return;
        }
        sendOperationTokenRef.current = null;
        setSendingPending((cur) => (cur?.id === pendingId ? null : cur));
        if (sendAbortControllerRef.current === abortController) {
          sendAbortControllerRef.current = null;
        }
        if (err instanceof SendMessageCancelledError) {
          if (composerStillOurs()) {
            replaceComposerText(text);
            setDraftAttachments(savedAttachments);
            setReplyDraft(savedDraft);
            setEditDraft(savedEditDraft);
          } else {
            disposeDraftAttachmentUrls(savedAttachments);
          }
          return;
        }
        if (err instanceof SendMessagePartialFailureError) {
          if (!composerStillOurs()) {
            disposeDraftAttachmentUrls(savedAttachments);
            return;
          }
          const { sentAttachmentCount, restoreCaption, message } = err;
          setComposerError(
            t('sendPartialFailed', {
              sent: sentAttachmentCount,
              detail: message,
            }),
          );
          for (let i = 0; i < sentAttachmentCount; i++) {
            const a = savedAttachments[i];
            if (a) URL.revokeObjectURL(a.previewUrl);
          }
          setDraftAttachments(savedAttachments.slice(sentAttachmentCount));
          replaceComposerText(restoreCaption ? text : '');
          setReplyDraft(savedDraft);
          setEditDraft(savedEditDraft);
          return;
        }
        const isUnknownTokenError =
          typeof err === 'object' &&
          err !== null &&
          ((err as { errcode?: string }).errcode === 'M_UNKNOWN_TOKEN' ||
            (err as { data?: { errcode?: string } }).data?.errcode ===
              'M_UNKNOWN_TOKEN' ||
            `${(err as { message?: string }).message ?? ''}`
              .toLowerCase()
              .includes('unknown token'));
        if (isUnknownTokenError) {
          const recovered = await matrixRef.current
            .refreshSession()
            .catch(() => false);
          if (!composerStillOurs()) {
            disposeDraftAttachmentUrls(savedAttachments);
            return;
          }
          setComposerError(
            recovered ? t('chatSessionRefreshed') : t('chatSessionExpired'),
          );
          replaceComposerText(text);
          setReplyDraft(savedDraft);
          setEditDraft(savedEditDraft);
          setDraftAttachments(savedAttachments);
          return;
        }
        if (!composerStillOurs()) {
          disposeDraftAttachmentUrls(savedAttachments);
          return;
        }
        const msg = isMatrixRateLimitedError(err)
          ? t('sendRateLimited')
          : err instanceof MatrixUploadTimeoutError
          ? t('sendUploadTimedOut')
          : err instanceof Error
          ? t('sendFailedWithReason', { message: err.message })
          : t('sendFailed');
        setComposerError(msg);
        replaceComposerText(text);
        setReplyDraft(savedDraft);
        setEditDraft(savedEditDraft);
        setDraftAttachments(savedAttachments);
      }
    },
    [
      roomId,
      replyDraft,
      editDraft,
      draftAttachments,
      mentionSanitizedLabelToUserId,
      blockSpaceChatForMembership,
      isDirectConversation,
      isNetworkSpaceChat,
      isSignalThread,
      coherenceChannel,
      contextSectionKey,
      spaceSlug,
      mode,
      spaceRoom,
      coherenceSlug,
      coherenceTitle,
      setComposerTyping,
      resolveMentionMemberLabel,
      chatCapabilities.agentReplies,
      tCommon,
      t,
    ],
  );

  useEffect(() => {
    setMentionDeliveryNotice(null);
  }, [roomId]);

  useEffect(() => {
    if (!mentionDeliveryNotice) return;
    const timer = window.setTimeout(
      () => setMentionDeliveryNotice(null),
      MENTION_DELIVERY_NOTICE_DISMISS_MS,
    );
    return () => window.clearTimeout(timer);
  }, [mentionDeliveryNotice]);

  useEffect(() => {
    return () => {
      disposeDraftAttachmentUrls(draftAttachmentsRef.current);
    };
  }, []);

  const loadedRoomIsPublic = isSpacePublicRoomType(
    roomId ? client?.getRoom(roomId)?.getType() : null,
  );

  const showSidebarCallToolbar = showSignalCallToolbar({
    showSidebarCallChrome,
    isSignalThread,
    isSignalCallThread: signalCallThread,
  });

  /** Right-panel chat tab only — personalized by channel kind. */
  const chatTabLabel = useMemo(() => {
    if (isSignalThread) return t('tabSignalChat');
    if (isNetworkSpaceChat || coherenceChannel === 'network') {
      return t('tabChatNetwork');
    }
    if (
      coherenceChannel === 'ecosystem' ||
      (mode === 'space' && spaceRoom === 'ecosystem')
    ) {
      return t('tabChatEcosystem');
    }
    if (coherenceChannel === 'proposal') return t('tabChatProposal');
    if (coherenceChannel === 'context') return t('tabChatContext');
    // Messages tags the room `signal`. The signal page opens the same thread
    // with a slug and no channel tag — both titles are "Signal", not "Room".
    if (coherenceChannel === 'signal' || isSignalThread) {
      return t('tabChatSignal');
    }
    if (coherenceChannel === 'quest') return t('tabChatQuest');
    if (coherenceChannel === 'pipeline') return t('tabChatPipeline');
    if (
      coherenceChannel === 'space-public' ||
      coherencePublic ||
      loadedRoomIsPublic ||
      (mode === 'space' && spaceRoom === 'public')
    ) {
      return t('tabChatPublic');
    }
    if (
      coherenceChannel === 'space' ||
      (mode === 'space' && spaceRoom === 'space')
    ) {
      return t('tabChatSpace');
    }
    if (isDirectConversation) {
      const room = client && roomId ? client.getRoom(roomId) : null;
      if (room && isPeopleGroupChatRoom(room)) return t('tabChatGroup');
      if (groupChatFaces) return t('tabChatGroup');
      return t('tabChatDm');
    }
    return t('tabChat');
  }, [
    client,
    coherenceChannel,
    coherencePublic,
    groupChatFaces,
    isDirectConversation,
    isNetworkSpaceChat,
    isSignalThread,
    loadedRoomIsPublic,
    mode,
    roomId,
    spaceRoom,
    t,
  ]);

  // An item thread opened outside Messages (the signal page, a call, member
  // home) carries no channel. Its opener names the item's page: same logo,
  // same link as in Messages.
  const isOpenItemThread =
    mode === 'coherence' &&
    !isDirectConversation &&
    coherenceChannel === null &&
    !!coherenceItemHref;
  // A thread that belongs to a space shows that space before its title: the
  // mark, and under the title the name, so a thread opened away from the
  // space (Home, Messages) still says where it is from.
  const headerThreadSpaceMark =
    mode === 'coherence' &&
    !isDirectConversation &&
    !isNetworkSpaceChat &&
    (isOpenItemThread ||
      coherenceChannel === 'space' ||
      coherenceChannel === 'space-public' ||
      coherenceChannel === 'ecosystem' ||
      coherenceChannel === 'signal' ||
      coherenceChannel === 'quest' ||
      coherenceChannel === 'proposal' ||
      coherenceChannel === 'pipeline' ||
      coherenceChannel === 'context');
  const headerThreadSpace =
    coherenceChannel === 'ecosystem' ? rootSpace ?? space : space;
  // On another space's page the panel loads that page's space. Its name would
  // be the wrong one for a thread from elsewhere, so it is left out there.
  const headerSpaceIsThreadSpace =
    !coherenceSpaceSlug?.trim() ||
    coherenceSpaceSlug.trim().toLowerCase() ===
      space?.slug?.trim().toLowerCase();
  const headerTitle =
    isNetworkSpaceChat || coherenceChannel === 'network'
      ? t('networkRoomTitle')
      : mode === 'coherence'
      ? groupTitle ?? coherenceTitle ?? undefined
      : '';
  const headerSpaceName = chatHeaderSpaceName({
    showsSpaceMark: headerThreadSpaceMark && headerSpaceIsThreadSpace,
    title: headerTitle,
    spaceTitle: headerThreadSpace?.title,
  });
  const headerItemSpaceSlug = coherenceSpaceSlug?.trim() || spaceSlug?.trim();
  const headerItemHref =
    coherenceItemHref ??
    (coherenceChannel === 'signal' &&
    coherenceSlug?.trim() &&
    headerItemSpaceSlug
      ? routes.signal(headerItemSpaceSlug, coherenceSlug.trim())
      : null);

  return (
    <AgentMentionLabelProvider value={agentMentionLabel}>
      {screenshareTabAudioPromptDialog}
      <SidebarHeader className="gap-0 bg-page-background p-0 dark:bg-background-2">
        <HumanChatPanelHeader
          titleLink={
            headerItemHref && mode === 'coherence'
              ? {
                  href: headerItemHref,
                  label: tConnections('inbox.openContext', {
                    name: coherenceTitle?.trim() || coherenceSlug?.trim() || '',
                  }),
                }
              : undefined
          }
          title={headerTitle}
          description={dmPeerPresenceDescription ?? headerSpaceName}
          channelIcon={
            isNetworkSpaceChat
              ? messagesChannelGlyph('network') ?? undefined
              : messagesChannelGlyph(coherenceChannel) ?? undefined
          }
          channelIconLabel={
            isNetworkSpaceChat || coherenceChannel === 'network'
              ? t('networkRoomTitle')
              : coherenceChannel === 'ecosystem'
              ? t('ecosystemRoomTitle')
              : coherenceChannel === 'space' ||
                coherenceChannel === 'space-public'
              ? t('spaceRoomTitle')
              : coherenceChannel === 'signal'
              ? tConnections('inbox.tagSignal')
              : coherenceChannel === 'quest'
              ? tConnections('inbox.tagQuest')
              : coherenceChannel === 'proposal'
              ? tConnections('inbox.tagProposal')
              : coherenceChannel === 'context'
              ? tConnections('inbox.tagContext')
              : undefined
          }
          titleStart={
            isDirectConversation && groupChatFaces ? (
              <GroupFaces faces={groupChatFaces} size="header" />
            ) : isDirectConversation ? (
              <PersonAvatar
                avatarSrc={dmPeerPerson?.avatarUrl ?? undefined}
                userName={
                  coherenceTitle?.trim() ||
                  [dmPeerPerson?.name, dmPeerPerson?.surname]
                    .filter(Boolean)
                    .join(' ')
                    .trim() ||
                  undefined
                }
                personId={peerPersonId ?? undefined}
                matrixUserId={
                  (peerPersonId
                    ? peerPersonIdToMatrixUserId[peerPersonId]
                    : null) ??
                  dmPeerUserId ??
                  undefined
                }
                // Same probe as the "online / last seen" subtitle so the light
                // cannot disagree with the line under the name.
                presence={
                  dmPeerPresence?.known ? dmPeerPresence.level : undefined
                }
                size="toolbar"
                isLoading={dmPeerPersonLoading || peerMatrixIdsLoading}
              />
            ) : coherenceChannel === 'network' || isNetworkSpaceChat ? (
              // Mycelium mark left of "Network" + earth globe.
              <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full border border-border bg-background text-foreground">
                <MemberHomeMark className="h-4 w-4" />
              </span>
            ) : // Space context + Messages channels: space logo left of the
            // title / room toggles / channel-type mark.
            mode === 'space' && spaceSlug?.trim() ? (
              <HeaderSpaceLogoMark
                loading={isSpaceLoading}
                logoUrl={resolveSpaceDisplayLogoUrl(
                  spaceRoom === 'ecosystem' ? rootSpace ?? space : space,
                  resolvedTheme === 'dark' ? 'dark' : 'light',
                )}
              />
            ) : isOpenItemThread ||
              coherenceChannel === 'space' ||
              coherenceChannel === 'space-public' ||
              coherenceChannel === 'ecosystem' ||
              coherenceChannel === 'signal' ||
              coherenceChannel === 'quest' ||
              coherenceChannel === 'proposal' ||
              coherenceChannel === 'pipeline' ||
              coherenceChannel === 'context' ? (
              <HeaderSpaceLogoMark
                loading={isSpaceLoading}
                logoUrl={resolveSpaceDisplayLogoUrl(
                  coherenceChannel === 'ecosystem' ? rootSpace ?? space : space,
                  resolvedTheme === 'dark' ? 'dark' : 'light',
                )}
              />
            ) : null
          }
          mark={archivedGroup ? tConnections('tabs.archived') : undefined}
          roomChoice={
            mode === 'space' && spaceSlug?.trim()
              ? {
                  value: spaceRoom,
                  ariaLabel: t('spaceRoomsLabel'),
                  options: [
                    {
                      value: 'messages',
                      label: t('messagesLabel'),
                    },
                    {
                      value: 'space',
                      label: t('spaceRoomTitle'),
                      unreadCount: spaceChannelUnread.space.count,
                      unreadCountIsCapped: spaceChannelUnread.space.capped,
                    },
                    ...(chatCapabilities.ecosystemRoom
                      ? [
                          {
                            value: 'ecosystem',
                            label: t('ecosystemRoomTitle'),
                            unreadCount: spaceChannelUnread.ecosystem.count,
                            unreadCountIsCapped:
                              spaceChannelUnread.ecosystem.capped,
                          },
                        ]
                      : []),
                    {
                      value: 'public',
                      label: t('publicRoomTitle'),
                      unreadCount: spaceChannelUnread.public.count,
                      unreadCountIsCapped: spaceChannelUnread.public.capped,
                    },
                  ],
                  onChange: (next) => {
                    if (
                      next !== 'messages' &&
                      next !== 'space' &&
                      next !== 'ecosystem' &&
                      next !== 'public'
                    ) {
                      return;
                    }
                    if (next === spaceRoom) return;
                    // Ecosystem / public rooms are alias-backed — never reuse
                    // the member space room id when switching.
                    joinedRef.current = null;
                    openingTimelineRoomIdRef.current = null;
                    messagesRoomIdRef.current = null;
                    roomIdRef.current = null;
                    if (timelineFlushRafRef.current != null) {
                      cancelAnimationFrame(timelineFlushRafRef.current);
                      timelineFlushRafRef.current = null;
                    }
                    pendingTimelineRedactIdsRef.current = new Set();
                    pendingTimelineMessagesRef.current = new Map();
                    if (roomId) {
                      matrixRef.current.unregisterRoomListener(roomId);
                    }
                    setRoomId(null);
                    setMessages([]);
                    setPaintedRoomId(null);
                    setSpaceRoom(next);
                  },
                }
              : undefined
          }
          onBack={mode === 'coherence' ? exitCoherenceChat : undefined}
          notificationSettingsHref={
            chatCapabilities.notificationSettings
              ? notificationCentreHref
              : null
          }
          trailingEnd={
            isDirectConversation && roomId ? (
              <HumanChatPanelGroupMenu
                roomId={roomId}
                title={groupTitle ?? coherenceTitle ?? ''}
                onRenamed={(name) => {
                  applyConversationRoomTitle(roomId, name);
                  setGroupTitle(name);
                }}
              />
            ) : null
          }
        />
        {!showingSpaceMessagesList ? (
          <>
            <HumanChatPanelTabs
              activeTab={activeTab}
              onTabChange={setActiveTab}
              chatTabLabel={chatTabLabel}
              membersTabLabel={
                coherenceChannel === 'quest' ? 'Participants' : undefined
              }
              secondaryTab={isSignalThread ? 'mentions' : 'members'}
              mentionCount={unreadChatState.unreadMentionCount}
              mentionCountIsCapped={unreadChatState.mentionCountIsCapped}
              tabRowEnd={
                (showSidebarCallToolbar &&
                  !inSpaceCall &&
                  !spaceCallShowJoinStrip) ||
                (showAuthedUi && elsewhereCallEntries.length > 0) ? (
                  <>
                    {showSidebarCallToolbar &&
                    !inSpaceCall &&
                    !spaceCallShowJoinStrip ? (
                      callActionsChecked ? (
                        <HumanChatPanelCallToolbar
                          callState={spaceCallState}
                          callKind={spaceCallKind}
                          disabled={!callUiEnabled}
                          roomCallInProgressToJoin={spaceCallToolbarJoinHint}
                          labelScope={signalCallThread ? 'signal' : 'room'}
                          onAudio={() => {
                            handleCallAudio();
                          }}
                          onVideo={() => {
                            handleCallVideo();
                          }}
                        />
                      ) : (
                        /** #2456: still confirming this user doesn't already hold a live session
                         * elsewhere in this room — show a skeleton rather than either hiding the
                         * toolbar outright or letting a click race ahead of that check. */
                        <div className="contents" aria-hidden>
                          <Skeleton className="h-[36px] w-[36px] shrink-0 rounded-none" />
                          <Skeleton className="h-[36px] w-[36px] shrink-0 rounded-none" />
                        </div>
                      )
                    ) : null}
                    {showAuthedUi && elsewhereCallEntries.length > 0 ? (
                      <HumanChatPanelElsewhereCallIndicator
                        entries={elsewhereCallEntriesWithAvatar}
                        onSelect={handleSelectElsewhereCall}
                        label={
                          elsewhereCallEntries.length === 1
                            ? t('activeCallElsewhere', {
                                title: elsewhereCallEntries[0]?.title ?? '',
                              })
                            : t('activeCallsElsewhereCount', {
                                count: elsewhereCallEntries.length,
                              })
                        }
                      />
                    ) : null}
                  </>
                ) : null
              }
            />
            {spaceCallShowRefreshUi && (
              <HumanChatPanelCallJoinStrip
                deviceCount={spaceCallRoomGroupDeviceCount}
                disabled={!callUiEnabled}
                busy={spaceCallBusyJoining}
                captureConsent={spaceCallCaptureConsent}
                roomId={roomId}
                isRefresh={spaceCallSelfStalePresence}
                othersInRoomCallCount={spaceCallOthersInRoom}
                onHangupElsewhere={() => requestRemoteGroupCallLeave()}
                onJoinAudio={() => {
                  handleCallAudio();
                }}
                onJoinVideo={() => {
                  handleCallVideo();
                }}
              />
            )}
            {/* Mutually exclusive with the banner above: that one needs `showSidebarCallChrome`
              (bound call === this room), this one needs the opposite — a call here while
              bound elsewhere. Joining leaves the other call first (#2424). */}
            {currentRoomActiveCall &&
            callSessionRoomId &&
            callSessionRoomId !== roomId ? (
              <HumanChatPanelCallJoinStrip
                deviceCount={currentRoomActiveCall.participantCount}
                disabled={!callUiEnabled}
                busy={Boolean(pendingCallSwitch)}
                roomId={roomId}
                onJoinAudio={() => {
                  handleJoinCurrentRoomCallInstead('audio');
                }}
                onJoinVideo={() => {
                  handleJoinCurrentRoomCallInstead('video');
                }}
              />
            ) : null}
            <HumanChatPanelCallJoinInvitation
              open={joinInviteOpen}
              deviceCount={spaceCallRoomGroupDeviceCount}
              busy={spaceCallBusyJoining}
              disabled={!callUiEnabled}
              onOpenChange={setJoinInviteOpen}
              onJoinAudio={() => {
                handleCallAudio();
              }}
              onJoinVideo={() => {
                handleCallVideo();
              }}
              onDismiss={dismissJoinInvite}
            />
            {showSidebarCallChrome &&
              (inSpaceCall ||
                spaceCallState === 'error' ||
                spaceCallState === 'disconnecting') && (
                <HumanChatPanelCallBanner
                  callState={spaceCallState}
                  callKind={spaceCallKind}
                  errorCode={spaceCallError}
                  isScreensharing={spaceCallScreensharing}
                  remoteScreenshareActive={spaceCallRemoteScreenshareActive}
                  /** #2862: the floating dock shows these four as notices; not twice. */
                  screenshareErrorCode={
                    showFloatingDock ? null : spaceCallScreenshareError
                  }
                  screenshareTabAudioMissing={
                    showFloatingDock
                      ? false
                      : spaceCallScreenshareTabAudioMissing
                  }
                  onDismissScreenshareTabAudioHint={
                    dismissSpaceCallScreenshareTabAudioHint
                  }
                  onRetryScreenshareWithTabAudio={() => {
                    void retrySpaceCallScreenshareWithTabAudio();
                  }}
                  cameraAccessBlocked={spaceCallCameraAccessBlocked}
                  onDismissCameraAccessBlocked={
                    dismissSpaceCallCameraAccessBlocked
                  }
                  cameraDeviceNotice={
                    showFloatingDock ? null : spaceCallCameraDeviceNotice
                  }
                  onDismissCameraDeviceNotice={
                    dismissSpaceCallCameraDeviceNotice
                  }
                  microphoneDeviceNotice={
                    showFloatingDock ? null : spaceCallMicrophoneDeviceNotice
                  }
                  onDismissMicrophoneDeviceNotice={
                    dismissSpaceCallMicrophoneDeviceNotice
                  }
                  sessionRefreshFailedDuringCall={
                    sessionRefreshFailedDuringCall
                  }
                  onReconnectMatrixSession={() => {
                    void refreshSession();
                  }}
                  tabBackgroundWhileInCall={
                    showFloatingDock ? false : spaceCallTabBackground
                  }
                  isMicrophoneMuted={spaceCallMicMuted}
                  isLocalVideoMuted={spaceCallVideoMuted}
                  participantCount={spaceCallRoomGroupDeviceCount}
                  othersInRoomCallCount={spaceCallOthersInRoom}
                  remoteMediaStall={spaceCallRemoteMediaStall}
                  remoteMediaWarming={spaceCallRemoteMediaWarming}
                  turnServerUnavailable={spaceCallTurnServerUnavailable}
                  onDismissTurnServerUnavailable={
                    dismissSpaceCallTurnServerUnavailable
                  }
                  onDismissRemoteMediaStall={dismissSpaceCallRemoteMediaStall}
                  onRetryRemoteMedia={retrySpaceCallRemoteMedia}
                  showScaleWarning={showCallScaleWarning}
                  onLeave={handleCallLeave}
                  onToggleMic={handleCallToggleMic}
                  onToggleCamera={handleCallToggleCamera}
                  onStartScreenshare={handleCallStartScreenshare}
                  onStopScreenshare={handleCallStopScreenshare}
                  voiceProcessingPreset={spaceCallVoiceProcessingPreset}
                  backgroundEffect={toCallBackgroundEffectControl({
                    backgroundEffect: spaceCallBackgroundEffect,
                    setBackgroundEffect: setSpaceCallBackgroundEffect,
                    backgroundEffectStatus: spaceCallBackgroundEffectStatus,
                    backgroundEffectSlow: spaceCallBackgroundEffectSlow,
                    backgroundEffectSupported:
                      spaceCallBackgroundEffectSupported,
                    spaceBackgroundImage: spaceCallSpaceBackgroundImage,
                    callSpaceLogoUrl: spaceCallSpaceLogoUrl,
                    backgroundUploads: spaceCallBackgroundUploads,
                    onBackgroundMenuOpen: onSpaceCallBackgroundMenuOpen,
                  })}
                  cameraDevice={toCallCameraDeviceControl({
                    cameraDevices: spaceCallCameraDevices,
                    selectedCameraDeviceId: spaceCallSelectedCameraDeviceId,
                    cameraSwitching: spaceCallCameraSwitching,
                    setCameraDevice: setSpaceCallCameraDevice,
                    refreshCameraDevices: refreshSpaceCallCameraDevices,
                  })}
                  microphoneDevice={toCallMicrophoneDeviceControl({
                    microphoneDevices: spaceCallMicrophoneDevices,
                    selectedMicrophoneDeviceId:
                      spaceCallSelectedMicrophoneDeviceId,
                    microphoneSwitching: spaceCallMicrophoneSwitching,
                    setMicrophoneDevice: setSpaceCallMicrophoneDevice,
                    refreshMicrophoneDevices: refreshSpaceCallMicrophoneDevices,
                  })}
                  speakerDevice={toCallSpeakerDeviceControl({
                    speakerSelectionSupported:
                      spaceCallSpeakerSelectionSupported,
                    speakerDevices: spaceCallSpeakerDevices,
                    selectedSpeakerDeviceId: spaceCallSelectedSpeakerDeviceId,
                    setSpeakerDevice: setSpaceCallSpeakerDevice,
                    refreshSpeakerDevices: refreshSpaceCallSpeakerDevices,
                  })}
                  onVoiceProcessingPresetChange={
                    handleCallVoiceProcessingPresetChange
                  }
                  unsupportedVoiceProcessingConstraints={
                    spaceCallUnsupportedVoiceProcessingConstraints
                  }
                  captureMode={spaceCallCaptureMode}
                  capturePreference={spaceCallCapturePreference}
                  capturePreferenceSelected={spaceCallCapturePreferenceSelected}
                  onCapturePreferenceChange={setSpaceCallCapturePreference}
                  onStartCapture={startSpaceCallCapture}
                  onPauseCapture={pauseSpaceCallCapture}
                  onResumeCapture={resumeSpaceCallCapture}
                  onStopCapture={stopSpaceCallCapture}
                  recordingStatus={spaceCallRecordingStatus}
                  recordingError={spaceCallRecordingError}
                  recordingWarning={spaceCallRecordingWarning}
                  canRetryRecordingUpload={spaceCallCanRetryRecordingUpload}
                  onRetryRecordingUpload={() => {
                    void retrySpaceCallRecordingUpload();
                  }}
                  captureAvailable={chatCapabilities.callCapture}
                  captureConsent={spaceCallCaptureConsent}
                  roomId={roomId}
                  onRefresh={() => {
                    refreshSpaceCall(
                      spaceCallKind ?? 'video',
                      roomId,
                      callSpaceSlug,
                      undefined,
                      authToken,
                      resolveCallLaunchContext(),
                    );
                  }}
                  controlsMode="leave_only"
                  canSendCallReactions={canSendCallReactions}
                  localHandRaised={localHandRaised}
                  localAway={localAway}
                  localMood={localMood}
                  localEmojiCapped={localEmojiCapped}
                  onSendReaction={sendReaction}
                  onSendMood={sendMood}
                  onToggleRaiseHand={toggleRaiseHand}
                  onToggleAway={toggleAway}
                  includeReactionsWhenLeaveOnly={isTouchCallChrome}
                  onDismissScreenshareError={dismissSpaceCallScreenshareError}
                  onRetryCall={handleRetrySpaceCall}
                  onDismissCallError={dismissSpaceCallError}
                />
              )}
            {!showFloatingDock && callUiEnabled ? (
              <HumanChatPanelScreenshareTakeoverDialog
                incoming={spaceCallScreenshareTakeoverIncoming}
                pending={Boolean(spaceCallScreenshareTakeoverPendingId)}
                denied={spaceCallScreenshareTakeoverDenied}
                onApprove={(request) => {
                  void approveSpaceCallScreenshareTakeover(request);
                }}
                onDeny={(request) => {
                  void denySpaceCallScreenshareTakeover(request);
                }}
                onCancelPending={() => {
                  void cancelSpaceCallScreenshareTakeoverRequest();
                }}
                onDismissDenied={dismissSpaceCallScreenshareTakeoverPrompt}
              />
            ) : null}
          </>
        ) : null}
      </SidebarHeader>
      {showingSpaceMessagesList ? (
        <SidebarContent className="flex min-h-0 flex-col gap-0 overflow-hidden bg-page-background dark:bg-background-2">
          {sessionRestoring ? (
            <HumanChatPanelLoader />
          ) : showAuthPrompt ? (
            <div className="flex flex-1 items-center justify-center px-6">
              <SpaceAccessDenied
                userState={userSpaceState}
                spaceId={effectiveSpaceWeb3Id}
                spaceSlug={spaceSlug ?? undefined}
              />
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-3 py-3">
              <MyConnections
                section="messages"
                spaceSlug={spaceSlug}
                embedded
                capabilities={chatCapabilities}
              />
            </div>
          )}
        </SidebarContent>
      ) : (
        <>
          {/* overflow-hidden: single scroll inside tab bodies (messages / members / mentions); avoids stacked full-height scrollbars */}
          <SidebarContent
            ref={sidebarContentRef}
            className="flex min-h-0 flex-col gap-0 overflow-hidden bg-page-background dark:bg-background-2"
            data-hypha-chat-panel=""
            data-hypha-room-id={roomId?.trim() || undefined}
          >
            {sessionRestoring ? (
              <HumanChatPanelLoader />
            ) : showAuthPrompt ? (
              <div className="flex flex-1 items-center justify-center px-6">
                <SpaceAccessDenied
                  userState={userSpaceState}
                  spaceId={effectiveSpaceWeb3Id}
                  spaceSlug={spaceSlug ?? undefined}
                />
              </div>
            ) : !spaceSlug?.trim() &&
              !isDirectConversation &&
              !isNetworkSpaceChat &&
              !coherencePublic &&
              // Inbox channel opens (network / space / …) set `coherenceChannel` and
              // often a room id — they are not the "pick a space" empty state.
              !coherenceChannel &&
              !coherenceRoomId?.trim() ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6">
                <Empty>
                  <p>{t('notInSpaceEmptyState')}</p>
                </Empty>
              </div>
            ) : blockSpaceChatForActivityAccess ? (
              <div className="flex flex-1 items-center justify-center px-6">
                <SpaceAccessDenied
                  userState={userSpaceState}
                  spaceId={effectiveSpaceWeb3Id}
                  spaceSlug={spaceSlug ?? undefined}
                />
              </div>
            ) : (
              <>
                {activeTab === 'chat' && (
                  <div
                    className="flex min-h-0 flex-1 flex-col"
                    role="tabpanel"
                    id="chat-tabpanel-chat"
                  >
                    {showSidebarCallVideo && (
                      <div
                        className={
                          inSpaceCall
                            ? /* cap height so min-heights on tiles (share grid) cannot overlap the message list */
                              'flex min-h-0 min-w-0 max-h-[min(52dvh,520px)] shrink-0 flex-col overflow-hidden'
                            : 'shrink-0'
                        }
                      >
                        <HumanChatPanelCallStage
                          client={client}
                          roomId={roomId}
                          liveKitRoom={spaceCallRoom}
                          callKind={spaceCallKind}
                          isLocalVideoMuted={spaceCallVideoMuted}
                          isMicrophoneMuted={spaceCallMicMuted}
                          isScreensharing={spaceCallScreensharing}
                          callState={spaceCallState}
                          feedVersion={spaceCallFeedVersion}
                          activeSpeakerKey={spaceCallActiveSpeakerKey}
                          currentUserId={currentUserId}
                          inCallUserIds={spaceCallInCallUserIds}
                          currentUserProfileAvatarUrl={currentUserAvatarUrl}
                          resolveMemberLabel={resolveMemberLabel}
                          layout="panel"
                          panelMobileLayout={isMobile || prefersCoarsePointer}
                          getTileReactions={getTileReactions}
                          isAttentionShown={isAttentionShown}
                          isAway={isAway}
                          getAttentionOrder={getAttentionOrder}
                          reactionsVersion={reactionsVersion}
                          getCallEnergy={getCallEnergy}
                        />
                      </div>
                    )}
                    {error && (
                      <div
                        role="alert"
                        className="mt-0 w-full border-y border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                      >
                        {error}
                      </div>
                    )}
                    {composerError && (
                      <div
                        role="alert"
                        className="mt-0 w-full border-y border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                      >
                        {composerError}
                      </div>
                    )}
                    {mentionNavigationNotice && (
                      <div
                        role="status"
                        className="mt-0 w-full border-y border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300"
                      >
                        {mentionNavigationNotice}
                      </div>
                    )}
                    {mentionDeliveryNotice && (
                      <div
                        role="status"
                        className="mt-0 w-full border-y border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300"
                      >
                        {mentionDeliveryNotice}
                      </div>
                    )}
                    <HumanChatPanelConnectionBanner
                      connectionStatus={connectionStatus}
                      connectionRetryFailed={connectionRetryFailed}
                      onRetry={() => {
                        void retryMatrixConnection();
                      }}
                    />
                    {showPanelInteractionPrompt ? (
                      <div className="mt-0 w-full border-b border-border/70 bg-muted/40 px-3 py-2">
                        <SpaceAccessDenied
                          userState={userSpaceState}
                          spaceId={effectiveSpaceWeb3Id}
                          spaceSlug={spaceSlug ?? undefined}
                          className="py-3"
                        />
                      </div>
                    ) : null}
                    {signalDeepLinkNotice ? (
                      <div
                        role="alert"
                        className="mt-0 w-full border-y border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                      >
                        {signalDeepLinkNotice}
                      </div>
                    ) : null}
                    {reactionError && (
                      <div
                        role="alert"
                        className="mt-0 w-full border-y border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                      >
                        {reactionError}
                      </div>
                    )}
                    {deleteError && (
                      <div
                        role="alert"
                        className="mt-0 w-full border-y border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                      >
                        {deleteError}
                      </div>
                    )}
                    {coherencePublic &&
                    loadedRoomIsPublic &&
                    !isJoining &&
                    roomId &&
                    !error ? (
                      <p
                        role="status"
                        className="border-b border-border px-3 py-2 text-1 text-neutral-11"
                      >
                        {t('publicRoomTitle')} — {t('publicWelcome')}
                      </p>
                    ) : null}
                    {questHelperEnabled &&
                    coherenceChannel === 'quest' &&
                    coherenceSlug?.trim() &&
                    parseQuestDraftChatSlug(coherenceSlug.trim()) == null &&
                    (coherenceSpaceSlug?.trim() || spaceSlug) ? (
                      <QuestDiscussionHelper
                        spaceSlug={
                          coherenceSpaceSlug?.trim() || spaceSlug || ''
                        }
                        questSlug={coherenceSlug.trim()}
                        onThread={onHelperThread}
                      />
                    ) : null}
                    {isJoining && mergedMessages.length === 0 ? (
                      <HumanChatPanelLoader showPreview />
                    ) : (
                      <HumanChatPanelErrorBoundary key={roomId ?? 'messages'}>
                        <HumanChatPanelMessages
                          messages={mergedTimeline}
                          roomId={roomId}
                          currentUserId={currentUserId}
                          currentUserAvatarUrl={currentUserAvatarUrl}
                          dmPeerUserId={dmPeerUserId}
                          peerReadUpToEventId={dmPeerReadUpToEventId}
                          isMessageReadByPeer={
                            dmPeerUserId ? isDmMessageReadByPeer : undefined
                          }
                          welcomeText={
                            isNetworkSpaceChat
                              ? t('networkWelcome')
                              : mode === 'space' && spaceRoom === 'ecosystem'
                              ? t('ecosystemWelcome')
                              : mode === 'space' &&
                                spaceRoom === 'public' &&
                                loadedRoomIsPublic
                              ? t('publicWelcome')
                              : coherencePublic && loadedRoomIsPublic
                              ? t('publicWelcome')
                              : welcomePartner
                              ? t(
                                  directConversationEmptyWelcomeKey({
                                    isDirectConversation,
                                    isStartConversation,
                                  }),
                                  { name: welcomePartner },
                                )
                              : undefined
                          }
                          welcomeSenderName={
                            isNetworkSpaceChat
                              ? t('networkRoomTitle')
                              : mode === 'space' && spaceRoom === 'ecosystem'
                              ? t('ecosystemRoomTitle')
                              : mode === 'space' &&
                                spaceRoom === 'public' &&
                                loadedRoomIsPublic
                              ? t('publicRoomTitle')
                              : coherencePublic && loadedRoomIsPublic
                              ? t('publicRoomTitle')
                              : welcomePartner ?? undefined
                          }
                          onReply={
                            blockSpaceChatForMembership
                              ? undefined
                              : handleReplyToMessage
                          }
                          onJumpToOriginalMessage={(eventId) => {
                            const id = eventId.trim();
                            if (!id) return;
                            // Clear first so clicking the same quote again still jumps.
                            setScrollToEventId(null);
                            requestAnimationFrame(() => setScrollToEventId(id));
                          }}
                          onEditMessage={
                            blockSpaceChatForMembership
                              ? undefined
                              : handleEditMessage
                          }
                          onDeleteMessage={
                            blockSpaceChatForMembership || archivedGroup
                              ? undefined
                              : handleDeleteMessage
                          }
                          onToggleReaction={
                            blockSpaceChatForMembership || archivedGroup
                              ? undefined
                              : handleToggleReaction
                          }
                          resolveReactionReactorLabel={(userId) =>
                            resolveMemberLabel(userId)
                          }
                          resolveMatrixMemberLabel={resolveMentionMemberLabel}
                          resolveSenderDisplayLabel={resolveSenderDisplayLabel}
                          onCancelSendPending={cancelSendInFlight}
                          firstUnreadMessageId={
                            unreadChatState.firstUnreadMessageId
                          }
                          unreadNotificationCount={
                            unreadChatState.unreadNotificationCount
                          }
                          unreadCountIsCapped={
                            unreadChatState.unreadCountIsCapped
                          }
                          viewportActive={sidebarOpen && activeTab === 'chat'}
                          onReachedTimelineBottom={handleReachedTimelineBottom}
                          onTimelineAtBottomChange={
                            handleTimelineAtBottomChange
                          }
                          onMarkAsReadFromBanner={handleMarkAsReadFromBanner}
                          scrollTargetEventId={scrollToEventId}
                          onConsumedScrollTarget={handleConsumedScrollTarget}
                          onScrollTargetNotFound={handleScrollTargetNotFound}
                          hasMoreOlderMessages={hasMoreOlderMessages}
                          loadingOlderMessages={loadingOlderMessages}
                          enableAutoLoadOlderMessages={
                            connectionStatus === 'connected' &&
                            !autoLoadOlderPaused
                          }
                          onLoadOlderMessages={handleLoadOlderMessages}
                        />
                      </HumanChatPanelErrorBoundary>
                    )}
                  </div>
                )}
                {activeTab === 'members' && (
                  <div
                    className="flex min-h-0 flex-1 flex-col overflow-hidden"
                    role="tabpanel"
                    id="chat-tabpanel-members"
                  >
                    <div className="narrow-scrollbar min-h-0 flex-1 overflow-y-auto">
                      <HumanChatPanelMembers
                        useMembers={useMembers}
                        spaceSlug={spaceSlug}
                        roomId={roomId}
                        roomScoped={isDirectConversation}
                        rosterCopy={
                          coherenceChannel === 'quest'
                            ? 'participants'
                            : undefined
                        }
                        calledSpecialistIds={calledAgents}
                        inCallMatrixUserIds={spaceCallInCallUserIds}
                        inOurCallSession={
                          callAppliesToCurrentChatRoom &&
                          inSpaceCall &&
                          spaceCallState === 'connected'
                        }
                        currentUserMatrixId={currentUserId}
                      />
                    </div>
                  </div>
                )}
                {activeTab === 'mentions' && (
                  <div
                    className="flex min-h-0 flex-1 flex-col overflow-hidden"
                    role="tabpanel"
                    id="chat-tabpanel-mentions"
                  >
                    {error && (
                      <div
                        role="alert"
                        className="mt-0 w-full border-y border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                      >
                        {error}
                      </div>
                    )}
                    <HumanChatPanelConnectionBanner
                      connectionStatus={connectionStatus}
                      connectionRetryFailed={connectionRetryFailed}
                      onRetry={() => {
                        void retryMatrixConnection();
                      }}
                    />
                    {isJoining && mergedMessages.length === 0 ? (
                      <HumanChatPanelLoader showPreview />
                    ) : error ? null : (
                      <HumanChatPanelMentionTab
                        client={client}
                        roomId={roomId}
                        currentUserId={currentUserId}
                        resolveMemberLabel={resolveMentionMemberLabel}
                        onSelectMessage={handleSelectMentionInRoom}
                        unreadMentionCount={unreadChatState.unreadMentionCount}
                        onMarkMentionsRead={handleMarkAsReadFromBanner}
                      />
                    )}
                  </div>
                )}
              </>
            )}
          </SidebarContent>
          {/*
            Messages can paint a channel thread (incl. pipeline) from room id +
            channel tag before the inbox context supplies `spaceSlug`. The
            timeline already allows that; the composer must too — same as
            Network, which never has a space slug.
          */}
          {(Boolean(spaceSlug?.trim()) ||
            isDirectConversation ||
            isNetworkSpaceChat ||
            Boolean(coherenceChannel)) &&
            !showAuthPrompt &&
            !blockSpaceChatForActivityAccess && (
              <SidebarFooter
                className={cn(
                  'relative z-20 border-t border-border/70 bg-page-background p-0 dark:bg-background-2',
                  activeTab !== 'chat' && 'hidden',
                )}
              >
                <div>
                  <HumanChatPanelTypingIndicator
                    peers={
                      helperTyping && coherenceChannel === 'quest'
                        ? [
                            ...typingPeers,
                            { userId: 'quest-helper', name: QUEST_HELPER_NAME },
                          ]
                        : typingPeers
                    }
                  />
                  <HumanChatPanelErrorBoundary key={roomId ?? 'composer'}>
                    <HumanChatPanelChatBar
                      value={input}
                      composerResetId={composerResetId}
                      onChange={handleComposerChange}
                      onSend={handleSend}
                      mentionCandidates={composerMentionCandidates}
                      mentionPickerEnabled={mentionPickerEnabled}
                      composerLocked={chatComposerLocked}
                      composerLockedMessage={chatComposerLockedMessage}
                      getMentionComposerLabel={getMentionComposerLabel}
                      onMergeMentionDisplayLabel={mergeMentionDisplayLabel}
                      draftAttachments={draftAttachments}
                      onDraftAttachmentsChange={setDraftAttachments}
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
                                replaceComposerText(
                                  roomId?.trim()
                                    ? readComposerDraft(roomId.trim())
                                    : '',
                                );
                                disposeDraftAttachmentUrls(
                                  draftAttachmentsRef.current,
                                );
                                setDraftAttachments([]);
                              },
                            }
                          : undefined
                      }
                      editMediaMode={Boolean(editDraft?.editMediaMode)}
                    />
                  </HumanChatPanelErrorBoundary>
                </div>
              </SidebarFooter>
            )}
        </>
      )}
    </AgentMentionLabelProvider>
  );
}
