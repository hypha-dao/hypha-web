/**
 * #2862: the call's notices, one at a time in one slot under the header, with a queue.
 * Pure state machine: every transition takes `now` (ms), so the rules are testable without
 * timers. `use-call-notice-queue.ts` drives it with the clock; the card and slot render it.
 *
 * Rules (decisions D1, D1a, D1b, D7, D10, D13, D17 of #2862):
 * - One notice is visible; the rest wait. Urgent ones (an error with an action, the recording
 *   card, the raised-hands card) go ahead of the others, first come first served within each group.
 * - A visible notice stays at least `CALL_NOTICE_MIN_STAY_MS` before an urgent one takes its place.
 *   An ordinary one that is waiting simply waits until the visible one leaves.
 * - Information and success fade after `CALL_NOTICE_TRANSIENT_MS`; the recording card after
 *   `CALL_NOTICE_RECORDING_CARD_MS`, as does the raised-hands card (#2857). Warnings and errors stay until closed or withdrawn. A notice
 *   with an action never fades on its own (a required action never disappears by itself).
 * - Information and success that waited longer than their own lifetime are dropped: their moment
 *   has passed, unless they are marked `keepWhileWaiting`. Warnings, errors and the recording card
 *   keep waiting.
 * - A new state of the same notice (same `id`, other severity or wording) replaces it in the same
 *   slot, not via the queue, once it has been visible `CALL_NOTICE_SWAP_MIN_MS` (no flicker).
 *   Example: "Connection lost. Reconnecting…" -> "Reconnected". Other changes (the action becoming
 *   busy, a fresh callback) apply at once and keep the timing.
 * - Every notice can be closed (X). "+N waiting" skips to the next one: a skipped notice with an
 *   action goes back to the end of the queue, any other is gone.
 * - A notice that was closed, skipped or faded is not shown again while its source keeps it
 *   unchanged; it comes back only with new wording or after the source withdrew it.
 * - Only an error with an action holds the auto-hiding controls on screen and takes the focus.
 */

export type CallNoticeSeverity =
  | 'info'
  | 'success'
  | 'warning'
  | 'error'
  | 'recording'
  | 'attention';

export interface CallNoticeAction {
  /** Names what the button does ("Try again", "Reconnect"), never "OK". */
  label: string;
  onAction: () => void;
  /** The action is running: the button shows a spinner and is disabled. */
  busy?: boolean;
}

export interface CallNotice {
  /** Stable per source ("camera", "connection"): a new state with the same id replaces in place. */
  id: string;
  severity: CallNoticeSeverity;
  /** The bold line. Plain language, a person's name only through the guarded name helpers. */
  title: string;
  /** At most one softer line. */
  detail?: string;
  /** `detail` in pieces, for drawing; `dim` ones are quieter. `detail` stays the full text. */
  detailParts?: readonly { text: string; dim?: boolean }[];
  action?: CallNoticeAction;
  /** Something is in progress ("Reconnecting…"): a spinner replaces the severity icon. */
  busy?: boolean;
  /**
   * Takes the slot from what is shown (after its minimum stay) even without an action: for a
   * state that blocks the whole call (the own connection is lost), never left waiting unseen.
   */
  urgent?: boolean;
  /**
   * Waits its turn however long that takes, then shows for its normal lifetime: for a result the
   * person must not miss ("Recording saved"), where other transients are dropped as stale.
   */
  keepWhileWaiting?: boolean;
}

/** A visible notice stays at least this long before an urgent one takes its place. */
export const CALL_NOTICE_MIN_STAY_MS = 4_000;
/** A visible notice stays at least this long before a new state replaces it in the same slot. */
export const CALL_NOTICE_SWAP_MIN_MS = 1_000;
/** Information and success fade after this long. */
export const CALL_NOTICE_TRANSIENT_MS = 5_000;
/** The recording card shows this long, then the caller keeps only the recording chip. */
export const CALL_NOTICE_RECORDING_CARD_MS = 6_000;

export interface CallNoticeRules {
  /** Goes ahead of the ordinary ones in the queue. */
  urgent: boolean;
  /** Fades after this long on screen; `null` stays until closed or withdrawn. */
  lifetimeMs: number | null;
  /** Holds the auto-hiding controls on screen and takes the focus (D10, D17). */
  holdsControls: boolean;
  /** How a screen reader hears it: polite status or assertive alert (D17). */
  announce: 'status' | 'alert';
}

