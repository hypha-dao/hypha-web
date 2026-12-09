import { describe, expect, it } from 'vitest';
import {
  buildMyceliumNetwork,
  CALL_MYCELIUM_PAGE_CAP,
  solveMyceliumLayout,
  type MyceliumPoint,
} from '../call-layout-mycelium';
import {
  solveCallGridLayout,
  solveCallLayout,
  type CallLayoutInput,
  type CallLayoutItem,
  type CallLayoutRect,
  type CallLayoutResult,
} from '../call-layout-solver';

/** #2597 Step E: the mycelium layout and the network drawn behind it. */

const SIZES: ReadonlyArray<[number, number]> = [
  [224, 180],
  [272, 480],
  [320, 568],
  [390, 844],
  [480, 320],
  [640, 420],
  [600, 900],
  [880, 640],
  [1024, 768],
  [1280, 720],
  [1440, 900],
  [1920, 1080],
  [2560, 1440],
];
/** Sizes where the network itself is laid out (large view, room for channels). */
const NETWORK_SIZES = SIZES.filter(([w, h]) => w >= 600 && h >= 420);
const COUNTS = Array.from({ length: 30 }, (_, i) => i + 1);
const INSETS = [
  { top: 0, right: 0, bottom: 0, left: 0 },
  { top: 8, right: 8, bottom: 8, left: 8 },
  { top: 12, right: 40, bottom: 20, left: 6 },
];

function cameras(n: number): CallLayoutItem[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `cam-${i}`,
    kind: 'camera' as const,
    isLocal: i === n - 1,
  }));
}

function input(
  width: number,
  height: number,
  n: number,
  extra: Partial<CallLayoutInput> = {},
): CallLayoutInput {
  return {
    width,
    height,
    gap: 8,
    insets: INSETS[1]!,
    items: cameras(n),
    layout: 'mycelium',
    activeId: null,
    page: 0,
    compact: false,
    ...extra,
  };
}

function visibleOf(res: CallLayoutResult): Array<[string, CallLayoutRect]> {
  return Object.entries(res.rects).filter(([, r]) => r.visible);
}

/** Distance between two rectangles along the axis that separates them (< 0: they overlap). */
function separation(a: CallLayoutRect, b: CallLayoutRect): number {
  return Math.max(
    a.x - (b.x + b.w),
    b.x - (a.x + a.w),
    a.y - (b.y + b.h),
    b.y - (a.y + a.h),
  );
}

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
  if (res.resolved !== 'mycelium') return `resolved ${res.resolved}`;
  if (Object.keys(res.rects).length !== inp.items.length) {
    return 'not every item has a rect';
  }
  const visible = visibleOf(res);
  if (visible.length === 0) return 'nobody is visible';
  for (const [id, r] of Object.entries(res.rects)) {
    for (const v of [r.x, r.y, r.w, r.h]) {
      if (!Number.isInteger(v)) return `${id}: not whole pixels`;
    }
    if (r.x < box.x || r.y < box.y || r.x + r.w > box.r || r.y + r.h > box.b) {
      return `${id}: outside the box ${JSON.stringify(r)}`;
    }
    if (r.visible && (r.w < 1 || r.h < 1 || r.role === 'hidden')) {
      return `${id}: bad visible rect`;
    }
    if (!r.visible && r.role !== 'hidden') return `${id}: hidden with a role`;
  }
  for (let i = 0; i < visible.length; i += 1) {
    for (let j = i + 1; j < visible.length; j += 1) {
      const apart = separation(visible[i]![1], visible[j]![1]);
      if (apart < 0) return `${visible[i]![0]} overlaps ${visible[j]![0]}`;
      if (apart < inp.gap) {
        return `${visible[i]![0]} is ${apart}px from ${visible[j]![0]}`;
      }
    }
  }
  if (res.overflowCount !== inp.items.length - visible.length) {
    return 'overflowCount does not count the hidden items';
  }
  if (res.page < 0 || res.page >= res.pageCount) return 'page out of range';
  return null;
}

