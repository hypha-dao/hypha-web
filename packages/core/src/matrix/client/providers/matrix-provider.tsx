'use client';

import React from 'react';
import * as MatrixSdk from 'matrix-js-sdk';
import type { RoomMessageEventContent } from 'matrix-js-sdk/lib/@types/events';
import { useAuthentication } from '@hypha-platform/authentication';
import {
  MatrixRoomMembersOnlyError,
  MatrixRoomNotSyncedError,
} from '../../room-errors';
import { MatrixTokenData, useMatrixToken } from '../hooks';
import {
  isGroupCallSessionActive,
  subscribeGroupCallSessionActive,
} from '../hooks/active-group-call-registry';
import {
  recordMatrixCallTokenRefreshFailure,
  recordMatrixCallTokenRefreshSuccess,
  resolveMatrixCallProactiveRefreshIntervalMs,
} from '../hooks/matrix-call-session-metrics';
import { isMatrixRateLimitedError } from '../hooks/space-group-call-utils';
import type { Message, MessageMediaInfo } from '../../types';
import { attachReactionsToMessage, isValidReactionKey } from '../../reactions';
import {
  buildRichReplyMatrixContent,
  matrixTextEventContentWithOptionalFormatting,
} from '../../chat-markup';
import {
  HYPHA_MEDIA_BUNDLE_FIELD,
  HYPHA_SPOILER_FIELD,
  MATRIX_CUSTOM_HTML_FORMAT,
  awaitNonProvisionalMatrixEventId,
  getMessageReplaceTargetEventId,
  isRedactedRoomMessageEvent,
  messageFromRoomMessageEvent,
  resolveReplyTargetForSend,
  type HyphaMediaBundleItemWire,
} from '../../rich-reply';
import { applyMediaEditCaptionAndReply } from '../../edit-room-message-media-caption';
import {
  mergeMatrixMentionsIntoContent,
  resolveMentionUserIdsForSend,
} from '../../mentions';
import {
  matrixWebRtcFallbackIceAllowedFromEnv,
  matrixWebRtcForceTurnFromEnv,
  matrixWebRtcIceCandidatePoolSizeFromEnv,
} from '../matrix-webrtc-env';
import { evaluateMatrixTurnReadiness } from '../hooks/matrix-turn-readiness';
import {
  createHyphaMatrixClientLogger,
  configureMatrixGlobalLogger,
} from '../matrix-client-logger';
import { isTransientMatrixNetworkError } from '../matrix-network-errors';
import {
  createMatrixTokenRefresher,
  createMatrixTokenRefreshFetch,
  sendWithMatrixTokenRefresh,
  uploadWithMatrixTokenRefresh,
} from '../matrix-token-refresh-fetch';
import { publishMatrixValue } from './matrix-context';

import { isScreenshareTakeoverEvent } from '../hooks/screenshare-takeover';
import { isHiddenHumanChatRoomMessage } from '../../human-chat-timeline-message';
import { isAutoJoinGroupInvite } from '../../group-room';
import {
  addRoomMembersAction,
  createBotOwnedRoomAction,
  type CreateRoomRequest,
  ensureDirectPairRoomAction,
  ensureEcosystemChatRoomAction,
  ensureMemberJoinedRoomAction,
  ensureNetworkChatRoomAction,
  ensurePublicChatRoomAction,
} from '../../server/actions';

function retryMatrixClientSync(client: MatrixSdk.MatrixClient): void {
  const clientWithRetry = client as MatrixSdk.MatrixClient & {
    retryImmediately?: () => void;
  };
  if (typeof clientWithRetry.retryImmediately === 'function') {
    clientWithRetry.retryImmediately();
  }
}

/** Keep this session online on every sync. A one-off presence update is dropped. */
async function markMatrixPresenceOnline(client: MatrixSdk.MatrixClient) {
  await client.setSyncPresence(MatrixSdk.SetPresence.Online);
  await client.setPresence({ presence: 'online' });
}

export interface SendAttachmentInput {
  file: File;
  /** Drives Matrix `msgtype`: `m.image` vs `m.file` vs `m.audio`. */
  kind: 'file' | 'image' | 'audio';
  /** Blur in timeline until clicked (`org.hypha.spoiler` on the event). */
  spoiler?: boolean;
}

export type SendMessageUploadProgress = {
  completed: number;
  total: number;
};

export interface SendMessageInput {
  roomId: string;
  message: string;
  /** Explicit MXIDs for Matrix `m.mentions` (optional; otherwise parsed from plaintext `@mxid`). */
  mentionUserIds?: string[];
  /** Rich reply: target m.room.message event id (space chat; not m.thread). */
  replyToEventId?: string;
  /** Uploaded to the homeserver and sent as separate `m.file` / `m.image` events before optional text. */
  attachments?: SendAttachmentInput[];
  /** Fires after each attachment finishes uploading (before the room message is sent). */
  onUploadProgress?: (p: SendMessageUploadProgress) => void;
  /** Aborts upload/send between attachment steps (UI cancel). */
  signal?: AbortSignal;
}

export interface SendMessageResult {
  eventId?: string;
}

/** Existing attachment slot when editing a media `m.room.message` (mxc stays on server). */
export type EditRoomMessageExistingSlot = {
  mxcUrl: string;
  msgtype: 'm.file' | 'm.image' | 'm.audio';
  filename?: string;
  mediaInfo?: MessageMediaInfo;
  spoiler?: boolean;
};

export interface EditRoomMessageInput {
  roomId: string;
  /** Timeline id of the `m.room.message` to replace (not an edit event id). */
  targetEventId: string;
  message: string;
  /** Explicit MXIDs for Matrix `m.mentions` when editing body/caption. */
  mentionUserIds?: string[];
  /**
   * When editing a media message: ordered slots to keep (first = root event).
   * New files are uploaded and appended after these (see `newAttachments`).
   */
  existingMediaSlots?: EditRoomMessageExistingSlot[];
  /** New files to append when editing a media message (uploaded after `existingMediaSlots`). */
  newAttachments?: SendAttachmentInput[];
  /** Aborts new attachment uploads before the replace event is sent. */
  signal?: AbortSignal;
}

export interface RedactRoomEventInput {
  roomId: string;
  eventId: string;
}
/**
 * Thrown when some attachment events were committed but a later send step failed.
 * Callers should restore only `attachments.slice(sentAttachmentCount)` and optionally caption text.
 */
export class SendMessagePartialFailureError extends Error {
  constructor(
    message: string,
    /** Number of `m.file` / `m.image` events successfully sent before the failure. */
    public readonly sentAttachmentCount: number,
    /** True when non-empty caption text should be restored (not yet committed). */
    public readonly restoreCaption: boolean,
  ) {
    super(message);
    this.name = 'SendMessagePartialFailureError';
  }
}

/** Thrown when `AbortSignal` aborts an in-flight `sendMessage` / media edit upload. */
export class SendMessageCancelledError extends Error {
  constructor() {
    super('Send cancelled');
    this.name = 'SendMessageCancelledError';
  }
}

type CreateRoomOptions = CreateRoomRequest extends infer Request
  ? Request extends CreateRoomRequest
    ? Omit<Request, 'title'>
    : never
  : never;

const ROOM_ADD_BATCH = 50;

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new SendMessageCancelledError();
  }
}

/** Matrix `uploadContent` exceeded the configured timeout (see `MATRIX_UPLOAD_TIMEOUT_MS`). */
export class MatrixUploadTimeoutError extends Error {
  constructor(message = 'Matrix media upload timed out') {
    super(message);
    this.name = 'MatrixUploadTimeoutError';
  }
}

/** Default max wait for `client.uploadContent` per attachment (ms). */
export const MATRIX_UPLOAD_TIMEOUT_MS = 120_000;

/**
 * Gap between sequential `uploadContent` calls when sending multiple attachments.
 * Parallel uploads hit homeserver rate limits (429); spacing keeps one in-flight upload.
 */
const MATRIX_UPLOAD_STAGGER_MS = 400;

const MATRIX_UPLOAD_RATE_LIMIT_MAX_ATTEMPTS = 4;
/** Gap between paginated `scrollback` calls to avoid homeserver 429 bursts. */
const MATRIX_SCROLLBACK_STAGGER_MS = 350;
const MATRIX_SCROLLBACK_RATE_LIMIT_MAX_ATTEMPTS = 4;
const MATRIX_GROUP_CALL_EVENT_TYPE = 'org.matrix.msc3401.call';
const MATRIX_GROUP_CALL_MEMBER_EVENT_TYPE = 'org.matrix.msc3401.call.member';
const MATRIX_LEGACY_CALL_MEMBER_EVENT_TYPE = 'm.call.member';

/** Room id when this client is already a member. Opening that room must not wait on a re-join. */
function alreadyJoinedRoomId(
  client: MatrixSdk.MatrixClient,
  roomIdOrAlias: string,
): string | null {
  const room = client.getRoom(roomIdOrAlias);
  if (!room || room.getMyMembership() !== 'join') return null;
  return room.roomId;
}

function myRoomPowerLevel(
  client: MatrixSdk.MatrixClient,
  roomId: string,
  powerLevels: {
    users?: Record<string, number>;
    users_default?: number;
  },
): number {
  const userId = client.getUserId();
  if (!userId) return powerLevels.users_default ?? 0;
  const fromEvent = powerLevels.users?.[userId];
  if (typeof fromEvent === 'number') return fromEvent;
  const fromRoom = client.getRoom(roomId)?.getMember(userId)?.powerLevel;
  return typeof fromRoom === 'number'
    ? fromRoom
    : powerLevels.users_default ?? 0;
}

