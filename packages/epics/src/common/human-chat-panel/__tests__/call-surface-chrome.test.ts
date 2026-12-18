import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CALL_CONTROLS_PLACEMENT_KEY,
  allowedCallControlsPlacements,
  callControlsBarLength,
  callControlsButtonPx,
  callControlsPopoverSide,
  canAutoHideCallChrome,
  effectiveCallControlsPlacement,
  persistCallControlsPlacement,
  readCallControlsPlacement,
  resolveCallControlsOverflow,
  resolveCallPagerTop,
  resolveCallTileChromeOffsets,
  snapCallControlsPlacement,
  type CallControlsOverflowId,
  type CallSurfaceMode,
} from '../call-surface-chrome';
import { callToolbarPopoverShift } from '../call-toolbar-popover';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('bar placement with site storage blocked', () => {
  it('reads the default and does not throw when the property itself throws', () => {
    const blocked = {};
    Object.defineProperty(blocked, 'localStorage', {
      get() {
        throw new Error('SecurityError');
      },
    });
    vi.stubGlobal('window', blocked);
    expect(readCallControlsPlacement()).toBe('bottom');
    expect(() => persistCallControlsPlacement('left')).not.toThrow();
  });
});

describe('side menus stay inside the call', () => {
  const bounds = { top: 40, bottom: 600 };
  it('does not move a menu that fits', () => {
    expect(callToolbarPopoverShift({ top: 100, bottom: 400 }, bounds)).toBe(0);
  });
  it('moves a cut menu back in', () => {
    expect(callToolbarPopoverShift({ top: 350, bottom: 700 }, bounds)).toBe(
      -108,
    );
    expect(callToolbarPopoverShift({ top: 0, bottom: 300 }, bounds)).toBe(48);
  });
  it('keeps the top of a menu that is too tall', () => {
    expect(callToolbarPopoverShift({ top: 0, bottom: 900 }, bounds)).toBe(48);
  });
});

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    data,
  };
}

describe('controls placement storage', () => {
  it('reads the stored edge and falls back to the bottom', () => {
    expect(readCallControlsPlacement(memoryStorage())).toBe('bottom');
    expect(
      readCallControlsPlacement(
        memoryStorage({ [CALL_CONTROLS_PLACEMENT_KEY]: 'left' }),
      ),
    ).toBe('left');
    expect(
      readCallControlsPlacement(
        memoryStorage({ [CALL_CONTROLS_PLACEMENT_KEY]: 'sideways' }),
      ),
    ).toBe('bottom');
  });

  it('reads a stored right edge (the drawer) as the bottom', () => {
    expect(
      readCallControlsPlacement(
        memoryStorage({ [CALL_CONTROLS_PLACEMENT_KEY]: 'right' }),
      ),
    ).toBe('bottom');
  });

  it('persists under hypha.call.controlsPlacement', () => {
    const storage = memoryStorage();
    persistCallControlsPlacement('top', storage);
    expect(storage.data.get('hypha.call.controlsPlacement')).toBe('top');
  });

  it('survives a storage that throws', () => {
    const throwing = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readCallControlsPlacement(throwing)).toBe('bottom');
    expect(() => persistCallControlsPlacement('top', throwing)).not.toThrow();
  });
});