describe('mycelium layout invariants (n = 1..30, 224x180 to 2560x1440)', () => {
  it('whole pixels, inside the box, no overlap, at least the gap apart', () => {
    const failures: string[] = [];
    for (const [w, h] of SIZES) {
      for (const n of COUNTS) {
        for (const compact of [false, true]) {
          for (const insets of INSETS) {
            for (const page of [0, 1, 99]) {
              const inp = input(w, h, n, {
                compact,
                page,
                insets,
                gap: compact ? 4 : 8,
                activeId: `cam-${Math.floor(n / 2)}`,
              });
              const problem = violations(inp, solveCallLayout(inp));
              if (problem) {
                failures.push(
                  `${w}x${h} n=${n} c=${compact} p=${page} i=${insets.right}: ${problem}`,
                );
              }
            }
          }
        }
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });

  it('a speaker change never moves a tile', () => {
    const failures: string[] = [];
    for (const [w, h] of SIZES) {
      for (const n of COUNTS) {
        for (const compact of [false, true]) {
          const still = solveCallLayout(input(w, h, n, { compact }));
          for (const activeId of ['cam-0', `cam-${n - 1}`, 'nobody']) {
            const spoken = solveCallLayout(
              input(w, h, n, { compact, activeId }),
            );
            if (JSON.stringify(spoken) !== JSON.stringify(still)) {
              failures.push(`${w}x${h} n=${n} c=${compact} ${activeId}`);
            }
          }
        }
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });

  it('is deterministic: the same input gives the same rectangles', () => {
    for (const [w, h] of SIZES) {
      for (const n of COUNTS) {
        expect(solveCallLayout(input(w, h, n))).toEqual(
          solveCallLayout(input(w, h, n)),
        );
      }
    }
  });

  it('paging shows every person exactly once', () => {
    for (const [w, h] of SIZES) {
      for (const n of COUNTS) {
        const first = solveCallLayout(input(w, h, n));
        const seen: string[] = [];
        for (let page = 0; page < first.pageCount; page += 1) {
          const res = solveCallLayout(input(w, h, n, { page }));
          expect(res.pageCount).toBe(first.pageCount);
          seen.push(...visibleOf(res).map(([id]) => id));
        }
        expect(seen.sort()).toEqual(
          cameras(n)
            .map((item) => item.id)
            .sort(),
        );
      }
    }
  });
});

describe('mycelium layout shape', () => {
  it('large views: one size for everyone, never a small face, at most one page cap', () => {
    for (const [w, h] of NETWORK_SIZES) {
      for (const n of COUNTS) {
        const res = solveCallLayout(input(w, h, n));
        const visible = visibleOf(res).map(([, r]) => r);
        expect(visible.length).toBeLessThanOrEqual(CALL_MYCELIUM_PAGE_CAP);
        expect(new Set(visible.map((r) => `${r.w}x${r.h}`)).size).toBe(1);
        expect(visible.every((r) => r.role === 'main')).toBe(true);
        if (visible.length > 1) {
          expect(visible[0]!.w).toBeGreaterThanOrEqual(160);
          expect(visible[0]!.h).toBeGreaterThanOrEqual(90);
        }
        const aspect = visible[0]!.w / visible[0]!.h;
        expect(aspect).toBeGreaterThan(0.74);
        expect(aspect).toBeLessThan(16 / 9 + 0.02);
      }
    }
  });

  it('seven people in a landscape window sit as 2, 3, 2 (a staggered network, not a table)', () => {
    const res = solveCallLayout(input(1280, 720, 7));
    const tiles = cameras(7).map((item) => res.rects[item.id]!);
    const band = (r: CallLayoutRect) =>
      Math.floor((r.y + r.h / 2 - 8) / ((720 - 16) / 3));
    expect(tiles.map(band)).toEqual([0, 0, 1, 1, 1, 2, 2]);
    /** The stage order is kept: left to right inside a row. */
    expect(tiles[2]!.x).toBeLessThan(tiles[3]!.x);
    expect(tiles[3]!.x).toBeLessThan(tiles[4]!.x);
    /** Staggered: the outer rows start to the right of the middle row. */
    expect(tiles[0]!.x).toBeGreaterThan(tiles[2]!.x + tiles[2]!.w / 4);
    expect(tiles[5]!.x).toBeGreaterThan(tiles[2]!.x + tiles[2]!.w / 4);
  });

  it('one person stays centred with room for the roots around', () => {
    const res = solveCallLayout(input(1280, 720, 1));
    const r = res.rects['cam-0']!;
    expect(Math.abs(r.x + r.w / 2 - 640)).toBeLessThanOrEqual(1);
    expect(Math.abs(r.y + r.h / 2 - 360)).toBeLessThanOrEqual(1);
    expect(r.w).toBeGreaterThan(1280 * 0.7);
  });

  it('compact windows and small boxes use the grid', () => {
    const cases: CallLayoutInput[] = [
      input(1280, 720, 6, { compact: true, gap: 4 }),
      input(320, 568, 5),
      input(224, 180, 3),
    ];
    for (const inp of cases) {
      const m = solveCallLayout(inp);
      const g = solveCallLayout({ ...inp, layout: 'grid' });
      expect(m.rects).toEqual(g.rects);
      expect(m.resolved).toBe('mycelium');
    }
  });

  it('called directly it matches the solver contract', () => {
    const inp = input(1440, 900, 25, { page: 1 });
    const direct = solveMyceliumLayout(inp, solveCallGridLayout);
    expect(direct.page).toBe(1);
    expect(direct.pageCount).toBe(2);
    expect(direct.split).toBeNull();
    expect(Object.keys(direct.rects)).toHaveLength(25 - CALL_MYCELIUM_PAGE_CAP);
    expect(direct.overflowCount).toBe(CALL_MYCELIUM_PAGE_CAP);
  });
});

function insideRect(p: MyceliumPoint, r: CallLayoutRect, grow = 0): boolean {
  return (
    p[0] > r.x - grow &&
    p[0] < r.x + r.w + grow &&
    p[1] > r.y - grow &&
    p[1] < r.y + r.h + grow
  );
}

describe('mycelium network (threads behind the tiles)', () => {
  it('is deterministic and does not depend on the key order of the rects', () => {
    const res = solveCallLayout(input(1440, 900, 9));
    const reversed = Object.fromEntries(Object.entries(res.rects).reverse());
    expect(buildMyceliumNetwork(reversed, 1440, 900)).toEqual(
      buildMyceliumNetwork(res.rects, 1440, 900),
    );
  });

  it('joins everyone on the page into one network, with nothing drawn over a face', () => {
    const failures: string[] = [];
    for (const [w, h] of NETWORK_SIZES) {
      for (const n of COUNTS) {
        const res = solveCallLayout(input(w, h, n));
        const visible = visibleOf(res);
        const tiles = new Map(visible);
        const { threads } = buildMyceliumNetwork(res.rects, w, h);
        const where = `${w}x${h} n=${n}`;

        const keys = threads.map((t) => t.key);
        if (new Set(keys).size !== keys.length) failures.push(`${where}: keys`);

        for (const t of threads) {
          const points = [
            ...t.path,
            ...t.span,
            ...(t.sprout ? [t.sprout] : []),
          ];
          if (points.some((p) => !p.every(Number.isFinite))) {
            failures.push(`${where}: ${t.key} not finite`);
          }
          if (!tiles.has(t.from) || (t.to !== null && !tiles.has(t.to))) {
            failures.push(`${where}: ${t.key} reaches a hidden tile`);
          }
          /** Junctions and sprout tips are the visible marks: never under or on a tile. */
          const marks = [t.path[1], ...(t.sprout ? [t.sprout] : [])];
          for (const [id, r] of visible) {
            if (marks.some((p) => insideRect(p, r, 2))) {
              failures.push(`${where}: ${t.key} mark on ${id}`);
            }
            /** The visible span starts and ends at a tile edge, not inside a tile. */
            if (t.span.some((p) => insideRect(p, r, -1))) {
              failures.push(`${where}: ${t.key} span inside ${id}`);
            }
          }
          if (
            t.path[1][0] < 0 ||
            t.path[1][1] < 0 ||
            t.path[1][0] > w ||
            t.path[1][1] > h
          ) {
            failures.push(`${where}: ${t.key} junction off canvas`);
          }
        }

        /** One network: every tile reachable from the first through links. */
        const reached = new Set<string>([visible[0]![0]]);
        let grew = true;
        while (grew) {
          grew = false;
          for (const t of threads) {
            if (t.to === null) continue;
            if (reached.has(t.from) !== reached.has(t.to)) {
              reached.add(t.from);
              reached.add(t.to);
              grew = true;
            }
          }
        }
        if (reached.size !== visible.length) {
          failures.push(`${where}: ${reached.size}/${visible.length} joined`);
        }
        if (!threads.some((t) => t.kind === 'root')) {
          failures.push(`${where}: no roots`);
        }
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });

  it('ignores hidden tiles and draws nothing without tiles or a canvas', () => {
    const res = solveCallLayout(input(1440, 900, 25));
    const hidden = Object.entries(res.rects)
      .filter(([, r]) => !r.visible)
      .map(([id]) => id);
    expect(hidden.length).toBeGreaterThan(0);
    const { threads } = buildMyceliumNetwork(res.rects, 1440, 900);
    expect(
      threads.some(
        (t) => hidden.includes(t.from) || hidden.includes(t.to ?? ''),
      ),
    ).toBe(false);
    expect(buildMyceliumNetwork({}, 1440, 900).threads).toEqual([]);
    expect(buildMyceliumNetwork(res.rects, 0, 0).threads).toEqual([]);
  });

  it('a join keeps the keys of the threads between people who were already joined', () => {
    const before = buildMyceliumNetwork(
      solveCallLayout(input(1280, 720, 2)).rects,
      1280,
      720,
    );
    const after = buildMyceliumNetwork(
      solveCallLayout(input(1280, 720, 3)).rects,
      1280,
      720,
    );
    const links = (net: typeof before) =>
      net.threads.filter((t) => t.kind === 'link').map((t) => t.key);
    expect(links(before)).toEqual(['cam-0|cam-1']);
    expect(links(after)).toContain('cam-0|cam-1');
    expect(links(after).length).toBeGreaterThan(1);
  });
});
