// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type { MemberHomeOpenChat } from '../member-home-people';
import { useMemberHomePersonActions } from '../use-member-home-person-actions';

type Person = Parameters<MemberHomeOpenChat>[0];

const PERSON: Person = {
  id: 987_654_321,
  slug: 'person-987654321',
  name: 'Ada',
  surname: 'Lovelace',
  nickname: null,
  avatarUrl: null,
};

function renderActions(initial: { open: boolean }) {
  const closes: number[] = [];
  const view = renderHook(
    ({ open }: { open: boolean }) =>
      useMemberHomePersonActions({
        open,
        onHandedOff: () => closes.push(1),
      }),
    { initialProps: initial },
  );
  return { ...view, closes };
}

describe('useMemberHomePersonActions', () => {
  afterEach(cleanup);

  it('drops a call queued before people load once the modal closes', async () => {
    const { result, rerender } = renderActions({ open: true });
    const started: number[] = [];
    const pending = result.current.reach.call(PERSON);

    rerender({ open: false });
    await expect(pending).resolves.toBe(false);

    rerender({ open: true });
    act(() => {
      result.current.call.register(async (person) => {
        started.push(person.id);
        return true;
      });
    });
    expect(started).toEqual([]);
  });

  it('runs a tap queued while the modal stays open', async () => {
    const { result } = renderActions({ open: true });
    const pending = result.current.reach.chat(PERSON);
    act(() => {
      result.current.chat.register(async () => {
        result.current.markHandoff();
        return true;
      });
    });
    await expect(pending).resolves.toBe(true);
  });

  it('closes the modal after a chat opens the Start a conversation fallback', async () => {
    const { result, closes } = renderActions({ open: true });
    act(() => {
      result.current.chat.register(async () => {
        result.current.markHandoff();
        return false;
      });
    });
    await act(async () => {
      await result.current.reach.chat(PERSON);
    });
    expect(closes).toHaveLength(1);
  });

  it('keeps the modal open when a call fails', async () => {
    const { result, closes } = renderActions({ open: true });
    act(() => {
      result.current.call.register(async () => false);
    });
    await act(async () => {
      await result.current.reach.call(PERSON);
    });
    expect(closes).toHaveLength(0);
  });

  function deferredHandler(
    result: ReturnType<typeof renderActions>['result'],
    opened: boolean,
  ) {
    let finish = () => undefined as void;
    const handler: MemberHomeOpenChat = () =>
      new Promise<boolean>((resolve) => {
        finish = () => {
          result.current.markHandoff();
          resolve(opened);
        };
      });
    return { handler, finish: () => finish() };
  }

  it.each([
    ['chat', true],
    ['call', true],
    ['video', true],
    ['chat', false],
  ] as const)(
    'does not close a reopened modal when a %s handoff (opened: %s) finishes late',
    async (kind, opened) => {
      const { result, rerender, closes } = renderActions({ open: true });
      const slow = deferredHandler(result, opened);
      act(() => {
        result.current[kind].register(slow.handler);
      });
      const pending = result.current.reach[kind](PERSON);

      rerender({ open: false });
      rerender({ open: true });
      await act(async () => {
        slow.finish();
        await pending;
      });
      expect(closes).toHaveLength(0);
    },
  );

  it('does not hand off after the modal unmounts', async () => {
    const { result, unmount, closes } = renderActions({ open: true });
    const slow = deferredHandler(result, true);
    act(() => {
      result.current.chat.register(slow.handler);
    });
    const pending = result.current.reach.chat(PERSON);
    unmount();
    slow.finish();
    await pending;
    expect(closes).toHaveLength(0);
  });

  it('hands off a new action after the modal reopens', async () => {
    const { result, rerender, closes } = renderActions({ open: true });
    rerender({ open: false });
    rerender({ open: true });
    act(() => {
      result.current.call.register(async () => {
        result.current.markHandoff();
        return true;
      });
    });
    await act(async () => {
      await result.current.reach.call(PERSON);
    });
    expect(closes).toHaveLength(1);
  });
});