async function ensureRoomCallPowerLevels(
  client: MatrixSdk.MatrixClient,
  roomId: string,
): Promise<void> {
  try {
    const current =
      (client
        .getRoom(roomId)
        ?.currentState.getStateEvents(MatrixSdk.EventType.RoomPowerLevels, '')
        ?.getContent() as
        | {
            events?: Record<string, number>;
            state_default?: number;
            users?: Record<string, number>;
            users_default?: number;
          }
        | undefined) ??
      ((await client.getStateEvent(
        roomId,
        MatrixSdk.EventType.RoomPowerLevels,
        '',
      )) as {
        events?: Record<string, number>;
        state_default?: number;
        users?: Record<string, number>;
        users_default?: number;
      });
    const myLevel = myRoomPowerLevel(client, roomId, current);
    const requiredToEditPowerLevels =
      current.events?.[MatrixSdk.EventType.RoomPowerLevels] ??
      current.state_default ??
      50;
    if (myLevel < requiredToEditPowerLevels) {
      return;
    }
    const events = { ...(current.events ?? {}) };
    if (
      events[MATRIX_GROUP_CALL_EVENT_TYPE] === 0 &&
      events[MATRIX_GROUP_CALL_MEMBER_EVENT_TYPE] === 0 &&
      events[MATRIX_LEGACY_CALL_MEMBER_EVENT_TYPE] === 0
    ) {
      return;
    }
    await client.sendStateEvent(
      roomId,
      MatrixSdk.EventType.RoomPowerLevels,
      {
        ...current,
        events: {
          ...events,
          [MATRIX_GROUP_CALL_EVENT_TYPE]: 0,
          [MATRIX_GROUP_CALL_MEMBER_EVENT_TYPE]: 0,
          [MATRIX_LEGACY_CALL_MEMBER_EVENT_TYPE]: 0,
        },
      },
      '',
    );
  } catch (error) {
    const e = error as
      | {
          errcode?: string;
          name?: string;
          message?: string;
          data?: { errcode?: string };
          httpStatus?: number;
        }
      | undefined;
    const isPermissionDenied =
      e?.errcode === 'M_FORBIDDEN' ||
      e?.data?.errcode === 'M_FORBIDDEN' ||
      e?.httpStatus === 403 ||
      e?.name === 'ForbiddenError';
    if (isPermissionDenied) {
      console.warn(
        'Cannot ensure Matrix call power levels due to permissions:',
        error,
      );
      return;
    }
    console.warn('Cannot ensure Matrix call power levels:', error);
    throw error;
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function getEventIdFromSendResponse(response: unknown): string | undefined {
  if (!response || typeof response !== 'object') return undefined;
  const eventId = (response as { event_id?: unknown }).event_id;
  return typeof eventId === 'string' && eventId.trim() ? eventId : undefined;
}

function isMatrixHttpUnauthorized(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const status = (err as { httpStatus?: unknown }).httpStatus;
  return status === 401;
}

/** One rejected presence read must not fan out into a request per room member. */
const ROOM_MEMBER_PRESENCE_PAUSE_MS = 2 * 60 * 1000;
let roomMemberPresencePausedUntil = 0;

function roomMemberPresenceReadsPaused(now = Date.now()): boolean {
  return now < roomMemberPresencePausedUntil;
}

function pauseRoomMemberPresenceReads(now = Date.now()): void {
  roomMemberPresencePausedUntil = now + ROOM_MEMBER_PRESENCE_PAUSE_MS;
}

function isMatrixUnknownTokenError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as {
    errcode?: string;
    httpStatus?: number;
    message?: string;
    data?: { errcode?: string; soft_logout?: boolean };
  };
  if (
    e.errcode === 'M_UNKNOWN_TOKEN' ||
    e.data?.errcode === 'M_UNKNOWN_TOKEN'
  ) {
    return true;
  }
  if (e.httpStatus === 401 && e.data?.soft_logout === true) return true;
  const msg = `${e.message ?? ''}`.toLowerCase();
  return msg.includes('unknown token') || msg.includes('m_unknown_token');
}

function matrixRateLimitBackoffMs(
  err: unknown,
  zeroBasedAttempt: number,
): number {
  const e = err as { data?: { retry_after_ms?: number } };
  const ra = e.data?.retry_after_ms;
  if (typeof ra === 'number' && Number.isFinite(ra) && ra > 0) {
    return Math.min(Math.max(Math.ceil(ra), 500), 45_000);
  }
  return Math.min(1500 * 2 ** zeroBasedAttempt, 30_000);
}

/** Matrix room message with optional Hypha spoiler + multi-attach bundle extension. */
type HyphaMediaEventContent = RoomMessageEventContent & {
  [HYPHA_SPOILER_FIELD]?: boolean;
  [HYPHA_MEDIA_BUNDLE_FIELD]?: HyphaMediaBundleItemWire[];
  /** Caption with markup on the same event as media (not in Matrix's narrow image/file union). */
  format?: typeof MATRIX_CUSTOM_HTML_FORMAT;
  formatted_body?: string;
};

function loadAudioDurationMs(file: File): Promise<number | undefined> {
  if (
    !file.type.startsWith('audio/') &&
    !/\.(ogg|opus|mp3|m4a|wav)$/i.test(file.name)
  ) {
    return Promise.resolve(undefined);
  }
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const el = document.createElement('audio');
    const done = (ms?: number) => {
      URL.revokeObjectURL(url);
      el.src = '';
      resolve(ms);
    };
    el.preload = 'metadata';
    el.onloadedmetadata = () => {
      const d = el.duration;
      if (Number.isFinite(d) && d > 0) {
        done(Math.round(d * 1000));
      } else {
        done(undefined);
      }
    };
    el.onerror = () => done(undefined);
    el.src = url;
  });
}

function loadImageDimensions(
  file: File,
): Promise<{ w: number; h: number } | undefined> {
  if (!file.type.startsWith('image/')) {
    return Promise.resolve(undefined);
  }
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new globalThis.Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ w: img.naturalWidth, h: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(undefined);
    };
    img.src = url;
  });
}

async function prepareUploadedAttachmentMediaPayload(
  client: MatrixSdk.MatrixClient,
  att: SendAttachmentInput,
  /** The user cancelled the send or edit. */
  signal?: AbortSignal,
): Promise<HyphaMediaEventContent> {
  throwIfAborted(signal);
  const abortController = new AbortController();
  const cancelUpload = () => abortController.abort();
  signal?.addEventListener('abort', cancelUpload, { once: true });
  const timeoutMs = MATRIX_UPLOAD_TIMEOUT_MS;
  const timeoutId = setTimeout(() => {
    abortController.abort();
  }, timeoutMs);
  let upload: { content_uri: string };
  try {
    upload = await uploadWithMatrixTokenRefresh(
      client,
      () =>
        client.uploadContent(att.file, {
          name: att.file.name,
          type: att.file.type || undefined,
          abortController,
        }),
      abortController.signal,
    );
  } catch (e) {
    throwIfAborted(signal);
    if (abortController.signal.aborted) {
      throw new MatrixUploadTimeoutError(
        `Matrix media upload timed out after ${timeoutMs}ms`,
      );
    }
    throw e;
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener('abort', cancelUpload);
  }
  const mxc = upload.content_uri;
  const msgtype =
    att.kind === 'image'
      ? MatrixSdk.MsgType.Image
      : att.kind === 'audio'
      ? MatrixSdk.MsgType.Audio
      : MatrixSdk.MsgType.File;
  let info: {
    mimetype?: string;
    size?: number;
    w?: number;
    h?: number;
    duration?: number;
  } = {
    mimetype: att.file.type || undefined,
    size: att.file.size,
  };
  if (msgtype === MatrixSdk.MsgType.Image) {
    const dims = await loadImageDimensions(att.file);
    if (dims) {
      info = { ...info, w: dims.w, h: dims.h };
    }
  } else if (msgtype === MatrixSdk.MsgType.Audio) {
    const dur = await loadAudioDurationMs(att.file);
    if (dur != null) {
      info = { ...info, duration: dur };
    }
  }

  const caption = att.file.name;
  const base: HyphaMediaEventContent = {
    msgtype,
    body: caption,
    filename: att.file.name,
    url: mxc,
    info,
  } as HyphaMediaEventContent;
  if (att.spoiler) {
    base[HYPHA_SPOILER_FIELD] = true;
  }
  return base;
}

export interface ToggleReactionInput {
  roomId: string;
  targetEventId: string;
  key: string;
}

export type MatrixEventListener = (
  event: MatrixSdk.MatrixEvent,
  room?: MatrixSdk.Room | null,
  toStartOfTimeline?: boolean,
) => Promise<void>;
export type RoomMessageListener = (message: Message) => Promise<void>;
export type RoomMessagePinnedListener = (pinned: string[]) => Promise<void>;

interface RoomMessageListenerRecord {
  roomId: string;
  listener: MatrixEventListener;
}

export interface ChatMember {
  userId: string;
  presence: boolean;
}

export type MatrixConnectionStatus =
  | 'connected'
  | 'reconnecting'
  | 'disconnected';

export type LoadRoomHistoryResult = {
  /** False when scrollback returned no additional timeline events. */
  hasMoreOlder: boolean;
  addedEvents: number;
};

export interface MatrixContextType {
  client: MatrixSdk.MatrixClient | null;
  isMatrixAvailable: boolean;
  isAuthenticated: boolean;
  /** Token fetch or client start is still in flight — not a signed-out state. */
  isConnecting: boolean;
  /** Matrix `/sync` connection state — each tab runs its own `/sync` independently (#2456). */
  connectionStatus: MatrixConnectionStatus;
  /** Soft-restart Matrix sync; falls back to session refresh when no client exists. */
  retryMatrixConnection: () => Promise<void>;
  /** True after an explicit Retry click failed (cleared on success or next retry). */
  connectionRetryFailed: boolean;
  createRoom: (
    title: string,
    options: CreateRoomOptions,
  ) => Promise<{ roomId: string }>;
  /**
   * Open the one direct room for this pair. Both people are joined into the
   * room that already has the later message. A room is created only when
   * the pair has none.
   */
  ensureDirectRoom: (
    otherUserId: string,
    title: string,
  ) => Promise<{ roomId: string }>;
  /**
   * Join these people into an existing group room. Invite-only rooms stay
   * invisible until the bot puppet-accepts each member. Resolves to the IDs
   * that could not be joined. An aborted `signal` stops before the next join
   * with `SendMessageCancelledError`.
   */
  ensureRoomMembers: (
    roomId: string,
    matrixUserIds: readonly string[],
    options?: { pruneAbsent?: boolean; signal?: AbortSignal },
  ) => Promise<string[]>;
  /** Join the single network-wide room, creating it on first use. */
  ensureNetworkRoom: () => Promise<{ roomId: string }>;
  /** Join this ecosystem’s shared room (not the root space member room). */
  ensureEcosystemRoom: (spaceSlug: string) => Promise<{ roomId: string }>;
  /** Join this space’s public room (network connect); not the member room. */
  ensurePublicRoom: (
    spaceSlug: string,
    memberRoomId?: string | null,
  ) => Promise<{ roomId: string }>;
  sendMessage: (params: SendMessageInput) => Promise<SendMessageResult>;
  editRoomMessage: (params: EditRoomMessageInput) => Promise<void>;
  redactRoomEvent: (params: RedactRoomEventInput) => Promise<void>;
  toggleReaction: (params: ToggleReactionInput) => Promise<void>;
  getRoomMessages: (roomId: string, limit?: number) => Message[] | null;
  loadRoomHistory: (
    roomId: string,
    options?: { pageSize?: number; maxBatches?: number; force?: boolean },
  ) => Promise<LoadRoomHistoryResult>;
  getPinnedMessageIds: (roomId: string) => string[];
  togglePinnedMessage: (roomId: string, messageId: string) => Promise<void>;
  getRoomMembers: (roomId: string) => Promise<ChatMember[]>;
  /** Resolves aliases; returns canonical room id once the room is visible to `client.getRoom`. */
  joinRoom: (roomIdOrAlias: string) => Promise<string>;
  registerRoomListener: (
    roomId: string,
    messageListener: RoomMessageListener,
    pinnedListener: RoomMessagePinnedListener,
  ) => void;
  unregisterRoomListener: (roomId: string) => void;
  registeredRoomListeners: RoomMessageListenerRecord[];
  /**
   * Advance the user's read receipt + fully-read marker to `eventId` (Matrix
   * “mark as read” for Human Chat).
   */
  markRoomRead: (roomId: string, eventId: string) => Promise<void>;
  /** Force refresh Matrix auth/session after UNKNOWN_TOKEN or soft logout. */
  refreshSession: () => Promise<boolean>;
  /** In-call proactive Matrix token refresh failed — show reconnect banner (WCUX-SESSION-3). */
  sessionRefreshFailedDuringCall: boolean;
}