export function callNoticeRules(notice: CallNotice): CallNoticeRules {
  const actionError = notice.severity === 'error' && notice.action != null;
  let lifetimeMs: number | null = null;
  if (notice.action == null) {
    if (notice.severity === 'info' || notice.severity === 'success') {
      lifetimeMs = CALL_NOTICE_TRANSIENT_MS;
    } else if (
      notice.severity === 'recording' ||
      notice.severity === 'attention'
    ) {
      lifetimeMs = CALL_NOTICE_RECORDING_CARD_MS;
    }
  }
  return {
    urgent:
      actionError ||
      notice.severity === 'recording' ||
      notice.severity === 'attention' ||
      notice.urgent === true,
    lifetimeMs,
    holdsControls: actionError,
    announce:
      notice.severity === 'warning' || notice.severity === 'error'
        ? 'alert'
        : 'status',
  };
}

/** Same severity and wording: the same state of a notice (the action and callbacks may differ). */
export function callNoticeSignature(notice: CallNotice): string {
  return [notice.severity, notice.title, notice.detail ?? ''].join('\u0000');
}

export interface CallNoticeVisible {
  notice: CallNotice;
  /** When this state of the notice appeared. */
  shownAt: number;
  /** A new state or a withdrawal waiting for `CALL_NOTICE_SWAP_MIN_MS`. */
  pending:
    | { kind: 'replace'; notice: CallNotice }
    | { kind: 'withdraw' }
    | null;
}

export interface CallNoticeWaiting {
  notice: CallNotice;
  queuedAt: number;
}

export interface CallNoticeQueueState {
  current: CallNoticeVisible | null;
  /** Urgent first, then ordinary; first come first served within each group. */
  waiting: readonly CallNoticeWaiting[];
  /** Closed, skipped or faded: id -> signature, so an unchanged source does not bring it back. */
  retired: ReadonlyMap<string, string>;
}

export const EMPTY_CALL_NOTICE_QUEUE: CallNoticeQueueState = {
  current: null,
  waiting: [],
  retired: new Map(),
};

/**
 * How much a notice may push others aside: 2 for one flagged `urgent` (it blocks the whole call),
 * 1 for an error with an action, the recording card or the raised-hands card, 0 for the rest.
 */
function noticeRank(notice: CallNotice): number {
  if (notice.urgent === true) return 2;
  return callNoticeRules(notice).urgent ? 1 : 0;
}

/** At the end of the urgent group, in front of every ordinary notice. */
function insertAfterUrgent(
  waiting: readonly CallNoticeWaiting[],
  entry: CallNoticeWaiting,
): CallNoticeWaiting[] {
  const next = [...waiting];
  const firstOrdinary = next.findIndex(
    (item) => !callNoticeRules(item.notice).urgent,
  );
  next.splice(firstOrdinary === -1 ? next.length : firstOrdinary, 0, entry);
  return next;
}

function insertWaiting(
  waiting: readonly CallNoticeWaiting[],
  entry: CallNoticeWaiting,
): CallNoticeWaiting[] {
  const rank = noticeRank(entry.notice);
  if (rank === 0) return [...waiting, entry];
  // In front of everything that ranks lower, behind its own rank.
  const next = [...waiting];
  const firstLower = next.findIndex((item) => noticeRank(item.notice) < rank);
  next.splice(firstLower === -1 ? next.length : firstLower, 0, entry);
  return next;
}

function retire(
  retired: ReadonlyMap<string, string>,
  notice: CallNotice,
): Map<string, string> {
  const next = new Map(retired);
  next.set(notice.id, callNoticeSignature(notice));
  return next;
}

function forget(
  retired: ReadonlyMap<string, string>,
  id: string,
): ReadonlyMap<string, string> {
  if (!retired.has(id)) return retired;
  const next = new Map(retired);
  next.delete(id);
  return next;
}

/** Information and success that waited longer than their own lifetime: their moment has passed. */
function dropExpiredWaiting(
  waiting: readonly CallNoticeWaiting[],
  retired: ReadonlyMap<string, string>,
  now: number,
): {
  waiting: readonly CallNoticeWaiting[];
  retired: ReadonlyMap<string, string>;
} {
  const expired = waiting.filter((item) => {
    const { lifetimeMs, urgent } = callNoticeRules(item.notice);
    if (item.notice.keepWhileWaiting) return false;
    return !urgent && lifetimeMs != null && now >= item.queuedAt + lifetimeMs;
  });
  if (expired.length === 0) return { waiting, retired };
  let nextRetired = retired;
  for (const item of expired) nextRetired = retire(nextRetired, item.notice);
  return {
    waiting: waiting.filter((item) => !expired.includes(item)),
    retired: nextRetired,
  };
}

/**
 * Applies everything that is due at `now`: a pending replace or withdrawal, a fade, waiting
 * transients that expired, an urgent notice taking the slot, the next notice moving up.
 */
