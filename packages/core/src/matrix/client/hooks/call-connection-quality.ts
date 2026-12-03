import {
  ConnectionQuality,
  ConnectionState,
  type Room as LiveKitRoom,
} from 'livekit-client';
import { type CallOwnStatus, sameCallOwnStatus } from './call-own-status';

/**
 * #2799: what the call UI shows about a connection. `excellent`, `good` and `unknown` all read as
 * `ok` (nothing is shown); only `poor` and `lost` are surfaced.
 */
export type CallConnectionLevel = 'ok' | 'poor' | 'lost';

/** Debounced connection levels for a call: the local member and remote participants by sid. */
export type CallConnectionQualityState = {
  local: CallConnectionLevel;
  /** Only participants whose shown level is not `ok`, keyed by LiveKit participant sid. */
  remoteBySid: ReadonlyMap<string, Exclude<CallConnectionLevel, 'ok'>>;
  /**
   * #2863: the member's own status, always shown (good included). Null while there is no call
   * room, so nothing renders outside a call.
   */
  localStatus: CallOwnStatus | null;
};

export const EMPTY_CALL_CONNECTION_QUALITY: CallConnectionQualityState = {
  local: 'ok',
  remoteBySid: new Map(),
  localStatus: null,
};

/**
 * The LiveKit server scores every participant every 5 s and sends only changes
 * (`connectionquality.UpdateInterval`, livekit-server v1.13). A bad level shows after it has
 * lasted `showAfterMs`; a shown level clears after `clearAfterMs` of `ok`, so one good sample
 * between bad ones does not hide and re-show the badge.
 */
export const CALL_CONNECTION_QUALITY_TIMING = {
  showAfterMs: 3_000,
  clearAfterMs: 5_000,
} as const;

export type CallConnectionQualityTiming = {
  showAfterMs: number;
  clearAfterMs: number;
};

export function callConnectionLevelFromQuality(
  quality: ConnectionQuality | string | null | undefined,
): CallConnectionLevel {
  if (quality === ConnectionQuality.Poor) return 'poor';
  if (quality === ConnectionQuality.Lost) return 'lost';
  return 'ok';
}

/**
 * The local quality only changes when the server sends an update, so while our own connection
 * is resuming or restarting it would stay at its last value: those states count as `lost`.
 */
export function localCallConnectionLevel(
  room: Pick<LiveKitRoom, 'state' | 'localParticipant'>,
): CallConnectionLevel {
  if (
    room.state === ConnectionState.Reconnecting ||
    room.state === ConnectionState.SignalReconnecting
  ) {
    return 'lost';
  }
  return callConnectionLevelFromQuality(
    room.localParticipant?.connectionQuality,
  );
}

/** Key for the local member in the raw/debounced maps (LiveKit sids start with `PA_`). */
export const LOCAL_CONNECTION_KEY = '__local__';

/** Current raw levels: the local member plus every remote participant by sid. */
export function readRawCallConnectionLevels(
  room: Pick<LiveKitRoom, 'state' | 'localParticipant' | 'remoteParticipants'>,
): Map<string, CallConnectionLevel> {
  const raw = new Map<string, CallConnectionLevel>();
  raw.set(LOCAL_CONNECTION_KEY, localCallConnectionLevel(room));
  for (const participant of room.remoteParticipants.values()) {
    const sid = participant.sid?.trim();
    if (!sid) continue;
    raw.set(sid, callConnectionLevelFromQuality(participant.connectionQuality));
  }
  return raw;
}

/** Debounce state for one connection. */
export type CallConnectionLevelTrack = {
  /** Level the UI shows. */
  shown: CallConnectionLevel;
  /** Latest raw level, waiting to become `shown`. */
  pending: CallConnectionLevel;
  /** When `pending` was first seen. */
  since: number;
};

function isBad(level: CallConnectionLevel): boolean {
  return level !== 'ok';
}

/**
 * Advances one connection's debounce with the latest raw level at `now`. A new connection starts
 * as `ok`. Bad levels show after `showAfterMs`, `ok` replaces a shown bad level after
 * `clearAfterMs`; once a bad level shows, a move between `poor` and `lost` is immediate.
 * `recheckAt` is when the pending level would become shown (null when nothing is pending).
 */
export function advanceCallConnectionLevel(
  prev: CallConnectionLevelTrack | undefined,
  raw: CallConnectionLevel,
  now: number,
  timing: CallConnectionQualityTiming = CALL_CONNECTION_QUALITY_TIMING,
): { track: CallConnectionLevelTrack; recheckAt: number | null } {
  const base: CallConnectionLevelTrack = prev ?? {
    shown: 'ok',
    pending: 'ok',
    since: now,
  };
  if (raw === base.shown) {
    return { track: { shown: raw, pending: raw, since: now }, recheckAt: null };
  }
  if (isBad(base.shown) && isBad(raw)) {
    return { track: { shown: raw, pending: raw, since: now }, recheckAt: null };
  }
  const since = raw === base.pending ? base.since : now;
  const delay = isBad(raw) ? timing.showAfterMs : timing.clearAfterMs;
  if (now - since >= delay) {
    return { track: { shown: raw, pending: raw, since: now }, recheckAt: null };
  }
  return {
    track: { shown: base.shown, pending: raw, since },
    recheckAt: since + delay,
  };
}

/**
 * Advances every connection with the latest raw levels. Connections missing from `raw` (the
 * participant left, or a full reconnect replaced the sids) are dropped at once.
 */
export function advanceCallConnectionLevels(
  prev: ReadonlyMap<string, CallConnectionLevelTrack>,
  raw: ReadonlyMap<string, CallConnectionLevel>,
  now: number,
  timing: CallConnectionQualityTiming = CALL_CONNECTION_QUALITY_TIMING,
): {
  tracks: Map<string, CallConnectionLevelTrack>;
  recheckAt: number | null;
} {
  const tracks = new Map<string, CallConnectionLevelTrack>();
  let recheckAt: number | null = null;
  for (const [key, level] of raw) {
    const next = advanceCallConnectionLevel(prev.get(key), level, now, timing);
    tracks.set(key, next.track);
    if (
      next.recheckAt != null &&
      (recheckAt == null || next.recheckAt < recheckAt)
    ) {
      recheckAt = next.recheckAt;
    }
  }
  return { tracks, recheckAt };
}

/** Shown levels for the UI from the debounce tracks. */
export function callConnectionQualityStateFromTracks(
  tracks: ReadonlyMap<string, CallConnectionLevelTrack>,
  localStatus: CallOwnStatus | null = null,
): CallConnectionQualityState {
  const remoteBySid = new Map<string, Exclude<CallConnectionLevel, 'ok'>>();
  let local: CallConnectionLevel = 'ok';
  for (const [key, track] of tracks) {
    if (key === LOCAL_CONNECTION_KEY) {
      local = track.shown;
      continue;
    }
    if (track.shown !== 'ok') remoteBySid.set(key, track.shown);
  }
  return { local, remoteBySid, localStatus };
}

export function sameCallConnectionQualityState(
  a: CallConnectionQualityState,
  b: CallConnectionQualityState,
): boolean {
  if (a.local !== b.local) return false;
  if (!sameCallOwnStatus(a.localStatus, b.localStatus)) return false;
  if (a.remoteBySid.size !== b.remoteBySid.size) return false;
  for (const [sid, level] of a.remoteBySid) {
    if (b.remoteBySid.get(sid) !== level) return false;
  }
  return true;
}
