/**
 * What moves in the mycelium layer (#2597 Step E), outside React.
 *
 * React renders the elements once per tile (keyed by the tile, so a speaker change or a join
 * keeps the same nodes); this engine writes their place and the voice level straight to the DOM,
 * from the one loop of `useCallMyceliumLoop`. No layout is ever read: every number comes from
 * the rectangles of the solver.
 *
 * Per tile and frame:
 * - the level envelope follows the voice (`call-mycelium-levels.ts`) and lands in the custom
 *   property `--mycelium-level` (the stylesheet turns it into the glow around the tile);
 * - light motes travel the smooth orbit around the tile (`call-mycelium-edge.ts`): one slow faint
 *   wanderer when quiet, more of them, faster and brighter with the voice, each fading out and
 *   back on its own rhythm;
 * - waves of light leave the tile into the background: a calm breath every few seconds when
 *   quiet, quick and stronger with the voice;
 * - the pulses on the speaker's threads run out to the neighbours at the speed of the voice.
 *
 * Per thread and frame (`call-mycelium-signals.ts`): the threads of everybody who is talking take
 * a stronger accent with the voice (`--mycelium-excite`), and signals travel out of the speaker's
 * tile along them, more and faster the louder the voice. The real voice counts here, never the
 * lift of the entrance.
 *
 * Only motes and waves (leaves, never an ancestor of a `<video>`) are moved with a `transform`.
 *
 * The entrance (`startIntro`, see `call-mycelium-intro.ts`) runs in the same loop: for a couple
 * of seconds a wave of light, lit threads and glints are written too, and every tile's level is
 * lifted as the wave reaches it. When it is over its elements are hidden and nothing more of it
 * is computed.
 *
 * Reduced motion: the soft rim is static, nothing travels and nothing pulses; only the level
 * (glow intensity) and the excitation of the threads (colour) are still written.
 */
import { myceliumTextHash, myceliumUnit } from './call-layout-mycelium';
import {
  CALL_MYCELIUM_GLOW_INSET,
  callMyceliumFeather,
  callMyceliumMoteCapacity,
  callMyceliumMoteFade,
  callMyceliumMotePresence,
  callMyceliumMoteSpeed,
  callMyceliumNearestGap,
  callMyceliumOrbit,
  callMyceliumOrbitLength,
  callMyceliumOrbitPointAt,
  callMyceliumWaveLife,
  callMyceliumWaveRate,
  callMyceliumWaveBlur,
  callMyceliumWaveOutMax,
  callMyceliumWaveReach,
  callMyceliumWaveShape,
  callMyceliumWaveStrength,
  type CallMyceliumEdgeRect,
  type CallMyceliumOrbit,
} from './call-mycelium-edge';
import {
  callMyceliumIntroArrivalMs,
  callMyceliumIntroDone,
  callMyceliumIntroFront,
  callMyceliumIntroGlare,
  callMyceliumIntroLevel,
  callMyceliumIntroReach,
  callMyceliumIntroSpark,
  callMyceliumIntroThreads,
} from './call-mycelium-intro';
import {
  callMyceliumSignalAlpha,
  callMyceliumSignalDashPx,
  callMyceliumSpanLength,
  createCallMyceliumSignalField,
  type CallMyceliumSignalKind,
} from './call-mycelium-signals';
import {
  CALL_MYCELIUM_SPEAKER_FALLBACK_LEVEL,
  callMyceliumDemoLevel,
  stepCallMyceliumEnvelope,
  type CallMyceliumLevelSource,
} from './call-mycelium-levels';

export const CALL_MYCELIUM_LEVEL_PROPERTY = '--mycelium-level';
/** On a thread's `[data-mycelium-excite]`: how excited it is by the voices at its ends, 0..1. */
export const CALL_MYCELIUM_EXCITE_PROPERTY = '--mycelium-excite';
/** A ripple is a wide soft band: it is never as bright as a signal. */
const RIPPLE_OPACITY = 0.5;
/** Same time and curve as the tiles' own `left/top/width/height` transition. */
const MOVE_MS = 240;
/** The longest step one frame may stand for (after a pause, a slow frame). */
const MAX_FRAME_MS = 100;
/** Reduced motion: the level is written this often, at most. */
const REDUCED_INTERVAL_MS = 120;
export const CALL_MYCELIUM_FEATHER_PROPERTY = '--mycelium-feather';
export const CALL_MYCELIUM_RADIUS_PROPERTY = '--mycelium-radius';
/** Blur of the waves' outer glow, bounded by the gap to the nearest neighbour. */
export const CALL_MYCELIUM_WAVE_BLUR_PROPERTY = '--mycelium-wave-blur';
/** The motes travel this far outside the tile's rectangle (the rim has faded out by then). */
const MOTE_OUTSET = 1;

