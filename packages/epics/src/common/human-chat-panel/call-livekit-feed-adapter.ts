'use client';

import { CallFeedEvent } from 'matrix-js-sdk/lib/webrtc/callFeed';
import type { CallFeed } from 'matrix-js-sdk/lib/webrtc/callFeed';
import {
  Room,
  Track,
  ParticipantEvent,
  TrackEvent,
  type LocalParticipant,
  type RemoteParticipant,
  type RemoteTrackPublication,
} from 'livekit-client';
export { feedIdentity } from './call-feed-key';
import { matrixUserIdFromLiveKitParticipant } from '@hypha-platform/core/client';

type FeedListener = () => void;

/**
 * Split mute notifications: a microphone mute must never make a video tile rebind, and a camera
 * mute must not touch audio-only consumers. `CallFeedEvent.MuteStateChanged` is not emitted.
 */
export const CALL_FEED_VIDEO_MUTE_EVENT = 'hypha.call-feed.video-mute';
export const CALL_FEED_AUDIO_MUTE_EVENT = 'hypha.call-feed.audio-mute';

export type CallFeedNotification =
  | CallFeedEvent
  | typeof CALL_FEED_VIDEO_MUTE_EVENT
  | typeof CALL_FEED_AUDIO_MUTE_EVENT;

type FeedParticipant = LocalParticipant | RemoteParticipant;
type FeedTrackSource = Track.Source.Camera | Track.Source.ScreenShare;

const VIDEO_SOURCES: ReadonlySet<Track.Source> = new Set([
  Track.Source.Camera,
  Track.Source.ScreenShare,
]);

/** Sources that belong to one feed: the camera feed owns camera + mic, the share feed its two. */
function ownedSources(source: FeedTrackSource): ReadonlySet<Track.Source> {
  return source === Track.Source.Camera
    ? new Set([Track.Source.Camera, Track.Source.Microphone])
    : new Set([Track.Source.ScreenShare, Track.Source.ScreenShareAudio]);
}

/** LiveKit passes the publication and/or the track; both carry `source`. */
function sourceFromEventArgs(args: unknown[]): Track.Source | undefined {
  for (const arg of args) {
    const source = (arg as { source?: unknown } | null | undefined)?.source;
    if (typeof source === 'string') return source as Track.Source;
  }
  return undefined;
}

/** Participant events with per-source payloads (publication and/or track), typed loosely. */
type LooseEmitter = {
  on(event: string, handler: (...args: unknown[]) => void): unknown;
  off(event: string, handler: (...args: unknown[]) => void): unknown;
};

export class LiveKitAdaptedCallFeed {
  userId: string;
  deviceId: string;
  /** LiveKit identity (`matrixUserId:tabId`): survives a full reconnect, unlike the sid. */
  identity: string;
  purpose: 'user-media' | 'screenshare';
  stream: MediaStream | undefined;
  private streamSignature = '';
  private readonly isLocalFeed: boolean;
  private readonly trackSource: FeedTrackSource;
  private readonly owned: ReadonlySet<Track.Source>;
  private participant: FeedParticipant;
  private readonly listeners = new Map<
    CallFeedNotification,
    Set<FeedListener>
  >();
  private disposers: Array<() => void> = [];
  /** Local tracks listened to for a restart (voice preset, device change). */
  private restartTracks = new Set<LooseEmitter>();

  constructor(options: {
    participant: FeedParticipant;
    trackSource: FeedTrackSource;
    isLocal: boolean;
  }) {
    this.participant = options.participant;
    this.trackSource = options.trackSource;
    this.owned = ownedSources(options.trackSource);
    this.isLocalFeed = options.isLocal;
    this.userId = '';
    this.deviceId = '';
    this.identity = '';
    this.purpose =
      options.trackSource === Track.Source.ScreenShare
        ? 'screenshare'
        : 'user-media';
    this.readParticipantIdentity();
    this.updateStream();
    this.bindParticipantEvents();
    this.syncRestartListeners();
  }

  private readParticipantIdentity(): void {
    this.userId = matrixUserIdFromLiveKitParticipant(this.participant) || '';
    this.deviceId = this.participant.sid?.trim() || '';
    this.identity = this.participant.identity?.trim() || this.userId;
  }

  private collectTracks(): MediaStreamTrack[] {
    const sources =
      this.trackSource === Track.Source.Camera
        ? [Track.Source.Camera, Track.Source.Microphone]
        : [Track.Source.ScreenShare, Track.Source.ScreenShareAudio];
    const tracks: MediaStreamTrack[] = [];
    for (const source of sources) {
      const track =
        this.participant.getTrackPublication(source)?.track?.mediaStreamTrack;
      if (track) tracks.push(track);
    }
    return tracks;
  }

