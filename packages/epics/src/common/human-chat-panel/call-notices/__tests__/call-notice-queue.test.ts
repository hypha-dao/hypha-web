import { describe, expect, it } from 'vitest';
import {
  CALL_NOTICE_MIN_STAY_MS,
  CALL_NOTICE_RECORDING_CARD_MS,
  CALL_NOTICE_SWAP_MIN_MS,
  CALL_NOTICE_TRANSIENT_MS,
  type CallNotice,
  type CallNoticeQueueState,
  EMPTY_CALL_NOTICE_QUEUE,
  callNoticeRules,
  dismissCallNotice,
  nextCallNoticeDeadline,
  settleCallNotices,
  skipCallNotice,
  upsertCallNotice,
  visibleCallNotice,
  withdrawCallNotice,
  withdrawCallNotices,
} from '../call-notice-queue';

const T0 = 1_000_000;
const noop = () => undefined;

const info = (id: string, title = `${id} info`): CallNotice => ({
  id,
  severity: 'info',
  title,
});
const warning = (id: string, title = `${id} warning`): CallNotice => ({
  id,
  severity: 'warning',
  title,
});
const actionError = (id: string, busy = false): CallNotice => ({
  id,
  severity: 'error',
  title: `${id} failed`,
  action: { label: 'Try again', onAction: noop, busy },
});
const recording: CallNotice = {
  id: 'recording',
  severity: 'recording',
  title: 'Ana Example is recording this call',
};

function shown(state: CallNoticeQueueState): string | null {
  return visibleCallNotice(state).notice?.id ?? null;
}
function waitingIds(state: CallNoticeQueueState): string[] {
  return state.waiting.map((item) => item.notice.id);
}
function at(state: CallNoticeQueueState, now: number) {
  return settleCallNotices(state, now);
}

describe('callNoticeRules (#2862 D7, D10, D13, D17)', () => {
  it.each([
    ['info', info('a'), false, CALL_NOTICE_TRANSIENT_MS, false, 'status'],
    [
      'success',
      { id: 'a', severity: 'success', title: 'Reconnected' } as CallNotice,
      false,
      CALL_NOTICE_TRANSIENT_MS,
      false,
      'status',
    ],
    ['warning', warning('a'), false, null, false, 'alert'],
    [
      'error without action',
      { id: 'a', severity: 'error', title: 'Lost', busy: true } as CallNotice,
      false,
      null,
      false,
      'alert',
    ],
    ['error with action', actionError('a'), true, null, true, 'alert'],
    [
      'recording card',
      recording,
      true,
      CALL_NOTICE_RECORDING_CARD_MS,
      false,
      'status',
    ],
  ] as const)(
    '%s: urgent %s, lifetime %s, holds controls %s, %s',
    (_name, notice, urgent, lifetimeMs, holdsControls, announce) => {
      expect(callNoticeRules(notice)).toEqual({
        urgent,
        lifetimeMs,
        holdsControls,
        announce,
      });
    },
  );

  it('never lets a notice with an action fade on its own', () => {
    const withAction: CallNotice = {
      ...info('a'),
      action: { label: 'Share with audio', onAction: noop },
    };
    expect(callNoticeRules(withAction).lifetimeMs).toBeNull();
    expect(callNoticeRules(withAction).holdsControls).toBe(false);
  });
});

