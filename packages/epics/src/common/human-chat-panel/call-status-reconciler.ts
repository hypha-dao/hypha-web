/**
 * #2857: keeps this device's Attention and Away on its *current* membership event. matrix-js-sdk
 * sends the membership again every hour (and a reload or "Refresh call" does too), and everything
 * annotated to the old event stops counting.
 *
 * Each step looks at what is wanted now and does the one next thing, so a change made while a send
 * is in flight wins. Steps go one at a time, but for taking a hand down, which waits for nothing.
 * A step that fails waits for its own retry while the others go on.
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

/** What a failed step waits under. A send to a newer membership is another step. */
const keyOf = (step: Step) =>
  'redact' in step
    ? step.redact.eventId
    : `${step.send}|${step.membershipEventId}`;

type Retry = {
  kind: CallStatusKind;
  tries: number;
  timer: ReturnType<typeof setTimeout> | null;
};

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
  /**
   * Bumped when a raise, or an Away, ends: what becomes of a send it started must not decide the
   * next one.
   */
  const turns: Record<CallStatusKind, number> = { hand: 0, away: 0 };
  /** The raise whose hand is being sent now. */
  let sendingTurn: number | null = null;
  /** Steps under way, by `keyOf`. */
  const active = new Set<string>();
  /** One of them is a step that goes one at a time (all but taking a hand down). */
  let orderedBusy = false;
  /** Bumped on reset: what the call before still has under way stops counting. */
  let generation = 0;
  /** Steps that failed, by `keyOf`; with a timer, one still waits for its next try. */
  const retries = new Map<string, Retry>();

  const all = () => {
    const map = new Map<string, CallStatusSent>();
    for (const entry of [...deps.getKnown(), ...sent.values()]) {
      if (!gone.has(entry.eventId)) map.set(entry.eventId, entry);
    }
    return map;
  };

  /** Everything still to do, most pressing first. */
  const plan = (): Step[] => {
    const membershipEventId = deps.getMembershipEventId();
    if (!membershipEventId) return [];
    const present = [...all().values()];
    const on = (kind: CallStatusKind) =>
      present.some(
        (entry) =>
          entry.kind === kind &&
          entry.membershipEventId === membershipEventId &&
          !doomed.has(entry.eventId),
      );
    const unwanted = new Map(doomed);
    for (const entry of sent.values()) {
      const wanted =
        entry.kind === 'hand' ? desired.raisedAt !== null : desired.away;
      if (!wanted) unwanted.set(entry.eventId, entry);
    }
    const redactions = (kind: CallStatusKind, current: boolean): Step[] =>
      [...unwanted.values()]
        .filter(
          (entry) =>
            entry.kind === kind &&
            (entry.membershipEventId === membershipEventId) === current,
        )
        .map((entry) => ({ redact: entry }));
    const awayDue = desired.away && !on('away');

    /** The hand others count comes down first. */
    const steps = redactions('hand', true);
    if (awayDue) {
      /**
       * Away before Attention: an away person must never show a yellow hand. So the hand, and
       * taking an earlier Away down, wait for it.
       */
      steps.push({ send: 'away', membershipEventId });
    } else {
      if (desired.raisedAt !== null && !on('hand')) {
        steps.push({ send: 'hand', membershipEventId });
      }
      /** Away after: by now the hand is on the current membership. */
      steps.push(...redactions('away', true));
    }
    /**
     * Last, this device's older memberships (counted at most for the hold) and other devices' (an
     * explicit withdraw).
     */
    steps.push(...redactions('hand', false));
    if (!awayDue) steps.push(...redactions('away', false));
    return steps;
  };

  /** Waits for nothing: taking a hand down depends on no other request. */
  const isFree = (step: Step) =>
    'redact' in step && step.redact.kind === 'hand';

  const nextStep = (): Step | null => {
    const steps = plan();
    const membershipEventId = deps.getMembershipEventId();
    /**
     * A hand going up waits until an earlier one of this membership is down, also while taking it
     * down is being retried.
     */
    const handComingDown = [...doomed.values()].some(
      (entry) =>
        entry.kind === 'hand' && entry.membershipEventId === membershipEventId,
    );
    return (
      steps.find((step) => {
        const key = keyOf(step);
        if (active.has(key) || retries.get(key)?.timer) return false;
        if (isFree(step)) return true;
        if (orderedBusy) return false;
        return !('send' in step && step.send === 'hand' && handComingDown);
      }) ?? null
    );
  };

  const clearRetries = (only?: CallStatusKind) => {
    for (const [key, { kind, timer }] of retries) {
      if (only && kind !== only) continue;
      if (timer !== null) clearTimeout(timer);
      retries.delete(key);
    }
  };

  /** Starts every step that can go now; each one looks again when it ends. */
  const loop = async (): Promise<void> => {
    const started: Promise<void>[] = [];
    for (let step = nextStep(); step; step = nextStep()) {
      started.push(start(step));
    }
    await Promise.all(started);
  };

  const start = async (step: Step): Promise<void> => {
    const mine = generation;
    const key = keyOf(step);
    active.add(key);
    if (!isFree(step)) orderedBusy = true;
    try {
      await perform(step, mine);
      if (mine !== generation) return;
      const retry = retries.get(key);
      if (retry?.timer) clearTimeout(retry.timer);
      retries.delete(key);
    } catch (error) {
      if (mine !== generation) return;
      console.warn('[call-status] could not update Attention or Away', error);
      failed(step, error);
    }
    active.delete(key);
    if (!isFree(step)) orderedBusy = false;
    await loop();
  };

  const perform = async (step: Step, mine: number): Promise<void> => {
    if ('redact' in step) {
      const { eventId } = step.redact;
      /** Marked first: its removal must not read as someone else's. */
      doomed.set(eventId, step.redact);
      deps.onRedacting(eventId);
      await deps.redact(eventId);
      if (mine === generation) forget(eventId);
      return;
    }
    const kind = step.send;
    const raisedAt =
      kind === 'hand' && desired.confirmed
        ? desired.raisedAt ?? undefined
        : undefined;
    const turn = turns[kind];
    if (kind === 'hand') sendingTurn = turn;
    const eventId = await deps
      .send(kind, step.membershipEventId, raisedAt)
      .finally(() => {
        if (mine === generation) sendingTurn = null;
      });
    if (mine !== generation) return;
    const ended = turn !== turns[kind];
    const entry = { kind, eventId, membershipEventId: step.membershipEventId };
    if (removedUnknown.delete(eventId)) {
      if (!ended) {
        desired = without(kind);
        deps.onDesiredChanged();
      }
    } else if (gone.has(eventId)) {
      return;
    } else if (kind === 'hand' && ended) {
      /** Its time is the earlier raise's. An Away has none: it can stand for the next. */
      doomed.set(eventId, entry);
      deps.onRedacting(eventId);
    } else {
      sent.set(eventId, entry);
      deps.onSent(entry);
    }
  };

  /** Puts a step aside until its next try, or for good. */
  const failed = (step: Step, error: unknown) => {
    const key = keyOf(step);
    const tries = (retries.get(key)?.tries ?? 0) + 1;
    if ('redact' in step) {
      const { eventId, membershipEventId } = step.redact;
      /** Another device's (no membership known here) may be what everybody sees. */
      const stale =
        membershipEventId !== '' &&
        membershipEventId !== deps.getMembershipEventId();
      if (isFinalRedactError(error) || (stale && tries >= STALE_REDACT_TRIES)) {
        console.warn('[call-status] gave up taking back', eventId);
        retries.delete(key);
        forget(eventId);
        return;
      }
    }
    const retry: Retry = {
      kind: 'redact' in step ? step.redact.kind : step.send,
      tries,
      timer: null,
    };
    retry.timer = setTimeout(() => {
      retry.timer = null;
      void loop();
    }, RETRY_MS[Math.min(tries, RETRY_MS.length) - 1]);
    retries.set(key, retry);
  };

  /** A new membership or connection: everything waiting for a retry is tried now. */
  const run = (): Promise<void> => {
    clearRetries();
    return loop();
  };

  /**
   * A click tries its own kind now. The other kind keeps its wait: a request that is failing, or
   * hanging, must not go ahead of what was just clicked.
   */
  const clicked = (kind: CallStatusKind) => {
    clearRetries(kind);
    void loop();
  };

  const without = (kind: CallStatusKind): CallStatusDesired => {
    turns[kind] += 1;
    return kind === 'away'
      ? { ...desired, away: false }
      : { ...desired, raisedAt: null, confirmed: false };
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
      clicked('hand');
    },
    withdraw(others: readonly string[] = []) {
      desired = without('hand');
      doom('hand', others);
      clicked('hand');
    },
    setAway(away: boolean, others: readonly string[] = []) {
      desired = away ? { ...desired, away } : without('away');
      if (!away) {
        /** Not announced as going: it stays up until the hand is back (see `plan`). */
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
      clicked('away');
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
      if (sendingTurn !== null && sendingTurn !== turns.hand) return;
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
      void loop();
      return entry.kind;
    },
    reset() {
      generation += 1;
      active.clear();
      orderedBusy = false;
      sendingTurn = null;
      clearRetries();
      desired = NO_CALL_STATUS;
      sent.clear();
      doomed.clear();
      gone.clear();
      removedUnknown.clear();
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