export function settleCallNotices(
  state: CallNoticeQueueState,
  now: number,
): CallNoticeQueueState {
  let { current, waiting, retired } = state;

  if (current?.pending && now >= current.shownAt + CALL_NOTICE_SWAP_MIN_MS) {
    current =
      current.pending.kind === 'replace'
        ? { notice: current.pending.notice, shownAt: now, pending: null }
        : null;
  }

  if (current) {
    const { lifetimeMs } = callNoticeRules(current.notice);
    if (lifetimeMs != null && now >= current.shownAt + lifetimeMs) {
      retired = retire(retired, current.notice);
      current = null;
    }
  }

  ({ waiting, retired } = dropExpiredWaiting(waiting, retired, now));

  const head = waiting[0];
  if (
    current &&
    !current.pending &&
    head &&
    noticeRank(head.notice) > noticeRank(current.notice) &&
    now >= current.shownAt + CALL_NOTICE_MIN_STAY_MS
  ) {
    const rules = callNoticeRules(current.notice);
    if (rules.lifetimeMs == null) {
      waiting = insertAfterUrgent(waiting.slice(1), {
        notice: current.notice,
        queuedAt: now,
      });
    } else {
      retired = retire(retired, current.notice);
      waiting = waiting.slice(1);
    }
    current = { notice: head.notice, shownAt: now, pending: null };
  }

  if (!current && waiting.length > 0) {
    const [next, ...rest] = waiting;
    current = { notice: next!.notice, shownAt: now, pending: null };
    waiting = rest;
  }

  if (
    current === state.current &&
    waiting === state.waiting &&
    retired === state.retired
  ) {
    return state;
  }
  return { current, waiting, retired };
}

/** A source shows a notice, or a new state of it. */
export function upsertCallNotice(
  state: CallNoticeQueueState,
  notice: CallNotice,
  now: number,
): CallNoticeQueueState {
  const retiredSignature = state.retired.get(notice.id);
  if (retiredSignature === callNoticeSignature(notice)) return state;
  const retired =
    retiredSignature === undefined
      ? state.retired
      : forget(state.retired, notice.id);

  const { current } = state;
  if (current && current.notice.id === notice.id) {
    if (
      current.pending?.kind === 'replace' &&
      current.pending.notice === notice
    ) {
      return state;
    }
    if (callNoticeSignature(current.notice) === callNoticeSignature(notice)) {
      // The state on screen: refresh it in place (busy, callbacks), keep the timing, and drop
      // any change or withdrawal that was waiting for the swap floor.
      if (current.notice === notice && current.pending == null) return state;
      return settleCallNotices(
        { ...state, retired, current: { ...current, notice, pending: null } },
        now,
      );
    }
    // A new state: replaces in the same slot once the swap floor has passed.
    return settleCallNotices(
      {
        ...state,
        retired,
        current: { ...current, pending: { kind: 'replace', notice } },
      },
      now,
    );
  }

  const index = state.waiting.findIndex((item) => item.notice.id === notice.id);
  if (index !== -1) {
    const existing = state.waiting[index]!;
    if (existing.notice === notice) return state;
    const rest = state.waiting.filter((_, i) => i !== index);
    // A new state waits its own lifetime; a refresh of the same state keeps its place in time.
    const entry = {
      notice,
      queuedAt:
        callNoticeSignature(existing.notice) === callNoticeSignature(notice)
          ? existing.queuedAt
          : now,
    };
    const urgencyChanged = noticeRank(existing.notice) !== noticeRank(notice);
    const waiting = urgencyChanged
      ? insertWaiting(rest, entry)
      : state.waiting.map((item, i) => (i === index ? entry : item));
    return settleCallNotices({ ...state, retired, waiting }, now);
  }

  return settleCallNotices(
    {
      ...state,
      retired,
      waiting: insertWaiting(state.waiting, { notice, queuedAt: now }),
    },
    now,
  );
}

/**
 * Several sources let go of their notice in the same moment. Every withdrawn waiting notice goes
 * first and the queue settles once at the end: settling in between could move an urgent notice
 * up that is about to be withdrawn too, and it would then stay for the swap floor.
 */
/**
 * Shows a notice again on request (the person asked to see it), even though it already faded or
 * was closed in this state: its retired signature is forgotten first.
 */
export function reshowCallNotice(
  state: CallNoticeQueueState,
  notice: CallNotice,
  now: number,
): CallNoticeQueueState {
  return upsertCallNotice(
    { ...state, retired: forget(state.retired, notice.id) },
    notice,
    now,
  );
}