export type CallMyceliumEngineTile = {
  key: string;
  rect: CallMyceliumEdgeRect;
};

/** A thread, as far as the engine cares: who it joins and the part a signal travels. */
export type CallMyceliumEngineThread = {
  key: string;
  from: string;
  to: string | null;
  span: readonly (readonly [number, number])[];
};

export type CallMyceliumEngineSync = {
  /** Holds the soft edges (`[data-mycelium-edge]`), or null when none are drawn. */
  edges: Element | null;
  /** The svg that holds the threads (pulses are looked up in it). */
  threads: Element | null;
  tiles: readonly CallMyceliumEngineTile[];
  /**
   * The threads of the network (keep the same array while the network is the same). Their
   * `[data-mycelium-excite]` and the pool of `[data-mycelium-signal]` are looked up in `threads`.
   * `span` is the part of the thread a signal travels, from the `from` tile outwards.
   */
  network?: readonly CallMyceliumEngineThread[] | null;
  activeId: string | null;
  source: CallMyceliumLevelSource | null;
  /** Invented levels (local preview). */
  demo: boolean;
  /**
   * How strongly a tile's edge glows whatever its voice does (an in-call state), 0..1. `tSeconds`
   * is null where nothing may move. Threads and signals keep following the real voice.
   */
  lift?: ((key: string, tSeconds: number | null) => number) | null;
  /** How fast a tile's motes and waves live (an in-call state, the call's energy): 1 normal. */
  tempo?: ((key: string) => number) | null;
  /** How readily a tile sends waves: 0 none, 1 as ever. */
  waveGate?: ((key: string) => number) | null;
  reducedMotion: boolean;
  /** Take new rectangles at once (the window is being resized: the tiles do not glide either). */
  snap: boolean;
  /** Stage size: the entrance runs from its centre to its far corner. */
  width?: number;
  height?: number;
};

/** Set on the roots of the entrance while it plays; they are not displayed without it. */
export const CALL_MYCELIUM_INTRO_ATTRIBUTE = 'data-mycelium-intro';

type Mote = {
  el: HTMLElement;
  /** 0..1 of the way around the orbit. */
  at: number;
  direction: 1 | -1;
  pace: number;
  seedA: number;
  seedB: number;
  shown: boolean;
};

type Wave = {
  el: HTMLElement;
  alive: boolean;
  /** Seconds since it was born. */
  age: number;
  life: number;
  strength: number;
  reach: number;
};

