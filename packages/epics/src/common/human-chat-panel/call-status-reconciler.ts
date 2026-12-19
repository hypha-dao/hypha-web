/**
 * #2857: keeps this device's Attention and Away on its *current* membership event. matrix-js-sdk
 * sends the membership again every hour (and a reload or "Refresh call" does too), and everything
 * annotated to the old event stops counting.
 *
 * One serialized loop: each step looks at what is wanted now and does the one next thing, so a
 * change made while a send is in flight wins.
 */

export type CallStatusKind = 'hand' | 'away';

export type CallStatusDesired = {
  /** When the hand went up; null while it is down. */
  raisedAt: number | null;
  /** `raisedAt` is the server's time, so it can be sent along with the hand. */
  confirmed: boolean;
  away: boolean;
};

export const NO_CALL_STATUS: CallStatusDesired = {
  raisedAt: null,
  confirmed: false,
  away: false,
};

/** An annotation by this device, on whichever membership it was sent to. */
export type CallStatusSent = {
  kind: CallStatusKind;
  eventId: string;
  membershipEventId: string;
};

export type CallStatusReconcilerDeps = {
  /** This device's current membership event; null while there is none, or nothing can be sent. */
  getMembershipEventId: () => string | null;
  /** This device's annotations known from the room, besides the ones sent from here. */
  getKnown: () => readonly CallStatusSent[];
  send: (
    kind: CallStatusKind,
    membershipEventId: string,
    raisedAt: number | undefined,
  ) => Promise<string>;
  redact: (eventId: string) => Promise<void>;
  /** An annotation landed, or one is being taken back: the display follows. */
  onSent: (sent: CallStatusSent) => void;
  onRedacting: (eventId: string) => void;
  /** What is wanted changed here, not through a call of the hook. */
  onDesiredChanged: () => void;
};

const RETRY_MS = [1_000, 2_000, 5_000, 10_000, 30_000];
/**
 * Tries before giving up on taking back this device's annotation on an older membership: nobody
 * counts it once the 15 s hold is over.
 */
const STALE_REDACT_TRIES = 3;

/** The server will never accept this redaction: already gone, or not ours to take back. */
function isFinalRedactError(error: unknown): boolean {
  const status = (error as { httpStatus?: unknown } | null)?.httpStatus;
  return status === 400 || status === 403 || status === 404;
}

type Step =
  | { redact: CallStatusSent }
  | { send: CallStatusKind; membershipEventId: string };

const kindOf = (step: Step): CallStatusKind =>
  'redact' in step ? step.redact.kind : step.send;

