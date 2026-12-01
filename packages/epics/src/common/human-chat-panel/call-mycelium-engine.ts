/**
 * What moves in the mycelium layer (#2597 Step E), outside React.
 *
 * React renders the elements once per tile (keyed by the tile, so a speaker change or a join
 * keeps the same nodes); this engine writes their geometry and the voice level straight to the
 * DOM, from the one loop of `useCallMyceliumLoop`. No layout is ever read: every number comes
 * from the rectangles of the solver.
 *
 * Per tile and frame:
 * - the level envelope follows the voice (`call-mycelium-levels.ts`) and lands in the custom
 *   property `--mycelium-level` (the stylesheet turns it into glow and colour);
 * - the edge changes shape (`call-mycelium-edge.ts`), slowly when quiet, faster with the voice,
 *   and is only rewritten when it has really moved;
 * - sparks travel the edge, faster and brighter with the voice, and fade out and back;
 * - the pulses on the speaker's threads run out to the neighbours at the speed of the voice.
 *
 * Reduced motion: the calm edge is drawn once, nothing travels and nothing changes shape; only
 * the level (glow intensity) is still written.
 */
import { myceliumTextHash, myceliumUnit } from './call-layout-mycelium';
import {
  buildCallMyceliumEdgePoints,
  callMyceliumEdgePath,
  callMyceliumPointAt,
  callMyceliumSparkFade,
  callMyceliumVeilPath,
  type CallMyceliumEdgeRect,
} from './call-mycelium-edge';
import {
  CALL_MYCELIUM_SPEAKER_FALLBACK_LEVEL,
  callMyceliumDemoLevel,
  stepCallMyceliumEnvelope,
  type CallMyceliumLevelSource,
} from './call-mycelium-levels';

export const CALL_MYCELIUM_LEVEL_PROPERTY = '--mycelium-level';
/** Same time and curve as the tiles' own `left/top/width/height` transition. */
const MOVE_MS = 240;
/** The longest step one frame may stand for (after a pause, a slow frame). */
const MAX_FRAME_MS = 100;
/** Reduced motion: the level is written this often, at most. */
const REDUCED_INTERVAL_MS = 120;
const SPARK_NODE = 3;
const PATH_UNITS = 1000;

export type CallMyceliumEngineTile = {
  key: string;
  rect: CallMyceliumEdgeRect;
};

export type CallMyceliumEngineSync = {
  /** The svg that holds the edges (`g[data-mycelium-edge]`), or null when none are drawn. */
  edges: Element | null;
  /** The svg that holds the threads (pulses are looked up in it). */
  threads: Element | null;
  tiles: readonly CallMyceliumEngineTile[];
  activeId: string | null;
  source: CallMyceliumLevelSource | null;
  /** Invented levels (local preview). */
  demo: boolean;
  reducedMotion: boolean;
  /** Take new rectangles at once (the window is being resized: the tiles do not glide either). */
  snap: boolean;
};

type Spark = {
  group: SVGElement;
  tail: SVGElement;
  node: SVGElement;
  /** 0..1 of the way around the edge. */
  at: number;
  direction: 1 | -1;
  pace: number;
  seedA: number;
  seedB: number;
  /** Shown only while there is a voice (the second spark of a tile). */
  needsVoice: boolean;
  shown: boolean;
};

type TileState = {
  key: string;
  order: number;
  seed: number;
  level: number;
  writtenLevel: number;
  phase: number;
  drawnPhase: number;
  drawnLevel: number;
  /** Own clock of the sparks' fading. */
  flicker: number;
  from: CallMyceliumEdgeRect;
  to: CallMyceliumEdgeRect;
  current: CallMyceliumEdgeRect;
  moveStart: number | null;
  moving: boolean;
  dirty: boolean;
  points: number[];
  perimeter: number;
  group: SVGElement | null;
  shape: SVGElement | null;
  veil: SVGElement | null;
  sparks: Spark[];
};