export function withdrawCallNotices(
  state: CallNoticeQueueState,
  ids: readonly string[],
  now: number,
): CallNoticeQueueState {
  if (ids.length === 0) return state;
  const gone = new Set(ids);
  let retired = state.retired;
  for (const id of gone) retired = forget(retired, id);
  const waiting = state.waiting.some((item) => gone.has(item.notice.id))
    ? state.waiting.filter((item) => !gone.has(item.notice.id))
    : state.waiting;
  let { current } = state;
  if (
    current &&
    gone.has(current.notice.id) &&
    current.pending?.kind !== 'withdraw'
  ) {
    current = { ...current, pending: { kind: 'withdraw' } };
  }
  if (
    waiting === state.waiting &&
    retired === state.retired &&
    current === state.current
  ) {
    return state;
  }
  return settleCallNotices({ ...state, current, waiting, retired }, now);
}

/** The source of a notice no longer has it (the problem went away, the share stopped). */
export function withdrawCallNotice(
  state: CallNoticeQueueState,
  id: string,
  now: number,
): CallNoticeQueueState {
  return withdrawCallNotices(state, [id], now);
}

/** The X: gone at once, the next one moves up. */
export function dismissCallNotice(
  state: CallNoticeQueueState,
  id: string,
  now: number,
): CallNoticeQueueState {
  const { current } = state;
  if (current && current.notice.id === id) {
    if (current.pending?.kind === 'withdraw') {
      // The source already let it go: closing it must not keep it from coming back.
      return settleCallNotices({ ...state, current: null }, now);
    }
    // Closed means closed for the state on screen and for the one waiting to replace it.
    let retired = retire(state.retired, current.notice);
    if (current.pending?.kind === 'replace') {
      retired = retire(retired, current.pending.notice);
    }
    return settleCallNotices({ ...state, current: null, retired }, now);
  }
  const item = state.waiting.find((entry) => entry.notice.id === id);
  if (!item) return state;
  return settleCallNotices(
    {
      ...state,
      waiting: state.waiting.filter((entry) => entry !== item),
      retired: retire(state.retired, item.notice),
    },
    now,
  );
}

/** "+N waiting": show the next one now. A skipped notice with an action stays in the queue. */
export function skipCallNotice(
  state: CallNoticeQueueState,
  now: number,
): CallNoticeQueueState {
  const { current } = state;
  if (!current || state.waiting.length === 0) return state;
  if (current.pending?.kind === 'withdraw') {
    return settleCallNotices({ ...state, current: null }, now);
  }
  // What is on screen decides whether the skipped notice stays; its latest state is what stays.
  const visible = current.notice;
  const latest =
    current.pending?.kind === 'replace' ? current.pending.notice : visible;
  if (visible.action != null) {
    const { waiting, retired } = dropExpiredWaiting(
      state.waiting,
      state.retired,
      now,
    );
    const [next, ...rest] = waiting;
    if (!next)
      return retired === state.retired ? state : { ...state, waiting, retired };
    return settleCallNotices(
      {
        ...state,
        retired,
        current: { notice: next.notice, shownAt: now, pending: null },
        // Back into the queue by its urgency, not behind the ordinary notices.
        waiting: insertWaiting(rest, { notice: latest, queuedAt: now }),
      },
      now,
    );
  }
  let retired = retire(state.retired, visible);
  if (latest !== visible) retired = retire(retired, latest);
  return settleCallNotices({ ...state, current: null, retired }, now);
}

/** The next moment something is due (a swap, a fade, an expiry, an urgent takeover), or null. */
export function nextCallNoticeDeadline(
  state: CallNoticeQueueState,
): number | null {
  const times: number[] = [];
  const { current } = state;
  if (current) {
    if (current.pending) times.push(current.shownAt + CALL_NOTICE_SWAP_MIN_MS);
    const { lifetimeMs, urgent } = callNoticeRules(current.notice);
    if (lifetimeMs != null) times.push(current.shownAt + lifetimeMs);
    const head = state.waiting[0];
    if (head && !urgent && callNoticeRules(head.notice).urgent) {
      times.push(current.shownAt + CALL_NOTICE_MIN_STAY_MS);
    }
  }
  for (const item of state.waiting) {
    const { lifetimeMs, urgent } = callNoticeRules(item.notice);
    if (!urgent && lifetimeMs != null && !item.notice.keepWhileWaiting) {
      times.push(item.queuedAt + lifetimeMs);
    }
  }
  return times.length === 0 ? null : Math.min(...times);
}

/** What the slot shows: the notice on screen and how many wait behind it. */
export function visibleCallNotice(state: CallNoticeQueueState): {
  notice: CallNotice | null;
  waitingCount: number;
} {
  return {
    notice: state.current?.notice ?? null,
    waitingCount: state.waiting.length,
  };
}