export function createCallStatusReconciler(deps: CallStatusReconcilerDeps) {
  let desired = NO_CALL_STATUS;
  /** Sent from here and not yet taken back. */
  const sent = new Map<string, CallStatusSent>();
  /** To redact, whatever is wanted now: an explicit withdraw also covers other devices. */
  const doomed = new Map<string, CallStatusSent>();
  /** Gone for good: redacted by us or by someone else. */
  const gone = new Set<string>();
  /**
   * Redacted by someone else before this device knew the event was its own (the echo of a send
   * still in flight): when the send returns that id, it was taken back.
   */
  const removedUnknown = new Set<string>();
  /** Bumped when a raise ends: a send it started must not stand for the next raise. */
  let raiseTurn = 0;
  /** The raise whose hand is being sent now. */
  let sendingTurn: number | null = null;
  let running = false;
  /** Bumped on reset: a running loop of the call before stops. */
  let generation = 0;
  let failures = 0;
  /** The last try at the hand failed: Away goes first on the next one, so neither waits forever. */
  let handFailed = false;
  /** Failed redactions, by event id. */
  const redactFailures = new Map<string, number>();
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const all = () => {
    const map = new Map<string, CallStatusSent>();
    for (const entry of [...deps.getKnown(), ...sent.values()]) {
      if (!gone.has(entry.eventId)) map.set(entry.eventId, entry);
    }
    return map;
  };

  const nextStep = (): Step | null => {
    const membershipEventId = deps.getMembershipEventId();
    if (!membershipEventId) return null;
    const present = all();
    const on = (kind: CallStatusKind) =>
      [...present.values()].some(
        (entry) =>
          entry.kind === kind &&
          entry.membershipEventId === membershipEventId &&
          !doomed.has(entry.eventId),
      );
    const isCurrent = (entry: CallStatusSent) =>
      entry.membershipEventId === membershipEventId;
    const unwanted = (kind: CallStatusKind) =>
      [
        ...doomed.values(),
        ...[...sent.values()].filter((entry) =>
          entry.kind === 'hand' ? desired.raisedAt === null : !desired.away,
        ),
      ].filter((entry) => entry.kind === kind);
    const hands = unwanted('hand');
    const aways = unwanted('away');
    const away = aways.find(isCurrent);

    if (handFailed) {
      if (desired.away && !on('away')) {
        return { send: 'away', membershipEventId };
      }
      if (away) return { redact: away };
    }
    /** The hand others count comes down first: nothing else may hold it up. */
    const hand = hands.find(isCurrent);
    if (hand) return { redact: hand };
    /** Away before Attention: an away person must never show a yellow hand. */
    if (desired.away && !on('away')) {
      return { send: 'away', membershipEventId };
    }
    if (desired.raisedAt !== null && !on('hand')) {
      return { send: 'hand', membershipEventId };
    }
    /** Away after: by now the hand is on the current membership. */
    if (away) return { redact: away };
    /**
     * Last, this device's older memberships (counted at most for the hold) and other devices'
     * (an explicit withdraw; nothing of this device waits on them).
     */
    const stale = hands[0] ?? aways[0];
    return stale ? { redact: stale } : null;
  };

  const clearRetry = () => {
    if (retryTimer !== null) clearTimeout(retryTimer);
    retryTimer = null;
  };

  const run = async (): Promise<void> => {
    if (running) return;
    clearRetry();
    running = true;
    const mine = generation;
    let step: Step | null = null;
    try {
      for (step = nextStep(); step; step = nextStep()) {
        if ('redact' in step) {
          const { eventId } = step.redact;
          /** Marked first: its removal must not read as someone else's. */
          doomed.set(eventId, step.redact);
          deps.onRedacting(eventId);
          await deps.redact(eventId);
          if (mine !== generation) return;
          redactFailures.delete(eventId);
          forget(eventId);
        } else {
          const raisedAt =
            step.send === 'hand' && desired.confirmed
              ? desired.raisedAt ?? undefined
              : undefined;
          const turn = raiseTurn;
          if (step.send === 'hand') sendingTurn = turn;
          const eventId = await deps
            .send(step.send, step.membershipEventId, raisedAt)
            .finally(() => {
              if (mine === generation) sendingTurn = null;
            });
          if (mine !== generation) return;
          const withdrawn = step.send === 'hand' && turn !== raiseTurn;
          const entry = {
            kind: step.send,
            eventId,
            membershipEventId: step.membershipEventId,
          };
          if (removedUnknown.delete(eventId)) {
            if (!withdrawn) {
              desired = without(step.send);
              deps.onDesiredChanged();
            }
          } else if (withdrawn && !gone.has(eventId)) {
            doomed.set(eventId, entry);
            deps.onRedacting(eventId);
          } else if (!gone.has(eventId)) {
            sent.set(eventId, entry);
            deps.onSent(entry);
          }
        }
        failures = 0;
        if (kindOf(step) === 'hand') handFailed = false;
      }
    } catch (error) {
      if (mine !== generation) return;
      console.warn('[call-status] could not update Attention or Away', error);
      let wait = RETRY_MS[Math.min(failures, RETRY_MS.length - 1)];
      failures += 1;
      handFailed = step !== null && kindOf(step) === 'hand';
      if (step && 'redact' in step) {
        const { eventId } = step.redact;
        const tries = (redactFailures.get(eventId) ?? 0) + 1;
        redactFailures.set(eventId, tries);
        /** Another device's (no membership known here) may be what everybody sees. */
        const stale =
          step.redact.membershipEventId !== '' &&
          step.redact.membershipEventId !== deps.getMembershipEventId();
        /** Giving up must not hold back the steps after it. */
        if (
          isFinalRedactError(error) ||
          (stale && tries >= STALE_REDACT_TRIES)
        ) {
          console.warn('[call-status] gave up taking back', eventId);
          redactFailures.delete(eventId);
          forget(eventId);
          failures = 0;
          wait = 0;
        }
      }
      clearRetry();
      retryTimer = setTimeout(() => {
        retryTimer = null;
        void run();
      }, wait);
    } finally {
      if (mine === generation) running = false;
    }
  };

  const without = (kind: CallStatusKind): CallStatusDesired => {
    if (kind === 'away') return { ...desired, away: false };
    raiseTurn += 1;
    return { ...desired, raisedAt: null, confirmed: false };
  };

  const forget = (eventId: string) => {
    gone.add(eventId);
    sent.delete(eventId);
    doomed.delete(eventId);
  };

  /** Everything of one kind this device knows of, plus what the caller saw of other devices. */
  const doom = (kind: CallStatusKind, others: readonly string[]) => {
    for (const entry of all().values()) {
      if (entry.kind === kind) doomed.set(entry.eventId, entry);
    }
    /** This device's own are already marked, with their membership. */
    for (const eventId of others) {
      if (!gone.has(eventId) && !doomed.has(eventId)) {
        doomed.set(eventId, { kind, eventId, membershipEventId: '' });
      }
    }
    for (const [eventId, entry] of doomed) {
      if (entry.kind === kind) deps.onRedacting(eventId);
    }
  };

  return {
    getDesired: () => desired,
    /** Being taken back: not shown any more. */
    isGoing: (eventId: string) => doomed.has(eventId) || gone.has(eventId),
    run,
    raise(at: number) {
      desired = { ...desired, raisedAt: at, confirmed: false };
      failures = 0;
      void run();
    },
    withdraw(others: readonly string[] = []) {
      desired = without('hand');
      doom('hand', others);
      failures = 0;
      void run();
    },
    setAway(away: boolean, others: readonly string[] = []) {
      desired = { ...desired, away };
      if (!away) {
        /** Not announced as going: it stays up until the hand is back (see `nextStep`). */
        for (const entry of all().values()) {
          if (entry.kind === 'away') doomed.set(entry.eventId, entry);
        }
        for (const eventId of others) {
          if (!gone.has(eventId) && !doomed.has(eventId)) {
            doomed.set(eventId, {
              kind: 'away',
              eventId,
              membershipEventId: '',
            });
          }
        }
      }
      failures = 0;
      void run();
    },
    /** What a reload or "Refresh call" brings back. */
    restore(saved: CallStatusDesired) {
      desired = saved;
      void run();
    },
    /** The server's time of this device's hand, from its echo. */
    confirmRaisedAt(raisedAt: number) {
      if (desired.raisedAt === null || desired.confirmed) return;
      /** The echo of a raise already withdrawn, not of this one. */
      if (sendingTurn !== null && sendingTurn !== raiseTurn) return;
      desired = { ...desired, raisedAt, confirmed: true };
    },
    /**
     * Someone redacted one of this device's annotations (a withdraw or "I'm back" from another
     * device): don't send it again. Our own redactions are already known and change nothing.
     */
    removedElsewhere(eventId: string): CallStatusKind | null {
      if (gone.has(eventId)) return null;
      const entry =
        sent.get(eventId) ??
        deps.getKnown().find((known) => known.eventId === eventId);
      const ours = doomed.has(eventId);
      forget(eventId);
      /**
       * Whichever membership it was on, and connected or not: a send to a newer membership may be
       * in flight, and it must not bring back what was taken back.
       */
      if (ours) return null;
      if (!entry) {
        removedUnknown.add(eventId);
        return null;
      }
      desired = without(entry.kind);
      void run();
      return entry.kind;
    },
    reset() {
      generation += 1;
      running = false;
      sendingTurn = null;
      failures = 0;
      handFailed = false;
      clearRetry();
      desired = NO_CALL_STATUS;
      sent.clear();
      doomed.clear();
      gone.clear();
      removedUnknown.clear();
      redactFailures.clear();
    },
  };
}

