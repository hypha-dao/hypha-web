import { describe, expect, it } from 'vitest';
import {
  CALL_CAMERA_LAYOUT_IDS,
  CALL_PORTRAIT_GRID_PAGE_SIZE,
  CALL_SHARE_LAYOUT_IDS,
  solveCallLayout,
  type CallLayoutId,
  type CallLayoutInput,
  type CallLayoutItem,
  type CallLayoutRect,
  type CallLayoutResult,
} from '../call-layout-solver';

const SIZES: ReadonlyArray<[number, number]> = [
  [224, 180],
  [272, 480],
  [320, 568],
  [390, 844],
  [480, 320],
  [640, 420],
  [880, 640],
  [1024, 768],
  [1280, 720],
  [1440, 900],
  [1920, 1080],
  [2560, 1440],
];
const COUNTS = Array.from({ length: 30 }, (_, i) => i + 1);

function cameras(n: number): CallLayoutItem[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `cam-${i}`,
    kind: 'camera' as const,
    isLocal: i === n - 1,
  }));
}

function withShare(n: number): CallLayoutItem[] {
  return [{ id: 'share-0', kind: 'share', isLocal: false }, ...cameras(n)];
}

function input(
  width: number,
  height: number,
  items: CallLayoutItem[],
  layout: CallLayoutId,
  extra: Partial<CallLayoutInput> = {},
): CallLayoutInput {
  return {
    width,
    height,
    gap: 8,
    insets: { top: 0, right: 0, bottom: 0, left: 0 },
    items,
    layout,
    activeId: null,
    page: 0,
    compact: false,
    ...extra,
  };
}

function overlaps(a: CallLayoutRect, b: CallLayoutRect): boolean {
  return (
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  );
}

/** Every invariant that holds for any layout; returns a message for the first failure. */
function violations(
  inp: CallLayoutInput,
  res: CallLayoutResult,
): string | null {
  const box = {
    x: inp.insets.left,
    y: inp.insets.top,
    r: inp.width - inp.insets.right,
    b: inp.height - inp.insets.bottom,
  };
  const ids = Object.keys(res.rects);
  if (ids.length !== inp.items.length) return 'not every item has a rect';
  const visible: Array<[string, CallLayoutRect]> = [];
  for (const id of ids) {
    const r = res.rects[id]!;
    for (const v of [r.x, r.y, r.w, r.h]) {
      if (!Number.isInteger(v)) return `${id}: not whole pixels`;
    }
    if (r.x < box.x || r.y < box.y || r.x + r.w > box.r || r.y + r.h > box.b) {
      return `${id}: outside the box ${JSON.stringify(r)}`;
    }
    if (r.visible) {
      if (r.w < 1 || r.h < 1) return `${id}: empty visible rect`;
      if (r.role === 'hidden') return `${id}: visible but hidden role`;
      visible.push([id, r]);
    } else if (r.role !== 'hidden') {
      return `${id}: hidden with a role`;
    }
  }
  for (let i = 0; i < visible.length; i += 1) {
    for (let j = i + 1; j < visible.length; j += 1) {
      if (overlaps(visible[i]![1], visible[j]![1])) {
        return `${visible[i]![0]} overlaps ${visible[j]![0]}`;
      }
    }
  }
  if (res.overflowCount !== inp.items.length - visible.length) {
    return 'overflowCount does not count the hidden items';
  }
  if (res.page < 0 || res.page >= res.pageCount) return 'page out of range';

  /** No empty cells: grid rows are full except the last, which is centred. */
  const grid = visible.filter(([, r]) => r.role === 'grid').map(([, r]) => r);
  if (grid.length > 0) {
    const rows = new Map<number, CallLayoutRect[]>();
    for (const r of grid) rows.set(r.y, [...(rows.get(r.y) ?? []), r]);
    const ordered = [...rows.entries()].sort((a, b) => a[0] - b[0]);
    const full = ordered[0]![1].length;
    for (let i = 0; i < ordered.length; i += 1) {
      const count = ordered[i]![1].length;
      if (i < ordered.length - 1 && count !== full)
        return 'a grid row is not full';
      if (count > full) return 'last row longer than the others';
    }
    const last = ordered[ordered.length - 1]![1];
    const left = Math.min(...last.map((r) => r.x));
    const right = Math.max(...last.map((r) => r.x + r.w));
    const first = ordered[0]![1];
    const fLeft = Math.min(...first.map((r) => r.x));
    const fRight = Math.max(...first.map((r) => r.x + r.w));
    if (Math.abs(left + right - (fLeft + fRight)) > 2) {
      return 'last grid row not centred';
    }
    /** A portrait box allows 3:4; the participant pane of a share layout can be one. */
    const portraitBox =
      inp.items.some((item) => item.kind === 'share') ||
      inp.height - inp.insets.top - inp.insets.bottom >
        inp.width - inp.insets.left - inp.insets.right;
    const minA = portraitBox ? 3 / 4 : 4 / 3;
    for (const r of grid) {
      const a = r.w / r.h;
      // whole-pixel rounding moves tiny tiles a little off the exact bound
      const slack = 1 / Math.min(r.w, r.h) + 0.01;
      if (a < minA - slack || a > 16 / 9 + slack) {
        return `grid tile aspect ${a.toFixed(3)} outside the range`;
      }
    }
  }
  return null;
}

