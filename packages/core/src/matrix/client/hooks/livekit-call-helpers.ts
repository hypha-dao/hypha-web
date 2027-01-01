import {
  LogLevel,
  Room,
  RoomEvent,
  setLogLevel,
  Track,
  type AudioCaptureOptions,
  type LocalParticipant,
  type Participant,
  type RemoteParticipant,
} from 'livekit-client';
import { isMatrixCallDebugEnabled } from '../matrix-webrtc-env';
import { liveKitCameraCaptureDefaults } from './call-video-capture-constraints';
import {
  MATRIX_RTC_SESSION_EVENT,
  type MatrixRtcSessionLike,
} from './matrix-rtc-events';

/**
 * The legacy `lk-jwt-service` `/sfu/get` flow (#2456 D1) issues tokens without the
 * `canUpdateOwnMetadata` grant, so `LocalParticipant.setMetadata()` always fails
 * (`SignalRequestError: does not have permission to update own metadata`) — metadata can never
 * actually be populated this way, making it useless as the primary signal. Identity, however, is
 * always reliably `${matrixUserId}:${tabId}` (see `fetchLivekitConnectCredentials`'s `device_id`
 * and `lk-jwt-service`'s legacy identity construction) — a Matrix user id is always `@user:server`
 * (at least one `:`) and `tabId` is a UUID (never contains `:`), so splitting on the *last* `:`
 * reliably recovers it without needing any permission at all.
 */
export function matrixUserIdFromLiveKitIdentity(
  identity: string | null | undefined,
): string | null {
  if (!identity) return null;
  const lastColon = identity.lastIndexOf(':');
  if (lastColon <= 0) return null;
  const candidate = identity.slice(0, lastColon);
  return candidate.startsWith('@') && candidate.includes(':')
    ? candidate
    : null;
}

/**
 * Prefers metadata (works if a future non-legacy token flow grants `canUpdateOwnMetadata`) and
 * falls back to parsing identity (see `matrixUserIdFromLiveKitIdentity`) — the only signal
 * actually available under the current legacy token flow. Cross-system lookups
 * (screenshare-takeover's `target_user_id` matching, roster, speaking indicator, call-feed
 * attribution) read it from here.
 */
export function matrixUserIdFromLiveKitParticipant(
  participant: Pick<Participant, 'metadata' | 'identity'> | null | undefined,
): string | null {
  const raw = participant?.metadata;
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { matrixUserId?: unknown };
      if (typeof parsed.matrixUserId === 'string' && parsed.matrixUserId) {
        return parsed.matrixUserId;
      }
    } catch {
      // fall through to identity parsing
    }
  }
  return matrixUserIdFromLiveKitIdentity(participant?.identity);
}

export function createLiveKitRoom(): Room {
  if (isMatrixCallDebugEnabled()) {
    // Surfaces livekit-client's internal ICE gathering/negotiation trace
    // (candidate additions, SDP offer/answer, connection state) in the
    // console under the "hypha.group_call" filter's neighborhood, useful
    // when diagnosing second-joiner connect failures.
    setLogLevel(LogLevel.debug);
  }
  return new Room({
    // The call hook disconnects on `pagehide` (#3043). The default also does it in `beforeunload`,
    // before the browser's prompt is answered: Cancel would keep the page but drop the call.
    disconnectOnPageLeave: false,
    // Request video at the screen's real pixels (#2742). livekit-client's default density is 1 on
    // screens up to 2x, so a scaled laptop (125-200%) asked for less than it shows and received a
    // smaller layer than its tile needs, e.g. a 720p screenshare in a 1080p-sized window.
    adaptiveStream: { pixelDensity: 'screen' },
    dynacast: true,
    // Phones open the front camera; desktop keeps the browser default (empty).
    videoCaptureDefaults: liveKitCameraCaptureDefaults(),
  });
}

export function readParticipantsFromLiveKitRoom(
  room: Room,
  excludeUserId?: string | null,
): { count: number; inCallUserIds: string[] } {
  const userIdSet = new Set<string>();
  const localId = matrixUserIdFromLiveKitParticipant(room.localParticipant);
  if (localId && localId !== excludeUserId) {
    userIdSet.add(localId);
  }
  for (const participant of room.remoteParticipants.values()) {
    const id = matrixUserIdFromLiveKitParticipant(participant);
    if (!id || id === excludeUserId) continue;
    userIdSet.add(id);
  }
  return { count: userIdSet.size, inCallUserIds: [...userIdSet] };
}

