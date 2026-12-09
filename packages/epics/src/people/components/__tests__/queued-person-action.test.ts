import { describe, expect, it } from 'vitest';

import type { MemberHomeOpenChat } from '../member-home-people';
import { createQueuedPersonAction } from '../queued-person-action';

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