describe('placement per mode', () => {
  it('allows bottom, top and left in the large views, top or bottom docked and in the PiP, bottom on a phone', () => {
    /** The right edge belongs to the settings drawer. */
    expect(allowedCallControlsPlacements('max')).toEqual([
      'bottom',
      'top',
      'left',
    ]);
    expect(allowedCallControlsPlacements('fullscreen')).toHaveLength(3);
    expect(allowedCallControlsPlacements('dock')).toEqual(['bottom', 'top']);
    expect(allowedCallControlsPlacements('pip')).toEqual(['bottom', 'top']);
    expect(allowedCallControlsPlacements('phone')).toEqual(['bottom']);
    expect(allowedCallControlsPlacements('sharePanel')).toEqual(['bottom']);
  });

  it('keeps a side edge for the large views and uses the bottom elsewhere', () => {
    expect(effectiveCallControlsPlacement('left', 'max')).toBe('left');
    expect(effectiveCallControlsPlacement('left', 'dock')).toBe('bottom');
    expect(effectiveCallControlsPlacement('top', 'pip')).toBe('top');
    expect(effectiveCallControlsPlacement('top', 'phone')).toBe('bottom');
  });

  it('opens menus into the call, away from the edge', () => {
    expect(callControlsPopoverSide('bottom')).toBe('top');
    expect(callControlsPopoverSide('top')).toBe('bottom');
    expect(callControlsPopoverSide('left')).toBe('right');
    expect(callControlsPopoverSide('right')).toBe('left');
  });

  it('snaps a drop to the nearest allowed edge', () => {
    const box = { width: 1000, height: 600 };
    const all = allowedCallControlsPlacements('max');
    expect(snapCallControlsPlacement({ x: 500, y: 590 }, box, all)).toBe(
      'bottom',
    );
    expect(snapCallControlsPlacement({ x: 20, y: 300 }, box, all)).toBe('left');
    /** Near the right edge: the nearest allowed edge, the right one is the drawer's. */
    expect(snapCallControlsPlacement({ x: 980, y: 300 }, box, all)).toBe(
      'bottom',
    );
    /** Docked: a drop near the left edge goes to whichever of top/bottom is nearer. */
    expect(
      snapCallControlsPlacement(
        { x: 5, y: 100 },
        box,
        allowedCallControlsPlacements('dock'),
      ),
    ).toBe('top');
  });
});

describe('button sizes', () => {
  it('uses 40 in the large views, 36 docked, 32 in the PiP and 44 for touch', () => {
    const px = (mode: CallSurfaceMode, coarsePointer = false, inPip = false) =>
      callControlsButtonPx({ mode, coarsePointer, inPip });
    expect(px('max')).toBe(40);
    expect(px('fullscreen')).toBe(40);
    expect(px('dock')).toBe(36);
    expect(px('sharePanel')).toBe(36);
    expect(px('pip')).toBe(32);
    expect(px('sharePanel', false, true)).toBe(32);
    expect(px('phone')).toBe(44);
    expect(px('max', true)).toBe(44);
  });
});

