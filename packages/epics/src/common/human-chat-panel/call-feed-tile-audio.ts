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

/** A sink entry that may be waiting for its participant: `feed` null = source cleared. */
export type RetainedCallAudioSinkEntry<F> = {
  key: string;
  feed: F | null;
  isShare: boolean;
  /** When the feed went away (ms); null while it is there. */
  goneSince: number | null;
};

/**
 * Keeps the sink of a participant who left (same `identity:purpose`) for `graceMs` with its
 * source cleared, so a return within the grace binds to the same `<audio>`. Order is stable:
 * known keys keep their place, new ones are appended. Pure, clock injected.
 */
export function retainRemoteCallAudioSinkEntries<F>(
  prev: readonly RetainedCallAudioSinkEntry<F>[],
  current: readonly RemoteCallAudioSinkEntry<F>[],
  now: number,
  graceMs: number,
): RetainedCallAudioSinkEntry<F>[] {
  const byKey = new Map(current.map((entry) => [entry.key, entry]));
  const out: RetainedCallAudioSinkEntry<F>[] = [];
  const placed = new Set<string>();
  for (const old of prev) {
    const live = byKey.get(old.key);
    if (live) {
      out.push({ ...live, goneSince: null });
      placed.add(old.key);
      continue;
    }
    const goneSince = old.goneSince ?? now;
    if (now - goneSince > graceMs) continue;
    out.push({ key: old.key, feed: null, isShare: old.isShare, goneSince });
    placed.add(old.key);
  }
  for (const entry of current) {
    if (placed.has(entry.key)) continue;
    out.push({ ...entry, goneSince: null });
  }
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
