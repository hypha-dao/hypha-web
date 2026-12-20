// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import type { SpaceGroupCallState } from '@hypha-platform/core/client';
import { useResumedAwayUntilUnmuted } from '../use-resumed-away-room';

const ROOM = '!room:example.org';

afterEach(cleanup);

it('keeps a call left Away marked over several rejoins, until the mic is on', () => {
  const ref = { current: ROOM as string | null };
  const hook = renderHook(
    ({ state, muted }: { state: SpaceGroupCallState; muted: boolean }) =>
      useResumedAwayUntilUnmuted(ref, state, muted),
    { initialProps: { state: 'connecting', muted: false } },
  );
  hook.rerender({ state: 'connected', muted: true });
  expect(ref.current).toBe(ROOM);

  // Dropped and rejoining by itself, still not unmuted.
  hook.rerender({ state: 'idle', muted: false });
  hook.rerender({ state: 'connecting', muted: false });
  hook.rerender({ state: 'connected', muted: true });
  expect(ref.current).toBe(ROOM);

  hook.rerender({ state: 'connected', muted: false });
  expect(ref.current).toBeNull();
});