  /**
   * Rebuilds the `MediaStream` only when the set of track ids changed, so consumers that bind on
   * stream identity (voice waves, sinks) keep their audio graph across unrelated events.
   * Returns whether the stream changed.
   */
  private updateStream(): boolean {
    const tracks = this.collectTracks();
    const signature = tracks.map((track) => track.id).join('|');
    if (signature === this.streamSignature && this.stream) return false;
    if (tracks.length === 0) {
      const had = this.stream !== undefined;
      this.stream = undefined;
      this.streamSignature = '';
      return had;
    }
    this.stream = new MediaStream(tracks);
    this.streamSignature = signature;
    return true;
  }

  /** A local restart swaps `mediaStreamTrack` inside the same publication: no participant event. */
  private readonly onTrackRestarted = () => {
    if (this.updateStream()) this.emit(CallFeedEvent.NewStream);
  };

  private syncRestartListeners(): void {
    if (!this.isLocalFeed) return;
    const next = new Set<LooseEmitter>();
    for (const source of this.owned) {
      const track = this.participant.getTrackPublication(source)?.track;
      if (track) next.add(track as unknown as LooseEmitter);
    }
    for (const track of this.restartTracks) {
      if (!next.has(track)) {
        track.off(TrackEvent.Restarted, this.onTrackRestarted);
      }
    }
    for (const track of next) {
      if (!this.restartTracks.has(track)) {
        track.on(TrackEvent.Restarted, this.onTrackRestarted);
      }
    }
    this.restartTracks = next;
  }

  private clearRestartListeners(): void {
    for (const track of this.restartTracks) {
      track.off(TrackEvent.Restarted, this.onTrackRestarted);
    }
    this.restartTracks.clear();
  }

  private bindParticipantEvents(): void {
    const participant = this.participant;
    const onLifecycle = (...args: unknown[]) => {
      const source = sourceFromEventArgs(args);
      if (!source || !this.owned.has(source)) return;
      this.syncRestartListeners();
      if (this.updateStream()) this.emit(CallFeedEvent.NewStream);
      this.emit(
        VIDEO_SOURCES.has(source)
          ? CALL_FEED_VIDEO_MUTE_EVENT
          : CALL_FEED_AUDIO_MUTE_EVENT,
      );
    };
    const onMute = (...args: unknown[]) => {
      const source = sourceFromEventArgs(args);
      if (!source || !this.owned.has(source)) return;
      this.emit(
        VIDEO_SOURCES.has(source)
          ? CALL_FEED_VIDEO_MUTE_EVENT
          : CALL_FEED_AUDIO_MUTE_EVENT,
      );
    };
    const onSpeakingChanged = () => {
      if (this.trackSource !== Track.Source.Camera) return;
      this.emit(CallFeedEvent.Speaking);
    };
    /** Local publishes/unpublishes don't fire TrackSubscribed/TrackUnpublished (those are for remote tracks). */
    const lifecycleEvents = this.isLocalFeed
      ? [
          ParticipantEvent.LocalTrackPublished,
          ParticipantEvent.LocalTrackUnpublished,
        ]
      : [
          ParticipantEvent.TrackSubscribed,
          ParticipantEvent.TrackUnsubscribed,
          ParticipantEvent.TrackUnpublished,
        ];
    const emitter = participant as unknown as LooseEmitter;
    for (const event of lifecycleEvents) emitter.on(event, onLifecycle);
    participant.on(ParticipantEvent.TrackMuted, onMute);
    participant.on(ParticipantEvent.TrackUnmuted, onMute);
    participant.on(ParticipantEvent.IsSpeakingChanged, onSpeakingChanged);
    this.disposers.push(() => {
      for (const event of lifecycleEvents) emitter.off(event, onLifecycle);
      participant.off(ParticipantEvent.TrackMuted, onMute);
      participant.off(ParticipantEvent.TrackUnmuted, onMute);
      participant.off(ParticipantEvent.IsSpeakingChanged, onSpeakingChanged);
    });
  }

  private emit(event: CallFeedNotification): void {
    for (const handler of [...(this.listeners.get(event) ?? [])]) {
      handler();
    }
  }

