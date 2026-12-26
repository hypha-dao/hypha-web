import type { CallMembershipRef } from '@hypha-platform/core/client';

/**
 * #2857: when a device's membership event is replaced (matrix-js-sdk sends it again every hour),
 * what was annotated to the old one keeps counting for a moment, until it is sent to the new one.
 * Element never sends again, so theirs drops after this.
 */
export const CALL_STATUS_HOLD_MS = 15_000;

export type CallStatusHold = {
  eventId: string;
  /** Replaced events whose annotations may still count, each until its own time. */
  previous: readonly { eventId: string; until: number }[];
};

/** By `userId|deviceId`. */
export type CallStatusHolds = ReadonlyMap<string, CallStatusHold>;

export const deviceKey = (m: CallMembershipRef) => `${m.userId}|${m.deviceId}`;

/** A device that left the memberships is forgotten; one that stays keeps its replaced events. */
export function nextCallStatusHolds(
  holds: CallStatusHolds,
  memberships: readonly CallMembershipRef[],
  now: number,
): CallStatusHolds {
  const next = new Map<string, CallStatusHold>();
  for (const membership of memberships) {
    const key = deviceKey(membership);
    const hold = holds.get(key);
    if (!hold) {
      next.set(key, {
        eventId: membership.eventId,
        previous: [],
      });
    } else if (hold.eventId === membership.eventId) {
      next.set(key, hold);
    } else {
      next.set(key, {
        eventId: membership.eventId,
        previous: [
          { eventId: hold.eventId, until: now + CALL_STATUS_HOLD_MS },
          ...hold.previous.filter((entry) => entry.until > now),
        ].slice(0, 4),
      });
    }
  }
  return next;
}

/**
 * The annotations that count for a device: those on its current membership, or, for a moment
 * after a replacement and until one arrives there, those on the events before it. `arrived` says
 * whether an event ever had one: taken back there, an older copy must not bring it back.
 */
export function countedCallStatus<T extends { membershipEventId: string }>(
  annotations: readonly T[],
  membership: CallMembershipRef,
  holds: CallStatusHolds,
  now: number,
  arrived: (membershipEventId: string) => boolean = () => false,
): T[] {
  const current = annotations.filter(
    (entry) => entry.membershipEventId === membership.eventId,
  );
  if (current.length > 0 || arrived(membership.eventId)) return current;
  const hold = holds.get(deviceKey(membership));
  if (!hold) return current;
  const newest = hold.previous.findIndex(({ eventId }) => arrived(eventId));
  const held = newest < 0 ? hold.previous : hold.previous.slice(0, newest + 1);
  return annotations.filter((entry) =>
    held.some(
      ({ eventId, until }) =>
        eventId === entry.membershipEventId && until > now,
    ),
  );
}
