import { describe, expect, it } from 'vitest';
import {
  adoptMissingSlug,
  contextOnJoin,
  contextOnRestore,
  resolveActiveCallTarget,
  resolveBoundAuthToken,
  shouldClearCallContext,
  type CallContext,
  type CallTarget,
} from '../global-call-context';

/** Tiny model of the dock: bind updates bound; context (if any) decides active. */
function makeDock() {
  let context: CallContext | null = null;
  let bound: CallTarget = { roomId: null, spaceSlug: null };
  return {
    bind(roomId: string | null, spaceSlug: string | null) {
      bound = { roomId, spaceSlug };
    },
    join(roomId: string, spaceSlug: string | null) {
      context = contextOnJoin({ roomId, spaceSlug }, context);
    },
    restore(roomId: string, spaceSlug: string | null) {
      context = contextOnRestore({ roomId, spaceSlug });
    },
    clear() {
      context = null;
    },
    active: () => resolveActiveCallTarget({ context, bound }),
    context: () => context,
  };
}

describe('call context rules', () => {
  it('keeps the joined room and space when the page binds another space', () => {
    const dock = makeDock();
    dock.bind('!A', 'A');
    dock.join('!A', 'A');
    dock.bind('!A', 'B');
    expect(dock.active()).toEqual({ roomId: '!A', spaceSlug: 'A' });
    dock.bind('!B', 'B');
    expect(dock.active()).toEqual({ roomId: '!A', spaceSlug: 'A' });
  });

  it('follows the page before any join', () => {
    const dock = makeDock();
    dock.bind('!A', 'A');
    expect(dock.active()).toEqual({ roomId: '!A', spaceSlug: 'A' });
    dock.bind('!B', 'B');
    expect(dock.active()).toEqual({ roomId: '!B', spaceSlug: 'B' });
  });

  it('keeps the restored room when a page binds afterwards', () => {
    const dock = makeDock();
    dock.restore('!A', 'A');
    dock.bind('!B', 'B');
    expect(dock.active()).toEqual({ roomId: '!A', spaceSlug: 'A' });
  });

  it('follows the page again once the context is cleared', () => {
    const dock = makeDock();
    dock.join('!A', 'A');
    dock.bind('!B', 'B');
    dock.clear();
    expect(dock.active()).toEqual({ roomId: '!B', spaceSlug: 'B' });
  });

  it('replaces the context on a room switch', () => {
    const dock = makeDock();
    dock.join('!A', 'A');
    dock.join('!B', 'B');
    expect(dock.context()).toEqual({ roomId: '!B', spaceSlug: 'B' });
  });

  it('keeps the previous slug when a re-join of the same room has none, not for another room', () => {
    const previous = { roomId: '!A', spaceSlug: 'A' };
    expect(contextOnJoin({ roomId: '!A', spaceSlug: null }, previous)).toEqual(
      previous,
    );
    expect(contextOnJoin({ roomId: '!B', spaceSlug: '  ' }, previous)).toEqual({
      roomId: '!B',
      spaceSlug: null,
    });
  });

  it('keeps the joined slug on a same-room refresh from another space', () => {
    const previous = { roomId: '!A', spaceSlug: 'A' };
    expect(contextOnJoin({ roomId: '!A', spaceSlug: 'B' }, previous)).toEqual(
      previous,
    );
    expect(
      contextOnJoin(
        { roomId: '!A', spaceSlug: 'B' },
        { roomId: '!A', spaceSlug: null },
      ),
    ).toEqual({ roomId: '!A', spaceSlug: 'B' });
    expect(contextOnJoin({ roomId: '!C', spaceSlug: 'C' }, previous)).toEqual({
      roomId: '!C',
      spaceSlug: 'C',
    });
  });

  it('adopts a missing slug only for the same room and never overwrites one', () => {
    const noSlug = { roomId: '!A', spaceSlug: null };
    expect(adoptMissingSlug(noSlug, { roomId: '!A', spaceSlug: 'A' })).toEqual({
      roomId: '!A',
      spaceSlug: 'A',
    });
    expect(adoptMissingSlug(noSlug, { roomId: '!B', spaceSlug: 'B' })).toBe(
      noSlug,
    );
    const withSlug = { roomId: '!A', spaceSlug: 'A' };
    expect(adoptMissingSlug(withSlug, { roomId: '!A', spaceSlug: 'B' })).toBe(
      withSlug,
    );
  });
});

describe('shouldClearCallContext', () => {
  const base = {
    callState: 'idle',
    pendingJoin: false,
    isCallRecovering: false,
    restoreInProgress: false,
  };
  it('clears only when idle, nothing pending, not recovering, not restoring', () => {
    expect(shouldClearCallContext(base)).toBe(true);
    expect(shouldClearCallContext({ ...base, callState: 'connected' })).toBe(
      false,
    );
    expect(shouldClearCallContext({ ...base, callState: 'error' })).toBe(false);
    expect(shouldClearCallContext({ ...base, pendingJoin: true })).toBe(false);
    expect(shouldClearCallContext({ ...base, isCallRecovering: true })).toBe(
      false,
    );
    expect(shouldClearCallContext({ ...base, restoreInProgress: true })).toBe(
      false,
    );
  });
});

describe('resolveBoundAuthToken', () => {
  it('adopts a newer token', () => {
    expect(
      resolveBoundAuthToken({
        previous: 'old',
        incoming: ' new ',
        hasContext: true,
      }),
    ).toBe('new');
  });
  it('keeps a good token when the bind has none while a context exists', () => {
    for (const incoming of [null, undefined, '', '   ']) {
      expect(
        resolveBoundAuthToken({ previous: 'good', incoming, hasContext: true }),
      ).toBe('good');
    }
  });
  it('lets an empty token clear the bound token when there is no context', () => {
    expect(
      resolveBoundAuthToken({
        previous: 'good',
        incoming: null,
        hasContext: false,
      }),
    ).toBeNull();
  });
});
