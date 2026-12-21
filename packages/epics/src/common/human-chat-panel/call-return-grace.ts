/**
 * #3043: a call that empties and is back this soon is the same call: the only person in it
 * reloaded. It is not announced again (chime, browser notification, join invitation).
 */
export const CALL_RETURN_GRACE_MS = 30_000;

export function isWithinCallReturnGrace(
  endedAt: number,
  now = Date.now(),
): boolean {
  const age = now - endedAt;
  /** Negative: the clock was set back, so how long ago it was can't be told. */
  return age >= 0 && age < CALL_RETURN_GRACE_MS;
}