describe('one notice at a time, with a queue (D1, D7)', () => {
  it('shows the first notice at once and queues the next', () => {
    let state = upsertCallNotice(EMPTY_CALL_NOTICE_QUEUE, warning('cam'), T0);
    state = upsertCallNotice(state, warning('mic'), T0 + 10);
    expect(shown(state)).toBe('cam');
    expect(visibleCallNotice(state).waitingCount).toBe(1);
  });

  it('fades information after 5 s and moves the next one up', () => {
    let state = upsertCallNotice(EMPTY_CALL_NOTICE_QUEUE, info('cam'), T0);
    state = upsertCallNotice(state, warning('mic'), T0 + 10);
    expect(shown(at(state, T0 + CALL_NOTICE_TRANSIENT_MS - 1))).toBe('cam');
    state = at(state, T0 + CALL_NOTICE_TRANSIENT_MS);
    expect(shown(state)).toBe('mic');
    expect(state.waiting).toHaveLength(0);
  });

  it('keeps a warning until it is closed or withdrawn', () => {
    const state = upsertCallNotice(EMPTY_CALL_NOTICE_QUEUE, warning('mic'), T0);
    expect(shown(at(state, T0 + 60 * 60_000))).toBe('mic');
    expect(nextCallNoticeDeadline(state)).toBeNull();
  });

  it('puts urgent notices ahead of ordinary ones, first come first served', () => {
    let state = upsertCallNotice(
      EMPTY_CALL_NOTICE_QUEUE,
      actionError('e0'),
      T0,
    );
    state = upsertCallNotice(state, warning('w1'), T0 + 1);
    state = upsertCallNotice(state, actionError('e1'), T0 + 2);
    state = upsertCallNotice(state, warning('w2'), T0 + 3);
    state = upsertCallNotice(state, recording, T0 + 4);
    expect(waitingIds(state)).toEqual(['e1', 'recording', 'w1', 'w2']);
  });

  it('lets an urgent notice take the slot only after the 4 s minimum stay', () => {
    let state = upsertCallNotice(EMPTY_CALL_NOTICE_QUEUE, warning('mic'), T0);
    state = upsertCallNotice(state, actionError('call'), T0 + 1_000);
    expect(shown(state)).toBe('mic');
    expect(nextCallNoticeDeadline(state)).toBe(T0 + CALL_NOTICE_MIN_STAY_MS);
    expect(shown(at(state, T0 + CALL_NOTICE_MIN_STAY_MS - 1))).toBe('mic');
    state = at(state, T0 + CALL_NOTICE_MIN_STAY_MS);
    expect(shown(state)).toBe('call');
    // The warning was not answered: it waits again, first among the ordinary ones.
    expect(waitingIds(state)).toEqual(['mic']);
  });

  it('drops an information notice pushed out by an urgent one', () => {
    let state = upsertCallNotice(EMPTY_CALL_NOTICE_QUEUE, info('cam'), T0);
    state = upsertCallNotice(state, recording, T0 + 100);
    state = at(state, T0 + CALL_NOTICE_MIN_STAY_MS);
    expect(shown(state)).toBe('recording');
    expect(state.waiting).toHaveLength(0);
    expect(state.retired.has('cam')).toBe(true);
  });

  it('does not let an urgent notice push out another urgent one', () => {
    let state = upsertCallNotice(
      EMPTY_CALL_NOTICE_QUEUE,
      actionError('call'),
      T0,
    );
    state = upsertCallNotice(state, recording, T0 + 1);
    state = at(state, T0 + 10 * CALL_NOTICE_MIN_STAY_MS);
    expect(shown(state)).toBe('call');
    expect(waitingIds(state)).toEqual(['recording']);
  });

  it('lets an ordinary notice wait while a warning is up', () => {
    let state = upsertCallNotice(EMPTY_CALL_NOTICE_QUEUE, warning('mic'), T0);
    state = upsertCallNotice(state, warning('share'), T0 + 1);
    state = at(state, T0 + 10 * CALL_NOTICE_MIN_STAY_MS);
    expect(shown(state)).toBe('mic');
    expect(waitingIds(state)).toEqual(['share']);
  });

  it('drops information whose moment passed while it waited, but keeps the recording card', () => {
    let state = upsertCallNotice(
      EMPTY_CALL_NOTICE_QUEUE,
      actionError('call'),
      T0,
    );
    state = upsertCallNotice(state, info('cam'), T0 + 1);
    state = upsertCallNotice(state, recording, T0 + 2);
    expect(nextCallNoticeDeadline(state)).toBe(
      T0 + 1 + CALL_NOTICE_TRANSIENT_MS,
    );
    state = at(state, T0 + 1 + CALL_NOTICE_TRANSIENT_MS);
    expect(waitingIds(state)).toEqual(['recording']);
    expect(state.retired.has('cam')).toBe(true);
    state = at(state, T0 + 60 * 60_000);
    expect(waitingIds(state)).toEqual(['recording']);
  });

  it('shows the recording card for 6 s, counted from when it appears', () => {
    let state = upsertCallNotice(EMPTY_CALL_NOTICE_QUEUE, warning('mic'), T0);
    state = upsertCallNotice(state, recording, T0);
    const appears = T0 + CALL_NOTICE_MIN_STAY_MS;
    state = at(state, appears);
    expect(shown(state)).toBe('recording');
    expect(shown(at(state, appears + CALL_NOTICE_RECORDING_CARD_MS - 1))).toBe(
      'recording',
    );
    state = at(state, appears + CALL_NOTICE_RECORDING_CARD_MS);
    expect(shown(state)).toBe('mic');
    expect(state.retired.has('recording')).toBe(true);
  });
});