type TileState = {
  key: string;
  order: number;
  seed: number;
  /** What is shown: the voice, or the entrance or a state while they lift the tile above it. */
  level: number;
  /** `level` without the lift of a state: what the pulses on the threads run at. */
  threadLevel: number;
  /** The envelope of the real voice. */
  voice: number;
  /** 0..1 from the centre of the stage to its far corner: when the entrance reaches the tile. */
  reach: number;
  introWaved: boolean;
  writtenLevel: number;
  /** Own clock of the motes' fading and wandering. */
  flicker: number;
  from: CallMyceliumEdgeRect;
  to: CallMyceliumEdgeRect;
  current: CallMyceliumEdgeRect;
  moveStart: number | null;
  moving: boolean;
  dirty: boolean;
  /** The motes' path, in the coordinates of the tile's own box. */
  orbit: CallMyceliumOrbit;
  orbitLength: number;
  box: HTMLElement | null;
  rim: HTMLElement | null;
  /** Where the waves start: this far inside the tile's border. */
  glowInset: number;
  motes: Mote[];
  waves: Wave[];
  /** Fills up at the rate of the voice; a wave is born each time it is full. */
  waveCharge: number;
  waveFull: number;
  waveCount: number;
  /** Free space to the nearest other tile: a wave stops short of it. */
  gap: number;
  /** Blur of the waves' outer glow, in pixels (bounded by `gap`). */
  waveBlur: number;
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

function px(n: number): string {
  return `${Math.round(n)}px`;
}

const EMPTY_ORBIT: CallMyceliumOrbit = { x: 0, y: 0, w: 0, h: 0, r: 0 };
const NO_THREADS: readonly CallMyceliumEngineThread[] = [];

export type CallMyceliumEngine = {
  /** After every React commit: the elements and what they stand for. Draws what changed. */
  sync(next: CallMyceliumEngineSync): void;
  /** One animation frame. */
  frame(nowMs: number): void;
  /** Smoothed level of a tile, 0..1 (tests, debugging). */
  levelOf(key: string): number;
  /** How excited a thread is by the voices at its ends, 0..1 (tests, debugging). */
  excitationOf(threadKey: string): number;
  /** Signals and ripples on their way (tests, debugging). */
  signalCount(): number;
  /**
   * Play the entrance once, from the next frame on (`strength` 1 full, small quiet, 0 none).
   * `onStart` runs when its first frame is drawn. Nothing happens with reduced motion.
   */
  startIntro(strength: number, onStart?: () => void): void;
  introPlaying(): boolean;
  dispose(): void;
};

export function createCallMyceliumEngine(): CallMyceliumEngine {
  const states = new Map<string, TileState>();
  let pulses: SVGElement[] = [];
  let pulsePhase = 0;
  let config: Pick<
    CallMyceliumEngineSync,
    | 'activeId'
    | 'source'
    | 'demo'
    | 'lift'
    | 'tempo'
    | 'waveGate'
    | 'reducedMotion'
    | 'snap'
  > = {
    activeId: null,
    source: null,
    demo: false,
    reducedMotion: false,
    snap: false,
  };
  let lastFrame: number | null = null;
  let lastReducedWrite = -Infinity;
  /** The entrance: `start` is the time of the first frame that draws it. */
  let intro: {
    strength: number;
    start: number | null;
    onStart?: () => void;
  } | null = null;
  let introRoots: Element[] = [];
  let introRings: { el: HTMLElement; gain: number }[] = [];
  let introBlooms: HTMLElement[] = [];
  let introSparks: { el: HTMLElement; reach: number; jitter: number }[] = [];
  let introGradient: Element | null = null;
  let introThreads: SVGElement | null = null;
  let stage = { width: 0, height: 0 };
  /** The threads of whoever talks: excitation and signals. */
  const field = createCallMyceliumSignalField();
  let network: readonly CallMyceliumEngineThread[] | null = null;
  /** Per thread: the path a signal travels from each end, and its length. */
  let routes = new Map<
    string,
    { forward: string; backward: string; length: number }
  >();
  let excites: { key: string; el: SVGElement; written: number }[] = [];
  let signalNodes: {
    el: SVGElement;
    /** Its glow and its core: the same dash on the same path. */
    paths: SVGElement[];
    shown: boolean;
    thread: string;
    forward: boolean;
    kind: CallMyceliumSignalKind | null;
    dash: number;
  }[] = [];
  /** Voices of tiles that end a thread but have no living edge (too small for one). */
  const loose = new Map<string, { order: number; voice: number }>();

  function voiceOf(key: string): number {
    return states.get(key)?.voice ?? loose.get(key)?.voice ?? 0;
  }

  function drawExcitation(): void {
    for (const excite of excites) {
      const value = field.excitation(excite.key);
      const silenced = value === 0 && excite.written !== 0;
      if (!silenced && Math.abs(value - excite.written) < 0.015) continue;
      excite.written = value;
      if (value === 0) {
        excite.el.removeAttribute('data-on');
        excite.el.style.removeProperty(CALL_MYCELIUM_EXCITE_PROPERTY);
        continue;
      }
      excite.el.setAttribute('data-on', '');
      excite.el.style.setProperty(
        CALL_MYCELIUM_EXCITE_PROPERTY,
        value.toFixed(3),
      );
    }
  }

  function drawSignals(): void {
    signalNodes.forEach((node, slot) => {
      const signal = field.signals[slot];
      const route = signal?.alive ? routes.get(signal.thread) : undefined;
      if (!signal || !route) {
        if (node.shown) {
          node.shown = false;
          node.kind = null;
          node.el.style.opacity = '0';
        }
        return;
      }
      if (
        node.kind !== signal.kind ||
        node.thread !== signal.thread ||
        node.forward !== signal.forward
      ) {
        /** A new signal in this slot: its thread, from the tile it leaves. */
        node.thread = signal.thread;
        node.forward = signal.forward;
        node.kind = signal.kind;
        node.dash =
          route.length > 0
            ? (callMyceliumSignalDashPx(
                route.length,
                signal.strength,
                signal.kind,
              ) /
                route.length) *
              100
            : 0;
        for (const path of node.paths) {
          path.setAttribute(
            'd',
            signal.forward ? route.forward : route.backward,
          );
        }
        node.el.setAttribute('data-kind', signal.kind);
        node.el.style.strokeDasharray = `${node.dash.toFixed(1)} 400`;
      }
      node.shown = true;
      /** On a path of 100: from just before its start to just past its end. */
      node.el.style.strokeDashoffset = (
        node.dash -
        signal.at * (100 + node.dash)
      ).toFixed(1);
      node.el.style.opacity = (
        callMyceliumSignalAlpha(signal.at, signal.kind) *
        signal.strength *
        (signal.kind === 'ripple' ? RIPPLE_OPACITY : 1)
      ).toFixed(3);
    });
  }

  function stepLoose(nowMs: number, dt: number): void {
    for (const [key, entry] of loose) {
      entry.voice = stepCallMyceliumEnvelope(
        entry.voice,
        target(key, entry.order, nowMs),
        dt,
      );
    }
  }

  function showIntro(on: boolean): void {
    for (const root of introRoots) {
      if (on) root.setAttribute(CALL_MYCELIUM_INTRO_ATTRIBUTE, 'playing');
      else root.removeAttribute(CALL_MYCELIUM_INTRO_ATTRIBUTE);
    }
    if (on) return;
    for (const { el } of introRings) el.style.opacity = '0';
    for (const el of introBlooms) el.style.opacity = '0';
    for (const { el } of introSparks) el.style.opacity = '0';
    if (introThreads) introThreads.style.opacity = '0';
  }

  function endIntro(): void {
    if (!intro) return;
    intro = null;
    showIntro(false);
  }

  /** The wave, the lit threads and the glints at `tMs` of the entrance. */
  function drawIntro(tMs: number, strength: number): void {
    const glare = callMyceliumIntroGlare(tMs, strength);
    const scale = `scale(${glare.scale.toFixed(4)})`;
    for (const ring of introRings) {
      ring.el.style.opacity = (glare.opacity * ring.gain).toFixed(3);
      ring.el.style.transform = scale;
    }
    for (const el of introBlooms) el.style.opacity = glare.bloom.toFixed(3);
    if (introThreads) {
      introThreads.style.opacity = callMyceliumIntroThreads(
        tMs,
        strength,
      ).toFixed(3);
    }
    if (introGradient) {
      const radius = Math.hypot(stage.width, stage.height) / 2;
      introGradient.setAttribute(
        'r',
        Math.max(1, radius * callMyceliumIntroFront(tMs)).toFixed(1),
      );
    }
    for (const spark of introSparks) {
      const { scale: size, opacity } = callMyceliumIntroSpark(
        tMs,
        spark.reach,
        spark.jitter,
        strength,
      );
      spark.el.style.opacity = opacity.toFixed(3);
      if (opacity > 0) {
        spark.el.style.transform = `scale(${size.toFixed(3)}) rotate(${(
          spark.jitter * 30 +
          size * 20
        ).toFixed(1)}deg)`;
      }
    }
  }

  function target(key: string, order: number, nowMs: number): number {
    if (config.demo) return callMyceliumDemoLevel(order, nowMs);
    const measured = config.source ? config.source(key, nowMs) : null;
    if (measured != null) return measured;
    return key === config.activeId ? CALL_MYCELIUM_SPEAKER_FALLBACK_LEVEL : 0;
  }

  function writeLevel(state: TileState, force = false): void {
    if (!state.box) return;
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
    state.box.style.setProperty(
      CALL_MYCELIUM_LEVEL_PROPERTY,
      state.level.toFixed(3),
    );
  }

  /** The tile's box, in whole pixels: the soft rim and the orbit follow it. */
  function drawBox(state: TileState): void {
    state.dirty = false;
    const rect = {
      x: Math.round(state.current.x),
      y: Math.round(state.current.y),
      w: Math.round(state.current.w),
      h: Math.round(state.current.h),
    };
    const { feather, radius } = callMyceliumFeather(rect);
    state.orbit = callMyceliumOrbit(
      { x: 0, y: 0, w: rect.w, h: rect.h },
      radius,
      -MOTE_OUTSET,
    );
    state.orbitLength = callMyceliumOrbitLength(state.orbit);
    state.glowInset = feather * CALL_MYCELIUM_GLOW_INSET;
    state.waveBlur = callMyceliumWaveBlur(feather, state.gap);
    state.box?.style.setProperty(
      CALL_MYCELIUM_WAVE_BLUR_PROPERTY,
      px(Math.round(state.waveBlur * 10) / 10),
    );
    for (const box of [state.rim, state.box]) {
      if (!box) continue;
      box.style.left = px(rect.x);
      box.style.top = px(rect.y);
      box.style.width = px(rect.w);
      box.style.height = px(rect.h);
      box.style.setProperty(CALL_MYCELIUM_FEATHER_PROPERTY, px(feather));
      box.style.setProperty(CALL_MYCELIUM_RADIUS_PROPERTY, px(radius));
    }
  }

  function hideMote(mote: Mote): void {
    if (!mote.shown) return;
    mote.shown = false;
    mote.el.style.opacity = '0';
  }

  function drawMotes(state: TileState, dtS: number): void {
    if (state.motes.length === 0 || !(state.orbitLength > 0)) return;
    const level = state.level;
    const speed = callMyceliumMoteSpeed(level);
    const capacity = callMyceliumMoteCapacity(state.orbitLength);
    /** A quiet wanderer is faint; a voice brings the motes out. */
    const brightness = 0.34 + 0.66 * Math.min(1, level * 1.6);
    state.motes.forEach((mote, i) => {
      /** Never quite even: each mote hurries and lingers on its own slow rhythm. */
      const gait =
        1 + 0.3 * Math.sin(state.flicker * (0.7 + mote.seedA) + mote.seedB * 9);
      mote.at =
        (((mote.at +
          (mote.direction * mote.pace * gait * speed * dtS) /
            state.orbitLength) %
          1) +
          1) %
        1;
      const alpha =
        i >= capacity
          ? 0
          : callMyceliumMoteFade(state.flicker, mote.seedA, mote.seedB) *
            callMyceliumMotePresence(i, level) *
            brightness;
      if (alpha < 0.02) {
        hideMote(mote);
        return;
      }
      mote.shown = true;
      const at = callMyceliumOrbitPointAt(state.orbit, mote.at);
      /** It drifts a little off the path, mostly away from the tile. */
      const drift =
        1.5 +
        3 * Math.sin(state.flicker * (0.9 + mote.seedB) + mote.seedA * 9) +
        2 * level;
      const x = at.x + at.nx * drift;
      const y = at.y + at.ny * drift;
      const deg = (at.angle * 180) / Math.PI;
      /** Longer along its way the faster it goes, and a little bigger with the voice. */
      const long = 1 + 1.5 * level;
      const wide = 0.8 + 0.35 * level;
      mote.el.style.opacity = alpha.toFixed(3);
      mote.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(
        1,
      )}px) rotate(${deg.toFixed(1)}deg) scale(${long.toFixed(
        2,
      )}, ${wide.toFixed(2)})`;
    });
  }

  function drawWave(state: TileState, wave: Wave): void {
    const { grow, alpha } = callMyceliumWaveShape(wave.age / wave.life);
    /**
     * From where the picture fades, out past the tile's border by its reach. The reach was set at
     * the wave's birth; a join or resize since may have brought a neighbour closer, so the current
     * clearance still caps it (a wave never reaches a neighbour's picture).
     */
    const reach = Math.min(
      wave.reach,
      callMyceliumWaveReach(state.current, wave.strength, state.gap),
    );
    const w = Math.max(1, state.current.w - state.glowInset * 2);
    const h = Math.max(1, state.current.h - state.glowInset * 2);
    /** Its blurred glow, enlarged by the same scale, stays out of the neighbour's picture too. */
    const out = Math.min(
      (state.glowInset + reach) * grow,
      callMyceliumWaveOutMax(
        state.gap,
        state.glowInset,
        state.waveBlur,
        Math.min(w, h),
      ),
    );
    wave.el.style.opacity = (alpha * wave.strength).toFixed(3);
    wave.el.style.transform = `scale(${((w + out * 2) / w).toFixed(4)}, ${(
      (h + out * 2) /
      h
    ).toFixed(4)})`;
  }

  function drawWaves(state: TileState, dtS: number): void {
    if (state.waves.length === 0) return;
    for (const wave of state.waves) {
      if (!wave.alive) continue;
      wave.age += dtS;
      if (wave.age >= wave.life) {
        wave.alive = false;
        wave.el.style.opacity = '0';
        continue;
      }
      drawWave(state, wave);
    }
    const gate = config.waveGate?.(state.key) ?? 1;
    /** Closed also to the wave the entrance hands every tile. */
    if (gate === 0) return;
    state.waveCharge += dtS * callMyceliumWaveRate(state.level) * gate;
    if (state.waveCharge < state.waveFull) return;
    const free = state.waves.find((wave) => !wave.alive);
    /** Every wave is still on its way: the next one waits. */
    if (!free) return;
    state.waveCharge = 0;
    state.waveCount += 1;
    /** Slightly irregular: no two breaths are quite the same length apart. */
    state.waveFull =
      0.75 + 0.5 * myceliumUnit(state.seed, 60 + state.waveCount);
    free.alive = true;
    free.age = 0;
    free.life = callMyceliumWaveLife(state.level);
    free.strength = callMyceliumWaveStrength(state.level);
    free.reach = callMyceliumWaveReach(state.current, free.strength, state.gap);
    drawWave(state, free);
  }

  function drawPulses(dtS: number): void {
    if (pulses.length === 0) return;
    const speaker = config.activeId ? states.get(config.activeId) : undefined;
    /** A speaker whose tile is too small for a soft edge still has a measured voice. */
    const level =
      speaker?.threadLevel ?? (config.activeId ? voiceOf(config.activeId) : 0);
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
      endIntro();
      for (const state of states.values()) {
        state.voice = stepCallMyceliumEnvelope(
          state.voice,
          target(state.key, state.order, nowMs),
          dt,
        );
        state.threadLevel = state.voice;
        state.level = Math.max(
          state.voice,
          config.lift?.(state.key, null) ?? 0,
        );
        if (state.dirty) drawBox(state);
        if (write) writeLevel(state);
      }
      /** Colour only: the threads of whoever talks, nothing travelling. */
      stepLoose(nowMs, dt);
      field.step(dtS, voiceOf, false);
      if (write) drawExcitation();
      return;
    }

    let introMs: number | null = null;
    let introStrength = 0;
    if (intro) {
      if (intro.start === null) {
        intro.start = nowMs;
        showIntro(true);
        intro.onStart?.();
      }
      introMs = nowMs - intro.start;
      introStrength = intro.strength;
      if (callMyceliumIntroDone(introMs)) {
        endIntro();
        introMs = null;
      }
    }

    for (const state of states.values()) {
      state.voice = stepCallMyceliumEnvelope(
        state.voice,
        target(state.key, state.order, nowMs),
        dt,
      );
      state.level = state.voice;
      if (introMs !== null) {
        /** The wave is here: the edge swells, sends a wave of its own, and settles to the voice. */
        state.level = Math.max(
          state.voice,
          callMyceliumIntroLevel(introMs, state.reach, introStrength),
        );
        if (
          !state.introWaved &&
          introMs >= callMyceliumIntroArrivalMs(state.reach)
        ) {
          state.introWaved = true;
          state.waveCharge = state.waveFull;
        }
      }
      state.threadLevel = state.level;
      state.level = Math.max(
        state.level,
        config.lift?.(state.key, nowMs / 1000) ?? 0,
      );
      writeLevel(state);
      /** Calm when quiet, quick with the voice. */
      const paced = dtS * (config.tempo?.(state.key) ?? 1);
      state.flicker += paced * (0.3 + 1.6 * state.level);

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
      if (state.dirty) drawBox(state);
      drawMotes(state, paced);
      drawWaves(state, paced);
    }
    /** The real voices: the entrance lifts the edges, it does not make anybody talk. */
    stepLoose(nowMs, dt);
    drawPulses(dtS);
    field.step(dtS, voiceOf, true);
    drawExcitation();
    drawSignals();
    if (introMs !== null) drawIntro(introMs, introStrength);
  }

  function sync(next: CallMyceliumEngineSync): void {
    const wasReduced = config.reducedMotion;
    config = {
      activeId: next.activeId,
      source: next.source,
      demo: next.demo,
      lift: next.lift,
      tempo: next.tempo,
      waveGate: next.waveGate,
      reducedMotion: next.reducedMotion,
      snap: next.snap,
    };

    const byKey = (root: Element | null, attribute: string) => {
      const out = new Map<string, HTMLElement>();
      for (const el of root?.querySelectorAll<HTMLElement>(`[${attribute}]`) ??
        []) {
        out.set(el.getAttribute(attribute) ?? '', el);
      }
      return out;
    };
    stage = { width: next.width ?? 0, height: next.height ?? 0 };
    /** The elements of the entrance: lit threads behind the tiles, the light over them. */
    const all = <T extends Element>(selector: string): T[] => [
      ...(next.threads?.querySelectorAll<T>(selector) ?? []),
      ...(next.edges?.querySelectorAll<T>(selector) ?? []),
    ];
    const previousRoots = introRoots;
    introRoots = all<Element>('[data-mycelium-intro-root]');
    for (const root of previousRoots) {
      if (!introRoots.includes(root)) {
        root.removeAttribute(CALL_MYCELIUM_INTRO_ATTRIBUTE);
      }
    }
    /**
     * Its drawing is gone (threads only, no soft edges): the entrance is cancelled. One that never
     * drew a frame was never counted (`onStart` did not run), so the next entry plays in full.
     */
    if (intro && introRoots.length === 0) intro = null;
    introRings = all<HTMLElement>('[data-mycelium-intro-ring]').map((el) => ({
      el,
      gain: Number(el.getAttribute('data-mycelium-intro-ring')) || 1,
    }));
    introBlooms = all<HTMLElement>('[data-mycelium-intro-bloom]');
    introSparks = all<HTMLElement>('[data-mycelium-intro-spark]').map((el) => ({
      el,
      reach: Number(el.getAttribute('data-reach')) || 0,
      jitter: Number(el.getAttribute('data-jitter')) || 0,
    }));
    introGradient =
      next.threads?.querySelector('[data-mycelium-intro-gradient]') ?? null;
    introThreads =
      next.threads?.querySelector<SVGElement>(
        '[data-mycelium-intro-threads]',
      ) ?? null;
    if (intro && next.reducedMotion) endIntro();
    /** New elements while it plays (somebody joined): they are part of it at once. */
    if (intro && intro.start !== null) showIntro(true);

    const boxes = byKey(next.edges, 'data-mycelium-edge');
    const rims = byKey(next.edges, 'data-mycelium-rim');

    const seen = new Set<string>();
    const rectangles = next.tiles.map((tile) => tile.rect);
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
          threadLevel: 0,
          voice: 0,
          reach: 0,
          introWaved: false,
          writtenLevel: -1,
          flicker: myceliumUnit(seed, 22) * 40,
          from: tile.rect,
          to: tile.rect,
          current: tile.rect,
          moveStart: null,
          moving: false,
          dirty: true,
          orbit: EMPTY_ORBIT,
          orbitLength: 0,
          box: null,
          rim: null,
          glowInset: 0,
          motes: [],
          waves: [],
          /** Not everybody breathes at once. */
          waveCharge: myceliumUnit(seed, 23) * 0.9,
          waveFull: 1,
          waveCount: 0,
          gap: Infinity,
          waveBlur: 0,
        };
        states.set(tile.key, state);
      }
      state.order = order;
      state.reach = callMyceliumIntroReach(
        tile.rect.x + tile.rect.w / 2,
        tile.rect.y + tile.rect.h / 2,
        stage.width,
        stage.height,
      );
      const gap = callMyceliumNearestGap(tile.rect, rectangles);
      /** The wave blur follows the gap: redrawn when a neighbour moves closer or away. */
      if (gap !== state.gap) {
        state.gap = gap;
        state.dirty = true;
      }
      const moteSeed = state.seed;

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

      const box = boxes.get(tile.key) ?? null;
      const moteNodes = box
        ? [...box.querySelectorAll<HTMLElement>('[data-mycelium-mote]')]
        : [];
      if (box !== state.box || moteNodes.length !== state.motes.length) {
        const previous = state.motes;
        state.box = box;
        state.motes = moteNodes.map((el, i) => ({
          el,
          at: previous[i]?.at ?? myceliumUnit(moteSeed, 30 + i),
          direction: i % 2 === 0 ? 1 : -1,
          pace: 1 - 0.13 * i,
          seedA: myceliumUnit(moteSeed, 40 + i),
          seedB: myceliumUnit(moteSeed, 50 + i),
          shown: true,
        }));
        state.dirty = true;
        state.writtenLevel = -1;
      }
      const rim = rims.get(tile.key) ?? null;
      if (rim !== state.rim) {
        state.rim = rim;
        state.dirty = true;
      }
      const waveNodes = box
        ? [...box.querySelectorAll<HTMLElement>('[data-mycelium-wave]')]
        : [];
      if (
        waveNodes.length !== state.waves.length ||
        waveNodes.some((el, i) => el !== state.waves[i]!.el)
      ) {
        const previous = state.waves;
        state.waves = waveNodes.map((el, i) =>
          previous[i]?.el === el
            ? previous[i]!
            : { el, alive: false, age: 0, life: 1, strength: 0, reach: 0 },
        );
        state.dirty = true;
      }
      if (state.dirty) drawBox(state);
      writeLevel(state);
    });

    for (const key of [...states.keys()]) {
      if (!seen.has(key)) states.delete(key);
    }

    const threads = next.network ?? NO_THREADS;
    if (threads !== network) {
      network = threads;
      routes = new Map();
      const line = (points: readonly (readonly [number, number])[]) =>
        points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`).join(' ');
      for (const thread of threads) {
        routes.set(thread.key, {
          forward: line(thread.span),
          backward: line([...thread.span].reverse()),
          length: callMyceliumSpanLength(thread.span),
        });
      }
      field.setThreads(
        threads.map((thread) => ({
          key: thread.key,
          from: thread.from,
          to: thread.to,
          length: routes.get(thread.key)!.length,
        })),
      );
      /** Signals on their way are drawn again on the new paths. */
      for (const node of signalNodes) node.kind = null;
    }
    /** Ends of threads without a living edge keep an envelope of their own. */
    const ends = new Set<string>();
    for (const thread of threads) {
      ends.add(thread.from);
      if (thread.to != null) ends.add(thread.to);
    }
    for (const key of [...loose.keys()]) {
      if (!ends.has(key) || states.has(key)) loose.delete(key);
    }
    [...ends].sort().forEach((key, order) => {
      if (states.has(key)) return;
      const entry = loose.get(key);
      if (entry) entry.order = order;
      else loose.set(key, { order, voice: 0 });
    });

    const previousExcites = new Map(excites.map((e) => [e.el, e.written]));
    excites = [
      ...(next.threads?.querySelectorAll<SVGElement>(
        '[data-mycelium-excite]',
      ) ?? []),
    ].map((el) => ({
      key: el.getAttribute('data-mycelium-excite') ?? '',
      el,
      written: previousExcites.get(el) ?? 0,
    }));
    const previousNodes = new Map(signalNodes.map((node) => [node.el, node]));
    signalNodes = config.reducedMotion
      ? []
      : [
          ...(next.threads?.querySelectorAll<SVGElement>(
            '[data-mycelium-signal]',
          ) ?? []),
        ].map(
          (el) =>
            previousNodes.get(el) ?? {
              el,
              paths: [...el.querySelectorAll<SVGElement>('path')],
              shown: false,
              thread: '',
              forward: true,
              kind: null,
              dash: 0,
            },
        );
    drawExcitation();

    pulses = config.reducedMotion
      ? []
      : [
          ...(next.threads?.querySelectorAll<SVGElement>(
            '[data-mycelium-pulse]',
          ) ?? []),
        ];
    /** Pulses and motes have a place before the first frame comes. */
    if (!config.reducedMotion) {
      for (const state of states.values()) drawMotes(state, 0);
      drawPulses(0);
    }
  }

  return {
    sync,
    frame,
    levelOf: (key) => states.get(key)?.level ?? 0,
    excitationOf: (threadKey) => field.excitation(threadKey),
    signalCount: () => field.aliveCount(),
    startIntro(strength, onStart) {
      endIntro();
      if (!(strength > 0) || config.reducedMotion) return;
      intro = { strength: Math.min(1, strength), start: null, onStart };
      for (const state of states.values()) state.introWaved = false;
    },
    introPlaying: () => intro !== null,
    dispose() {
      states.clear();
      loose.clear();
      field.setThreads([]);
      network = null;
      excites = [];
      signalNodes = [];
      pulses = [];
      lastFrame = null;
    },
  };
}