export type CallStatusReconciler = ReturnType<
  typeof createCallStatusReconciler
>;

/** A reload or "Refresh call" brings the status back only this soon after it was last seen. */
export const CALL_STATUS_RESTORE_MS = 2 * 60_000;

const storageKey = (roomId: string, userId: string) =>
  `hypha.call.status:${roomId}:${userId}`;

export function saveCallStatus(
  roomId: string,
  userId: string,
  desired: CallStatusDesired,
): void {
  try {
    const key = storageKey(roomId, userId);
    if (desired.raisedAt === null && !desired.away) {
      sessionStorage.removeItem(key);
    } else {
      sessionStorage.setItem(
        key,
        JSON.stringify({ ...desired, savedAt: Date.now() }),
      );
    }
  } catch {
    /* storage can be blocked: the status then doesn't survive a reload */
  }
}

export function readCallStatus(
  roomId: string,
  userId: string,
): CallStatusDesired | null {
  try {
    const saved = JSON.parse(
      sessionStorage.getItem(storageKey(roomId, userId)) ?? 'null',
    ) as (CallStatusDesired & { savedAt?: number }) | null;
    if (!saved || typeof saved.savedAt !== 'number') return null;
    const age = Date.now() - saved.savedAt;
    /** Negative: the clock was set back, so how old it is can't be told. */
    if (!(age >= 0 && age < CALL_STATUS_RESTORE_MS)) return null;
    const raisedAt =
      typeof saved.raisedAt === 'number' && Number.isFinite(saved.raisedAt)
        ? saved.raisedAt
        : null;
    return {
      raisedAt,
      confirmed: raisedAt !== null && saved.confirmed === true,
      away: saved.away === true,
    };
  } catch {
    return null;
  }
}
