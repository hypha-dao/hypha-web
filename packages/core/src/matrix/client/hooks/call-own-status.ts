import { ConnectionQuality, ConnectionState } from 'livekit-client';

/**
 * #2863: what the member sees about their own connection, always (not only when it is bad).
 * `unknown` is "checking": before the first server score, or right after the browser came back
 * online. Remote participants keep the smaller `CallConnectionLevel` of #2799.
 */
export type CallOwnStatusLevel =
  | 'good'
  | 'weak'
  | 'lost'
  | 'reconnecting'
  | 'unknown';

/**
 * Why the status is not good. #2863 step 1 reads the server score, LiveKit's reconnecting state
 * and the browser's offline event; stats and chat sync join later as more reasons.
 */
export type CallOwnStatusReason =
  | 'scorePoor'
  | 'scoreLost'
  | 'offline'
  | 'reconnecting'
  /** LiveKit gave up reconnecting: the room was connected and is now closed. */
  | 'disconnected';

export type CallOwnStatus = {
  level: CallOwnStatusLevel;
  /** Every active reason, most important first. Empty for `good` and `unknown`. */
  reasons: readonly CallOwnStatusReason[];
};

export const CALL_OWN_STATUS_TIMING = {
  /** A weak or lost server score shows after this long (as #2799). */
  badShowAfterMs: 3_000,
  /** A good score replaces a shown weak or lost status after this long (as #2799). */
  clearAfterMs: 5_000,
  /** LiveKit reconnecting shows after this long, so a quick resume does not flash. */
  reconnectingShowAfterMs: 1_000,
  /** Leaving offline or reconnecting: the event itself is the proof, only a short settle. */
  recoverAfterMs: 1_000,
  /**
   * The server may never send a first score (it sends changes only). After this long connected,
   * "no score yet" reads as good rather than checking for ever. [assumed: tune on real calls]
   */
  unknownGraceMs: 10_000,
} as const;

export type CallOwnStatusTiming = {
  [K in keyof typeof CALL_OWN_STATUS_TIMING]: number;
};

export function isBadCallOwnStatusLevel(level: CallOwnStatusLevel): boolean {
  return level === 'weak' || level === 'lost' || level === 'reconnecting';
}

export type CallOwnStatusInput = {
  roomState: ConnectionState;
  quality: ConnectionQuality | string | null | undefined;
  /** The browser reports no network (`navigator.onLine === false`). */
  offline: boolean;
  /** How long the room has been connected, null while it is not. */
  connectedForMs: number | null;
  /**
   * The room was connected at some point. A closed room after that is a lost call, not the
   * "checking" of a room that is still connecting.
   */
  everConnected?: boolean;
};

const SAME: readonly CallOwnStatusReason[] = [];

/**
 * The status right now, before any debounce. Offline wins (the device cannot reach anything),
 * then LiveKit reconnecting (it explains a lost score), then the server score.
 */
export function readRawCallOwnStatus(
  input: CallOwnStatusInput,
  timing: CallOwnStatusTiming = CALL_OWN_STATUS_TIMING,
): CallOwnStatus {
  const reasons: CallOwnStatusReason[] = [];
  if (input.offline) reasons.push('offline');
  const reconnecting =
    input.roomState === ConnectionState.Reconnecting ||
    input.roomState === ConnectionState.SignalReconnecting;
  if (reconnecting) reasons.push('reconnecting');
  if (input.quality === ConnectionQuality.Lost) reasons.push('scoreLost');
  else if (input.quality === ConnectionQuality.Poor) reasons.push('scorePoor');

  if (input.offline) return { level: 'lost', reasons };
  if (reconnecting) return { level: 'reconnecting', reasons };
  /** A closed room wins over the score it retains (LiveKit keeps the last one), and shows at once. */
  if (input.roomState === ConnectionState.Disconnected && input.everConnected) {
    return { level: 'lost', reasons: [...reasons, 'disconnected'] };
  }
  if (input.quality === ConnectionQuality.Lost) {
    return { level: 'lost', reasons };
  }
  if (input.quality === ConnectionQuality.Poor) {
    return { level: 'weak', reasons };
  }
  if (input.roomState !== ConnectionState.Connected) {
    return { level: 'unknown', reasons: SAME };
  }
  const scored =
    input.quality === ConnectionQuality.Excellent ||
    input.quality === ConnectionQuality.Good;
  if (!scored && (input.connectedForMs ?? 0) < timing.unknownGraceMs) {
    return { level: 'unknown', reasons: SAME };
  }
  return { level: 'good', reasons: SAME };
}