interface MatrixProviderProps {
  children?: React.ReactNode;
  /** Publish the session without wrapping the tree (loaded after first paint). */
  headless?: boolean;
}

export const MatrixProvider: React.FC<MatrixProviderProps> = ({
  children,
  headless = false,
}) => {
  React.useEffect(() => {
    configureMatrixGlobalLogger();
  }, []);

  const { user, getAccessToken } = useAuthentication();
  // Read through a ref so the room functions keep their identity across auth renders.
  const getAccessTokenRef = React.useRef(getAccessToken);
  getAccessTokenRef.current = getAccessToken;
  const readAuthToken = React.useCallback(
    async () => (await getAccessTokenRef.current()) ?? undefined,
    [],
  );
  const [client, setClient] = React.useState<MatrixSdk.MatrixClient | null>(
    null,
  );
  const [isMatrixAvailable, setIsMatrixAvailable] = React.useState(false);
  const [isAuthenticated, setIsAuthenticated] = React.useState(false);
  const [connectionStatus, setConnectionStatus] =
    React.useState<MatrixConnectionStatus>('disconnected');
  const [sessionRefreshFailedDuringCall, setSessionRefreshFailedDuringCall] =
    React.useState(false);
  const [activeMatrixUserId, setActiveMatrixUserId] = React.useState<
    string | null
  >(null);
  const clientRef = React.useRef<MatrixSdk.MatrixClient | null>(null);
  const sessionRecoveryPromiseRef = React.useRef<Promise<boolean> | null>(null);
  const lastSessionRecoveryAtRef = React.useRef(0);
  const syncRecoveryPromiseRef = React.useRef<Promise<boolean> | null>(null);
  const connectionRetryPromiseRef = React.useRef<Promise<void> | null>(null);
  const [connectionRetryFailed, setConnectionRetryFailed] =
    React.useState(false);
  const [clientInitFailed, setClientInitFailed] = React.useState(false);
  const pendingClientRecycleRef = React.useRef(false);
  const registeredRoomListenersRef = React.useRef<RoomMessageListenerRecord[]>(
    [],
  );
  const roomHistoryLoadRef = React.useRef<
    Map<string, Promise<LoadRoomHistoryResult>>
  >(new Map());
  const roomHistoryExhaustedRef = React.useRef<Set<string>>(new Set());
  const proactiveRefreshTimerRef = React.useRef<number | null>(null);
  const matrixTokenExpiresInSecRef = React.useRef<number | undefined>(
    undefined,
  );
  const [registeredRoomListeners, setRegisteredRoomListeners] = React.useState<
    RoomMessageListenerRecord[]
  >([]);
  const {
    matrixToken,
    isLoading: isMatrixTokenLoading,
    error: matrixTokenError,
    refreshMatrixToken,
  } = useMatrixToken();
  const refreshMatrixTokenRef = React.useRef(refreshMatrixToken);
  React.useEffect(() => {
    refreshMatrixTokenRef.current = refreshMatrixToken;
  }, [refreshMatrixToken]);
  const [tokenRefresher] = React.useState(() =>
    createMatrixTokenRefresher<MatrixTokenData>(() =>
      refreshMatrixTokenRef.current(),
    ),
  );

  React.useEffect(() => {
    matrixTokenExpiresInSecRef.current =
      typeof matrixToken?.expiresInSec === 'number'
        ? matrixToken.expiresInSec
        : undefined;
  }, [matrixToken?.expiresInSec]);

  const initializeMatrixClient = React.useCallback(
    async (matrixToken: MatrixTokenData) => {
      roomHistoryLoadRef.current.clear();
      roomHistoryExhaustedRef.current.clear();
      if (!matrixToken) {
        return;
      }
      let startedClient: MatrixSdk.MatrixClient | null = null;
      try {
        setClientInitFailed(false);
        const { accessToken, userId, homeserverUrl, deviceId } = matrixToken;
        tokenRefresher.setCurrent(matrixToken);
        /**
         * Persist the Matrix store across reloads so Messages can paint from
         * IndexedDB rooms before live sync reaches Prepared. List-only — room
         * open still uses join + store membership checks.
         */
        const indexedDbStore =
          typeof globalThis.indexedDB !== 'undefined'
            ? new MatrixSdk.IndexedDBStore({
                indexedDB: globalThis.indexedDB,
                localStorage: globalThis.localStorage,
                dbName: `hypha-matrix-${userId}`,
              })
            : undefined;
        // Voice and video (group calls): keep VoIP enabled; TURN/ICE for WebRTC. See
        // docs/requirements/voice-video-call-implementation-spec.md §2.1
        const matrixFetch = createMatrixTokenRefreshFetch({
          replaceToken: async (rejectedToken) => {
            const token = await tokenRefresher.replace(rejectedToken);
            // Never give this client the token of an account signed in since.
            return token?.userId === userId ? token.accessToken : null;
          },
          onNewToken: (token) => matrixClient.setAccessToken(token),
        });
        const matrixClient: MatrixSdk.MatrixClient = MatrixSdk.createClient({
          baseUrl: homeserverUrl,
          accessToken,
          userId,
          deviceId,
          ...(indexedDbStore ? { store: indexedDbStore } : {}),
          fetchFn: matrixFetch,
          /** Default matrix-js-sdk log level is extremely chatty in the browser. */
          logger: createHyphaMatrixClientLogger(),
          disableVoip: false,
          /** matrix-js-sdk Rust crypto path cannot send encrypted group-call to-device VoIP events. */
          useE2eForGroupCall: false,
          useLivekitForGroupCalls: true,
          forceTURN: matrixWebRtcForceTurnFromEnv(),
          fallbackICEServerAllowed: matrixWebRtcFallbackIceAllowedFromEnv(),
          iceCandidatePoolSize: matrixWebRtcIceCandidatePoolSizeFromEnv(),
        });

        if (indexedDbStore) {
          try {
            await indexedDbStore.startup();
          } catch (error) {
            console.warn(
              '[MatrixProvider] IndexedDB store startup failed; continuing with memory sync:',
              error,
            );
          }
        }

        await matrixClient.startClient({ initialSyncLimit: 10 });
        startedClient = matrixClient;

        /** Warm TURN credentials before the first call join (reduces ICE stall). */
        void evaluateMatrixTurnReadiness(matrixClient).catch(() => undefined);

        // Expose the client before presence RTTs so Messages can attach/sync.
        // Presence still runs; a brief offline/away flash is preferable to
        // holding the whole inbox behind /presence.
        clientRef.current = matrixClient;
        setClient(matrixClient);
        setActiveMatrixUserId(userId);
        setIsMatrixAvailable(matrixClient !== null);
        setIsAuthenticated(true);
        setConnectionStatus('connected');
        setConnectionRetryFailed(false);
        void markMatrixPresenceOnline(matrixClient).catch((error) => {
          console.warn(
            '[MatrixProvider] Failed to mark presence online after start:',
            error,
          );
        });
      } catch (error) {
        console.error('Failed to initialize Matrix client:', error);
        if (startedClient) {
          try {
            startedClient.stopClient();
          } catch {
            // Ignore stop errors while tearing down a failed init.
          }
        }
        clientRef.current = null;
        setClient(null);
        setIsMatrixAvailable(false);
        setClientInitFailed(true);
        setConnectionRetryFailed(true);
        if (matrixToken.userId) setIsAuthenticated(true);
        setConnectionStatus(
          isTransientMatrixNetworkError(error)
            ? 'disconnected'
            : 'disconnected',
        );
      }
    },
    [tokenRefresher],
  );

  const recoverMatrixSync = React.useCallback(async (): Promise<boolean> => {
    const existingClient = clientRef.current;
    if (!existingClient) return false;
    if (syncRecoveryPromiseRef.current) {
      return syncRecoveryPromiseRef.current;
    }

    const recovery = (async (): Promise<boolean> => {
      setConnectionStatus('reconnecting');
      try {
        const syncState = existingClient.getSyncState();
        if (
          syncState === MatrixSdk.SyncState.Error ||
          syncState === MatrixSdk.SyncState.Stopped
        ) {
          existingClient.stopClient();
          await existingClient.startClient();
        } else {
          retryMatrixClientSync(existingClient);
        }
        await markMatrixPresenceOnline(existingClient);
        setConnectionStatus('connected');
        setConnectionRetryFailed(false);
        return true;
      } catch (error) {
        console.warn('[MatrixProvider] Matrix sync recovery failed:', error);
        setConnectionStatus('disconnected');
        return false;
      } finally {
        syncRecoveryPromiseRef.current = null;
      }
    })();

    syncRecoveryPromiseRef.current = recovery;
    return recovery;
  }, []);

  const recycleMatrixClient = React.useCallback(() => {
    roomHistoryLoadRef.current.clear();
    roomHistoryExhaustedRef.current.clear();
    const existingClient = clientRef.current;
    if (!existingClient) {
      return;
    }
    const store = existingClient.store;
    existingClient.stopClient();
    if (
      store &&
      typeof (store as { destroy?: () => Promise<void> }).destroy === 'function'
    ) {
      void (store as { destroy: () => Promise<void> })
        .destroy()
        .catch(() => undefined);
    }
    registeredRoomListenersRef.current = [];
    setRegisteredRoomListeners([]);
    clientRef.current = null;
    setClient(null);
    setActiveMatrixUserId(null);
    setIsAuthenticated(false);
    setIsMatrixAvailable(false);
    setConnectionStatus('disconnected');
  }, []);

  /** With `rejectedToken`, a recent failed refresh is not repeated. */
  const recoverMatrixSession = React.useCallback(
    async (rejectedToken?: string | null): Promise<boolean> => {
      if (sessionRecoveryPromiseRef.current) {
        return sessionRecoveryPromiseRef.current;
      }
      const recovery = (async () => {
        try {
          const freshToken = rejectedToken
            ? await tokenRefresher.replace(rejectedToken)
            : await tokenRefresher.refresh();
          if (!freshToken) {
            return false;
          }
          matrixTokenExpiresInSecRef.current =
            typeof freshToken.expiresInSec === 'number'
              ? freshToken.expiresInSec
              : undefined;
          const existingClient = clientRef.current;
          if (existingClient) {
            // Swap the token in place only for the same account; another one gets a new client.
            if (
              isGroupCallSessionActive() &&
              freshToken.userId === existingClient.getUserId()
            ) {
              try {
                existingClient.setAccessToken(freshToken.accessToken);
                retryMatrixClientSync(existingClient);
                await markMatrixPresenceOnline(existingClient);
                recordMatrixCallTokenRefreshSuccess();
                setSessionRefreshFailedDuringCall(false);
                setConnectionStatus('connected');
                setConnectionRetryFailed(false);
                return true;
              } catch (error) {
                recordMatrixCallTokenRefreshFailure(error);
                setSessionRefreshFailedDuringCall(true);
                console.warn(
                  '[MatrixProvider] In-call Matrix token refresh failed:',
                  error,
                );
                return false;
              }
            }
            try {
              existingClient.stopClient();
            } catch {
              // ignore stop errors during auth recovery
            }
          }
          clientRef.current = null;
          setClient(null);
          setIsAuthenticated(false);
          setIsMatrixAvailable(false);
          setActiveMatrixUserId(null);
          await initializeMatrixClient(freshToken);
          return clientRef.current !== null;
        } catch (error) {
          console.error(
            '[MatrixProvider] Failed to recover Matrix session:',
            error,
          );
          return false;
        } finally {
          sessionRecoveryPromiseRef.current = null;
        }
      })();
      sessionRecoveryPromiseRef.current = recovery;
      return recovery;
    },
    [initializeMatrixClient, tokenRefresher],
  );

  const refreshSession = React.useCallback(
    () => recoverMatrixSession(),
    [recoverMatrixSession],
  );

  const retryMatrixConnection = React.useCallback(async (): Promise<void> => {
    if (connectionRetryPromiseRef.current) {
      return connectionRetryPromiseRef.current;
    }

    const attempt = async () => {
      setConnectionRetryFailed(false);
      setConnectionStatus('reconnecting');
      let recovered = false;
      if (!clientRef.current) {
        recovered = await recoverMatrixSession();
      } else {
        recovered = await recoverMatrixSync();
      }
      if (!recovered) {
        if (matrixTokenError) {
          console.warn(
            '[MatrixProvider] Connection retry failed:',
            matrixTokenError,
          );
        } else {
          console.warn('[MatrixProvider] Connection retry failed');
        }
        setConnectionRetryFailed(true);
        setConnectionStatus('disconnected');
      }
    };

    connectionRetryPromiseRef.current = attempt().finally(() => {
      connectionRetryPromiseRef.current = null;
    });
    return connectionRetryPromiseRef.current;
  }, [matrixTokenError, recoverMatrixSession, recoverMatrixSync]);

  const clearProactiveRefreshTimer = React.useCallback(() => {
    if (proactiveRefreshTimerRef.current == null) return;
    window.clearTimeout(proactiveRefreshTimerRef.current);
    proactiveRefreshTimerRef.current = null;
  }, []);

  const scheduleProactiveMatrixTokenRefresh = React.useCallback(() => {
    if (typeof window === 'undefined') return;
    clearProactiveRefreshTimer();
    if (!isGroupCallSessionActive()) return;
    const intervalMs = resolveMatrixCallProactiveRefreshIntervalMs(
      matrixTokenExpiresInSecRef.current,
    );
    proactiveRefreshTimerRef.current = window.setTimeout(() => {
      proactiveRefreshTimerRef.current = null;
      void recoverMatrixSession().finally(() => {
        if (isGroupCallSessionActive()) {
          scheduleProactiveMatrixTokenRefresh();
        }
      });
    }, intervalMs);
  }, [clearProactiveRefreshTimer, recoverMatrixSession]);

  React.useEffect(() => {
    const syncProactiveRefresh = () => {
      if (isGroupCallSessionActive()) {
        setSessionRefreshFailedDuringCall(false);
        scheduleProactiveMatrixTokenRefresh();
        return;
      }
      clearProactiveRefreshTimer();
      setSessionRefreshFailedDuringCall(false);
    };
    syncProactiveRefresh();
    return subscribeGroupCallSessionActive(syncProactiveRefresh);
  }, [clearProactiveRefreshTimer, scheduleProactiveMatrixTokenRefresh]);

  React.useEffect(() => {
    if (!client) {
      return;
    }
    if (matrixToken && activeMatrixUserId === matrixToken.userId) {
      pendingClientRecycleRef.current = false;
      return;
    }

    if (isGroupCallSessionActive()) {
      pendingClientRecycleRef.current = true;
      return;
    }

    pendingClientRecycleRef.current = false;
    recycleMatrixClient();
  }, [activeMatrixUserId, client, matrixToken, recycleMatrixClient]);

  React.useEffect(() => {
    return subscribeGroupCallSessionActive(() => {
      if (!pendingClientRecycleRef.current || isGroupCallSessionActive()) {
        return;
      }
      pendingClientRecycleRef.current = false;
      recycleMatrixClient();
    });
  }, [recycleMatrixClient]);

  React.useEffect(() => {
    clientRef.current = client;
  }, [client]);

  React.useEffect(() => {
    if (client) {
      //NOTE: already initialized
      return;
    }
    if (isMatrixTokenLoading) {
      return;
    }
    if (matrixTokenError) {
      console.warn('Cannot initialize client due error:', matrixTokenError);
      return;
    }
    if (!matrixToken) {
      return;
    }
    initializeMatrixClient(matrixToken);
  }, [
    client,
    matrixToken,
    isMatrixTokenLoading,
    matrixTokenError,
    initializeMatrixClient,
  ]);

  React.useEffect(() => {
    if (!client) return;
    const matrixClientWithSessionEvent = client as MatrixSdk.MatrixClient & {
      on: (
        event: 'Session.logged_out',
        listener: (event: unknown) => void,
      ) => void;
      removeListener: (
        event: 'Session.logged_out',
        listener: (event: unknown) => void,
      ) => void;
    };
    const handleSessionLoggedOut = (event: unknown) => {
      if (!isMatrixUnknownTokenError(event)) return;
      setConnectionStatus('disconnected');
      void recoverMatrixSession(client.getAccessToken());
    };
    const handleSyncState = (
      state: unknown,
      _prevState: unknown,
      data?: { error?: unknown },
    ) => {
      if (
        state === MatrixSdk.SyncState.Syncing ||
        state === MatrixSdk.SyncState.Prepared ||
        state === MatrixSdk.SyncState.Catchup
      ) {
        setConnectionStatus('connected');
        setConnectionRetryFailed(false);
      }
      // Only a successful /sync gives `Syncing`. `Prepared` can come from the cache, and `Catchup`
      // from a request without a token.
      if (state === MatrixSdk.SyncState.Syncing) {
        setSessionRefreshFailedDuringCall(false);
      }
      if (state !== MatrixSdk.SyncState.Error) return;
      if (
        isMatrixUnknownTokenError(data?.error) ||
        isMatrixHttpUnauthorized(data?.error)
      ) {
        setConnectionStatus('disconnected');
        const now = Date.now();
        if (now - lastSessionRecoveryAtRef.current < 15_000) {
          try {
            client.stopClient();
          } catch {
            // A rejected token must not keep syncing.
          }
          return;
        }
        lastSessionRecoveryAtRef.current = now;
        void recoverMatrixSession(client.getAccessToken());
        return;
      }
      if (isTransientMatrixNetworkError(data?.error)) {
        console.warn(
          '[MatrixProvider] Transient Matrix sync network error; will retry on reconnect:',
          data?.error,
        );
        setConnectionStatus('disconnected');
        return;
      }
      console.error('[MatrixProvider] Matrix sync error:', data?.error);
      setConnectionStatus('disconnected');
    };
    matrixClientWithSessionEvent.on(
      'Session.logged_out',
      handleSessionLoggedOut,
    );
    client.on(MatrixSdk.ClientEvent.Sync, handleSyncState);
    return () => {
      matrixClientWithSessionEvent.removeListener(
        'Session.logged_out',
        handleSessionLoggedOut,
      );
      client.removeListener(MatrixSdk.ClientEvent.Sync, handleSyncState);
    };
  }, [client, recoverMatrixSession]);

  React.useEffect(() => {
    if (!client) return;

    const retryIfNeeded = () => {
      if (connectionStatus !== 'disconnected') return;
      void recoverMatrixSync();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      retryIfNeeded();
    };

    const handleOnline = () => {
      retryIfNeeded();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
    };
  }, [client, connectionStatus, recoverMatrixSync]);

  const acceptedGroupInvitesRef = React.useRef(new Set<string>());

  React.useEffect(() => {
    if (!client) return;
    const botId = process.env.NEXT_PUBLIC_MATRIX_BOT_USER_ID?.trim() || null;
    const acceptGroupInvites = () => {
      const selfId = client.getUserId();
      if (!selfId) return;
      for (const room of client.getRooms()) {
        if (acceptedGroupInvitesRef.current.has(room.roomId)) continue;
        const createEvent = room.currentState.getStateEvents(
          MatrixSdk.EventType.RoomCreate,
          '',
        );
        const createContent = (
          Array.isArray(createEvent) ? null : createEvent?.getContent()
        ) as { creator?: unknown } | null;
        const creator = Array.isArray(createEvent)
          ? null
          : createEvent?.getSender() ||
            (typeof createContent?.creator === 'string'
              ? createContent.creator
              : null);
        if (
          !isAutoJoinGroupInvite({
            membership: room.getMyMembership(),
            canonicalAlias: room.getCanonicalAlias(),
            roomName: room.name,
            creatorUserId: creator,
            botUserId: botId,
          })
        ) {
          continue;
        }
        acceptedGroupInvitesRef.current.add(room.roomId);
        void readAuthToken()
          .then((authToken) =>
            ensureMemberJoinedRoomAction(
              { roomId: room.roomId },
              { authToken },
            ),
          )
          .then(({ joined }) => {
            if (!joined) acceptedGroupInvitesRef.current.delete(room.roomId);
          })
          .catch(() => {
            acceptedGroupInvitesRef.current.delete(room.roomId);
          });
      }
    };
    acceptGroupInvites();
    client.on(MatrixSdk.ClientEvent.Sync, acceptGroupInvites);
    return () => {
      client.removeListener(MatrixSdk.ClientEvent.Sync, acceptGroupInvites);
    };
  }, [client, readAuthToken]);

  React.useEffect(() => {
    return () => {
      if (client) {
        const matrixClient = client as MatrixSdk.MatrixClient;
        matrixClient.setPresence({ presence: 'offline' });
        matrixClient.stopClient();
        clientRef.current = null;
        setClient(null);
      }
    };
  }, [client]);

  const createRoom = React.useCallback(
    async (title: string, options: CreateRoomOptions) => {
      if (!client) {
        throw new Error('Client should be specified');
      }
      const created = await createBotOwnedRoomAction(
        { title, ...options },
        { authToken: await readAuthToken() },
      );
      if (created && created.roomId === null) {
        throw new MatrixRoomMembersOnlyError();
      }
      if (!created) {
        throw new Error('Failed to create room');
      }
      const { roomId } = created;
      // The bot creates the room server-side (#2428); this client only learns about it on
      // the next sync, so `getRoom` can still return null for a few seconds after the puppet
      // join above resolves. Wait for it the same way `joinRoom` does, so callers that
      // immediately act on `roomId` (e.g. syncRoomMessages) don't hit "Room not found".
      for (let i = 0; i < 200; i++) {
        if (client.getRoom(roomId)) {
          return { roomId };
        }
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new MatrixRoomNotSyncedError(roomId);
    },
    [client, readAuthToken],
  );

  const ensureRoomMembers = React.useCallback(
    async (
      roomId: string,
      matrixUserIds: readonly string[],
      options?: { pruneAbsent?: boolean; signal?: AbortSignal },
    ): Promise<string[]> => {
      if (!client) return [...matrixUserIds];
      const trimmedRoomId = roomId.trim();
      if (!trimmedRoomId) return [...matrixUserIds];
      const selfId = client.getUserId();
      const botId = process.env.NEXT_PUBLIC_MATRIX_BOT_USER_ID?.trim() || null;
      const room = client.getRoom(trimmedRoomId);
      const ids = new Set<string>();
      const allowed = new Set(matrixUserIds.map((id) => id.trim()));
      if (selfId) allowed.add(selfId);
      if (botId) allowed.add(botId);
      for (const matrixUserId of matrixUserIds) {
        const id = matrixUserId.trim();
        if (!id || id === selfId || id === botId) continue;
        ids.add(id);
      }
      if (options?.pruneAbsent && room) {
        for (const member of room.getMembers()) {
          const id = member.userId?.trim();
          if (!id || allowed.has(id)) continue;
          if (member.membership !== 'join' && member.membership !== 'invite') {
            continue;
          }
          try {
            await client.kick(
              trimmedRoomId,
              id,
              'No longer a member of this space',
            );
          } catch (error) {
            console.warn(
              '[Matrix] Failed to remove a former space member:',
              trimmedRoomId,
              error instanceof Error ? error.message : error,
            );
          }
        }
      }
      // A space room publishes an alias. Only a group chat should pull in
      // people who are still sitting on an invite.
      if (room && !room.getCanonicalAlias()?.trim()) {
        for (const member of room.getMembers()) {
          const id = member.userId?.trim();
          if (!id || id === selfId || id === botId) continue;
          if (member.membership !== 'invite') continue;
          if (options?.pruneAbsent && !allowed.has(id)) continue;
          ids.add(id);
        }
      }
      const failed: string[] = [];
      const invitees = [...ids];
      // In batches, so a large space does not run into the request time limit. One by one when
      // the caller can cancel, so nobody else is joined after that.
      const batchSize = options?.signal ? 1 : ROOM_ADD_BATCH;
      for (let from = 0; from < invitees.length; from += batchSize) {
        throwIfAborted(options?.signal);
        const batch = invitees.slice(from, from + batchSize);
        try {
          const added = await addRoomMembersAction(
            { roomId: trimmedRoomId, matrixUserIds: batch },
            { authToken: await readAuthToken() },
          );
          failed.push(...added.failed);
        } catch (error) {
          failed.push(...batch);
          console.warn(
            '[Matrix] Failed to include group members:',
            trimmedRoomId,
            error instanceof Error ? error.message : error,
          );
        }
      }
      return failed;
    },
    [client, readAuthToken],
  );

  const ensureDirectRoom = React.useCallback(
    async (otherUserId: string, title: string) => {
      if (!client) {
        throw new Error('Client should be specified');
      }
      const ensured = await ensureDirectPairRoomAction(
        { otherMatrixUserId: otherUserId, title },
        { authToken: await readAuthToken() },
      );
      if (!ensured) {
        throw new Error('Failed to open the direct room');
      }
      const { roomId } = ensured;
      for (let i = 0; i < 200; i++) {
        if (client.getRoom(roomId)) {
          return { roomId };
        }
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error('Room not available in Matrix client after creation');
    },
    [client, readAuthToken],
  );

  const ensureNetworkRoom = React.useCallback(async () => {
    if (!client) {
      throw new Error('Client should be specified');
    }
    const ensured = await ensureNetworkChatRoomAction({
      authToken: await readAuthToken(),
    });
    if (!ensured) {
      throw new Error('Failed to open the network room');
    }
    const { roomId } = ensured;
    for (let i = 0; i < 200; i++) {
      if (client.getRoom(roomId)) {
        return { roomId };
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('Room not available in Matrix client after creation');
  }, [client, readAuthToken]);

  const ensureEcosystemRoom = React.useCallback(
    async (spaceSlug: string) => {
      if (!client) {
        throw new Error('Client should be specified');
      }
      const ensured = await ensureEcosystemChatRoomAction(
        { spaceSlug },
        { authToken: await readAuthToken() },
      );
      if (ensured && ensured.roomId === null) {
        throw new MatrixRoomMembersOnlyError();
      }
      if (!ensured) {
        throw new Error('Failed to open the ecosystem room');
      }
      const { roomId } = ensured;
      for (let i = 0; i < 200; i++) {
        if (client.getRoom(roomId)) {
          return { roomId };
        }
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error('Room not available in Matrix client after creation');
    },
    [client, readAuthToken],
  );

  const ensurePublicRoom = React.useCallback(
    async (spaceSlug: string, memberRoomId?: string | null) => {
      if (!client) {
        throw new Error('Client should be specified');
      }
      const ensured = await ensurePublicChatRoomAction(
        { spaceSlug, memberRoomId },
        { authToken: await readAuthToken() },
      );
      if (!ensured) {
        throw new Error('Failed to open the public room');
      }
      const { roomId } = ensured;
      for (let i = 0; i < 200; i++) {
        if (client.getRoom(roomId)) {
          return { roomId };
        }
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error('Room not available in Matrix client after creation');
    },
    [client, readAuthToken],
  );

  const toggleReaction = React.useCallback(
    async ({ roomId, targetEventId, key }: ToggleReactionInput) => {
      if (!client) {
        throw new Error('Client should be specified');
      }
      if (!isValidReactionKey(key)) {
        throw new Error('Invalid reaction key');
      }
      const room = client.getRoom(roomId);
      if (!room) {
        throw new Error('Room not found');
      }
      const uid = client.getUserId();
      const rel = room.relations.getChildEventsForEvent(
        targetEventId,
        MatrixSdk.RelationType.Annotation,
        MatrixSdk.EventType.Reaction,
      );
      const ownReactionEventIds = new Set<string>();
      if (rel && uid) {
        const byKey = rel.getSortedAnnotationsByKey();
        if (byKey) {
          for (const [k, eventSet] of byKey) {
            if (k !== key) continue;
            for (const ev of eventSet) {
              if (ev.isRedacted()) continue;
              if (ev.getSender() === uid) {
                const id = ev.getId();
                if (id) ownReactionEventIds.add(id);
              }
            }
          }
        }
      }

      if (ownReactionEventIds.size > 0) {
        await Promise.all(
          [...ownReactionEventIds].map((reactionEventId) =>
            client.redactEvent(roomId, reactionEventId),
          ),
        );
        return;
      }

      await client.sendEvent(roomId, MatrixSdk.EventType.Reaction, {
        'm.relates_to': {
          event_id: targetEventId,
          key,
          rel_type: MatrixSdk.RelationType.Annotation,
        },
      });
    },
    [client],
  );

  /**
   * A token asked for now, for a send the person is waiting on: not held back by the cooldown
   * that spares background requests. False when there is none for this client's account.
   */
  const renewTokenForSend = React.useCallback(
    async (sendingClient: MatrixSdk.MatrixClient): Promise<boolean> => {
      const token = await tokenRefresher.refresh();
      if (!token || token.userId !== sendingClient.getUserId()) return false;
      sendingClient.setAccessToken(token.accessToken);
      return true;
    },
    [tokenRefresher],
  );

  const sendMessage = React.useCallback(
    async ({
      roomId,
      message,
      mentionUserIds,
      replyToEventId,
      attachments,
      onUploadProgress,
      signal,
    }: SendMessageInput): Promise<SendMessageResult> => {
      if (!client) {
        throw new Error('Client should be specified');
      }
      // A send the homeserver refused for its token is repeated once with a
      // token asked for now. Nothing was sent by the refused attempt.
      const sendRoomEvent = ((...args: Parameters<typeof client.sendEvent>) =>
        sendWithMatrixTokenRefresh(
          () => client.sendEvent(...args),
          () => renewTokenForSend(client),
        )) as typeof client.sendEvent;
      if (!roomId?.trim()) {
        return {};
      }

      const trimmed = message.trim();
      const list = attachments?.length ? attachments : [];
      const hasAttachments = list.length > 0;
      if (!trimmed && !hasAttachments) {
        return {};
      }

      const mentionIds = resolveMentionUserIdsForSend(trimmed, mentionUserIds);

      throwIfAborted(signal);

      let replyContext:
        | {
            resolvedTargetId: string;
            sender: string;
            targetBody: string;
          }
        | undefined;

      if (replyToEventId?.trim()) {
        throwIfAborted(signal);
        const resolved = await resolveReplyTargetForSend(
          client,
          roomId,
          replyToEventId,
        );
        replyContext = {
          resolvedTargetId: resolved.eventId,
          sender: resolved.sender,
          targetBody: resolved.body,
        };
      }

      if (hasAttachments) {
        const mediaPayloads: HyphaMediaEventContent[] = [];
        for (let i = 0; i < list.length; i++) {
          throwIfAborted(signal);
          if (i > 0) {
            await delay(MATRIX_UPLOAD_STAGGER_MS);
          }
          const att = list[i]!;
          let attempt = 0;
          while (true) {
            try {
              mediaPayloads.push(
                await prepareUploadedAttachmentMediaPayload(
                  client,
                  att,
                  signal,
                ),
              );
              onUploadProgress?.({
                completed: mediaPayloads.length,
                total: list.length,
              });
              break;
            } catch (e) {
              if (
                !isMatrixRateLimitedError(e) ||
                attempt >= MATRIX_UPLOAD_RATE_LIMIT_MAX_ATTEMPTS - 1
              ) {
                throw e;
              }
              await delay(matrixRateLimitBackoffMs(e, attempt));
              attempt += 1;
            }
          }
        }

        throwIfAborted(signal);

        if (trimmed) {
          const first = mediaPayloads[0]!;
          if (replyContext) {
            const rich = buildRichReplyMatrixContent(
              replyContext.sender,
              replyContext.targetBody,
              trimmed,
            );
            mediaPayloads[0] = mergeMatrixMentionsIntoContent(
              {
                ...first,
                body: rich.body,
                format: MATRIX_CUSTOM_HTML_FORMAT,
                formatted_body: rich.formatted_body,
              },
              mentionIds,
            ) as HyphaMediaEventContent;
          } else {
            const textExtras =
              matrixTextEventContentWithOptionalFormatting(trimmed);
            mediaPayloads[0] = mergeMatrixMentionsIntoContent(
              {
                ...first,
                ...textExtras,
                body: trimmed,
              },
              mentionIds,
            ) as HyphaMediaEventContent;
          }
        }

        let sentMediaCount = 0;
        try {
          if (mediaPayloads.length === 1) {
            const base = mediaPayloads[0]!;
            const eventContent = replyContext
              ? {
                  ...base,
                  'm.relates_to': {
                    'm.in_reply_to': {
                      event_id: replyContext.resolvedTargetId,
                    },
                  },
                }
              : base;
            throwIfAborted(signal);
            const sendResult = await sendRoomEvent(
              roomId,
              EventType.RoomMessage,
              mergeMatrixMentionsIntoContent(
                eventContent,
                mentionIds,
              ) as RoomMessageEventContent,
            );
            sentMediaCount = 1;
            return { eventId: getEventIdFromSendResponse(sendResult) };
          } else if (mediaPayloads.length > 1) {
            const [first, ...rest] = mediaPayloads;
            const bundleItems: HyphaMediaBundleItemWire[] = rest.map((item) => {
              const spoiler = item[HYPHA_SPOILER_FIELD] === true;
              const c = item as HyphaMediaBundleItemWire;
              const { msgtype, body, filename, url, info } = c;
              return {
                msgtype,
                body,
                filename,
                url,
                info,
                ...(spoiler ? { [HYPHA_SPOILER_FIELD]: true } : {}),
              };
            });
            const combined: HyphaMediaEventContent = {
              ...first!,
              [HYPHA_MEDIA_BUNDLE_FIELD]: bundleItems,
            };
            const eventContent = replyContext
              ? {
                  ...combined,
                  'm.relates_to': {
                    'm.in_reply_to': {
                      event_id: replyContext.resolvedTargetId,
                    },
                  },
                }
              : combined;
            throwIfAborted(signal);
            const sendResult = await sendRoomEvent(
              roomId,
              EventType.RoomMessage,
              mergeMatrixMentionsIntoContent(
                eventContent,
                mentionIds,
              ) as RoomMessageEventContent,
            );
            sentMediaCount = list.length;
            return { eventId: getEventIdFromSendResponse(sendResult) };
          }
        } catch (mediaErr) {
          throw new SendMessagePartialFailureError(
            mediaErr instanceof Error
              ? mediaErr.message
              : 'Failed to send attachment',
            sentMediaCount,
            true,
          );
        }
        return {};
      }

      if (!trimmed) {
        return {};
      }

      throwIfAborted(signal);

      try {
        if (replyContext && !hasAttachments) {
          const payload = buildRichReplyMatrixContent(
            replyContext.sender,
            replyContext.targetBody,
            message,
          );
          throwIfAborted(signal);
          const sendResult = await sendRoomEvent(
            roomId,
            EventType.RoomMessage,
            mergeMatrixMentionsIntoContent(
              {
                msgtype: MsgType.Text,
                ...payload,
                'm.relates_to': {
                  'm.in_reply_to': {
                    event_id: replyContext.resolvedTargetId,
                  },
                },
              } as RoomMessageEventContent,
              mentionIds,
            ),
          );
          return { eventId: getEventIdFromSendResponse(sendResult) };
        }

        if (replyContext && hasAttachments) {
          const textPayload =
            matrixTextEventContentWithOptionalFormatting(message);
          throwIfAborted(signal);
          const sendResult = await sendRoomEvent(
            roomId,
            EventType.RoomMessage,
            mergeMatrixMentionsIntoContent(
              {
                msgtype: MsgType.Text,
                ...textPayload,
                'm.relates_to': {
                  'm.in_reply_to': {
                    event_id: replyContext.resolvedTargetId,
                  },
                },
              } as RoomMessageEventContent,
              mentionIds,
            ),
          );
          return { eventId: getEventIdFromSendResponse(sendResult) };
        }

        const textPayload =
          matrixTextEventContentWithOptionalFormatting(message);
        throwIfAborted(signal);
        const sendResult = await sendRoomEvent(
          roomId,
          EventType.RoomMessage,
          mergeMatrixMentionsIntoContent(
            {
              msgtype: MsgType.Text,
              ...textPayload,
            } as RoomMessageEventContent,
            mentionIds,
          ),
        );
        return { eventId: getEventIdFromSendResponse(sendResult) };
      } catch (textErr) {
        throw new SendMessagePartialFailureError(
          textErr instanceof Error
            ? textErr.message
            : 'Failed to send message text',
          list.length,
          true,
        );
      }
    },
    [client, renewTokenForSend],
  );

  const editRoomMessage = React.useCallback(
    async ({
      roomId,
      targetEventId,
      message,
      mentionUserIds,
      existingMediaSlots,
      newAttachments,
      signal,
    }: EditRoomMessageInput) => {
      if (!client) {
        throw new Error('Client should be specified');
      }
      const trimmed = message.trim();
      const mentionIds = resolveMentionUserIdsForSend(trimmed, mentionUserIds);
      const newList = newAttachments?.length ? newAttachments : [];
      if (!trimmed && newList.length === 0 && !existingMediaSlots?.length) {
        return;
      }
      if (!roomId?.trim() || !targetEventId?.trim()) {
        return;
      }

      const room = client.getRoom(roomId);
      if (!room) {
        throw new Error('Room not found');
      }

      const targetEv =
        room.findEventById(targetEventId) ??
        (typeof room.getPendingEvent === 'function'
          ? room.getPendingEvent(targetEventId)
          : null);

      if (!targetEv) {
        throw new Error('Message to edit not found');
      }
      await awaitNonProvisionalMatrixEventId(targetEv);
      const resolvedTargetId = targetEv.getId();
      if (!resolvedTargetId?.trim()) {
        throw new Error('Message to edit not found');
      }
      if (targetEv.getType() !== EventType.RoomMessage) {
        throw new Error('Only chat messages can be edited');
      }
      if (targetEv.isRedacted()) {
        throw new Error('Cannot edit a redacted message');
      }
      const sender = targetEv.getSender();
      const uid = client.getUserId();
      if (!sender || !uid || sender !== uid) {
        throw new Error('Cannot edit events you do not own');
      }

      const originalContent = targetEv.getContent() as {
        msgtype?: string;
        body?: string;
        url?: string;
        filename?: string;
        info?: Record<string, unknown>;
        [key: string]: unknown;
      };
      const origMsgtype = originalContent.msgtype;

      const replyToId = targetEv.getWireContent()?.['m.relates_to']?.[
        'm.in_reply_to'
      ]?.event_id as string | undefined;

      const isMediaEdit =
        Array.isArray(existingMediaSlots) &&
        existingMediaSlots.length > 0 &&
        (origMsgtype === MsgType.File ||
          origMsgtype === MsgType.Image ||
          origMsgtype === MsgType.Audio);

      if (isMediaEdit) {
        const slots = existingMediaSlots!;
        const slotToPayload = (
          slot: EditRoomMessageExistingSlot,
        ): HyphaMediaEventContent => {
          const base: HyphaMediaEventContent = {
            msgtype: slot.msgtype,
            body: slot.filename ?? 'attachment',
            filename: slot.filename,
            url: slot.mxcUrl,
            info: slot.mediaInfo,
          } as HyphaMediaEventContent;
          if (slot.spoiler) {
            base[HYPHA_SPOILER_FIELD] = true;
          }
          return base;
        };

        const rootFromSlot = slotToPayload(slots[0]!);
        const restSlots = slots.slice(1).map(slotToPayload);
        const uploaded: HyphaMediaEventContent[] = [];
        for (let i = 0; i < newList.length; i++) {
          throwIfAborted(signal);
          if (i > 0) {
            await delay(MATRIX_UPLOAD_STAGGER_MS);
          }
          let attempt = 0;
          while (true) {
            try {
              uploaded.push(
                await prepareUploadedAttachmentMediaPayload(
                  client,
                  newList[i]!,
                  signal,
                ),
              );
              break;
            } catch (e) {
              if (
                !isMatrixRateLimitedError(e) ||
                attempt >= MATRIX_UPLOAD_RATE_LIMIT_MAX_ATTEMPTS - 1
              ) {
                throw e;
              }
              await delay(matrixRateLimitBackoffMs(e, attempt));
              attempt += 1;
            }
          }
        }

        const allAfterRoot = [...restSlots, ...uploaded];
        let combined: HyphaMediaEventContent;
        if (allAfterRoot.length === 0) {
          combined = { ...rootFromSlot };
        } else {
          const bundleItems: HyphaMediaBundleItemWire[] = allAfterRoot.map(
            (item) => {
              const spoiler = item[HYPHA_SPOILER_FIELD] === true;
              const c = item as HyphaMediaBundleItemWire;
              const { msgtype, body, filename, url, info } = c;
              return {
                msgtype,
                body,
                filename,
                url,
                info,
                ...(spoiler ? { [HYPHA_SPOILER_FIELD]: true } : {}),
              };
            },
          );
          combined = {
            ...rootFromSlot,
            [HYPHA_MEDIA_BUNDLE_FIELD]: bundleItems,
          };
        }

        const filenameFallback =
          slots[0]?.filename?.trim() ||
          String(rootFromSlot.body ?? 'attachment');
        throwIfAborted(signal);
        combined = await applyMediaEditCaptionAndReply(
          combined,
          trimmed,
          replyToId,
          (id) => resolveReplyTargetForSend(client, roomId, id),
          filenameFallback,
          mentionUserIds,
        );

        const newBody =
          'body' in combined ? String(combined.body) : trimmed || 'attachment';
        const fallbackBody = `* ${newBody}`;

        throwIfAborted(signal);

        await client.sendEvent(roomId, EventType.RoomMessage, {
          ...combined,
          body: fallbackBody,
          'm.new_content': combined,
          'm.relates_to': {
            rel_type: MatrixSdk.RelationType.Replace,
            event_id: resolvedTargetId,
          },
        } as RoomMessageEventContent);
        return;
      }

      if (origMsgtype !== MsgType.Text) {
        throw new Error('Only text messages can be edited in this client');
      }
      if (!trimmed) {
        return;
      }

      let newContentPayload: RoomMessageEventContent;

      if (replyToId?.trim()) {
        const {
          eventId: resolvedReplyTargetId,
          sender: replyTargetSender,
          body: targetBody,
        } = await resolveReplyTargetForSend(client, roomId, replyToId);
        const rich = buildRichReplyMatrixContent(
          replyTargetSender,
          targetBody,
          message,
        );
        newContentPayload = mergeMatrixMentionsIntoContent(
          {
            msgtype: MsgType.Text,
            ...rich,
            'm.relates_to': {
              'm.in_reply_to': {
                event_id: resolvedReplyTargetId,
              },
            },
          } as RoomMessageEventContent,
          mentionIds,
        );
      } else {
        newContentPayload = mergeMatrixMentionsIntoContent(
          {
            msgtype: MsgType.Text,
            ...matrixTextEventContentWithOptionalFormatting(message),
          } as RoomMessageEventContent,
          mentionIds,
        );
      }

      const newBody =
        'body' in newContentPayload ? newContentPayload.body : message;
      const fallbackBody = `* ${newBody}`;

      await client.sendEvent(roomId, EventType.RoomMessage, {
        ...newContentPayload,
        body: fallbackBody,
        'm.new_content': newContentPayload,
        'm.relates_to': {
          rel_type: MatrixSdk.RelationType.Replace,
          event_id: resolvedTargetId,
        },
      } as RoomMessageEventContent);
    },
    [client],
  );

  const redactRoomEvent = React.useCallback(
    async ({ roomId, eventId }: RedactRoomEventInput) => {
      if (!client) {
        throw new Error('Client should be specified');
      }
      if (!roomId?.trim() || !eventId?.trim()) {
        return;
      }
      const room = client.getRoom(roomId);
      if (!room) {
        throw new Error('Room not found');
      }
      const ev =
        room.findEventById(eventId) ??
        (typeof room.getPendingEvent === 'function'
          ? room.getPendingEvent(eventId)
          : null);
      if (!ev) {
        throw new Error('Message not found');
      }
      const uid = client.getUserId();
      const sender = ev.getSender();
      if (!uid || !sender || sender !== uid) {
        throw new Error('Cannot redact events you do not own');
      }
      await client.redactEvent(roomId, eventId);
    },
    [client],
  );
  const getPinnedMessageIds = React.useCallback(
    (roomId: string): string[] => {
      if (!client) {
        throw new Error('Client should be specified');
      }

      const room = client.getRoom(roomId);
      if (!room) {
        throw new Error('Room not found');
      }

      const state = room
        .getLiveTimeline()
        .getState(MatrixSdk.EventTimeline.FORWARDS);

      if (!state) {
        return [];
      }

      const pinnedEvent = state.getStateEvents(EventType.RoomPinnedEvents, '');
      return pinnedEvent?.getContent()?.pinned ?? [];
    },
    [client],
  );

  const getRoomMessages = React.useCallback(
    (roomId: string, limit?: number): Message[] | null => {
      if (!client) {
        throw new Error('Client should be specified');
      }

      const room = client.getRoom(roomId);
      if (!room) {
        throw new Error('Room not found');
      }

      const pinned = getPinnedMessageIds(roomId);
      const uid = client.getUserId();
      const isShownMessage = (event: MatrixSdk.MatrixEvent) =>
        event.getType() === EventType.RoomMessage &&
        !isHiddenHumanChatRoomMessage(event) &&
        !isScreenshareTakeoverEvent(event) &&
        !isRedactedRoomMessageEvent(event) &&
        Boolean(event.getId()) &&
        Boolean(event.getSender()) &&
        getMessageReplaceTargetEventId(event) == null;
      const timeline = room.getLiveTimeline().getEvents();
      // A switch only needs the tail. Walking a fully paged timeline here
      // blocked the click for seconds before the new thread could paint.
      let events: MatrixSdk.MatrixEvent[];
      if (limit != null && limit > 0) {
        const picked: MatrixSdk.MatrixEvent[] = [];
        for (
          let index = timeline.length - 1;
          index >= 0 && picked.length < limit;
          index -= 1
        ) {
          const event = timeline[index];
          if (!event || !isShownMessage(event)) continue;
          picked.push(event);
        }
        events = picked.reverse();
      } else {
        events = timeline.filter(isShownMessage);
      }
      return events.map((event) => {
        const base = messageFromRoomMessageEvent(
          client,
          roomId,
          event,
          pinned.includes(event.getId()!),
        );
        return attachReactionsToMessage(room, base, uid);
      });
    },
    [client, getPinnedMessageIds],
  );

  const loadRoomHistory = React.useCallback(
    async (
      roomId: string,
      options?: { pageSize?: number; maxBatches?: number; force?: boolean },
    ): Promise<LoadRoomHistoryResult> => {
      if (!client) {
        throw new Error('Client should be specified');
      }
      const room = client.getRoom(roomId);
      if (!room) {
        throw new Error('Room not found');
      }

      if (options?.force) {
        roomHistoryExhaustedRef.current.delete(roomId);
      } else if (roomHistoryExhaustedRef.current.has(roomId)) {
        return { hasMoreOlder: false, addedEvents: 0 };
      }

      const existingLoad = roomHistoryLoadRef.current.get(roomId);
      if (existingLoad) {
        return existingLoad;
      }

      const pageSize = Math.max(10, options?.pageSize ?? 50);
      const maxBatches = Math.max(1, options?.maxBatches ?? 10);
      const loadPromise = (async (): Promise<LoadRoomHistoryResult> => {
        const liveEvents = room.getLiveTimeline().getEvents();
        const hasVisibleMessage = liveEvents.some(
          (event) => event.getType() === EventType.RoomMessage,
        );
        // A null pagination token means "already at the start" only after the
        // timeline has arrived. No events at all means /sync has not delivered
        // this room yet — keep it retryable instead of painting a new conversation.
        // State events with no messages means the room really is empty.
        if (
          !hasVisibleMessage &&
          liveEvents.length === 0 &&
          room.oldState?.paginationToken == null
        ) {
          return { hasMoreOlder: true, addedEvents: 0 };
        }
        let addedEvents = 0;
        let hasMoreOlder = true;

        for (let i = 0; i < maxBatches; i++) {
          if (i > 0) {
            await delay(MATRIX_SCROLLBACK_STAGGER_MS);
          }
          const beforeCount = room.getLiveTimeline().getEvents().length;
          let scrollbackSucceeded = false;
          for (
            let attempt = 0;
            attempt < MATRIX_SCROLLBACK_RATE_LIMIT_MAX_ATTEMPTS;
            attempt += 1
          ) {
            try {
              await client.scrollback(room, pageSize);
              scrollbackSucceeded = true;
              break;
            } catch (error) {
              if (isMatrixRateLimitedError(error)) {
                if (attempt >= MATRIX_SCROLLBACK_RATE_LIMIT_MAX_ATTEMPTS - 1) {
                  console.warn(
                    '[MatrixProvider] Paused room history scrollback after rate limit (will retry later):',
                    error,
                  );
                  return { hasMoreOlder: true, addedEvents };
                }
                await delay(matrixRateLimitBackoffMs(error, attempt));
                continue;
              }
              console.warn(
                '[MatrixProvider] Failed while loading room history:',
                error,
              );
              return { hasMoreOlder: true, addedEvents };
            }
          }
          if (!scrollbackSucceeded) {
            return { hasMoreOlder: true, addedEvents };
          }
          let afterCount = room.getLiveTimeline().getEvents().length;
          // A room joined moments ago can still have an empty live timeline
          // here — the initial /sync for it may not have landed yet, so
          // scrollback has no pagination token to work from and silently
          // no-ops. That looks identical to "genuinely no history," so on
          // the very first batch only, give /sync one bounded chance to
          // catch up before concluding there's nothing older. This is a
          // narrow race guard, not a substitute for the real fix (the panel
          // no longer hides the load-older affordance just because zero
          // messages painted yet).
          if (i === 0 && beforeCount === 0 && afterCount === 0) {
            await delay(MATRIX_SCROLLBACK_STAGGER_MS);
            await client.scrollback(room, pageSize).catch(() => undefined);
            afterCount = room.getLiveTimeline().getEvents().length;
          }
          if (afterCount <= beforeCount) {
            hasMoreOlder = false;
            break;
          }
          addedEvents += afterCount - beforeCount;
        }

        if (!hasMoreOlder) {
          roomHistoryExhaustedRef.current.add(roomId);
        } else {
          roomHistoryExhaustedRef.current.delete(roomId);
        }

        return { hasMoreOlder, addedEvents };
      })();

      roomHistoryLoadRef.current.set(roomId, loadPromise);
      try {
        return await loadPromise;
      } finally {
        roomHistoryLoadRef.current.delete(roomId);
      }
    },
    [client],
  );

  const togglePinnedMessage = React.useCallback(
    async (roomId: string, messageId: string) => {
      if (!client) {
        throw new Error('Client should be specified');
      }

      const room = client.getRoom(roomId);
      if (!room) {
        throw new Error('Room not found');
      }

      try {
        const pinnedInitial = getPinnedMessageIds(roomId);
        const pinned = pinnedInitial.includes(messageId)
          ? pinnedInitial.filter((pinnedId: string) => pinnedId !== messageId)
          : [...pinnedInitial, messageId];
        await client.sendStateEvent(roomId, EventType.RoomPinnedEvents, {
          pinned,
        });
      } catch (error) {
        console.error('Cannot update pinned message:', error);
      }
    },
    [client],
  );

  const getRoomMembers = React.useCallback(
    async (roomId: string): Promise<ChatMember[]> => {
      if (!client) {
        throw new Error('Client should be specified');
      }

      const room = client.getRoom(roomId);
      const members = room ? room.getJoinedMembers() : null;
      if (!members?.length) return [];
      if (roomMemberPresenceReadsPaused()) {
        return members.map((member) => ({
          userId: member.userId,
          presence: false,
        }));
      }

      const readMember = async (member: {
        userId: string;
      }): Promise<ChatMember> => {
        try {
          const status = await client.getPresence(member.userId);
          /** `currently_active` is often unset; `presence: online` means the user is connected. */
          const online =
            status.presence === 'online' || Boolean(status.currently_active);
          return { userId: member.userId, presence: online };
        } catch (error) {
          if (isMatrixHttpUnauthorized(error)) {
            throw error;
          }
          return { userId: member.userId, presence: false };
        }
      };

      const [head, ...tail] = members;
      if (!head) return [];
      let presenceUnauthorized = false;
      let headMember: ChatMember;
      try {
        headMember = await readMember(head);
      } catch {
        presenceUnauthorized = true;
        pauseRoomMemberPresenceReads();
        headMember = { userId: head.userId, presence: false };
      }
      if (presenceUnauthorized) {
        return [
          headMember,
          ...tail.map((member) => ({
            userId: member.userId,
            presence: false,
          })),
        ];
      }
      const rest = await Promise.all(
        tail.map(async (member) => {
          try {
            return await readMember(member);
          } catch {
            pauseRoomMemberPresenceReads();
            return { userId: member.userId, presence: false };
          }
        }),
      );
      return [headMember, ...rest];
    },
    [client],
  );

  const joinRoom = React.useCallback(
    async (roomIdOrAlias: string): Promise<string> => {
      if (!client) {
        throw new Error('Client should be specified');
      }

      const alreadyJoinedId = alreadyJoinedRoomId(client, roomIdOrAlias);
      if (alreadyJoinedId) {
        // Call permissions are not needed to show the thread. A failed state
        // write used to fail the whole open, which a refresh then "fixed".
        void ensureRoomCallPowerLevels(client, alreadyJoinedId).catch(
          (error) => {
            console.warn('Cannot ensure Matrix call power levels:', error);
          },
        );
        return alreadyJoinedId;
      }

      try {
        // Get the AS to invite+puppet-accept us first (#2428) — required for bot-owned
        // invite-only rooms; a no-op/soft-fail on legacy open-join rooms, where the plain
        // `client.joinRoom` call below still works on its own.
        const authToken = await readAuthToken();
        if (authToken) {
          const { reason } = await ensureMemberJoinedRoomAction(
            { roomId: roomIdOrAlias },
            { authToken },
          );
          if (reason === 'members_only') {
            throw new MatrixRoomMembersOnlyError();
          }
        }
        const joined = await client.joinRoom(roomIdOrAlias);
        const resolvedId = joined.roomId;
        void ensureRoomCallPowerLevels(client, resolvedId).catch((error) => {
          console.warn('Cannot ensure Matrix call power levels:', error);
        });
        // The store can lag the join by a moment. Don't hold the thread open
        // for the old 10s poll, and don't report that lag as a failed join.
        for (let i = 0; i < 20; i++) {
          if (client.getRoom(resolvedId)) return resolvedId;
          await new Promise((r) => setTimeout(r, 50));
        }
        return alreadyJoinedRoomId(client, resolvedId) ?? resolvedId;
      } catch (error) {
        const recovered = alreadyJoinedRoomId(client, roomIdOrAlias);
        if (recovered) return recovered;
        console.warn('Cannot join to room:', error);
        throw error;
      }
    },
    [client],
  );

  const unregisterRoomListener = React.useCallback(
    (roomId: string) => {
      if (!client) {
        console.warn('Matrix client is not initialized');
        return;
      }
      type Records = RoomMessageListenerRecord[];
      const { found, rest } = registeredRoomListenersRef.current.reduce(
        (acc, item) => {
          if (item.roomId === roomId) {
            acc.found.push(item);
          } else {
            acc.rest.push(item);
          }
          return acc;
        },
        { found: [] as Records, rest: [] as Records },
      );
      for (const item of found) {
        if (item) {
          client.removeListener(RoomEvent.Timeline, item.listener);
        }
      }
      registeredRoomListenersRef.current = rest;
      setRegisteredRoomListeners(rest);
    },
    [client],
  );

  const markRoomRead = React.useCallback(
    async (roomId: string, eventId: string) => {
      if (!client) {
        throw new Error('Client should be specified');
      }
      const room = client.getRoom(roomId);
      if (!room) {
        throw new Error('Room not found');
      }
      // Prefer setRoomReadMarkers so the SDK applies local receipt echo;
      // setRoomReadMarkersHttpRequest alone leaves unread badges stale until sync.
      const event = room.findEventById(eventId) ?? undefined;
      await client.setRoomReadMarkers(roomId, eventId, event);
    },
    [client],
  );

  const registerRoomListener = React.useCallback(
    (
      roomId: string,
      messageListener: RoomMessageListener,
      messagePinnedListener: RoomMessagePinnedListener,
    ) => {
      if (!client) {
        console.warn('Matrix client is not initialized');
        return;
      }
      unregisterRoomListener(roomId);
      const eventListener: MatrixEventListener = async (
        event: MatrixSdk.MatrixEvent,
        _timelineRoom?: MatrixSdk.Room | null,
        toStartOfTimeline?: boolean,
      ) => {
        // Scrollback emits the older timeline with this flag. Painting those
        // one by one is what made a conversation switch hitch for seconds.
        if (toStartOfTimeline) return;
        if (event.getRoomId() !== roomId) {
          return;
        }
        const type = event.getType();
        /**
         * `RoomEvent.Timeline` fires for **every** persisted event in the room during
         * incremental sync (membership, typing, power levels, …). Human chat only cares
         * about a handful — skipping early avoids heavy `findEventById` / reaction work
         * per event and stops React from saturating on large backfills.
         */
        if (
          type !== MatrixSdk.EventType.RoomMessage &&
          type !== MatrixSdk.EventType.RoomPinnedEvents &&
          type !== MatrixSdk.EventType.Reaction &&
          type !== MatrixSdk.EventType.RoomRedaction
        ) {
          return;
        }
        const room = client.getRoom(roomId);

        if (type === EventType.RoomMessage) {
          if (isHiddenHumanChatRoomMessage(event)) {
            return;
          }
          if (isScreenshareTakeoverEvent(event)) {
            return;
          }
          if (isRedactedRoomMessageEvent(event)) {
            const id = event.getId();
            if (id) {
              await messageListener({
                id,
                sender: event.getSender() ?? '',
                content: '',
                timestamp: new Date(event.getTs()),
                redacted: true,
              });
            }
            return;
          }
          const replaceTargetId = getMessageReplaceTargetEventId(event);
          if (replaceTargetId && room) {
            const targetEv =
              room.findEventById(replaceTargetId) ??
              (typeof room.getPendingEvent === 'function'
                ? room.getPendingEvent(replaceTargetId)
                : null);
            if (!targetEv || targetEv.getType() !== EventType.RoomMessage) {
              return;
            }
            const pinnedIds = getPinnedMessageIds(roomId);
            const targetEventId = targetEv.getId();
            const targetSender = targetEv.getSender();
            if (!targetEventId || !targetSender) return;
            targetEv.makeReplaced(event);
            let message = messageFromRoomMessageEvent(
              client,
              roomId,
              targetEv,
              pinnedIds.includes(targetEventId),
            );
            message = attachReactionsToMessage(
              room,
              message,
              client.getUserId(),
            );
            await messageListener(message);
            return;
          }

          const eventId = event.getId();
          const sender = event.getSender();
          if (!eventId || !sender) return;
          const pinnedIds = room ? getPinnedMessageIds(roomId) : [];
          let message = messageFromRoomMessageEvent(
            client,
            roomId,
            event,
            pinnedIds.includes(eventId),
          );
          if (room) {
            message = attachReactionsToMessage(
              room,
              message,
              client.getUserId(),
            );
          }
          await messageListener(message);
        } else if (type === EventType.RoomPinnedEvents) {
          const pinned = event.getContent().pinned;
          await messagePinnedListener(pinned);
        } else if (type === EventType.Reaction) {
          const targetId = event.getWireContent()?.['m.relates_to']?.[
            'event_id'
          ] as string | undefined;
          if (!targetId || !room) return;
          const targetEv = room.findEventById(targetId);
          if (!targetEv || targetEv.getType() !== EventType.RoomMessage) {
            return;
          }
          if (isHiddenHumanChatRoomMessage(targetEv)) {
            return;
          }
          const pinnedIds = getPinnedMessageIds(roomId);
          const eventId = targetEv.getId();
          const targetSender = targetEv.getSender();
          if (!eventId || !targetSender) return;
          let message = messageFromRoomMessageEvent(
            client,
            roomId,
            targetEv,
            pinnedIds.includes(eventId),
          );
          message = attachReactionsToMessage(room, message, client.getUserId());
          await messageListener(message);
        } else if (type === EventType.RoomRedaction) {
          const redacts =
            (event.getAssociatedId() as string | undefined) ??
            (event.getContent()?.redacts as string | undefined);
          if (!redacts || !room) return;
          const redacted = room.findEventById(redacts);
          if (!redacted) return;
          if (redacted.getType() === EventType.Reaction) {
            const targetId = redacted.getWireContent()?.['m.relates_to']?.[
              'event_id'
            ] as string | undefined;
            if (!targetId) return;
            const targetEv = room.findEventById(targetId);
            if (!targetEv || targetEv.getType() !== EventType.RoomMessage) {
              return;
            }
            if (isHiddenHumanChatRoomMessage(targetEv)) {
              return;
            }
            const pinnedIds = getPinnedMessageIds(roomId);
            const tevId = targetEv.getId();
            const tevSender = targetEv.getSender();
            if (!tevId || !tevSender) return;
            let message = messageFromRoomMessageEvent(
              client,
              roomId,
              targetEv,
              pinnedIds.includes(tevId),
            );
            message = attachReactionsToMessage(
              room,
              message,
              client.getUserId(),
            );
            await messageListener(message);
          } else if (redacted.getType() === EventType.RoomMessage) {
            const replaceTargetId = getMessageReplaceTargetEventId(redacted);

            if (replaceTargetId) {
              const targetEv =
                room.findEventById(replaceTargetId) ??
                (typeof room.getPendingEvent === 'function'
                  ? room.getPendingEvent(replaceTargetId)
                  : null);
              if (!targetEv || targetEv.getType() !== EventType.RoomMessage) {
                return;
              }
              const pinnedIds = getPinnedMessageIds(roomId);
              const targetEventId = targetEv.getId();
              const targetSender = targetEv.getSender();
              if (!targetEventId || !targetSender) return;
              targetEv.makeReplaced(undefined);
              let message = messageFromRoomMessageEvent(
                client,
                roomId,
                targetEv,
                pinnedIds.includes(targetEventId),
              );
              message = attachReactionsToMessage(
                room,
                message,
                client.getUserId(),
              );
              await messageListener(message);
              return;
            }

            const mid = redacted.getId();
            if (!mid) return;
            // A redaction of the message itself must remove the row. Re-sending
            // its body puts the deleted text back on the open thread.
            await messageListener({
              id: mid,
              sender: redacted.getSender() ?? '',
              content: '',
              timestamp: new Date(redacted.getTs()),
              redacted: true,
            });
          }
        }
      };
      client.addListener(RoomEvent.Timeline, eventListener);
      const newRecord = { roomId, listener: eventListener };
      registeredRoomListenersRef.current = [
        ...registeredRoomListenersRef.current,
        newRecord,
      ];
      setRegisteredRoomListeners([...registeredRoomListenersRef.current]);
    },
    [client, unregisterRoomListener, getPinnedMessageIds],
  );

  const isConnecting =
    isMatrixTokenLoading ||
    Boolean(matrixToken && !isMatrixAvailable && !clientInitFailed) ||
    connectionStatus === 'reconnecting';

  const value: MatrixContextType = {
    client,
    isMatrixAvailable,
    isAuthenticated,
    isConnecting,
    connectionStatus,
    retryMatrixConnection,
    connectionRetryFailed,
    createRoom,
    ensureDirectRoom,
    ensureRoomMembers,
    ensureNetworkRoom,
    ensureEcosystemRoom,
    ensurePublicRoom,
    sendMessage,
    editRoomMessage,
    redactRoomEvent,
    toggleReaction,
    getRoomMessages,
    loadRoomHistory,
    getPinnedMessageIds,
    togglePinnedMessage,
    getRoomMembers,
    joinRoom,
    registerRoomListener,
    unregisterRoomListener,
    registeredRoomListeners,
    markRoomRead,
    refreshSession,
    sessionRefreshFailedDuringCall,
  };
  React.useEffect(() => {
    publishMatrixValue(value);
  });
  if (headless) return null;
  return children;
};

export { useMatrix } from './matrix-context';

export const RoomEvent = MatrixSdk.RoomEvent;
export const EventType = MatrixSdk.EventType;
export const MsgType = MatrixSdk.MsgType;
export const RoomPreset = MatrixSdk.Preset;