/** CSS `ease-out`: cubic-bezier(0, 0, 0.58, 1). */
function easeOut(x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  let lo = 0;
  let hi = 1;
  let t = x;
  for (let i = 0; i < 14; i += 1) {
    t = (lo + hi) / 2;
    const bx = 3 * (1 - t) * t * t * 0.58 + t * t * t;
    if (bx < x) lo = t;
    else hi = t;
  }
  return 3 * (1 - t) * t * t + t * t * t;
}

function sameRect(a: CallMyceliumEdgeRect, b: CallMyceliumEdgeRect): boolean {
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function perimeterOf(points: readonly number[]): number {
  const n = points.length / 2;
  let total = 0;
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    total += Math.hypot(
      points[j * 2]! - points[i * 2]!,
      points[j * 2 + 1]! - points[i * 2 + 1]!,
    );
  }
  return total;
}

function smooth(edge0: number, edge1: number, x: number): number {
  const u = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return u * u * (3 - 2 * u);
}

export type CallMyceliumEngine = {
  /** After every React commit: the elements and what they stand for. Draws what changed. */
  sync(next: CallMyceliumEngineSync): void;
  /** One animation frame. */
  frame(nowMs: number): void;
  /** Smoothed level of a tile, 0..1 (tests, debugging). */
  levelOf(key: string): number;
  dispose(): void;
};