describe('a new state replaces in the same slot (D1b, D7)', () => {
  const lost: CallNotice = {
    id: 'connection',
    severity: 'error',
    title: 'Connection lost. Reconnecting…',
    busy: true,
  };
  const reconnected: CallNotice = {
    id: 'connection',
    severity: 'success',
    title: 'Reconnected',
  };

  it('waits the 1 s floor, swaps in place, and restarts the timing', () => {
    let state = upsertCallNotice(EMPTY_CALL_NOTICE_QUEUE, lost, T0);
    state = upsertCallNotice(state, warning('mic'), T0 + 1);
    state = upsertCallNotice(state, reconnected, T0 + 200);
    expect(visibleCallNotice(state).notice?.title).toBe(lost.title);
    expect(nextCallNoticeDeadline(state)).toBe(T0 + CALL_NOTICE_SWAP_MIN_MS);
    state = at(state, T0 + CALL_NOTICE_SWAP_MIN_MS);
    expect(visibleCallNotice(state).notice?.title).toBe('Reconnected');
    expect(waitingIds(state)).toEqual(['mic']);
    const swappedAt = T0 + CALL_NOTICE_SWAP_MIN_MS;
    expect(shown(at(state, swappedAt + CALL_NOTICE_TRANSIENT_MS - 1))).toBe(
      'connection',
    );
    expect(shown(at(state, swappedAt + CALL_NOTICE_TRANSIENT_MS))).toBe('mic');
  });

  it('swaps at once when the notice has been up longer than the floor', () => {
    let state = upsertCallNotice(EMPTY_CALL_NOTICE_QUEUE, lost, T0);
    state = upsertCallNotice(state, reconnected, T0 + 20_000);
    expect(visibleCallNotice(state).notice?.title).toBe('Reconnected');
    expect(state.current?.shownAt).toBe(T0 + 20_000);
  });

  it('cancels a pending swap when the source goes back to the state on screen', () => {
    let state = upsertCallNotice(EMPTY_CALL_NOTICE_QUEUE, lost, T0);
    state = upsertCallNotice(state, reconnected, T0 + 100);
    state = upsertCallNotice(state, { ...lost }, T0 + 200);
    state = at(state, T0 + 5_000);
    expect(visibleCallNotice(state).notice?.title).toBe(lost.title);
  });

  it('applies a busy action at once and keeps the timing', () => {
    let state = upsertCallNotice(
      EMPTY_CALL_NOTICE_QUEUE,
      actionError('session'),
      T0,
    );
    state = upsertCallNotice(state, actionError('session', true), T0 + 10);
    expect(visibleCallNotice(state).notice?.action?.busy).toBe(true);
    expect(state.current?.shownAt).toBe(T0);
    expect(state.current?.pending).toBeNull();
  });

  it('updates a waiting notice in its place', () => {
    let state = upsertCallNotice(EMPTY_CALL_NOTICE_QUEUE, warning('mic'), T0);
    state = upsertCallNotice(state, warning('cam', 'one'), T0 + 1);
    state = upsertCallNotice(state, warning('share'), T0 + 2);
    state = upsertCallNotice(state, warning('cam', 'two'), T0 + 3);
    expect(waitingIds(state)).toEqual(['cam', 'share']);
    expect(state.waiting[0]?.notice.title).toBe('two');
  });
});

