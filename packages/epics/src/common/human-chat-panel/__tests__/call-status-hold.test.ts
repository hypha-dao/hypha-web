import { describe, expect, it } from 'vitest';

import {
  CALL_STATUS_HOLD_MS,
  countedCallStatus,
  nextCallStatusHolds,
  type CallStatusHolds,
} from '../call-status-hold';

const laptop = { userId: '@ana:x', deviceId: 'laptop', eventId: '$l1' };
const phone = { userId: '@ana:x', deviceId: 'phone', eventId: '$p1' };
const on = (membershipEventId: string) => ({ membershipEventId });

describe('call status hold', () => {
  it('keeps one device’s replaced hand for the hold, leaving the other device alone', () => {
    let holds: CallStatusHolds = nextCallStatusHolds(
      new Map(),
      [laptop, phone],
      0,
    );
    const laptop2 = { ...laptop, eventId: '$l2' };
    holds = nextCallStatusHolds(holds, [laptop2, phone], 1_000);
    const annotations = [on('$l1'), on('$p1')];

    expect(countedCallStatus(annotations, laptop2, holds, 2_000)).toEqual([
      on('$l1'),
    ]);
    expect(countedCallStatus(annotations, phone, holds, 2_000)).toEqual([
      on('$p1'),
    ]);
    expect(
      countedCallStatus(
        annotations,
        laptop2,
        holds,
        1_000 + CALL_STATUS_HOLD_MS,
      ),
    ).toEqual([]);
  });

  it('stops holding once the new membership has its own', () => {
    let holds = nextCallStatusHolds(new Map(), [laptop], 0);
    const laptop2 = { ...laptop, eventId: '$l2' };
    holds = nextCallStatusHolds(holds, [laptop2], 1_000);
    expect(
      countedCallStatus([on('$l1'), on('$l2')], laptop2, holds, 2_000),
    ).toEqual([on('$l2')]);
  });

  it('holds both earlier events when replaced twice fast', () => {
    let holds = nextCallStatusHolds(new Map(), [laptop], 0);
    holds = nextCallStatusHolds(holds, [{ ...laptop, eventId: '$l2' }], 1_000);
    const laptop3 = { ...laptop, eventId: '$l3' };
    holds = nextCallStatusHolds(holds, [laptop3], 2_000);
    expect(countedCallStatus([on('$l1')], laptop3, holds, 3_000)).toEqual([
      on('$l1'),
    ]);
    expect(countedCallStatus([on('$l2')], laptop3, holds, 3_000)).toEqual([
      on('$l2'),
    ]);
  });

  it('does not give an older event more time on the next replacement', () => {
    let holds = nextCallStatusHolds(new Map(), [laptop], 0);
    holds = nextCallStatusHolds(holds, [{ ...laptop, eventId: '$l2' }], 0);
    const laptop3 = { ...laptop, eventId: '$l3' };
    holds = nextCallStatusHolds(holds, [laptop3], 10_000);
    const counted = (id: string) =>
      countedCallStatus([on(id)], laptop3, holds, 16_000);
    expect(counted('$l1')).toEqual([]);
    expect(counted('$l2')).toEqual([on('$l2')]);
  });

  it('forgets a device that left: coming back is not a replacement', () => {
    let holds = nextCallStatusHolds(new Map(), [laptop, phone], 0);
    holds = nextCallStatusHolds(holds, [phone], 1_000);
    const back = { ...laptop, eventId: '$l2' };
    holds = nextCallStatusHolds(holds, [back, phone], 2_000);
    expect(countedCallStatus([on('$l1')], back, holds, 3_000)).toEqual([]);
  });

  it('does not go back to an older copy once a newer one was taken back', () => {
    let holds = nextCallStatusHolds(new Map(), [laptop], 0);
    const laptop2 = { ...laptop, eventId: '$l2' };
    holds = nextCallStatusHolds(holds, [laptop2], 0);
    const arrived = (id: string) => id !== '$l3';
    const old = [on('$l1')];
    expect(countedCallStatus(old, laptop2, holds, 1_000, arrived)).toEqual([]);

    const laptop3 = { ...laptop, eventId: '$l3' };
    holds = nextCallStatusHolds(holds, [laptop3], 2_000);
    expect(countedCallStatus(old, laptop3, holds, 3_000, arrived)).toEqual([]);
    expect(
      countedCallStatus([on('$l2')], laptop3, holds, 3_000, arrived),
    ).toEqual([on('$l2')]);
  });
});