/** Debounce state of the shown status. */
export type CallOwnStatusTrack = {
  shown: CallOwnStatus;
  pending: CallOwnStatus;
  /** When `pending` was first seen. */
  since: number;
};

function hasReason(
  status: CallOwnStatus,
  reason: CallOwnStatusReason,
): boolean {
  return status.reasons.includes(reason);
}

/** How long `to` must hold before it replaces `from` on screen. */
export function callOwnStatusDelayMs(
  from: CallOwnStatus,
  to: CallOwnStatus,
  timing: CallOwnStatusTiming = CALL_OWN_STATUS_TIMING,
): number {
  /** Sure signals, nothing to wait for. */
  if (
    hasReason(to, 'offline') ||
    hasReason(to, 'disconnected') ||
    to.level === 'unknown'
  ) {
    return 0;
  }
  if (to.level === 'good') {
    if (from.level === 'unknown') return 0;
    if (hasReason(from, 'offline') || hasReason(from, 'reconnecting')) {
      return timing.recoverAfterMs;
    }
    return timing.clearAfterMs;
  }
  /** Already showing a problem: moving between problems is immediate (as #2799). */
  if (isBadCallOwnStatusLevel(from.level)) return 0;
  return to.level === 'reconnecting'
    ? timing.reconnectingShowAfterMs
    : timing.badShowAfterMs;
}

function sameReasons(
  a: readonly CallOwnStatusReason[],
  b: readonly CallOwnStatusReason[],
): boolean {
  return a.length === b.length && a.every((reason, i) => reason === b[i]);
}

export function sameCallOwnStatus(
  a: CallOwnStatus | null,
  b: CallOwnStatus | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.level === b.level && sameReasons(a.reasons, b.reasons);
}

/**
 * Advances the debounce with the latest raw status at `now`. The first sample shows at once.
 * While the level holds, the reasons stay live (the list can change without a level change).
 * `recheckAt` is when the pending status would become shown (null when nothing is pending).
 */
export function advanceCallOwnStatus(
  prev: CallOwnStatusTrack | undefined,
  raw: CallOwnStatus,
  now: number,
  timing: CallOwnStatusTiming = CALL_OWN_STATUS_TIMING,
): { track: CallOwnStatusTrack; recheckAt: number | null } {
  if (!prev) {
    return {
      track: { shown: raw, pending: raw, since: now },
      recheckAt: null,
    };
  }
  if (raw.level === prev.shown.level) {
    return {
      track: { shown: raw, pending: raw, since: now },
      recheckAt: null,
    };
  }
  /**
   * The wait keeps running while the pending level stays the same, and also while a problem
   * only changes its kind (poor <-> lost) before it shows: a score flipping between the two
   * faster than the show delay must still show.
   */
  const isScoreProblem = (status: CallOwnStatus) =>
    status.level === 'weak' ||
    (status.level === 'lost' && !hasReason(status, 'offline'));
  /** Only the two score levels share the wait: reconnecting and offline start their own. */
  const stillPendingProblem =
    !isBadCallOwnStatusLevel(prev.shown.level) &&
    isScoreProblem(prev.pending) &&
    isScoreProblem(raw);
  const since =
    raw.level === prev.pending.level || stillPendingProblem ? prev.since : now;
  const delay = callOwnStatusDelayMs(prev.shown, raw, timing);
  if (now - since >= delay) {
    return {
      track: { shown: raw, pending: raw, since: now },
      recheckAt: null,
    };
  }
  return {
    track: { shown: prev.shown, pending: raw, since },
    recheckAt: since + delay,
  };
}