export function createCallMyceliumEngine(): CallMyceliumEngine {
  const states = new Map<string, TileState>();
  let pulses: SVGElement[] = [];
  let pulsePhase = 0;
  let config: Omit<CallMyceliumEngineSync, 'edges' | 'threads' | 'tiles'> = {
    activeId: null,
    source: null,
    demo: false,
    reducedMotion: false,
    snap: false,
  };
  let lastFrame: number | null = null;
  let lastReducedWrite = -Infinity;

  function target(state: TileState, nowMs: number): number {
    if (config.demo) return callMyceliumDemoLevel(state.order, nowMs);
    const measured = config.source ? config.source(state.key, nowMs) : null;
    if (measured != null) return measured;
    return state.key === config.activeId
      ? CALL_MYCELIUM_SPEAKER_FALLBACK_LEVEL
      : 0;
  }

  function writeLevel(state: TileState, force = false): void {
    if (!state.group) return;
    /** Small changes are not worth a style pass; silence itself is always written. */
    const silenced = state.level === 0 && state.writtenLevel !== 0;
    if (
      !force &&
      !silenced &&
      Math.abs(state.level - state.writtenLevel) < 0.01
    ) {
      return;
    }
    state.writtenLevel = state.level;
    state.group.style.setProperty(
      CALL_MYCELIUM_LEVEL_PROPERTY,
      state.level.toFixed(3),
    );
  }

  function drawShape(state: TileState): void {
    const calm = config.reducedMotion;
    state.points = buildCallMyceliumEdgePoints(
      state.current,
      state.seed,
      calm ? 0 : state.phase,
      calm ? 0 : state.level,
    );
    state.perimeter = perimeterOf(state.points);
    state.drawnPhase = state.phase;
    state.drawnLevel = state.level;
    state.dirty = false;
    state.shape?.setAttribute('d', callMyceliumEdgePath(state.points));
    state.veil?.setAttribute(
      'd',
      callMyceliumVeilPath(state.current, state.points),
    );
  }

  function hideSpark(spark: Spark): void {
    if (!spark.shown) return;
    spark.shown = false;
    spark.group.style.opacity = '0';
  }

  function drawSparks(state: TileState, dtS: number): void {
    if (state.sparks.length === 0 || !(state.perimeter > 0)) return;
    const level = state.level;
    /** Pixels a second: a slow walk when quiet, a run with a loud voice. */
    const speed = 20 + 540 * Math.pow(level, 1.2);
    const tailPx = 26 + 96 * level;
    const tail = Math.min(
      PATH_UNITS / 3,
      (tailPx / state.perimeter) * PATH_UNITS,
    );
    const presence = 0.3 + 0.7 * Math.min(1, level * 1.5);
    for (const spark of state.sparks) {
      spark.at =
        (((spark.at +
          (spark.direction * spark.pace * speed * dtS) / state.perimeter) %
          1) +
          1) %
        1;
      const alpha =
        callMyceliumSparkFade(state.flicker, spark.seedA, spark.seedB) *
        presence *
        (spark.needsVoice ? smooth(0.08, 0.3, level) : 1);
      if (alpha < 0.02) {
        hideSpark(spark);
        continue;
      }
      spark.shown = true;
      spark.group.style.opacity = alpha.toFixed(3);
      const head = spark.at * PATH_UNITS;
      /** The tail trails behind the head, whichever way it runs. */
      const start = spark.direction === 1 ? head - tail : head;
      spark.tail.style.strokeDasharray = `${tail.toFixed(1)} ${(
        PATH_UNITS - tail
      ).toFixed(1)}`;
      spark.tail.style.strokeDashoffset = (-start).toFixed(1);
      const [px, py] = callMyceliumPointAt(state.points, spark.at);
      spark.node.setAttribute('x', (px - SPARK_NODE / 2).toFixed(1));
      spark.node.setAttribute('y', (py - SPARK_NODE / 2).toFixed(1));
    }
  }

  function drawPulses(dtS: number): void {
    if (pulses.length === 0) return;
    const speaker = config.activeId ? states.get(config.activeId) : undefined;
    const level = speaker?.level ?? 0;
    pulsePhase = (pulsePhase + dtS * (0.3 + 1.3 * level)) % 1000;
    const opacity = (0.3 + 0.7 * Math.min(1, level * 1.4)).toFixed(3);
    pulses.forEach((pulse, i) => {
      const cycle = (pulsePhase + i * 0.137) % 1;
      /** Dash of 18 on a path of 100: from just before the start to past the end. */
      pulse.style.strokeDashoffset = (18 - cycle * 118).toFixed(1);
      pulse.style.opacity = opacity;
    });
  }

  function frame(nowMs: number): void {
    const dt =
      lastFrame === null
        ? 16
        : Math.min(MAX_FRAME_MS, Math.max(0, nowMs - lastFrame));
    lastFrame = nowMs;
    const dtS = dt / 1000;

    if (config.reducedMotion) {
      /** No motion: only how strongly each edge glows, a few times a second. */
      const write = nowMs - lastReducedWrite >= REDUCED_INTERVAL_MS;
      if (write) lastReducedWrite = nowMs;
      for (const state of states.values()) {
        state.level = stepCallMyceliumEnvelope(
          state.level,
          target(state, nowMs),
          dt,
        );
        if (state.dirty) drawShape(state);
        if (write) writeLevel(state);
      }
      return;
    }

    for (const state of states.values()) {
      state.level = stepCallMyceliumEnvelope(
        state.level,
        target(state, nowMs),
        dt,
      );
      writeLevel(state);
      /** Calm breathing when quiet, quick with the voice. */
      state.phase += dtS * (0.32 + 3.4 * state.level);
      state.flicker += dtS * (0.3 + 1.6 * state.level);

      if (state.moving) {
        if (state.moveStart === null) state.moveStart = nowMs;
        const t = easeOut((nowMs - state.moveStart) / MOVE_MS);
        state.current = {
          x: mix(state.from.x, state.to.x, t),
          y: mix(state.from.y, state.to.y, t),
          w: mix(state.from.w, state.to.w, t),
          h: mix(state.from.h, state.to.h, t),
        };
        if (t >= 1) {
          state.current = state.to;
          state.moving = false;
        }
        state.dirty = true;
      }
      if (
        state.dirty ||
        Math.abs(state.phase - state.drawnPhase) > 0.045 ||
        Math.abs(state.level - state.drawnLevel) > 0.04
      ) {
        drawShape(state);
      }
      drawSparks(state, dtS);
    }
    drawPulses(dtS);
  }

  function sync(next: CallMyceliumEngineSync): void {
    const wasReduced = config.reducedMotion;
    config = {
      activeId: next.activeId,
      source: next.source,
      demo: next.demo,
      reducedMotion: next.reducedMotion,
      snap: next.snap,
    };

    const groups = new Map<string, SVGElement>();
    for (const group of next.edges?.querySelectorAll<SVGElement>(
      '[data-mycelium-edge]',
    ) ?? []) {
      groups.set(group.getAttribute('data-mycelium-edge') ?? '', group);
    }

    const seen = new Set<string>();
    next.tiles.forEach((tile, order) => {
      seen.add(tile.key);
      let state = states.get(tile.key);
      if (!state) {
        const seed = myceliumTextHash(tile.key);
        state = {
          key: tile.key,
          order,
          seed,
          level: 0,
          writtenLevel: -1,
          phase: myceliumUnit(seed, 21) * 40,
          drawnPhase: 0,
          drawnLevel: 0,
          flicker: myceliumUnit(seed, 22) * 40,
          from: tile.rect,
          to: tile.rect,
          current: tile.rect,
          moveStart: null,
          moving: false,
          dirty: true,
          points: [],
          perimeter: 0,
          group: null,
          shape: null,
          veil: null,
          sparks: [],
        };
        states.set(tile.key, state);
      }
      state.order = order;
      const sparkSeed = state.seed;

      if (!sameRect(state.to, tile.rect)) {
        const glide =
          !config.snap && !config.reducedMotion && lastFrame !== null;
        state.from = state.current;
        state.to = tile.rect;
        state.moveStart = null;
        state.moving = glide;
        if (!glide) state.current = tile.rect;
        state.dirty = true;
      } else if (state.moving && (config.snap || config.reducedMotion)) {
        state.moving = false;
        state.current = state.to;
        state.dirty = true;
      }
      if (wasReduced !== config.reducedMotion) state.dirty = true;

      const group = groups.get(tile.key) ?? null;
      const sparkNodes = group
        ? [...group.querySelectorAll<SVGElement>('[data-mycelium-spark]')]
        : [];
      if (group !== state.group || sparkNodes.length !== state.sparks.length) {
        state.group = group;
        state.shape =
          group?.querySelector<SVGElement>('[data-mycelium-edge-shape]') ??
          null;
        state.veil =
          group?.querySelector<SVGElement>('[data-mycelium-edge-veil]') ?? null;
        const previous = state.sparks;
        state.sparks = sparkNodes.flatMap((node, i) => {
          const tail = node.querySelector<SVGElement>(
            '[data-mycelium-spark-tail]',
          );
          const head = node.querySelector<SVGElement>(
            '[data-mycelium-spark-node]',
          );
          if (!tail || !head) return [];
          const spark: Spark = {
            group: node,
            tail,
            node: head,
            at: previous[i]?.at ?? myceliumUnit(sparkSeed, 30 + i),
            direction: i % 2 === 0 ? 1 : -1,
            pace: i === 0 ? 1 : 0.62,
            seedA: myceliumUnit(sparkSeed, 40 + i),
            seedB: myceliumUnit(sparkSeed, 50 + i),
            needsVoice: i > 0,
            shown: true,
          };
          return [spark];
        });
        state.dirty = true;
        state.writtenLevel = -1;
      }
      if (state.dirty) drawShape(state);
      writeLevel(state);
    });

    for (const key of [...states.keys()]) {
      if (!seen.has(key)) states.delete(key);
    }

    pulses = config.reducedMotion
      ? []
      : [
          ...(next.threads?.querySelectorAll<SVGElement>(
            '[data-mycelium-pulse]',
          ) ?? []),
        ];
    /** Pulses and sparks have a place before the first frame comes. */
    if (!config.reducedMotion) {
      for (const state of states.values()) drawSparks(state, 0);
      drawPulses(0);
    }
  }

  return {
    sync,
    frame,
    levelOf: (key) => states.get(key)?.level ?? 0,
    dispose() {
      states.clear();
      pulses = [];
      lastFrame = null;
    },
  };
}
