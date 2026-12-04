'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type CallNotice,
  type CallNoticeQueueState,
  EMPTY_CALL_NOTICE_QUEUE,
  callNoticeRules,
  callNoticeSignature,
  dismissCallNotice,
  nextCallNoticeDeadline,
  settleCallNotices,
  skipCallNotice,
  reshowCallNotice,
  upsertCallNotice,
  withdrawCallNotices,
} from './call-notice-queue';

export interface CallNoticeQueueView {
  /** The notice on screen, with the source's latest callbacks; null when the slot is empty. */
  notice: CallNotice | null;
  /** How many wait behind it ("+N waiting"). */
  waitingCount: number;
  /** An error with an action is on screen: keep the auto-hiding controls up (D10). */
  holdsControls: boolean;
  /** The X. */
  dismiss: (id: string) => void;
  /** "+N waiting": show the next one now. */
  skip: () => void;
  /** Show a notice the source still passes again, after it faded or was closed. */
  reshow: (id: string) => void;
}

/** Ids on screen or waiting in a queue state. */
function queuedIds(state: CallNoticeQueueState): Set<string> {
  return new Set(
    [
      state.current?.notice.id,
      ...state.waiting.map((item) => item.notice.id),
    ].filter((id): id is string => id != null),
  );
}

/** What the person sees of a notice; callbacks are left out so a re-render alone changes nothing. */
function lookKey(notice: CallNotice): string {
  return [
    callNoticeSignature(notice),
    notice.action?.label ?? '',
    notice.action?.busy ? '1' : '0',
    notice.busy ? '1' : '0',
  ].join('\u0000');
}

/**
 * Feeds the notice queue from what the sources show right now. Pass every notice that applies
 * on each render (order does not matter); one that is no longer passed is withdrawn. Call it in a
 * component that outlives the call window's remounts (page <-> PiP), as the overlay does for
 * `useCallOwnStatusChange`, so a remount neither repeats nor loses a notice.
 */
export function useCallNoticeQueue(
  notices: readonly CallNotice[],
  options: {
    /**
     * A notice left the queue by itself: it faded, its moment passed while it waited, or an
     * urgent one replaced it for good. The source should clear its state, so the same event can
     * raise the notice again (an unchanged source is otherwise never shown twice).
     */
    onExpire?: (id: string) => void;
  } = {},
): CallNoticeQueueView {
  const [state, setState] = useState<CallNoticeQueueState>(
    EMPTY_CALL_NOTICE_QUEUE,
  );
  const onExpireRef = useRef(options.onExpire);
  onExpireRef.current = options.onExpire;
  const looksRef = useRef<Map<string, string>>(new Map());
  /** Ids the source withdrew or the person closed: left out of `onExpire`. */
  const removedByCallerRef = useRef<Set<string>>(new Set());
  const previousStateRef = useRef<CallNoticeQueueState>(state);
  const latestRef = useRef<Map<string, CallNotice>>(new Map());
  latestRef.current = new Map(notices.map((notice) => [notice.id, notice]));

  useEffect(() => {
    const previous = looksRef.current;
    const next = new Map<string, string>();
    const changed: CallNotice[] = [];
    for (const notice of notices) {
      const key = lookKey(notice);
      next.set(notice.id, key);
      if (previous.get(notice.id) !== key) changed.push(notice);
    }
    const gone = [...previous.keys()].filter((id) => !next.has(id));
    looksRef.current = next;
    if (changed.length === 0 && gone.length === 0) return;
    // The source took these away itself: not an expiry, nothing to clear.
    for (const id of gone) removedByCallerRef.current.add(id);
    const now = Date.now();
    setState((current) => {
      let result = current;
      result = withdrawCallNotices(result, gone, now);
      for (const notice of changed) {
        result = upsertCallNotice(result, notice, now);
      }
      return result;
    });
  }, [notices]);

  const deadline = nextCallNoticeDeadline(state);
  // A timer can fire a little early (or the clock can step back): nothing is due, the state and
  // its deadline stay the same, so the tick re-arms the timer for what is left.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (deadline == null) return;
    const timer = setTimeout(() => {
      setState((current) => settleCallNotices(current, Date.now()));
      setTick((value) => value + 1);
    }, Math.max(0, deadline - Date.now()));
    return () => clearTimeout(timer);
  }, [deadline, tick]);

  // Every automatic removal, from any transition (the timer, a source update that settles an
  // overdue notice, "+N waiting"), is reported once the state has committed. Withdrawals by the
  // source and closes by the person are not.
  useEffect(() => {
    const before = queuedIds(previousStateRef.current);
    previousStateRef.current = state;
    const after = queuedIds(state);
    for (const id of before) {
      if (after.has(id)) continue;
      if (removedByCallerRef.current.delete(id)) continue;
      onExpireRef.current?.(id);
    }
    // An id back in the queue is not "removed by the caller" any more, unless it is only still on
    // screen because its withdrawal waits for the swap floor.
    const withdrawing =
      state.current?.pending?.kind === 'withdraw'
        ? state.current.notice.id
        : null;
    for (const id of after) {
      if (id !== withdrawing) removedByCallerRef.current.delete(id);
    }
  }, [state]);

  const dismiss = useCallback((id: string) => {
    removedByCallerRef.current.add(id);
    setState((current) => dismissCallNotice(current, id, Date.now()));
  }, []);
  const skip = useCallback(() => {
    setState((current) => skipCallNotice(current, Date.now()));
  }, []);
  const reshow = useCallback((id: string) => {
    const notice = latestRef.current.get(id);
    if (!notice) return;
    setState((current) => reshowCallNotice(current, notice, Date.now()));
  }, []);

  const queued = state.current?.notice ?? null;
  const latest = queued ? latestRef.current.get(queued.id) : undefined;
  // The source's latest object while it still shows the same state (fresh callbacks and busy);
  // the queued one while a new state waits for the swap floor or the source withdrew it.
  const notice =
    queued &&
    latest &&
    callNoticeSignature(latest) === callNoticeSignature(queued)
      ? latest
      : queued;

  return {
    notice,
    waitingCount: state.waiting.length,
    holdsControls: notice ? callNoticeRules(notice).holdsControls : false,
    dismiss,
    skip,
    reshow,
  };
}
