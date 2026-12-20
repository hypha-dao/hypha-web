import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CALL_STATUS_RESTORE_MS,
  createCallStatusReconciler,
  readCallStatus,
  type CallStatusKind,
  type CallStatusSent,
} from '../call-status-reconciler';

/** A device's reconciler against a fake server it can be made to hold or refuse. */
function setup(membership: string | null = '$m1') {
  const state = { membership, holdSends: false };
  const known: CallStatusSent[] = [];
  const log: string[] = [];
  const waiting: (() => void)[] = [];
  const refuse = new Map<string, unknown>();
  let count = 0;
  const send = vi.fn(
    async (kind: CallStatusKind, on: string, raisedAt?: number) => {
      log.push(
        `send ${kind} ${on}${raisedAt === undefined ? '' : ` @${raisedAt}`}`,
      );
      if (state.holdSends) await new Promise<void>((go) => waiting.push(go));
      count += 1;
      return `$${kind}${count}`;
    },
  );
  const redact = vi.fn(async (eventId: string) => {
    log.push(`redact ${eventId}`);
    const error = refuse.get(eventId);
    if (error) throw error;
  });
  const onDesiredChanged = vi.fn();
  const reconciler = createCallStatusReconciler({
    getMembershipEventId: () => state.membership,
    getKnown: () => known,
    send,
    redact,
    onSent: vi.fn(),
    onRedacting: vi.fn(),
    onDesiredChanged,
  });
  /** Lets the held sends finish, and everything they lead to. */
  const release = async () => {
    state.holdSends = false;
    for (const go of waiting.splice(0)) go();
    await vi.advanceTimersByTimeAsync(0);
  };
  return {
    state,
    known,
    log,
    refuse,
    send,
    redact,
    reconciler,
    release,
    onDesiredChanged,
  };
}