  /** Same identity, new LiveKit participant object (full reconnect): keep this feed object. */
  rebindParticipant(participant: FeedParticipant): void {
    if (participant === this.participant) return;
    for (const dispose of this.disposers) dispose();
    this.disposers = [];
    this.participant = participant;
    this.readParticipantIdentity();
    this.updateStream();
    this.bindParticipantEvents();
    this.syncRestartListeners();
  }

  /** Quiet re-read (no events: the registry calls this while React renders). */
  syncQuietly(): void {
    this.syncRestartListeners();
    this.updateStream();
  }

  hasParticipant(participant: FeedParticipant): boolean {
    return this.participant === participant;
  }

  isLocal(): boolean {
    return this.isLocalFeed;
  }

  /**
   * Underlying LiveKit `Track` for this feed's source, so callers can use LiveKit's own
   * `track.attach()` instead of the manually-rebuilt `stream` — needed for remote screenshare
   * tiles so `adaptiveStream` can see the rendered element size (#2425).
   */
  getLiveKitTrack(): Track | undefined {
    return this.participant.getTrackPublication(this.trackSource)?.track;
  }

  /**
   * Remote publication for this feed's source (#2742), to read the published layers and apply a
   * viewer quality cap. Undefined for local feeds.
   */
  getRemotePublication(): RemoteTrackPublication | undefined {
    if (this.isLocalFeed) return undefined;
    return this.participant.getTrackPublication(this.trackSource) as
      | RemoteTrackPublication
      | undefined;
  }

  /** Highest resolution the sender publishes for this source (#2427 quality badge). */
  getPublishedDimensions(): Track.Dimensions | undefined {
    return this.participant.getTrackPublication(this.trackSource)?.dimensions;
  }

  isVideoMuted(): boolean {
    const pub = this.participant.getTrackPublication(this.trackSource);
    return !pub?.track || pub.isMuted;
  }

  isAudioMuted(): boolean {
    if (this.trackSource === Track.Source.ScreenShare) {
      const shareAudio = this.participant.getTrackPublication(
        Track.Source.ScreenShareAudio,
      );
      if (shareAudio?.track) return shareAudio.isMuted;
      return true;
    }
    const pub = this.participant.getTrackPublication(Track.Source.Microphone);
    return !pub?.track || pub.isMuted;
  }

  on(event: CallFeedNotification, handler: FeedListener): void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(handler);
  }

  off(event: CallFeedNotification, handler: FeedListener): void {
    this.listeners.get(event)?.delete(handler);
  }

  dispose(): void {
    for (const dispose of this.disposers) dispose();
    this.disposers = [];
    this.clearRestartListeners();
    this.listeners.clear();
  }
}

function asCallFeed(feed: LiveKitAdaptedCallFeed): CallFeed {
  return feed as unknown as CallFeed;
}

export type CallFeedSnapshot = {
  userMediaFeeds: CallFeed[];
  screenshareFeeds: CallFeed[];
};

const EMPTY_SNAPSHOT: CallFeedSnapshot = {
  userMediaFeeds: [],
  screenshareFeeds: [],
};

function sameMembers(a: readonly CallFeed[], b: readonly CallFeed[]): boolean {
  return a.length === b.length && a.every((feed, i) => feed === b[i]);
}

/**
 * Feeds for one LiveKit room, memoized per `identity:source` and reconciled (never rebuilt) when
 * participants or tracks change. A feed object, and its `MediaStream`, stay the same while the
 * participant and its track ids stay the same; feeds are disposed when they leave the room.
 *
 * `reconcile` runs during render, so it never disposes: a feed that left stays in the registry
 * until `flushRemoved` is called after commit with the committed snapshot. A render React throws
 * away therefore cannot dispose a feed the screen still shows.
 */
export class CallFeedRegistry {
  private readonly entries = new Map<string, LiveKitAdaptedCallFeed>();
  private snapshot: CallFeedSnapshot = EMPTY_SNAPSHOT;
  private active = true;
  /** Keys each returned snapshot was built from, and those of the latest reconcile. */
  private readonly keysOf = new WeakMap<
    CallFeedSnapshot,
    ReadonlySet<string>
  >();
  private latestKeys: ReadonlySet<string> = new Set();

  constructor(private readonly room: Room) {}

  get isActive(): boolean {
    return this.active;
  }

  get size(): number {
    return this.entries.size;
  }