describe('overflow into More', () => {
  const full = (availablePx: number, buttonPx = 36) =>
    resolveCallControlsOverflow({
      availablePx,
      buttonPx,
      grip: false,
      groups: { media: 3, share: 2, tools: 2, leave: 1 },
      present: new Set<CallControlsOverflowId>([
        'background',
        'record',
        'settings',
        'react',
      ]),
    });

  it('keeps everything when it fits', () => {
    const result = full(2000);
    expect([...result.overflow]).toEqual([]);
    expect(result.tight).toBe(false);
  });

  it('moves background, then record, then settings, then drops the hairlines, then reactions', () => {
    const lengths: Array<[number, string[], boolean]> = [];
    for (let px = 500; px >= 150; px -= 1) {
      const r = full(px, 32);
      lengths.push([px, [...r.overflow], r.tight]);
    }
    const orders = lengths.map(([, ids, tight]) =>
      [...ids, tight ? 'tight' : ''].filter(Boolean).join(','),
    );
    const distinct = orders.filter((o, i) => i === 0 || o !== orders[i - 1]);
    /** Moving a single button gains nothing (More takes its place): background goes with record. */
    expect(distinct).toEqual([
      '',
      'background,record',
      'background,record,settings',
      'background,record,settings,tight',
      'background,record,settings,react,tight',
    ]);
  });

  it('own share at 224 px: the forced moves go to More, Leave stays in the bar', () => {
    const present = new Set<CallControlsOverflowId>([
      'background',
      'record',
      'settings',
      'react',
    ]);
    const r = resolveCallControlsOverflow({
      availablePx: 224 - 8,
      buttonPx: 36,
      grip: false,
      groups: { media: 3, share: 2, tools: 2, leave: 1 },
      present,
      forced: new Set<CallControlsOverflowId>([
        'background',
        'record',
        'settings',
      ]),
    });
    expect(r.overflow.has('background')).toBe(true);
    expect(r.overflow.has('record')).toBe(true);
    expect(r.overflow.has('settings')).toBe(true);
    const length = callControlsBarLength({
      groups: [3 - 1, 2 - (r.overflow.has('react') ? 1 : 0), 2 - 2 + 1, 1],
      buttonPx: 36,
      grip: false,
      tight: r.tight,
    });
    expect(length).toBeLessThanOrEqual(224 - 8);
  });

  it('tight spacing keeps reactions: mic, camera, share, react and Leave at 224 px', () => {
    const r = resolveCallControlsOverflow({
      availablePx: 224 - 8,
      buttonPx: 36,
      grip: false,
      groups: { media: 2, share: 2, tools: 0, leave: 1 },
      present: new Set<CallControlsOverflowId>(['react']),
    });
    expect(r.overflow.has('react')).toBe(false);
    /** Very narrow: the hairlines go before anything else moves. */
    expect(r.tight).toBe(true);
    const length = callControlsBarLength({
      groups: [2, 2, 0, 1],
      buttonPx: 36,
      grip: false,
      tight: r.tight,
    });
    expect(length).toBeLessThanOrEqual(224 - 8);
  });

  it('wraps only when even the tightest row does not fit (144 px PiP)', () => {
    const at = (availablePx: number) =>
      resolveCallControlsOverflow({
        availablePx,
        buttonPx: 32,
        grip: false,
        groups: { media: 3, share: 2, tools: 2, leave: 1 },
        present: new Set<CallControlsOverflowId>([
          'background',
          'record',
          'settings',
          'react',
        ]),
      });
    const tiny = at(144);
    expect(tiny.wrap).toBe(true);
    expect([...tiny.overflow].sort()).toEqual([
      'background',
      'react',
      'record',
      'settings',
    ]);
    expect(at(2000).wrap).toBe(false);
    /** The row that just fits does not wrap. */
    const fits = callControlsBarLength({
      groups: [2, 1, 1, 1],
      buttonPx: 32,
      grip: false,
      tight: true,
    });
    expect(at(fits).wrap).toBe(false);
    expect(at(fits - 1).wrap).toBe(true);
  });

  it('applies the forced moves of the own-share toolbar whatever the room', () => {
    const r = resolveCallControlsOverflow({
      availablePx: 5000,
      buttonPx: 40,
      grip: false,
      groups: { media: 3, share: 2, tools: 2, leave: 1 },
      present: new Set<CallControlsOverflowId>(['background', 'record']),
      forced: new Set<CallControlsOverflowId>([
        'background',
        'record',
        'settings',
      ]),
    });
    /** Only what exists moves. */
    expect([...r.overflow].sort()).toEqual(['background', 'record']);
  });

  it('measures groups, hairlines, the grip and the padding', () => {
    expect(
      callControlsBarLength({ groups: [2, 1], buttonPx: 40, grip: false }),
    ).toBe(3 * 40 + 4 + 13 + 8);
    expect(
      callControlsBarLength({ groups: [2, 0, 1], buttonPx: 40, grip: true }),
    ).toBe(3 * 40 + 4 + 13 + 20 + 8);
    expect(
      callControlsBarLength({
        groups: [2, 1],
        buttonPx: 40,
        grip: false,
        tight: true,
      }),
    ).toBe(3 * 40 + 4 + 4 + 8);
  });
});

describe('auto-hide', () => {
  const base = {
    mode: 'max' as CallSurfaceMode,
    coarsePointer: false,
    menuOpen: false,
    focusInside: false,
    pointerInside: false,
    holdVisible: false,
  };

  it('hides on a fine pointer in the large views, the dock and the PiP; never on a phone', () => {
    for (const mode of ['max', 'fullscreen', 'dock', 'pip'] as const) {
      expect(canAutoHideCallChrome({ ...base, mode })).toBe(true);
      expect(
        canAutoHideCallChrome({ ...base, mode, coarsePointer: true }),
      ).toBe(false);
    }
    for (const mode of ['phone', 'sharePanel'] as const) {
      expect(canAutoHideCallChrome({ ...base, mode })).toBe(false);
    }
  });

  it('never hides with a menu open, focus or the pointer inside, or something to answer', () => {
    expect(canAutoHideCallChrome({ ...base, menuOpen: true })).toBe(false);
    expect(canAutoHideCallChrome({ ...base, focusInside: true })).toBe(false);
    expect(canAutoHideCallChrome({ ...base, pointerInside: true })).toBe(false);
    expect(canAutoHideCallChrome({ ...base, holdVisible: true })).toBe(false);
  });
});

