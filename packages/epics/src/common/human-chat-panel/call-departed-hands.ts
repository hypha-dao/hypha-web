import { CALL_RETURN_GRACE_MS } from './call-return-grace';

/**
 * #3043: closing the tab leaves the call, so a reload takes a person out of the line for some
 * seconds. Nothing of that is shown, but for this long they still count as waiting, so the
 * hand of the next person in line is not lowered as if nobody else had one up. Once that time is
 * over, they really left and it is lowered.
 */
export type CallDepartedHands = {
  /** Devices (`userId|deviceId`) holding a place at the last look, whoever is Away left out. */
  waiting: ReadonlySet<string>;
  /** Devices that left the call while holding a place, and until when they count. */
  departed: ReadonlyMap<string, number>;
};

export const NO_DEPARTED_HANDS: CallDepartedHands = {
  waiting: new Set(),
  departed: new Map(),
};

export function hasDepartedHands(
  { departed }: CallDepartedHands,
  now = Date.now(),
): boolean {
  return [...departed.values()].some((until) => until > now);
}

export function nextDepartedHands(
  previous: CallDepartedHands,
  {
    waiting,
    present,
    away,
    now,
  }: {
    waiting: ReadonlySet<string>;
    /** Devices in the call. */
    present: ReadonlySet<string>;
    /** Devices in the call whose person is Away. */
    away: ReadonlySet<string>;
    now: number;
  },
): CallDepartedHands {
  const departed = new Map(
    [...previous.departed].filter(
      ([device, until]) =>
        /** Back in line: from here on their hand itself counts, also when they lower it. */
        until > now && !waiting.has(device) && !away.has(device),
    ),
  );
  for (const device of previous.waiting) {
    /** Still in the call: they lowered it. */
    if (present.has(device)) continue;
    departed.set(device, now + CALL_RETURN_GRACE_MS);
  }
  return { waiting, departed };
}