describe('withdraw, close and skip (D1a, D7)', () => {
  it('withdraws the visible notice after the 1 s floor, a waiting one at once', () => {
    let state = upsertCallNotice(EMPTY_CALL_NOTICE_QUEUE, warning('mic'), T0);
    state = upsertCallNotice(state, warning('cam'), T0 + 1);
    state = upsertCallNotice(state, warning('share'), T0 + 2);
    state = withdrawCallNotice(state, 'cam', T0 + 3);
    expect(waitingIds(state)).toEqual(['share']);
    state = withdrawCallNotice(state, 'mic', T0 + 300);
    expect(shown(state)).toBe('mic');
    state = at(state, T0 + CALL_NOTICE_SWAP_MIN_MS);
    expect(shown(state)).toBe('share');
  });

  it('withdraws several at once without moving an urgent one up that is going too', () => {
    let state = upsertCallNotice(EMPTY_CALL_NOTICE_QUEUE, warning('mic'), T0);
    state = upsertCallNotice(state, warning('cam'), T0 + 1);
    state = upsertCallNotice(state, recording, T0 + 2);
    // Past the minimum stay, with the shown notice listed first.
    const now = T0 + CALL_NOTICE_MIN_STAY_MS + 500;
    state = withdrawCallNotices(state, ['mic', 'cam', 'recording'], now);
    expect(waitingIds(state)).toEqual([]);
    expect(shown(state)).toBeNull();
  });

  it('closes at once, and an unchanged source does not bring it back', () => {
    let state = upsertCallNotice(
      EMPTY_CALL_NOTICE_QUEUE,
      warning('tab-audio'),
      T0,
    );
    state = upsertCallNotice(state, warning('mic'), T0 + 1);
    state = dismissCallNotice(state, 'tab-audio', T0 + 50);
    expect(shown(state)).toBe('mic');
    state = dismissCallNotice(state, 'mic', T0 + 60);
    expect(shown(state)).toBeNull();
    state = upsertCallNotice(state, warning('tab-audio'), T0 + 70);
    expect(shown(state)).toBeNull();
  });

  it('shows a closed notice again with new wording, or after the source withdrew it', () => {
    let state = upsertCallNotice(
      EMPTY_CALL_NOTICE_QUEUE,
      warning('cam', 'one'),
      T0,
    );
    state = dismissCallNotice(state, 'cam', T0 + 1);
    state = upsertCallNotice(state, warning('cam', 'two'), T0 + 2);
    expect(visibleCallNotice(state).notice?.title).toBe('two');
    state = dismissCallNotice(state, 'cam', T0 + 3);
    state = withdrawCallNotice(state, 'cam', T0 + 4);
    state = upsertCallNotice(state, warning('cam', 'two'), T0 + 5);
    expect(visibleCallNotice(state).notice?.title).toBe('two');
  });

  it('does not show again a notice that faded while its source keeps it', () => {
    let state = upsertCallNotice(EMPTY_CALL_NOTICE_QUEUE, info('cam'), T0);
    state = at(state, T0 + CALL_NOTICE_TRANSIENT_MS);
    state = upsertCallNotice(
      state,
      info('cam'),
      T0 + CALL_NOTICE_TRANSIENT_MS + 1,
    );
    expect(shown(state)).toBeNull();
  });

  it('skips to the next one: an ordinary notice is gone', () => {
    let state = upsertCallNotice(EMPTY_CALL_NOTICE_QUEUE, warning('mic'), T0);
    state = upsertCallNotice(state, warning('share'), T0 + 1);
    state = skipCallNotice(state, T0 + 100);
    expect(shown(state)).toBe('share');
    expect(state.waiting).toHaveLength(0);
    expect(state.retired.has('mic')).toBe(true);
  });

  it('skips to the next one: a notice with an action stays queued by its urgency', () => {
    let state = upsertCallNotice(
      EMPTY_CALL_NOTICE_QUEUE,
      actionError('call'),
      T0,
    );
    state = upsertCallNotice(state, warning('mic'), T0 + 1);
    state = upsertCallNotice(state, warning('share'), T0 + 2);
    state = skipCallNotice(state, T0 + 100);
    expect(shown(state)).toBe('mic');
    expect(waitingIds(state)).toEqual(['call', 'share']);
    // It takes the slot back after the minimum stay, and a later urgent one waits behind it.
    state = upsertCallNotice(state, actionError('other'), T0 + 200);
    expect(waitingIds(state)).toEqual(['call', 'other', 'share']);
    state = at(state, T0 + 100 + CALL_NOTICE_MIN_STAY_MS);
    expect(shown(state)).toBe('call');
  });

  it('closes and skips what is on screen, not the state waiting to replace it', () => {
    const lost: CallNotice = {
      id: 'connection',
      severity: 'warning',
      title: 'Connection lost',
      action: { label: 'Reconnect', onAction: noop },
    };
    const back: CallNotice = {
      id: 'connection',
      severity: 'info',
      title: 'Reconnected',
    };
    let skipped = upsertCallNotice(EMPTY_CALL_NOTICE_QUEUE, lost, T0);
    skipped = upsertCallNotice(skipped, warning('mic'), T0 + 1);
    skipped = upsertCallNotice(skipped, back, T0 + 200);
    skipped = skipCallNotice(skipped, T0 + 300);
    expect(shown(skipped)).toBe('mic');
    // The notice with the action was skipped, so it stays, in its latest state.
    expect(waitingIds(skipped)).toEqual(['connection']);
    expect(skipped.waiting[0]?.notice.title).toBe('Reconnected');

    let closed = upsertCallNotice(EMPTY_CALL_NOTICE_QUEUE, lost, T0);
    closed = upsertCallNotice(closed, back, T0 + 200);
    closed = dismissCallNotice(closed, 'connection', T0 + 300);
    expect(shown(closed)).toBeNull();
    expect(closed.retired.get('connection')).toBeDefined();
    closed = at(closed, T0 + 5_000);
    expect(shown(closed)).toBeNull();
  });

  it('does nothing on skip when nothing waits', () => {
    const state = upsertCallNotice(EMPTY_CALL_NOTICE_QUEUE, warning('mic'), T0);
    expect(skipCallNotice(state, T0 + 1)).toBe(state);
  });

  it('restarts the waiting lifetime when a waiting notice changes state', () => {
    let state = upsertCallNotice(
      EMPTY_CALL_NOTICE_QUEUE,
      actionError('call'),
      T0,
    );
    state = upsertCallNotice(state, warning('connection'), T0 + 1);
    const changedAt = T0 + 6_000;
    state = upsertCallNotice(
      state,
      { id: 'connection', severity: 'success', title: 'Reconnected' },
      changedAt,
    );
    expect(waitingIds(state)).toEqual(['connection']);
    expect(
      waitingIds(at(state, changedAt + CALL_NOTICE_TRANSIENT_MS - 1)),
    ).toEqual(['connection']);
    expect(waitingIds(at(state, changedAt + CALL_NOTICE_TRANSIENT_MS))).toEqual(
      [],
    );
  });

  it('keeps the waiting time for a refresh of the same state', () => {
    let state = upsertCallNotice(
      EMPTY_CALL_NOTICE_QUEUE,
      actionError('call'),
      T0,
    );
    state = upsertCallNotice(state, actionError('session'), T0 + 1);
    state = upsertCallNotice(state, actionError('session', true), T0 + 2_000);
    expect(state.waiting[0]?.queuedAt).toBe(T0 + 1);
  });

  it('does not retire a notice its source withdrew before it was closed', () => {
    let state = upsertCallNotice(EMPTY_CALL_NOTICE_QUEUE, warning('mic'), T0);
    state = withdrawCallNotice(state, 'mic', T0 + 100);
    state = dismissCallNotice(state, 'mic', T0 + 200);
    expect(shown(state)).toBeNull();
    expect(state.retired.has('mic')).toBe(false);
    state = upsertCallNotice(state, warning('mic'), T0 + 1_500);
    expect(shown(state)).toBe('mic');
  });

  it('does not bring up expired information when skipping an action notice', () => {
    let state = upsertCallNotice(
      EMPTY_CALL_NOTICE_QUEUE,
      actionError('call'),
      T0,
    );
    state = upsertCallNotice(state, info('cam'), T0 + 1);
    state = upsertCallNotice(state, warning('mic'), T0 + 2);
    state = skipCallNotice(state, T0 + 6_000);
    expect(shown(state)).toBe('mic');
    expect(waitingIds(state)).toEqual(['call']);
    expect(state.retired.has('cam')).toBe(true);
  });

  it('keeps the same state object when nothing changes', () => {
    const notice = warning('mic');
    const state = upsertCallNotice(EMPTY_CALL_NOTICE_QUEUE, notice, T0);
    expect(upsertCallNotice(state, notice, T0 + 1)).toBe(state);
    expect(at(state, T0 + 1)).toBe(state);
    expect(withdrawCallNotice(state, 'not-there', T0 + 1)).toBe(state);
  });

  it('lets a connection outage push an urgent action card aside, which comes back after', () => {
    const session: CallNotice = {
      id: 'session',
      severity: 'error',
      title: 'Session expired',
      action: { label: 'Reconnect', onAction: noop },
    };
    const outage: CallNotice = {
      id: 'connection',
      severity: 'error',
      title: 'Connection lost',
      busy: true,
      urgent: true,
    };
    let state = upsertCallNotice(EMPTY_CALL_NOTICE_QUEUE, session, T0);
    state = upsertCallNotice(state, outage, T0 + 1_000);
    expect(state.current?.notice.id).toBe('session');
    state = settleCallNotices(state, T0 + CALL_NOTICE_MIN_STAY_MS);
    expect(state.current?.notice.id).toBe('connection');
    expect(state.waiting.map((item) => item.notice.id)).toEqual(['session']);
    state = withdrawCallNotice(state, 'connection', T0 + 10_000);
    state = settleCallNotices(state, T0 + 20_000);
    expect(state.current?.notice).toBe(session);
  });
});

describe('keepWhileWaiting', () => {
  it('waits behind a longer notice instead of expiring, then shows for its own lifetime', () => {
    const saved: CallNotice = {
      id: 'saved',
      severity: 'success',
      title: 'Recording saved',
      keepWhileWaiting: true,
    };
    let state = upsertCallNotice(EMPTY_CALL_NOTICE_QUEUE, recording, T0);
    state = upsertCallNotice(state, saved, T0);
    state = upsertCallNotice(state, info('swapped'), T0);
    state = settleCallNotices(state, T0 + CALL_NOTICE_TRANSIENT_MS);
    expect(nextCallNoticeDeadline(state)).toBe(
      T0 + CALL_NOTICE_RECORDING_CARD_MS,
    );
    const later = T0 + CALL_NOTICE_RECORDING_CARD_MS;
    state = settleCallNotices(state, later);
    expect(visibleCallNotice(state)).toEqual({
      notice: saved,
      waitingCount: 0,
    });
    state = settleCallNotices(state, later + CALL_NOTICE_TRANSIENT_MS);
    expect(visibleCallNotice(state).notice).toBeNull();
  });
});