function sweep(
  make: (n: number) => CallLayoutItem[],
  layouts: readonly CallLayoutId[],
  extra: Partial<CallLayoutInput> = {},
): string[] {
  const failures: string[] = [];
  for (const [w, h] of SIZES) {
    for (const n of COUNTS) {
      for (const layout of layouts) {
        for (const compact of [false, true]) {
          const items = make(n);
          for (const page of [0, 1, 99]) {
            const inp = input(w, h, items, layout, {
              compact,
              page,
              gap: compact ? 4 : 8,
              activeId: items[Math.floor(n / 2)]!.id,
              ...extra,
            });
            const problem = violations(inp, solveCallLayout(inp));
            if (problem)
              failures.push(
                `${w}x${h} n=${n} ${layout} c=${compact} p=${page}: ${problem}`,
              );
          }
        }
      }
    }
  }
  return failures;
}

describe('solveCallLayout invariants (n = 1..30, 224x180 to 2560x1440)', () => {
  it('camera layouts: whole pixels, inside the box, no overlap, no empty cells', () => {
    expect(sweep(cameras, CALL_CAMERA_LAYOUT_IDS).slice(0, 5)).toEqual([]);
  });

  it('share layouts hold the same invariants, at the default and extreme split ratios', () => {
    expect(sweep(withShare, CALL_SHARE_LAYOUT_IDS).slice(0, 5)).toEqual([]);
    expect(
      sweep(withShare, CALL_SHARE_LAYOUT_IDS, { splitRatio: 0.12 }).slice(0, 5),
    ).toEqual([]);
    expect(
      sweep(withShare, CALL_SHARE_LAYOUT_IDS, { splitRatio: 0.9 }).slice(0, 5),
    ).toEqual([]);
  });

  it('tiny inner heights and widths: a split always draws both panes, else the share takes the box', () => {
    const failures: string[] = [];
    for (const layout of CALL_SHARE_LAYOUT_IDS) {
      for (const ratio of [undefined, 0.12, 0.9]) {
        for (let inner = 1; inner <= 60; inner += 1) {
          for (const [w, h] of [
            [640, inner],
            [inner, 480],
          ] as const) {
            for (const n of [1, 3, 8]) {
              const inp = input(w, h, withShare(n), layout, {
                splitRatio: ratio,
                compact: true,
                gap: 4,
              });
              const res = solveCallLayout(inp);
              const tag = `${layout} r=${ratio} ${w}x${h} n=${n}`;
              const problem = violations(inp, res);
              /** Whole-pixel rounding of 1-2 px tiles is not what this checks. */
              if (problem && !problem.includes('aspect')) {
                failures.push(`${tag}: ${problem}`);
              }
              const share = res.rects['share-0']!;
              const people = Object.entries(res.rects).filter(
                ([id, r]) => id !== 'share-0' && r.visible,
              );
              if (res.split && (!share.visible || people.length === 0)) {
                failures.push(`${tag}: split with an empty pane`);
              }
              if (!res.split && layout !== 'focus' && people.length > 0) {
                failures.push(`${tag}: people visible without a split`);
              }
            }
          }
        }
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });

  it('respects insets', () => {
    const failures = sweep(cameras, ['grid', 'speaker', 'sidebar'], {
      insets: { top: 12, right: 40, bottom: 20, left: 6 },
    });
    expect(failures.slice(0, 5)).toEqual([]);
  });

  it('paging reaches every item (grid, speaker, share strip and share side)', () => {
    const cases: Array<[CallLayoutId, (n: number) => CallLayoutItem[]]> = [
      ['grid', cameras],
      ['speaker', cameras],
      ['sidebar', cameras],
      ['auto', cameras],
      ['shareStrip', withShare],
      ['shareSide', withShare],
    ];
    for (const [w, h] of SIZES) {
      for (const [layout, make] of cases) {
        const items = make(30);
        const first = solveCallLayout(input(w, h, items, layout));
        const seen = new Set<string>();
        for (let page = 0; page < first.pageCount; page += 1) {
          const res = solveCallLayout(input(w, h, items, layout, { page }));
          for (const [id, r] of Object.entries(res.rects)) {
            if (r.visible) seen.add(id);
          }
        }
        expect(seen.size, `${w}x${h} ${layout}`).toBe(items.length);
      }
    }
  });
});

describe('solveCallLayout automatic layout', () => {
  it('1 person fills the box', () => {
    const res = solveCallLayout(input(1280, 720, cameras(1), 'auto'));
    expect(res.rects['cam-0']).toMatchObject({
      x: 0,
      y: 0,
      w: 1280,
      h: 720,
      role: 'main',
    });
  });

  it('large views, cameras only: 2 or more people are the mycelium network', () => {
    for (const [w, h] of [
      [1280, 720],
      [1920, 1080],
      [880, 640],
    ] as const) {
      for (const n of [2, 3, 6, 9, 10, 14, 30]) {
        const auto = solveCallLayout(input(w, h, cameras(n), 'auto'));
        expect(auto.resolved, `${w}x${h} n=${n}`).toBe('mycelium');
        /** The same rectangles as the layout picked by hand: one network, not two. */
        expect(auto).toEqual(
          solveCallLayout(input(w, h, cameras(n), 'mycelium')),
        );
        expect(
          Object.values(auto.rects)
            .filter((r) => r.visible)
            .every((r) => r.role === 'main'),
        ).toBe(true);
      }
    }
    /** An id that is not a layout reads as automatic. */
    expect(
      solveCallLayout(
        input(1280, 720, cameras(4), 'not-a-layout' as CallLayoutId),
      ).resolved,
    ).toBe('mycelium');
  });

  it('large views: 1 person alone is never a network', () => {
    expect(
      solveCallLayout(input(1920, 1080, cameras(1), 'auto')).resolved,
    ).toBe('full');
  });

  it('a layout picked by hand is kept as it is: never the network', () => {
    for (const layout of ['grid', 'speaker', 'sidebar', 'focus'] as const) {
      for (const n of [2, 6, 14]) {
        expect(
          solveCallLayout(input(1280, 720, cameras(n), layout)).resolved,
          `${layout} n=${n}`,
        ).toBe(layout);
      }
    }
  });

  it('a large view too small for the network keeps the layout by count', () => {
    const tall = solveCallLayout(input(390, 844, cameras(2), 'auto'));
    expect(tall.resolved).toBe('duo');
    expect(tall.rects['cam-0']!.x).toBe(tall.rects['cam-1']!.x);
    const small = solveCallLayout(input(470, 290, cameras(5), 'auto'));
    expect(small.resolved).toBe('grid');
    expect(Object.values(small.rects).every((r) => r.role === 'grid')).toBe(
      true,
    );
  });

  it('2 people in a compact window: the other person is main, self is small', () => {
    const res = solveCallLayout(
      input(480, 320, cameras(2), 'auto', { compact: true, gap: 4 }),
    );
    expect(res.resolved).toBe('duoCompact');
    // cam-1 is the local one
    expect(res.rects['cam-0']!.role).toBe('main');
    expect(res.rects['cam-1']!.role).toBe('strip');
    const area = (r: CallLayoutRect) => r.w * r.h;
    expect(area(res.rects['cam-1']!)).toBeLessThan(
      area(res.rects['cam-0']!) / 2,
    );
  });

  it('compact windows, 3 to 9 people: one grid page (never the network, at any size)', () => {
    for (const [w, h] of [
      [480, 320],
      [1280, 720],
    ] as const) {
      for (let n = 3; n <= 9; n += 1) {
        const res = solveCallLayout(
          input(w, h, cameras(n), 'auto', { compact: true, gap: 4 }),
        );
        expect(res.resolved).toBe('grid');
        expect(res.pageCount).toBe(1);
        expect(Object.values(res.rects).every((r) => r.role === 'grid')).toBe(
          true,
        );
      }
    }
  });

  it('compact windows, 10+ people: speaker with a paged strip in landscape, grid pages of 9 in portrait', () => {
    const compact = { compact: true, gap: 4 };
    const wide = solveCallLayout(
      input(1280, 720, cameras(14), 'auto', compact),
    );
    expect(wide.resolved).toBe('speaker');
    expect(
      Object.values(wide.rects).filter((r) => r.role === 'main'),
    ).toHaveLength(1);
    const tall = solveCallLayout(input(390, 844, cameras(14), 'auto', compact));
    expect(tall.resolved).toBe('grid');
    expect(tall.pageCount).toBe(2);
    expect(Object.values(tall.rects).filter((r) => r.visible)).toHaveLength(
      CALL_PORTRAIT_GRID_PAGE_SIZE,
    );
  });

  it('a share: side by side when wide, stacked when portrait', () => {
    const wide = solveCallLayout(input(1280, 720, withShare(3), 'auto'));
    expect(wide.resolved).toBe('shareSide');
    expect(wide.split).toEqual({ kind: 'sideBySide', orientation: 'vertical' });
    expect(wide.rects['share-0']!.role).toBe('main');
    const tall = solveCallLayout(input(390, 844, withShare(3), 'auto'));
    expect(tall.split?.orientation).toBe('horizontal');
    expect(tall.rects['cam-0']!.y).toBeGreaterThan(tall.rects['share-0']!.y);
  });

  it('a camera layout id with a share present falls back to the share auto layout', () => {
    const res = solveCallLayout(input(1280, 720, withShare(3), 'grid'));
    expect(res.resolved).toBe('shareSide');
  });
});

describe('solveCallLayout stability', () => {
  it('a speaker change never moves a grid tile', () => {
    for (const n of [3, 5, 9]) {
      for (const layout of ['auto', 'grid'] as const) {
        const items = cameras(n);
        const a = solveCallLayout(
          input(1280, 720, items, layout, { activeId: 'cam-0' }),
        );
        const b = solveCallLayout(
          input(1280, 720, items, layout, { activeId: 'cam-2' }),
        );
        expect(b.rects).toEqual(a.rects);
      }
    }
  });

  it('speaker layout puts the active speaker in the main rect', () => {
    const items = cameras(5);
    const res = solveCallLayout(
      input(1280, 720, items, 'speaker', { activeId: 'cam-3' }),
    );
    expect(res.rects['cam-3']!.role).toBe('main');
  });

  it('focus shows the chosen item only, and the share by default', () => {
    const res = solveCallLayout(
      input(1280, 720, cameras(4), 'focus', { focusId: 'cam-2' }),
    );
    expect(res.rects['cam-2']!.role).toBe('main');
    expect(res.overflowCount).toBe(3);
    const share = solveCallLayout(input(1280, 720, withShare(4), 'focus'));
    expect(share.rects['share-0']!.role).toBe('main');
  });

  it('the split ratio moves the divider of the share layouts', () => {
    const narrow = solveCallLayout(
      input(1280, 720, withShare(3), 'shareSide', { splitRatio: 0.5 }),
    );
    const wide = solveCallLayout(
      input(1280, 720, withShare(3), 'shareSide', { splitRatio: 0.8 }),
    );
    expect(wide.rects['share-0']!.w).toBeGreaterThan(
      narrow.rects['share-0']!.w,
    );
  });

  it('shareSpeaker shows the share and the active speaker', () => {
    const res = solveCallLayout(
      input(1280, 720, withShare(4), 'shareSpeaker', { activeId: 'cam-2' }),
    );
    expect(res.rects['cam-2']!.visible).toBe(true);
    expect(res.rects['share-0']!.role).toBe('main');
    expect(res.rects['cam-2']!.y).toBeLessThan(res.rects['share-0']!.y);
  });

  it('a zero-sized box hides everything', () => {
    const res = solveCallLayout(input(0, 0, cameras(3), 'grid'));
    expect(Object.values(res.rects).every((r) => !r.visible)).toBe(true);
  });

  it('mycelium resolves as mycelium and keeps tiles still on a speaker change', () => {
    const items = cameras(6);
    const a = solveCallLayout({
      ...input(1280, 720, items, 'mycelium'),
      activeId: 'cam-0',
    });
    const b = solveCallLayout({
      ...input(1280, 720, items, 'mycelium'),
      activeId: 'cam-4',
    });
    expect(a.resolved).toBe('mycelium');
    expect(b.rects).toEqual(a.rects);
  });
});

describe('solveCallLayout compact windows (dock, PiP, phone)', () => {
  const compact = { compact: true, gap: 4 };

  it('speaker on a portrait phone: the strip shows three people across, not one', () => {
    const items = cameras(6);
    const res = solveCallLayout(
      input(390, 700, items, 'speaker', { ...compact, activeId: 'cam-0' }),
    );
    const strip = Object.values(res.rects).filter(
      (r) => r.visible && r.role === 'strip',
    );
    expect(strip).toHaveLength(3);
    expect(res.rects['cam-0']!.role).toBe('main');
    expect(res.rects['cam-0']!.h).toBeGreaterThan(500);
  });

  it('shareStrip on a portrait phone: the share on top, the people in a grid under it', () => {
    const res = solveCallLayout(
      input(390, 700, withShare(6), 'shareStrip', compact),
    );
    const share = res.rects['share-0']!;
    expect(share.role).toBe('main');
    expect(share.y).toBe(0);
    expect(share.h).toBeLessThanOrEqual(420);
    const people = Object.entries(res.rects).filter(
      ([id, r]) => id !== 'share-0' && r.visible,
    );
    expect(people).toHaveLength(6);
    for (const [, r] of people) expect(r.y).toBeGreaterThan(share.y + share.h);
    expect(res.split?.orientation).toBe('horizontal');
  });

  it('shareStrip in a landscape dock keeps the strip under the share', () => {
    const res = solveCallLayout(
      input(480, 320, withShare(4), 'shareStrip', compact),
    );
    const strip = Object.values(res.rects).filter(
      (r) => r.visible && r.role === 'strip',
    );
    expect(strip.length).toBeGreaterThanOrEqual(2);
    expect(res.rects['share-0']!.w).toBe(480);
  });

  it('paging reaches every item in compact windows (speaker, share strip)', () => {
    const cases: Array<[CallLayoutId, (n: number) => CallLayoutItem[]]> = [
      ['speaker', cameras],
      ['grid', cameras],
      ['shareStrip', withShare],
    ];
    for (const [w, h] of [
      [224, 180],
      [480, 320],
      [390, 700],
      [272, 480],
    ] as const) {
      for (const [layout, make] of cases) {
        const items = make(14);
        const first = solveCallLayout(input(w, h, items, layout, compact));
        const seen = new Set<string>();
        for (let page = 0; page < first.pageCount; page += 1) {
          const res = solveCallLayout(
            input(w, h, items, layout, { ...compact, page }),
          );
          for (const [id, r] of Object.entries(res.rects)) {
            if (r.visible) seen.add(id);
          }
        }
        expect(seen.size, `${w}x${h} ${layout}`).toBe(items.length);
      }
    }
  });
});
