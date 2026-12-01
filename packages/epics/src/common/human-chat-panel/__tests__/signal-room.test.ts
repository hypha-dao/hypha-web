import { describe, expect, it, vi } from 'vitest';

import { openSignalRoom, openSignalThreadRoom } from '../signal-room';
import { runSignalThreadCallPlan } from '../signal-thread-call';

describe('openSignalRoom (#2837)', () => {
  it('joins the room the server returns, also when another request linked it first', async () => {
    const ensure = vi.fn(async () => ({ roomId: ' !winner:hs ' }));
    const join = vi.fn(async (id: string) => id);
    expect(await openSignalRoom({ slug: ' fix-the-roof ', ensure, join })).toBe(
      '!winner:hs',
    );
    expect(ensure).toHaveBeenCalledWith('fix-the-roof');
    expect(join.mock.calls).toEqual([['!winner:hs']]);
  });

  it('uses the id the join resolves to', async () => {
    expect(
      await openSignalRoom({
        slug: 'fix-the-roof',
        ensure: async () => ({ roomId: '#alias:hs' }),
        join: async () => '!canonical:hs',
      }),
    ).toBe('!canonical:hs');
  });

  it('never joins any room when the server gives none or fails', async () => {
    const join = vi.fn(async (id: string) => id);
    await expect(
      openSignalRoom({
        slug: 'fix-the-roof',
        ensure: async () => {
          throw new Error('The signal discussion room is not available');
        },
        join,
      }),
    ).rejects.toThrow(/not available/);
    await expect(
      openSignalRoom({
        slug: 'fix-the-roof',
        ensure: async () => ({ roomId: '  ' }),
        join,
      }),
    ).rejects.toThrow(/no signal room/);
    await expect(
      openSignalRoom({
        slug: '  ',
        ensure: async () => ({ roomId: '!x:hs' }),
        join,
      }),
    ).rejects.toThrow(/slug/);
    expect(join).not.toHaveBeenCalled();
  });

  it('fails when the join fails, so the caller shows its message', async () => {
    await expect(
      openSignalRoom({
        slug: 'fix-the-roof',
        ensure: async () => ({ roomId: '!stored:hs' }),
        join: async () => {
          throw new Error('M_FORBIDDEN');
        },
      }),
    ).rejects.toThrow('M_FORBIDDEN');
  });

  it('waits until the client has the room, up to the limit', async () => {
    let checks = 0;
    const sleep = vi.fn(async () => undefined);
    await openSignalRoom({
      slug: 'fix-the-roof',
      ensure: async () => ({ roomId: '!new:hs' }),
      join: async (id) => id,
      hasRoom: () => ++checks > 3,
      sleep,
    });
    expect(sleep).toHaveBeenCalledTimes(3);

    const never = vi.fn(async () => undefined);
    expect(
      await openSignalRoom({
        slug: 'fix-the-roof',
        ensure: async () => ({ roomId: '!slow:hs' }),
        join: async (id) => id,
        hasRoom: () => false,
        readyTimeoutMs: 200,
        sleep: never,
      }),
    ).toBe('!slow:hs');
    expect(never).toHaveBeenCalledTimes(4);
  });
});

describe('a signal call on a signal with no room (#2837)', () => {
  it('starts in the room the server returns when another request linked it first', async () => {
    const events: string[] = [];
    await runSignalThreadCallPlan({
      plan: { action: 'ensure-then-start' },
      currentRoomId: null,
      ensureRoom: () =>
        openSignalRoom({
          slug: 'fix-the-roof',
          ensure: async () => ({ roomId: '!winner:hs' }),
          join: async (id) => {
            events.push(`join:${id}`);
            return id;
          },
        }),
      joinRoom: async (id) => {
        events.push(`join:${id}`);
      },
      onStart: (id) => events.push(`start:${id}`),
    });
    expect(events).toEqual([
      'join:!winner:hs',
      'join:!winner:hs',
      'start:!winner:hs',
    ]);
  });

  it('does not start when the server gives no room', async () => {
    const onStart = vi.fn();
    await expect(
      runSignalThreadCallPlan({
        plan: { action: 'ensure-then-start' },
        ensureRoom: () =>
          openSignalRoom({
            slug: 'fix-the-roof',
            ensure: async () => {
              throw new Error('not available');
            },
            join: async (id) => id,
          }),
        onStart,
      }),
    ).rejects.toThrow('not available');
    expect(onStart).not.toHaveBeenCalled();
  });
});

describe('opening a thread with no room (#2837)', () => {
  const opening = (ensure: () => Promise<{ roomId: string }>) => () =>
    openSignalRoom({ slug: 'fix-the-roof', ensure, join: async (id) => id });

  it('shows the room another request linked first', async () => {
    const onOpened = vi.fn();
    expect(
      await openSignalThreadRoom({
        open: opening(async () => ({ roomId: '!winner:hs' })),
        isCurrent: () => true,
        onOpened,
      }),
    ).toBe('!winner:hs');
    expect(onOpened.mock.calls).toEqual([['!winner:hs']]);
  });

  it('changes nothing when the viewer has opened something else', async () => {
    const onOpened = vi.fn();
    expect(
      await openSignalThreadRoom({
        open: opening(async () => ({ roomId: '!winner:hs' })),
        isCurrent: () => false,
        onOpened,
      }),
    ).toBeNull();
    expect(onOpened).not.toHaveBeenCalled();
  });

  it('fails without showing any room when the server gives none', async () => {
    const onOpened = vi.fn();
    await expect(
      openSignalThreadRoom({
        open: opening(async () => {
          throw new Error('not available');
        }),
        isCurrent: () => true,
        onOpened,
      }),
    ).rejects.toThrow('not available');
    expect(onOpened).not.toHaveBeenCalled();
  });
});