describe('tile labels move out of the chrome', () => {
  const tile = { x: 8, y: 400, w: 600, h: 300 };

  it('does nothing without chrome', () => {
    expect(resolveCallTileChromeOffsets(tile, [])).toEqual({
      bottom: 0,
      start: 0,
      top: 0,
      badgeStart: 0,
      badgeEnd: 0,
    });
  });

  it('lifts the label by the overlap of a bottom bar', () => {
    const bar = { x: 100, y: 652, w: 500, h: 48 };
    expect(resolveCallTileChromeOffsets(tile, [bar])).toMatchObject({
      bottom: 48,
      start: 0,
      top: 0,
    });
  });

  it('ignores a bar that does not reach the label', () => {
    const bar = { x: 400, y: 652, w: 200, h: 48 };
    expect(resolveCallTileChromeOffsets(tile, [bar]).bottom).toBe(0);
  });

  it('moves the badges down under a header', () => {
    const top = { x: 8, y: 0, w: 600, h: 300 };
    const header = { x: 0, y: 0, w: 1280, h: 36 };
    expect(resolveCallTileChromeOffsets(top, [header]).top).toBe(36);
  });

  it('does not move the label sideways under the settings drawer on the other side', () => {
    const wide = { x: 0, y: 0, w: 560, h: 300 };
    const leftBar = { x: 0, y: 0, w: 52, h: 300 };
    /** The moved label would span 52–272 px; the drawer starts at 240. */
    const drawer = { x: 240, y: 150, w: 320, h: 150 };
    const offsets = resolveCallTileChromeOffsets(wide, [leftBar, drawer]);
    expect(offsets.start).toBe(0);
    /** Without the drawer the sideways move is still taken. */
    expect(resolveCallTileChromeOffsets(wide, [leftBar]).start).toBe(52);
  });

  it('moves the label and the badges sideways beside a side bar (not down by its height)', () => {
    const sideBar = { x: 8, y: 150, w: 52, h: 560 };
    expect(resolveCallTileChromeOffsets(tile, [sideBar])).toEqual({
      bottom: 0,
      start: 52,
      top: 0,
      badgeStart: 52,
      badgeEnd: 0,
    });
    const rightBar = { x: 556, y: 150, w: 52, h: 560 };
    expect(resolveCallTileChromeOffsets(tile, [rightBar])).toMatchObject({
      top: 0,
      badgeEnd: 52,
    });
  });

  it('re-checks a lifted label against every obstacle (a banner above the bar)', () => {
    const bar = { x: 100, y: 652, w: 500, h: 48 };
    const banner = { x: 0, y: 600, w: 400, h: 30 };
    /** Lifted by the bar to 616..652 it would sit under the banner: it goes above it. */
    expect(resolveCallTileChromeOffsets(tile, [bar, banner]).bottom).toBe(100);
    /** Order of the obstacles does not matter. */
    expect(resolveCallTileChromeOffsets(tile, [banner, bar]).bottom).toBe(100);
  });

  it('keeps the label where it was when no clear place exists within half the tile', () => {
    const bar = { x: 100, y: 652, w: 500, h: 48 };
    const tall = { x: 0, y: 420, w: 400, h: 220 };
    expect(resolveCallTileChromeOffsets(tile, [bar, tall]).bottom).toBe(0);
  });

  it('moves a tall badge column beside the drawer, which the badge row clears', () => {
    const tall = { x: 0, y: 0, w: 800, h: 700 };
    const drawer = { x: 740, y: 150, w: 60, h: 300 };
    expect(resolveCallTileChromeOffsets(tall, [drawer]).badgeEnd).toBe(0);
    expect(resolveCallTileChromeOffsets(tall, [drawer], 120).badgeEnd).toBe(0);
    expect(resolveCallTileChromeOffsets(tall, [drawer], 200).badgeEnd).toBe(60);
    /** Under a header the column starts lower, and reaches the drawer sooner. */
    const header = { x: 0, y: 0, w: 800, h: 48 };
    expect(
      resolveCallTileChromeOffsets(tall, [header, drawer], 120),
    ).toMatchObject({ top: 48, badgeEnd: 60 });
  });

  it('does not move the badge column for a bar across the tile', () => {
    const narrow = { x: 0, y: 0, w: 300, h: 200 };
    const bar = { x: 0, y: 150, w: 300, h: 50 };
    expect(resolveCallTileChromeOffsets(narrow, [bar], 200).badgeEnd).toBe(0);
  });

  it('never moves chrome by more than half the tile', () => {
    const small = { x: 0, y: 0, w: 120, h: 80 };
    const big = { x: 0, y: 10, w: 400, h: 200 };
    const r = resolveCallTileChromeOffsets(small, [big]);
    expect(r.bottom).toBeLessThanOrEqual(40);
    expect(r.top).toBeLessThanOrEqual(40);
  });
});

