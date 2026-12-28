/** Default window when the caller names neither `since` nor `lookbackHours`. */
export const DEFAULT_LOOKBACK_HOURS = 24;
export const MAX_LOOKBACK_HOURS = 168;

export type TimeWindowInput = {
  since?: Date;
  until?: Date;
  lookbackHours?: number;
};

export type TimeWindow = {
  sinceMs: number;
  untilMs: number;
};

/**
 * The half-open time window of a Messages read: messages with `sinceMs <= sentAt <= untilMs`.
 * `lookbackHours` is a convenience for "the last N hours"; `since` is the last-check timestamp.
 * When both are set, the later lower bound wins (the intersection).
 */
export function resolveTimeWindow(
  input: TimeWindowInput,
  nowMs: number,
): TimeWindow {
  const lookbackHours =
    input.lookbackHours ??
    (input.since === undefined ? DEFAULT_LOOKBACK_HOURS : undefined);
  const lookbackSince =
    lookbackHours !== undefined
      ? nowMs - lookbackHours * 60 * 60 * 1000
      : Number.NEGATIVE_INFINITY;
  const sinceMs = Math.max(input.since?.getTime() ?? 0, lookbackSince);
  const untilMs = Math.min(input.until?.getTime() ?? nowMs, nowMs);
  return { sinceMs, untilMs };
}

export function isInWindow(sentAtMs: number, window: TimeWindow): boolean {
  return sentAtMs >= window.sinceMs && sentAtMs <= window.untilMs;
}
