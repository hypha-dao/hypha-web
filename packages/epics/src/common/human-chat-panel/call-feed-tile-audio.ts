import type { CallFeed } from 'matrix-js-sdk/lib/webrtc/callFeed';
import { feedIdentity } from './call-feed-key';

export type CallFeedMutedBadgeInput = {
  isLocal: boolean;
  isShare: boolean;
  isMicrophoneMuted?: boolean;
  feedAudioMuted: boolean;
  /** Matrix reports muted when a userMedia feed has zero audio tracks (video-only). */
  hasAudioTrack?: boolean;
};

/**
 * iPad/WebKit can mismatch `deviceId`, so `CallFeed.isLocal()` is false for self.
 * Prefer Matrix user id match when deciding local tile chrome.
 */
export function isLocalCallFeedForTile(
  feed: Pick<CallFeed, 'isLocal' | 'userId'>,
  currentUserId: string | null | undefined,
): boolean {
  if (feed.isLocal()) return true;
  return Boolean(currentUserId && feed.userId === currentUserId);
}

/** Share tiles never show mic-muted; camera tiles use GroupCall mic state for local feeds. */
export function shouldShowCallFeedMutedBadge(
  input: CallFeedMutedBadgeInput,
): boolean {
  if (input.isShare) return false;
  if (input.isLocal && input.isMicrophoneMuted !== undefined) {
    return input.isMicrophoneMuted;
  }
  if (input.hasAudioTrack === false) return false;
  return input.feedAudioMuted;
}

export function feedReportsAudioMutedForTile(
  feed: Pick<CallFeed, 'isLocal' | 'isAudioMuted' | 'userId' | 'stream'>,
  isMicrophoneMuted: boolean | undefined,
  isShare: boolean,
  currentUserId?: string | null,
): boolean {
  const hasAudioTrack = (feed.stream?.getAudioTracks().length ?? 0) > 0;
  return shouldShowCallFeedMutedBadge({
    isLocal: isLocalCallFeedForTile(feed, currentUserId),
    isShare,
    isMicrophoneMuted,
    hasAudioTrack,
    feedAudioMuted: feed.isAudioMuted(),
  });
}

export function shouldMountRemoteCallAudioSink(
  feed: Pick<CallFeed, 'isLocal' | 'stream' | 'userId'>,
  isShare: boolean,
  currentUserId?: string | null,
): boolean {
  if (isLocalCallFeedForTile(feed, currentUserId)) return false;
  if (!isShare) return true;
  return (feed.stream?.getAudioTracks().length ?? 0) > 0;
}

export function formatCallShareTileLabel(
  presenterName: string,
  screenShareLabel: string,
): string {
  const name = presenterName.trim();
  if (!name) return screenShareLabel;
  return `${name} · ${screenShareLabel}`;
}

/** Remote audio sinks always live in the main document body, whatever the dock does. */
export function resolveCallAudioPortalTarget(
  mainDocument: Pick<Document, 'body'>,
): Element {
  return mainDocument.body;
}

export type RemoteCallAudioSinkEntry<F> = {
  /** Stable across layout, active-speaker changes and a reconnect: `identity:purpose`. */
  key: string;
  feed: F;
  isShare: boolean;
};

/** Identity of one remote audio sink; never includes layout, index or reactions. */
export function remoteCallAudioSinkKey(
  feed: Pick<CallFeed, 'userId' | 'purpose'> & { identity?: string },
): string {
  return `${feedIdentity(feed)}:${String(feed.purpose)}`;
}

/**
 * One entry per remote feed that should play audio, in a flat list independent of
 * which tile (if any) currently shows the participant.
 */
export function buildRemoteCallAudioSinkEntries<
  F extends Pick<CallFeed, 'isLocal' | 'stream' | 'userId' | 'purpose'> & {
    identity?: string;
  },
>(
  userMediaFeeds: readonly F[],
  shareFeeds: readonly F[],
  currentUserId?: string | null,
): RemoteCallAudioSinkEntry<F>[] {
  const out: RemoteCallAudioSinkEntry<F>[] = [];
  const seen = new Set<string>();
  const add = (feed: F, isShare: boolean) => {
    if (!shouldMountRemoteCallAudioSink(feed, isShare, currentUserId)) return;
    const key = remoteCallAudioSinkKey(feed);
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ key, feed, isShare });
  };
  for (const feed of userMediaFeeds) add(feed, false);
  for (const feed of shareFeeds) add(feed, true);
  return out;
}

/**
 * Sinks and voice waves rebind on the identity of the audio tracks, not of the stream object
 * (a feed may carry a new `MediaStream` around the same tracks).
 */
export function callAudioStreamSignature(
  stream: Pick<MediaStream, 'getAudioTracks'> | null | undefined,
): string {
  if (!stream) return '';
  return stream
    .getAudioTracks()
    .map((track) => track.id)
    .join('|');
}
