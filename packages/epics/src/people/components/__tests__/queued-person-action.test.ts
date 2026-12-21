import { describe, expect, it } from 'vitest';

import type { MemberHomeOpenChat } from '../member-home-people';
import {
  createPersonHandoff,
  createQueuedPersonAction,
} from '../queued-person-action';

type Person = Parameters<MemberHomeOpenChat>[0];

function person(id: number): Person {
  return {
    id,
    slug: `person-${id}`,
    name: 'Ada',
    surname: 'Lovelace',
    nickname: null,
    avatarUrl: null,
  };
}

describe('createQueuedPersonAction', () => {
  it('runs a tap immediately once a handler is registered', async () => {
    const queue = createQueuedPersonAction();
    const seen: number[] = [];
    queue.register(async (next) => {
      seen.push(next.id);
      return true;
    });

    await expect(queue.invoke(person(987_654_321))).resolves.toBe(true);
    expect(seen).toEqual([987_654_321]);
  });

  it('holds taps that arrive before the handler and runs them in order', async () => {
    const queue = createQueuedPersonAction();
    const seen: number[] = [];
    const first = queue.invoke(person(987_654_321));
    const second = queue.invoke(person(987_654_322));

    queue.register(async (next) => {
      seen.push(next.id);
      return next.id === 987_654_321;
    });

    await expect(first).resolves.toBe(true);
    await expect(second).resolves.toBe(false);
    expect(seen).toEqual([987_654_321, 987_654_322]);
  });

  it('uses the latest handler for taps after a later registration', async () => {
    const queue = createQueuedPersonAction();
    queue.register(async () => false);
    queue.register(async () => true);

    await expect(queue.invoke(person(987_654_321))).resolves.toBe(true);
  });

  it('rejects when the handler fails', async () => {
    const queue = createQueuedPersonAction();
    const pending = queue.invoke(person(987_654_321));
    queue.register(async () => {
      throw new Error('room-failed-sentinel');
    });

    await expect(pending).rejects.toThrow('room-failed-sentinel');
  });

  it('drops taps still waiting when the queue is cancelled', async () => {
    const queue = createQueuedPersonAction();
    const seen: number[] = [];
    const pending = queue.invoke(person(987_654_321));

    queue.cancel();
    await expect(pending).resolves.toBe(false);

    queue.register(async (next) => {
      seen.push(next.id);
      return true;
    });
    await expect(queue.invoke(person(987_654_322))).resolves.toBe(true);
    expect(seen).toEqual([987_654_322]);
  });
});

describe('createPersonHandoff', () => {
  it('hands off once an action opens the conversation', async () => {
    let closed = 0;
    const handoff = createPersonHandoff(() => {
      closed += 1;
    });
    const reach = handoff.wrap(async () => {
      handoff.mark();
      return true;
    });

    await expect(reach(person(987_654_321))).resolves.toBe(true);
    expect(closed).toBe(1);
  });

  it('hands off for Start a conversation, which resolves false', async () => {
    let closed = 0;
    const handoff = createPersonHandoff(() => {
      closed += 1;
    });
    const reach = handoff.wrap(async () => {
      handoff.mark();
      return false;
    });

    await expect(reach(person(987_654_321))).resolves.toBe(false);
    expect(closed).toBe(1);
  });

  it('stays put when the action fails without opening anything', async () => {
    let closed = 0;
    const handoff = createPersonHandoff(() => {
      closed += 1;
    });
    const reach = handoff.wrap(async () => false);

    await expect(reach(person(987_654_321))).resolves.toBe(false);
    expect(closed).toBe(0);
  });

  it('does not carry a handoff mark over to the next action', async () => {
    let closed = 0;
    const handoff = createPersonHandoff(() => {
      closed += 1;
    });
    handoff.mark();
    const reach = handoff.wrap(async () => false);

    await reach(person(987_654_321));
    expect(closed).toBe(0);
  });

  it('does not hand off an action that was still running when invalidated', async () => {
    let closed = 0;
    const handoff = createPersonHandoff(() => {
      closed += 1;
    });
    let finish: (opened: boolean) => void = () => undefined;
    const reach = handoff.wrap(
      () =>
        new Promise<boolean>((resolve) => {
          finish = (opened) => {
            handoff.mark();
            resolve(opened);
          };
        }),
    );

    const opened = reach(person(987_654_321));
    handoff.invalidate();
    finish(true);
    await expect(opened).resolves.toBe(true);

    const fallback = reach(person(987_654_322));
    handoff.invalidate();
    finish(false);
    await expect(fallback).resolves.toBe(false);
    expect(closed).toBe(0);
  });

  it('still hands off actions started after an invalidate', async () => {
    let closed = 0;
    const handoff = createPersonHandoff(() => {
      closed += 1;
    });
    handoff.invalidate();
    const reach = handoff.wrap(async () => {
      handoff.mark();
      return false;
    });

    await reach(person(987_654_321));
    expect(closed).toBe(1);
  });
});