const settle = () => vi.advanceTimersByTimeAsync(0);
const notFound = Object.assign(new Error('M_NOT_FOUND'), { httpStatus: 404 });

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('createCallStatusReconciler', () => {
  it('sends Away before Attention, with the time of the first raise', async () => {
    const { reconciler, log } = setup();
    reconciler.restore({ raisedAt: 100, confirmed: true, away: true });
    await settle();
    expect(log).toEqual(['send away $m1', 'send hand $m1 @100']);
  });

  it('sends only to the latest membership when it is replaced twice fast', async () => {
    const { reconciler, state, log, release } = setup();
    state.holdSends = true;
    reconciler.restore({ raisedAt: 100, confirmed: true, away: false });
    await settle();
    state.membership = '$m2';
    void reconciler.run();
    state.membership = '$m3';
    void reconciler.run();
    await release();
    expect(log).toEqual(['send hand $m1 @100', 'send hand $m3 @100']);
  });

  it("takes Away back when I'm back comes during its send", async () => {
    const { reconciler, state, log, release } = setup();
    state.holdSends = true;
    reconciler.setAway(true);
    await settle();
    reconciler.setAway(false);
    await release();
    expect(log).toEqual(['send away $m1', 'redact $away1']);
    expect(reconciler.getDesired().away).toBe(false);
  });

  it('does not send again a hand another device withdrew from an older membership', async () => {
    const { reconciler, state, known, log, release } = setup();
    known.push({ kind: 'hand', eventId: '$old', membershipEventId: '$m0' });
    state.holdSends = true;
    reconciler.restore({ raisedAt: 100, confirmed: true, away: false });
    await settle();

    expect(reconciler.removedElsewhere('$old')).toBe('hand');
    await release();

    expect(log).toEqual(['send hand $m1 @100', 'redact $hand1']);
    expect(reconciler.getDesired().raisedAt).toBeNull();
  });

  it('does not send again after a reconnect what was withdrawn meanwhile', async () => {
    const { reconciler, state, known, send } = setup(null);
    known.push({ kind: 'hand', eventId: '$h', membershipEventId: '$m1' });
    reconciler.restore({ raisedAt: 100, confirmed: true, away: false });

    expect(reconciler.removedElsewhere('$h')).toBe('hand');
    state.membership = '$m2';
    await reconciler.run();

    expect(send).not.toHaveBeenCalled();
  });

  it('does not count its own redaction as someone else’s', async () => {
    const { reconciler, known } = setup();
    known.push({ kind: 'hand', eventId: '$h', membershipEventId: '$m1' });
    reconciler.restore({ raisedAt: 100, confirmed: true, away: false });
    reconciler.withdraw();
    expect(reconciler.removedElsewhere('$h')).toBeNull();
  });

  it('lets a redaction that keeps failing on an older membership wait behind Away, then gives up', async () => {
    const { reconciler, known, refuse, redact, log } = setup();
    known.push(
      { kind: 'hand', eventId: '$current', membershipEventId: '$m1' },
      { kind: 'hand', eventId: '$old', membershipEventId: '$m0' },
    );
    refuse.set('$old', new Error('timeout'));
    reconciler.withdraw();
    await settle();
    reconciler.setAway(true);
    await settle();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(log.slice(0, 4)).toEqual([
      'redact $current',
      'redact $old',
      'send away $m1',
      'redact $old',
    ]);
    expect(redact.mock.calls.filter(([id]) => id === '$old')).toHaveLength(3);
  });

  it('gives up at once on a redaction the server refuses, and goes on', async () => {
    const { reconciler, known, refuse, log } = setup();
    known.push({ kind: 'hand', eventId: '$gone', membershipEventId: '$m1' });
    refuse.set('$gone', notFound);
    reconciler.withdraw();
    reconciler.setAway(true);
    await settle();
    expect(log).toEqual(['redact $gone', 'send away $m1']);
  });

  it('keeps trying to take down the hand everybody sees', async () => {
    const { reconciler, known, refuse, redact } = setup();
    known.push({ kind: 'hand', eventId: '$h', membershipEventId: '$m1' });
    refuse.set('$h', new Error('offline'));
    reconciler.withdraw();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(redact.mock.calls.length).toBeGreaterThan(5);
  });

  it('takes the current hand down first when given its own ids too, as the hook does', async () => {
    const { reconciler, known, refuse, redact, log } = setup();
    known.push(
      { kind: 'hand', eventId: '$old', membershipEventId: '$m0' },
      { kind: 'hand', eventId: '$current', membershipEventId: '$m1' },
    );
    refuse.set('$old', new Error('timeout'));
    reconciler.withdraw(['$old', '$current', '$phone']);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(log[0]).toBe('redact $current');
    expect(redact.mock.calls.filter(([id]) => id === '$old')).toHaveLength(3);
  });

  it("takes Away down on the current membership first after I'm back, given its own ids", async () => {
    const { reconciler, known, log } = setup();
    known.push(
      { kind: 'away', eventId: '$oldAway', membershipEventId: '$m0' },
      { kind: 'away', eventId: '$away', membershipEventId: '$m1' },
    );
    reconciler.restore({ raisedAt: null, confirmed: false, away: true });
    reconciler.setAway(false, ['$oldAway', '$away']);
    await settle();
    expect(log).toEqual(['redact $away', 'redact $oldAway']);
  });

  it('does not send again a hand taken back before its send returned', async () => {
    const { reconciler, state, log, release, onDesiredChanged } = setup();
    state.holdSends = true;
    reconciler.raise(100);
    await settle();
    // Its echo is here and another device redacts it; the send has not returned yet.
    expect(reconciler.removedElsewhere('$hand1')).toBeNull();
    await release();

    expect(log).toEqual(['send hand $m1']);
    expect(reconciler.getDesired().raisedAt).toBeNull();
    expect(onDesiredChanged).toHaveBeenCalledTimes(1);
  });

  it('does not let the send of a withdrawn raise stand for the next one', async () => {
    const { reconciler, state, log, release } = setup();
    state.holdSends = true;
    reconciler.raise(100);
    await settle();
    reconciler.withdraw();
    reconciler.raise(200);
    // The first raise's echo, before its send returns.
    reconciler.confirmRaisedAt(101);
    await release();

    expect(log).toEqual(['send hand $m1', 'redact $hand1', 'send hand $m1']);
    expect(reconciler.getDesired().raisedAt).toBe(200);
  });

  it('keeps trying to take down another device’s hand', async () => {
    const { reconciler, refuse, redact } = setup();
    refuse.set('$phone', new Error('offline'));
    reconciler.withdraw(['$phone']);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(redact.mock.calls.length).toBeGreaterThan(5);
  });

  it('sends Away while the hand’s withdrawal keeps failing, and keeps trying it', async () => {
    const { reconciler, refuse, log } = setup();
    reconciler.raise(100);
    await settle();
    refuse.set('$hand1', new Error('offline'));
    reconciler.withdraw();
    await settle();
    log.length = 0;
    reconciler.setAway(true);
    await settle();
    expect(log).toEqual(['send away $m1']);

    refuse.clear();
    log.length = 0;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(log).toEqual(['redact $hand1']);
  });

  it('takes Away down while sending the hand again keeps failing', async () => {
    const { reconciler, state, send, log } = setup();
    reconciler.raise(100);
    reconciler.setAway(true);
    await settle();
    const sendNow = send.getMockImplementation()!;
    send.mockImplementation(async (kind, ...rest) => {
      const id = await sendNow(kind, ...rest);
      if (kind === 'hand') throw new Error('offline');
      return id;
    });
    state.membership = '$m2';
    await reconciler.run();
    const away = await send.mock.results
      .filter((_, i) => send.mock.calls[i]![0] === 'away')
      .at(-1)!.value;
    log.length = 0;
    reconciler.setAway(false);
    await settle();
    expect(log[0]).toBe(`redact ${away}`);

    send.mockImplementation(sendNow);
    log.length = 0;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(log[0]).toMatch(/^send hand \$m2/);
  });

  it('takes another device’s Away down while taking its hand down keeps failing', async () => {
    const { reconciler, refuse, log } = setup();
    refuse.set('$phoneHand', new Error('offline'));
    reconciler.withdraw(['$phoneHand']);
    reconciler.setAway(false, ['$phoneAway']);
    await settle();
    expect(log).toContain('redact $phoneAway');

    refuse.clear();
    log.length = 0;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(log).toEqual(['redact $phoneHand']);
  });

  it('takes another device’s hand down while sending Away keeps failing, and never sends a hand without it', async () => {
    const { reconciler, send, log } = setup();
    send.mockRejectedValue(new Error('offline'));
    reconciler.setAway(true);
    await settle();
    reconciler.withdraw(['$phone']);
    reconciler.raise(100);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(log).toEqual(['redact $phone']);
    expect(send.mock.calls.every(([kind]) => kind === 'away')).toBe(true);
  });

  it('takes a hand down while an Away send is still under way', async () => {
    const { reconciler, state, known, log, release } = setup();
    known.push({ kind: 'hand', eventId: '$current', membershipEventId: '$m1' });
    state.holdSends = true;
    reconciler.setAway(true);
    await settle();
    reconciler.withdraw(['$phone']);
    await settle();
    expect(log).toEqual(['send away $m1', 'redact $current', 'redact $phone']);

    // A new hand still waits for Away.
    reconciler.raise(100);
    await settle();
    expect(log).toHaveLength(3);
    await release();
    expect(log.at(-1)).toBe('send hand $m1');
  });

  it('raises again only after the earlier hand came down', async () => {
    const { reconciler, known, redact, log } = setup();
    known.push({ kind: 'hand', eventId: '$current', membershipEventId: '$m1' });
    let land = () => {};
    redact.mockImplementationOnce(
      () => new Promise<void>((resolve) => (land = resolve)),
    );
    reconciler.withdraw();
    reconciler.raise(100);
    await settle();
    expect(log).toEqual([]);
    land();
    await settle();
    expect(log).toEqual(['send hand $m1']);
  });

  it('raises again only after the earlier hand came down, also when that has to be retried', async () => {
    const { reconciler, known, refuse, log } = setup();
    known.push({ kind: 'hand', eventId: '$current', membershipEventId: '$m1' });
    refuse.set('$current', new Error('offline'));
    reconciler.withdraw();
    reconciler.raise(100);
    await settle();
    expect(log.length).toBeGreaterThan(0);
    expect(new Set(log)).toEqual(new Set(['redact $current']));

    refuse.clear();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(log.slice(-2)).toEqual(['redact $current', 'send hand $m1']);
  });

  it('keeps a newer Away when the send of an earlier one was taken back elsewhere', async () => {
    const { reconciler, state, log, release } = setup();
    state.holdSends = true;
    reconciler.setAway(true);
    await settle();
    reconciler.setAway(false);
    reconciler.setAway(true);
    expect(reconciler.removedElsewhere('$away1')).toBeNull();
    await release();

    expect(log).toEqual(['send away $m1', 'send away $m1']);
    expect(reconciler.getDesired().away).toBe(true);
  });

  it('waits longer between tries of what keeps failing, and stops on a reset', async () => {
    const { reconciler, refuse, redact } = setup();
    refuse.set('$phone', new Error('offline'));
    reconciler.withdraw(['$phone']);
    await settle();
    for (const [wait, tries] of [
      [999, 1],
      [1, 2],
      [1_999, 2],
      [1, 3],
    ] as const) {
      await vi.advanceTimersByTimeAsync(wait);
      expect(redact).toHaveBeenCalledTimes(tries);
    }
    reconciler.reset();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(redact).toHaveBeenCalledTimes(3);
  });
});

describe('readCallStatus', () => {
  const NOW = 1_800_000_000_000;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it.each([
    ['just saved', NOW, true],
    ['almost too old', NOW - CALL_STATUS_RESTORE_MS + 1, true],
    ['too old', NOW - CALL_STATUS_RESTORE_MS, false],
    ['from the future: the clock was set back', NOW + 1, false],
    ['not a number', 'soon', false],
    ['missing', undefined, false],
  ])('%s', (_name, savedAt, restored) => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => JSON.stringify({ raisedAt: null, away: true, savedAt }),
    });
    expect(readCallStatus('!r', '@a')?.away ?? false).toBe(restored);
  });
});