export function readParticipantsFromRtcMemberships(
  memberships: Array<{ sender: string; isExpired(): boolean }>,
  excludeUserId?: string | null,
): { count: number; inCallUserIds: string[] } {
  const userIdSet = new Set<string>();
  for (const membership of memberships) {
    const userId = membership.sender?.trim();
    if (!userId || userId === excludeUserId) continue;
    if (membership.isExpired?.()) continue;
    userIdSet.add(userId);
  }
  return { count: userIdSet.size, inCallUserIds: [...userIdSet] };
}

export function getRemoteScreenshareOwnerFromRoom(
  room: Room | null | undefined,
): { userId: string } | null {
  if (!room) return null;
  for (const participant of room.remoteParticipants.values()) {
    const pub = participant.getTrackPublication(Track.Source.ScreenShare);
    if (pub?.track && !pub.isMuted) {
      const userId = matrixUserIdFromLiveKitParticipant(participant);
      if (userId) return { userId };
    }
  }
  return null;
}

export function isRemoteScreenshareActiveInRoom(
  room: Room | null | undefined,
): boolean {
  return getRemoteScreenshareOwnerFromRoom(room) != null;
}

export function isLocalScreenshareActiveInRoom(
  room: Room | null | undefined,
): boolean {
  if (!room) return false;
  const pub = room.localParticipant.getTrackPublication(
    Track.Source.ScreenShare,
  );
  return Boolean(pub?.track && !pub.isMuted);
}

export function syncLocalMuteStateFromRoom(
  localParticipant: LocalParticipant,
): { micMuted: boolean; cameraMuted: boolean; screensharing: boolean } {
  const micPub = localParticipant.getTrackPublication(Track.Source.Microphone);
  const camPub = localParticipant.getTrackPublication(Track.Source.Camera);
  const sharePub = localParticipant.getTrackPublication(
    Track.Source.ScreenShare,
  );
  return {
    micMuted: !micPub?.track || micPub.isMuted,
    cameraMuted: !camPub?.track || camPub.isMuted,
    screensharing: Boolean(sharePub?.track && !sharePub.isMuted),
  };
}

export function localPreviewStreamFromRoom(
  room: Room | null | undefined,
): MediaStream | null {
  if (!room) return null;
  const tracks: MediaStreamTrack[] = [];
  const cam = room.localParticipant.getTrackPublication(Track.Source.Camera);
  const mic = room.localParticipant.getTrackPublication(
    Track.Source.Microphone,
  );
  const camTrack = cam?.track?.mediaStreamTrack;
  const micTrack = mic?.track?.mediaStreamTrack;
  if (camTrack) tracks.push(camTrack);
  if (micTrack) tracks.push(micTrack);
  if (tracks.length === 0) return null;
  return new MediaStream(tracks);
}

/** Same tracks (by id, any order) in both preview streams, or both absent. */
export function sameLocalPreviewTracks(
  a: Pick<MediaStream, 'getTracks'> | null,
  b: Pick<MediaStream, 'getTracks'> | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const ids = (stream: Pick<MediaStream, 'getTracks'>) =>
    stream
      .getTracks()
      .map((track) => track.id)
      .sort();
  const left = ids(a);
  const right = ids(b);
  return left.length === right.length && left.every((id, i) => id === right[i]);
}

export function activeSpeakerKeyFromRoom(room: Room | null): string | null {
  if (!room) return null;
  const speakers = room.activeSpeakers;
  if (speakers.length === 0) return null;
  return matrixUserIdFromLiveKitParticipant(speakers[0]);
}

/**
 * Debug-only visibility into the connect/negotiate timeline, independent of
 * `attachLiveKitRoomMediaListeners`. Attached before `room.connect()` so it
 * also captures the state transitions that happen during connect itself
 * (join-as-second-participant subscriber negotiation vs. join-as-first
 * publisher-only negotiation).
 */