describe('the page pill stays clear of the chrome', () => {
  const box = { left: 0, right: 800, top: 0, bottom: 400 };

  it('sits under the top of what it pages when nothing covers it', () => {
    expect(resolveCallPagerTop({ box, obstacles: [], canvasHeight: 600 })).toBe(
      4,
    );
  });

  it('moves past every obstacle it meets, until it rests clear', () => {
    const header = { x: 0, y: 0, w: 800, h: 36 };
    const banner = { x: 300, y: 36, w: 200, h: 40 };
    /** Under the header it would sit on the banner: it goes below both. */
    expect(
      resolveCallPagerTop({
        box,
        obstacles: [banner, header],
        canvasHeight: 600,
      }),
    ).toBe(80);
  });

  it('takes the other free side when the clamp would put it under chrome', () => {
    const tall = { x: 0, y: 0, w: 800, h: 200 };
    const bottomBar = { x: 0, y: 560, w: 800, h: 40 };
    expect(
      resolveCallPagerTop({
        box: { left: 0, right: 800, top: 0, bottom: 300 },
        obstacles: [tall, bottomBar],
        canvasHeight: 600,
      }),
    ).toBe(204);
    /**
     * Pushed past the canvas and clamped back under the chrome: searching up from the bottom of
     * the box finds the free place above it.
     */
    expect(
      resolveCallPagerTop({
        box: { left: 0, right: 800, top: 300, bottom: 520 },
        obstacles: [{ x: 0, y: 300, w: 800, h: 300 }],
        canvasHeight: 600,
      }),
    ).toBe(264);
    /**
     * Both sides end under chrome, but a gap between two obstacles fits the pill: it goes there
     * instead of overlapping.
     */
    expect(
      resolveCallPagerTop({
        box: { left: 0, right: 800, top: 100, bottom: 120 },
        obstacles: [
          { x: 0, y: 0, w: 800, h: 90 },
          { x: 0, y: 130, w: 800, h: 170 },
        ],
        canvasHeight: 300,
      }),
    ).toBe(94);
    /** A gap that fits the pill only without the 4px inset is still used, not an overlap. */
    const tight = resolveCallPagerTop({
      box: { left: 0, right: 800, top: 100, bottom: 120 },
      obstacles: [
        { x: 0, y: 0, w: 800, h: 90 },
        { x: 0, y: 125, w: 800, h: 175 },
      ],
      canvasHeight: 300,
    });
    expect(tight).toBeGreaterThanOrEqual(90);
    expect(tight + 32).toBeLessThanOrEqual(125);
    /** No free place at all: the clamped position is kept. */
    expect(
      resolveCallPagerTop({
        box: { left: 0, right: 800, top: 0, bottom: 520 },
        obstacles: [{ x: 0, y: 0, w: 800, h: 600 }],
        canvasHeight: 600,
      }),
    ).toBe(568);
  });
});