  reconcile(): CallFeedSnapshot {
    this.active = true;
    const seen = new Set<string>();
    const userMediaFeeds: CallFeed[] = [];
    const screenshareFeeds: CallFeed[] = [];

    const ensure = (
      participant: FeedParticipant,
      isLocal: boolean,
      trackSource: FeedTrackSource,
    ): LiveKitAdaptedCallFeed => {
      const identity = participant.identity?.trim() || participant.sid || '';
      const key = `${identity}:${trackSource}`;
      seen.add(key);
      const existing = this.entries.get(key);
      if (existing) {
        if (!existing.hasParticipant(participant)) {
          existing.rebindParticipant(participant);
        } else {
          existing.syncQuietly();
        }
        return existing;
      }
      const feed = new LiveKitAdaptedCallFeed({
        participant,
        trackSource,
        isLocal,
      });
      this.entries.set(key, feed);
      return feed;
    };

    const addParticipant = (participant: FeedParticipant, isLocal: boolean) => {
      userMediaFeeds.push(
        asCallFeed(ensure(participant, isLocal, Track.Source.Camera)),
      );
      const sharePub = participant.getTrackPublication(
        Track.Source.ScreenShare,
      );
      if (sharePub?.track) {
        screenshareFeeds.push(
          asCallFeed(ensure(participant, isLocal, Track.Source.ScreenShare)),
        );
      }
    };

    addParticipant(this.room.localParticipant, true);
    for (const participant of this.room.remoteParticipants.values()) {
      addParticipant(participant, false);
    }

    this.latestKeys = seen;
    if (
      !sameMembers(userMediaFeeds, this.snapshot.userMediaFeeds) ||
      !sameMembers(screenshareFeeds, this.snapshot.screenshareFeeds)
    ) {
      this.snapshot = { userMediaFeeds, screenshareFeeds };
    }
    this.keysOf.set(this.snapshot, seen);
    return this.snapshot;
  }

  /**
   * After commit: disposes the feeds that neither the committed snapshot nor the latest reconcile
   * uses (they left the room).
   */
  flushRemoved(committed: CallFeedSnapshot): void {
    const shown = this.keysOf.get(committed);
    for (const [key, feed] of [...this.entries]) {
      if (shown?.has(key) || this.latestKeys.has(key)) continue;
      feed.dispose();
      this.entries.delete(key);
    }
  }

  dispose(): void {
    this.active = false;
    for (const feed of this.entries.values()) feed.dispose();
    this.entries.clear();
    this.snapshot = EMPTY_SNAPSHOT;
  }
}

/**
 * Key an active-speaker report matches against: the Matrix user id, as published by the call
 * hook (it reports per user, so two sessions of one user share the highlight).
 */
export function feedKeyForActive(feed: Pick<CallFeed, 'userId'>): string {
  return feed.userId?.trim() || '';
}

/**
 * Every `CallFeed` handed to the call stage is actually a `LiveKitAdaptedCallFeed` (see
 * `CallFeedRegistry` — the only feed source). Narrow back to it so callers can
 * reach the underlying LiveKit `Track` for `.attach()`.
 */
export function publishedDimensionsFromCallFeed(
  feed: CallFeed,
): { width: number; height: number } | undefined {
  return (feed as unknown as LiveKitAdaptedCallFeed).getPublishedDimensions?.();
}

export function liveKitTrackFromCallFeed(feed: CallFeed): Track | undefined {
  return (feed as unknown as LiveKitAdaptedCallFeed).getLiveKitTrack?.();
}

/** Remote screenshare publication behind a feed (#2742); undefined for local feeds. */
export function remotePublicationFromCallFeed(
  feed: CallFeed,
): RemoteTrackPublication | undefined {
  return (feed as unknown as LiveKitAdaptedCallFeed).getRemotePublication?.();
}

/** Subscribe to the video-mute notification of a feed (camera / share track mute or presence). */
export function onFeedVideoMute(
  feed: CallFeed,
  handler: () => void,
): () => void {
  const adapted = feed as unknown as LiveKitAdaptedCallFeed;
  adapted.on(CALL_FEED_VIDEO_MUTE_EVENT, handler);
  return () => adapted.off(CALL_FEED_VIDEO_MUTE_EVENT, handler);
}

/** Subscribe to the audio-mute notification of a feed (mic / share audio mute or presence). */
export function onFeedAudioMute(
  feed: CallFeed,
  handler: () => void,
): () => void {
  const adapted = feed as unknown as LiveKitAdaptedCallFeed;
  adapted.on(CALL_FEED_AUDIO_MUTE_EVENT, handler);
  return () => adapted.off(CALL_FEED_AUDIO_MUTE_EVENT, handler);
}