export function attachLiveKitRtcDebugListeners(
  room: Room,
  context: { roomId: string; kind: 'audio' | 'video' },
): LiveKitRoomListenerCleanup {
  if (!isMatrixCallDebugEnabled()) return () => undefined;
  const t0 =
    typeof performance !== 'undefined' ? performance.now() : Date.now();
  const elapsed = () =>
    Math.round(
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) -
        t0,
    );
  const onConnectionStateChanged = (state: string) => {
    console.info('[hypha.group_call.debug] connectionStateChanged', {
      ...context,
      state,
      elapsedMs: elapsed(),
      remoteParticipants: room.remoteParticipants.size,
    });
  };
  const onSignalReconnecting = () => {
    console.info('[hypha.group_call.debug] signalReconnecting', {
      ...context,
      elapsedMs: elapsed(),
    });
  };
  const onReconnecting = () => {
    console.info('[hypha.group_call.debug] reconnecting', {
      ...context,
      elapsedMs: elapsed(),
    });
  };
  const onReconnected = () => {
    console.info('[hypha.group_call.debug] reconnected', {
      ...context,
      elapsedMs: elapsed(),
    });
  };
  const onDisconnected = (reason?: unknown) => {
    console.info('[hypha.group_call.debug] disconnected', {
      ...context,
      reason,
      elapsedMs: elapsed(),
    });
  };
  const onParticipantConnected = (participant: RemoteParticipant) => {
    console.info('[hypha.group_call.debug] remoteParticipantConnected', {
      ...context,
      remoteIdentity: participant.identity,
      elapsedMs: elapsed(),
    });
  };
  const onTrackSubscribed = () => {
    console.info('[hypha.group_call.debug] trackSubscribed', {
      ...context,
      elapsedMs: elapsed(),
    });
  };
  const onTrackSubscriptionFailed = (trackSid: string) => {
    console.warn('[hypha.group_call.debug] trackSubscriptionFailed', {
      ...context,
      trackSid,
      elapsedMs: elapsed(),
    });
  };
  console.info('[hypha.group_call.debug] listenersAttached', {
    ...context,
    remoteParticipantsAtAttach: room.remoteParticipants.size,
  });
  room.on(RoomEvent.ConnectionStateChanged, onConnectionStateChanged);
  room.on(RoomEvent.SignalReconnecting, onSignalReconnecting);
  room.on(RoomEvent.Reconnecting, onReconnecting);
  room.on(RoomEvent.Reconnected, onReconnected);
  room.on(RoomEvent.Disconnected, onDisconnected);
  room.on(RoomEvent.ParticipantConnected, onParticipantConnected);
  room.on(RoomEvent.TrackSubscribed, onTrackSubscribed);
  room.on(RoomEvent.TrackSubscriptionFailed, onTrackSubscriptionFailed);
  return () => {
    room.off(RoomEvent.ConnectionStateChanged, onConnectionStateChanged);
    room.off(RoomEvent.SignalReconnecting, onSignalReconnecting);
    room.off(RoomEvent.Reconnecting, onReconnecting);
    room.off(RoomEvent.Reconnected, onReconnected);
    room.off(RoomEvent.Disconnected, onDisconnected);
    room.off(RoomEvent.ParticipantConnected, onParticipantConnected);
    room.off(RoomEvent.TrackSubscribed, onTrackSubscribed);
    room.off(RoomEvent.TrackSubscriptionFailed, onTrackSubscriptionFailed);
  };
}

export type LiveKitRoomListenerCleanup = () => void;

export function attachLiveKitRoomMediaListeners(
  room: Room,
  handlers: {
    onMediaChanged: () => void;
    onActiveSpeakersChanged: () => void;
    onDisconnected?: () => void;
    onReconnecting?: () => void;
    onReconnected?: () => void;
  },
): LiveKitRoomListenerCleanup {
  const onTrackOrParticipant = () => handlers.onMediaChanged();
  room.on(RoomEvent.TrackSubscribed, onTrackOrParticipant);
  room.on(RoomEvent.TrackUnsubscribed, onTrackOrParticipant);
  room.on(RoomEvent.TrackMuted, onTrackOrParticipant);
  room.on(RoomEvent.TrackUnmuted, onTrackOrParticipant);
  room.on(RoomEvent.ParticipantConnected, onTrackOrParticipant);
  room.on(RoomEvent.ParticipantDisconnected, onTrackOrParticipant);
  room.on(RoomEvent.LocalTrackPublished, onTrackOrParticipant);
  room.on(RoomEvent.LocalTrackUnpublished, onTrackOrParticipant);
  room.on(RoomEvent.ActiveSpeakersChanged, handlers.onActiveSpeakersChanged);
  if (handlers.onDisconnected) {
    room.on(RoomEvent.Disconnected, handlers.onDisconnected);
  }
  if (handlers.onReconnecting) {
    room.on(RoomEvent.Reconnecting, handlers.onReconnecting);
  }
  if (handlers.onReconnected) {
    room.on(RoomEvent.Reconnected, handlers.onReconnected);
  }
  return () => {
    room.off(RoomEvent.TrackSubscribed, onTrackOrParticipant);
    room.off(RoomEvent.TrackUnsubscribed, onTrackOrParticipant);
    room.off(RoomEvent.TrackMuted, onTrackOrParticipant);
    room.off(RoomEvent.TrackUnmuted, onTrackOrParticipant);
    room.off(RoomEvent.ParticipantConnected, onTrackOrParticipant);
    room.off(RoomEvent.ParticipantDisconnected, onTrackOrParticipant);
    room.off(RoomEvent.LocalTrackPublished, onTrackOrParticipant);
    room.off(RoomEvent.LocalTrackUnpublished, onTrackOrParticipant);
    room.off(RoomEvent.ActiveSpeakersChanged, handlers.onActiveSpeakersChanged);
    if (handlers.onDisconnected) {
      room.off(RoomEvent.Disconnected, handlers.onDisconnected);
    }
    if (handlers.onReconnecting) {
      room.off(RoomEvent.Reconnecting, handlers.onReconnecting);
    }
    if (handlers.onReconnected) {
      room.off(RoomEvent.Reconnected, handlers.onReconnected);
    }
  };
}

export async function waitForRtcSessionJoined(
  session: MatrixRtcSessionLike,
  timeoutMs = 30_000,
): Promise<void> {
  if (session.isJoined()) return;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      session.off(MATRIX_RTC_SESSION_EVENT.JoinStateChanged, onJoin);
      reject(new Error('MatrixRTC session join timed out'));
    }, timeoutMs);
    const onJoin = (joined: unknown) => {
      if (joined !== true) return;
      clearTimeout(timer);
      session.off(MATRIX_RTC_SESSION_EVENT.JoinStateChanged, onJoin);
      resolve();
    };
    session.on(MATRIX_RTC_SESSION_EVENT.JoinStateChanged, onJoin);
  });
}

export function participantHasLiveCamera(
  participant: LocalParticipant | RemoteParticipant,
): boolean {
  const pub = participant.getTrackPublication(Track.Source.Camera);
  return Boolean(pub?.track && !pub.isMuted);
}

export function participantHasLiveMicrophone(
  participant: Pick<
    LocalParticipant | RemoteParticipant,
    'getTrackPublication'
  >,
): boolean {
  const pub = participant.getTrackPublication(Track.Source.Microphone);
  return Boolean(pub?.track && !pub.isMuted);
}

export type MicrophoneRequests = {
  /** What the latest request asked for. */
  wantedMuted: boolean;
  /** Requests still turning the microphone on. */
  starting: Set<Promise<unknown>>;
  /** Mutes LiveKit has not finished. */
  stopping: Set<Promise<unknown>>;
};

export const newMicrophoneRequests = (): MicrophoneRequests => ({
  wantedMuted: false,
  starting: new Set(),
  stopping: new Set(),
});

/** Keeps a request in `pending` until it ends. */
async function tracked<T>(
  pending: Set<Promise<unknown>>,
  request: Promise<T>,
): Promise<T> {
  pending.add(request);
  try {
    return await request;
  } finally {
    pending.delete(request);
  }
}

/**
 * #2857: turns the microphone on or off; the latest request wins. A microphone still starting (a
 * permission prompt left open) can't be muted yet: LiveKit stops waiting for it after 10 s and
 * publishes it live once allowed, so the request that started it mutes it, and the mute waits for
 * that. Resolves to whether the request took effect.
 */
export async function requestMicrophoneMuted(
  participant: Pick<
    LocalParticipant,
    'getTrackPublication' | 'setMicrophoneEnabled'
  >,
  muted: boolean,
  requests: MicrophoneRequests,
  /** Before turning it on: the device list, the saved microphone. */
  prepare: () => Promise<unknown>,
  options?: AudioCaptureOptions,
): Promise<boolean> {
  requests.wantedMuted = muted;
  if (muted) {
    await tracked(requests.stopping, participant.setMicrophoneEnabled(false));
    await Promise.allSettled(requests.starting);
    return !participantHasLiveMicrophone(participant);
  }
  const start = async () => {
    await prepare();
    if (requests.wantedMuted) return false;
    await participant.setMicrophoneEnabled(true, options);
    await Promise.allSettled(requests.stopping);
    if (requests.wantedMuted) {
      await participant.setMicrophoneEnabled(false);
      return false;
    }
    /** An earlier mute landed after this: the person wants it on. */
    const mic = participant.getTrackPublication(Track.Source.Microphone);
    if (mic?.track && mic.isMuted) {
      await participant.setMicrophoneEnabled(true, options);
    }
    /** LiveKit can resolve with nothing published. */
    return participantHasLiveMicrophone(participant);
  };
  return tracked(requests.starting, start());
}

/**
 * #2857: the microphone published already muted. Others see it muted (no track at all would show
 * no mic-off icon) and hear nothing; unmuting later finds this publication and unmutes it.
 */
export async function publishMutedMicrophone(
  lkRoom: Pick<Room, 'localParticipant'>,
  audio: AudioCaptureOptions,
): Promise<void> {
  const [track] = await lkRoom.localParticipant.createTracks({ audio });
  if (!track) return;
  try {
    await track.mute();
    await lkRoom.localParticipant.publishTrack(track, {
      source: Track.Source.Microphone,
    });
  } catch (error) {
    /** Never published, so disconnecting the room would leave the capture running. */
    track.stop();
    throw error;
  }
}
