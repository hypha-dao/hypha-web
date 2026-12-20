'use client';

import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type RefObject,
} from 'react';
import {
  buildMyceliumNetwork,
  type MyceliumPoint,
  type MyceliumThread,
  type MyceliumTileRect,
} from './call-layout-mycelium';
import {
  CALL_MYCELIUM_GLOW_INSET,
  CALL_MYCELIUM_MOTE_MAX,
  callMyceliumHasSoftEdge,
} from './call-mycelium-edge';
import {
  CALL_MYCELIUM_EXCITE_PROPERTY,
  CALL_MYCELIUM_FEATHER_PROPERTY,
  CALL_MYCELIUM_LEVEL_PROPERTY,
  CALL_MYCELIUM_RADIUS_PROPERTY,
  CALL_MYCELIUM_WAVE_BLUR_PROPERTY,
  createCallMyceliumEngine,
  type CallMyceliumEngine,
  type CallMyceliumEngineThread,
  type CallMyceliumEngineTile,
} from './call-mycelium-engine';
import {
  callMyceliumIntroReplayRequested,
  callMyceliumIntroSparkPoints,
  callMyceliumIntroSessionFor,
  createCallMyceliumIntroGate,
  createCallMyceliumIntroSession,
  planCallMyceliumIntro,
  type CallMyceliumIntroGate,
  type CallMyceliumIntroSession,
} from './call-mycelium-intro';
import {
  callMyceliumDemoLevelsRequested,
  callMyceliumIdentities,
  createCallMyceliumRoomLevelSource,
  type CallMyceliumLevelSource,
  type CallMyceliumRoomLike,
  type CallMyceliumTileLike,
} from './call-mycelium-levels';
import { useCallMyceliumLoop } from './call-mycelium-loop';
import {
  CALL_TILE_STATE_COLORS,
  callTileStateLift,
  type CallTileEdgeKind,
} from './call-tile-state';
import {
  callMyceliumSlowedNeighbours,
  callMyceliumTempo,
  callMyceliumWaveGate,
} from './call-mycelium-state-effects';
import {
  CALL_MYCELIUM_SIGNAL_POOL,
  callMyceliumThreadRoute,
} from './call-mycelium-signals';

/**
 * Drawing for the mycelium layout (#2597 Step E): the threads that join the people of the call,
 * in the language of `MemberHomeMark` (straight hairlines, square nodes), and the soft, living
 * edge of every tile.
 *
 * Threads, in one `<svg>` BEHIND the tiles:
 * - Resting: quiet paper-white hairlines on the ink canvas (the canvas is ink in both themes).
 * - Someone speaks: their threads take the space accent and a pulse travels out along each one,
 *   to the neighbours, at the speed of the voice.
 * - Someone TALKS (anybody, several at once, by the voice level and not only the one active
 *   speaker): their threads take a stronger, brighter accent with a soft halo, the more the louder
 *   the voice, and signals leave their tile along every thread into the neighbours, more and
 *   faster with the voice; a soft ripple runs down each thread when a voice starts. It all eases
 *   back with the voice (`call-mycelium-signals.ts`).
 * - Someone joins: threads are keyed by the tiles they join, so only the new ones grow in.
 *
 * Edges, OVER the tiles (below their badges and labels). A tile has no border and no outline:
 * - its picture fades into the ink over a soft rounded rim (ink painted on top of the rim, with a
 *   blurred shadow: the `<video>` and its ancestors are never clipped, masked, transformed or
 *   filtered, so Safari paints it as always);
 * - a soft glow in the space accent swells around it with the voice;
 * - waves of light leave it into the background: a calm breath every few seconds when quiet,
 *   quick and stronger with the voice, each stopping short of the nearest neighbour;
 * - light motes travel a smooth path around it: one slow faint wanderer when quiet, more of
 *   them, faster and brighter, with the voice.
 *
 * The entrance (`call-mycelium-intro.ts`), once per entry into a large view: a wave of light runs
 * from the centre of the stage to its corners (a thin ring of light drawn over the rims, so no
 * rim cuts it), the threads light up where it passes, glints flash at the junctions and every edge
 * swells as it arrives, then settles to the real voice. Its elements are not displayed unless it
 * plays, and are not rendered at all with `prefers-reduced-motion`.
 *
 * All of it is siblings of the tiles: no pointer events, hidden from assistive tech, and only
 * motes and waves (leaves) carry a `transform`. React renders the elements (keyed by tile, so the
 * nodes survive a speaker change or a join); everything that moves is written to the DOM by
 * `call-mycelium-engine.ts` from ONE animation loop, which stops in a hidden tab. With
 * `prefers-reduced-motion` the threads and the rims are static and no pulse, signal, mote or wave
 * is rendered; the voice still changes how strongly a tile glows and its threads are coloured.
 */
export type CallMyceliumLayerProps = {
  rects: Record<string, MyceliumTileRect>;
  width: number;
  height: number;
  /** Tile key of the active speaker; only the drawing reacts, tiles never move. */
  activeId?: string | null;
  /** In-call state per tile key: that tile's edge takes the state's color and glows without a voice. */
  states?: Readonly<Record<string, CallTileEdgeKind>> | null;
  /**
   * The energy of the call, -1..1, read every frame. With it the full state effects are on: an
   * emoji is a pulse of the state layer, not a colored edge.
   */
  energy?: (() => number) | null;
  /**
   * Where the voice levels come from: the LiveKit room and the stage tiles (key + feed, the feed
   * carries the participant identity). Without them the active speaker counts as "talking".
   */
  room?: CallMyceliumRoomLike | null;
  tiles?: readonly CallMyceliumTileLike[] | null;
  /** A level source of your own (tests, previews); wins over `room`. */
  levels?: CallMyceliumLevelSource | null;
  /** `false` while the tiles take their rectangles at once (window resize): the edges do too. */
  animate?: boolean;
  /**
   * The entrance: the stage opens the gate when it enters a large view or full screen and bumps
   * `introEntry`; the layer takes it (once) when the network is drawn. Without a gate there is
   * no entrance.
   */
  introGate?: CallMyceliumIntroGate | null;
  introEntry?: number;
  /** What this call has shown of the entrance so far (full once per joined call). */
  introSession?: CallMyceliumIntroSession | null;
};

const ACCENT = 'var(--space-accent, var(--color-accent-9))';
const INK = 'var(--hypha-ink, #040404)';
const LEVEL = `var(${CALL_MYCELIUM_LEVEL_PROPERTY}, 0)`;
const EXCITE = `var(${CALL_MYCELIUM_EXCITE_PROPERTY}, 0)`;
const FEATHER = `var(${CALL_MYCELIUM_FEATHER_PROPERTY}, 16px)`;
const RADIUS = `var(${CALL_MYCELIUM_RADIUS_PROPERTY}, 30px)`;
/** Over the picture and the speaker line (z 8), under the badges (z 9, later in the DOM). */
const EDGE_Z_INDEX = 9;
/** Waves one tile can have on their way at the same time. */
const WAVES_PER_TILE = 3;
const MOTE_INDEXES = Array.from(
  { length: CALL_MYCELIUM_MOTE_MAX },
  (_, i) => i,
);
const WAVE_INDEXES = Array.from({ length: WAVES_PER_TILE }, (_, i) => i);
const SIGNAL_INDEXES = Array.from(
  { length: CALL_MYCELIUM_SIGNAL_POOL },
  (_, i) => i,
);

/**
 * The rim: ink over the outer `--mycelium-feather` pixels of the tile, blurred (an inset shadow),
 * so the picture fades out instead of ending; the ring shadow fills the corners outside the soft
 * radius and is cut at the tile's rectangle by `-rim`. The glow: two blurred shadows in the
 * accent, a near one that also tints the fading rim and a wide faint halo.
 */
/**
 * The glow every member keeps at rest (no voice): a faint accent halo, so the network reads as
 * alive while everybody listens; the voice lifts it from there.
 */
export const CALL_MYCELIUM_GLOW_REST_NEAR = 0.16;
export const CALL_MYCELIUM_GLOW_REST_FAR = 0.08;

const LAYER_CSS = `
@keyframes hypha-call-mycelium-grow { from { stroke-dashoffset: 100; } to { stroke-dashoffset: 0; } }
@keyframes hypha-call-mycelium-node { from { opacity: 0; } to { opacity: 1; } }
.hypha-call-mycelium-thread { fill: none; stroke: rgba(255, 255, 255, 0.26); stroke-width: 1; stroke-linecap: square; stroke-linejoin: miter; stroke-dasharray: 100; stroke-dashoffset: 0; transition: stroke 320ms ease-out, d 240ms ease-out; animation: hypha-call-mycelium-grow 700ms cubic-bezier(0.22, 1, 0.36, 1) both; }
.hypha-call-mycelium-thread[data-sprout] { stroke: rgba(255, 255, 255, 0.18); animation-delay: 360ms; }
.hypha-call-mycelium-thread[data-live] { stroke: ${ACCENT}; stroke-width: 1.5; }
.hypha-call-mycelium-node { fill: rgba(255, 255, 255, 0.5); transition: fill 320ms ease-out; animation: hypha-call-mycelium-node 240ms ease-out 420ms both; }
.hypha-call-mycelium-node[data-live] { fill: ${ACCENT}; }
.hypha-call-mycelium-pulse { fill: none; stroke: #fff; stroke: color-mix(in srgb, ${ACCENT} 45%, #fff); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; stroke-dasharray: 18 200; stroke-dashoffset: 18; }
.hypha-call-mycelium-excite { display: none; }
.hypha-call-mycelium-excite[data-on] { display: inline; }
.hypha-call-mycelium-excite path { fill: none; stroke: ${ACCENT}; stroke-linejoin: round; }
.hypha-call-mycelium-excite-halo { stroke-width: calc(4px + ${EXCITE} * 5px); stroke-linecap: round; opacity: calc(${EXCITE} * 0.17); }
.hypha-call-mycelium-excite path.hypha-call-mycelium-excite-core { stroke: color-mix(in srgb, ${ACCENT} 72%, #fff); stroke-width: calc(1.5px + ${EXCITE} * 1px); stroke-linecap: square; stroke-linejoin: miter; opacity: calc(${EXCITE} * 1.7); }
.hypha-call-mycelium-signal { opacity: 0; }
.hypha-call-mycelium-signal path { fill: none; stroke-linecap: round; stroke-linejoin: round; }
.hypha-call-mycelium-signal-glow { stroke: ${ACCENT}; stroke-width: 7; opacity: 0.36; }
.hypha-call-mycelium-signal-core { stroke: #fff; stroke: color-mix(in srgb, ${ACCENT} 38%, #fff); stroke-width: 2.5; }
.hypha-call-mycelium-signal[data-kind="ripple"] .hypha-call-mycelium-signal-glow { stroke-width: 10; opacity: 0.34; }
.hypha-call-mycelium-signal[data-kind="ripple"] .hypha-call-mycelium-signal-core { stroke: ${ACCENT}; stroke: color-mix(in srgb, ${ACCENT} 70%, #fff); stroke-width: 3; opacity: 0.75; }
.hypha-call-mycelium-edge { position: absolute; pointer-events: none; }
.hypha-call-mycelium-rim { position: absolute; overflow: hidden; pointer-events: none; }
.hypha-call-mycelium-feather { position: absolute; inset: 0; border-radius: ${RADIUS}; box-shadow: 0 0 0 ${RADIUS} ${INK}, inset 0 0 calc(${FEATHER} * 0.6) calc(${FEATHER} * 0.5) ${INK}, inset 0 0 2px 1px ${INK}; }
.hypha-call-mycelium-aura { position: absolute; inset: calc(${FEATHER} * ${CALL_MYCELIUM_GLOW_INSET}); border-radius: calc(${RADIUS} - ${FEATHER} * ${CALL_MYCELIUM_GLOW_INSET}); }
.hypha-call-mycelium-aura[data-reach="near"] { box-shadow: 0 0 calc(${FEATHER} * 0.9) 0 ${ACCENT}, inset 0 0 calc(${FEATHER} * 0.8) 0 ${ACCENT}; opacity: calc(${CALL_MYCELIUM_GLOW_REST_NEAR} + ${LEVEL} * 0.6); }
.hypha-call-mycelium-aura[data-reach="far"] { box-shadow: 0 0 calc(${FEATHER} * 2.6) calc(${FEATHER} * 0.35) ${ACCENT}; opacity: calc(${CALL_MYCELIUM_GLOW_REST_FAR} + ${LEVEL} * 0.3); }
.hypha-call-mycelium-mote { position: absolute; left: -13px; top: -13px; width: 26px; height: 26px; border-radius: 50%; opacity: 0; background: radial-gradient(closest-side, rgba(255, 255, 255, 0.9) 0%, rgba(255, 255, 255, 0.4) 16%, rgba(255, 255, 255, 0.12) 42%, rgba(255, 255, 255, 0) 100%); background: radial-gradient(closest-side, color-mix(in srgb, ${ACCENT} 25%, #fff) 0%, color-mix(in srgb, ${ACCENT} 70%, rgba(255, 255, 255, 0.5)) 14%, color-mix(in srgb, ${ACCENT} 34%, transparent) 40%, color-mix(in srgb, ${ACCENT} 9%, transparent) 70%, transparent 100%); will-change: transform, opacity; }
.hypha-call-mycelium-wave { position: absolute; inset: calc(${FEATHER} * ${CALL_MYCELIUM_GLOW_INSET}); border-radius: calc(${RADIUS} - ${FEATHER} * ${CALL_MYCELIUM_GLOW_INSET}); opacity: 0; box-shadow: 0 0 var(${CALL_MYCELIUM_WAVE_BLUR_PROPERTY}, calc(${FEATHER} * 2.2)) 0 ${ACCENT}, inset 0 0 calc(${FEATHER} * 2.2) 0 ${ACCENT}; will-change: transform, opacity; }
.hypha-call-mycelium-intro { position: absolute; left: 0; top: 0; overflow: hidden; pointer-events: none; display: none; }
.hypha-call-mycelium-intro[data-mycelium-intro] { display: block; }
.hypha-call-mycelium-intro-ring { position: absolute; border-radius: 50%; opacity: 0; background: radial-gradient(closest-side, rgba(255, 255, 255, 0) 0%, rgba(255, 255, 255, 0) 62%, rgba(255, 255, 255, 0.03) 84%, rgba(255, 255, 255, 0.12) 93%, rgba(255, 255, 255, 0.5) 97%, rgba(255, 255, 255, 0) 100%); background: radial-gradient(closest-side, transparent 0%, transparent 62%, color-mix(in srgb, ${ACCENT} 6%, transparent) 84%, color-mix(in srgb, ${ACCENT} 24%, transparent) 93%, color-mix(in srgb, ${ACCENT} 55%, rgba(255, 255, 255, 0.5)) 97%, transparent 100%); will-change: transform, opacity; }
.hypha-call-mycelium-intro-bloom { position: absolute; border-radius: 50%; opacity: 0; background: radial-gradient(closest-side, rgba(255, 255, 255, 0.22) 0%, rgba(255, 255, 255, 0.07) 40%, rgba(255, 255, 255, 0) 100%); background: radial-gradient(closest-side, color-mix(in srgb, ${ACCENT} 34%, rgba(255, 255, 255, 0.2)) 0%, color-mix(in srgb, ${ACCENT} 16%, transparent) 38%, color-mix(in srgb, ${ACCENT} 5%, transparent) 68%, transparent 100%); will-change: opacity; }
.hypha-call-mycelium-intro-spark { position: absolute; width: 64px; height: 64px; margin: -32px 0 0 -32px; opacity: 0; background: radial-gradient(closest-side, #fff 0%, rgba(255, 255, 255, 0.55) 7%, rgba(255, 255, 255, 0.12) 22%, rgba(255, 255, 255, 0) 48%), linear-gradient(90deg, rgba(255, 255, 255, 0) 0%, rgba(255, 255, 255, 0.95) 50%, rgba(255, 255, 255, 0) 100%) center / 100% 1px no-repeat, linear-gradient(0deg, rgba(255, 255, 255, 0) 0%, rgba(255, 255, 255, 0.95) 50%, rgba(255, 255, 255, 0) 100%) center / 1px 100% no-repeat; background: radial-gradient(closest-side, #fff 0%, color-mix(in srgb, ${ACCENT} 40%, rgba(255, 255, 255, 0.7)) 7%, color-mix(in srgb, ${ACCENT} 26%, transparent) 22%, transparent 48%), linear-gradient(90deg, transparent 0%, color-mix(in srgb, ${ACCENT} 25%, #fff) 50%, transparent 100%) center / 100% 1px no-repeat, linear-gradient(0deg, transparent 0%, color-mix(in srgb, ${ACCENT} 25%, #fff) 50%, transparent 100%) center / 1px 100% no-repeat; will-change: transform, opacity; }
.hypha-call-mycelium-intro-threads { display: none; opacity: 0; }
.hypha-call-mycelium-intro-threads[data-mycelium-intro] { display: inline; }
.hypha-call-mycelium-intro-threads path { fill: none; stroke-width: 1.75; stroke-linecap: square; stroke-linejoin: miter; }
@media (prefers-reduced-motion: reduce) {
  .hypha-call-mycelium-thread, .hypha-call-mycelium-node { animation: none; transition: none; }
  .hypha-call-mycelium-pulse, .hypha-call-mycelium-signal, .hypha-call-mycelium-mote, .hypha-call-mycelium-wave { display: none; animation: none; }
  .hypha-call-mycelium-intro, .hypha-call-mycelium-intro-threads, .hypha-call-mycelium-intro[data-mycelium-intro], .hypha-call-mycelium-intro-threads[data-mycelium-intro] { display: none; }
}
`;

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

function subscribeReducedMotion(onChange: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const query = window.matchMedia(REDUCED_MOTION_QUERY);
  query.addEventListener?.('change', onChange);
  return () => query.removeEventListener?.('change', onChange);
}

function readReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

/** For the state layer, which draws beside this one. */
export function useCallMyceliumReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    readReducedMotion,
    () => false,
  );
}

function line(points: readonly MyceliumPoint[]): string {
  return points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`).join(' ');
}

function Node({
  at,
  size,
  live,
}: {
  at: MyceliumPoint;
  size: number;
  live: boolean;
}) {
  return (
    <rect
      x={at[0] - size / 2}
      y={at[1] - size / 2}
      width={size}
      height={size}
      className="hypha-call-mycelium-node"
      data-live={live ? '' : undefined}
    />
  );
}

function Thread({
  thread,
  route,
  activeId,
  pulse,
}: {
  thread: MyceliumThread;
  /** The part of the thread outside the tiles, on the drawn line (`from` first). */
  route: readonly MyceliumPoint[];
  activeId: string | null;
  pulse: boolean;
}) {
  const live =
    activeId != null && (thread.from === activeId || thread.to === activeId);
  /** The pulse leaves the speaker: reversed when the speaker is the far end. */
  const outward = live && thread.to === activeId ? [...route].reverse() : route;
  return (
    <g data-mycelium-thread={thread.kind} data-live={live ? '' : undefined}>
      <path
        d={line(thread.path)}
        pathLength={100}
        className="hypha-call-mycelium-thread"
        data-live={live ? '' : undefined}
      />
      {thread.sprout ? (
        <>
          <path
            d={line([thread.path[1], thread.sprout])}
            pathLength={100}
            className="hypha-call-mycelium-thread"
            data-sprout=""
          />
          <Node at={thread.sprout} size={2} live={false} />
        </>
      ) : null}
      {/* Lit by the engine while somebody at either end talks (`--mycelium-excite`). */}
      <g
        data-mycelium-excite={thread.key}
        className="hypha-call-mycelium-excite"
      >
        <path
          d={line(thread.path)}
          className="hypha-call-mycelium-excite-halo"
        />
        <path
          d={line(thread.path)}
          className="hypha-call-mycelium-excite-core"
        />
      </g>
      <Node at={thread.path[1]} size={live ? 4 : 3} live={live} />
      {live && pulse ? (
        /** Its offset and opacity are written by the engine (speed of the voice). */
        <path
          d={line(outward)}
          pathLength={100}
          className="hypha-call-mycelium-pulse"
          data-mycelium-pulse=""
        />
      ) : null}
    </g>
  );
}

/**
 * The rim of one tile: ink that fades in towards the border. All rims come before all glows, so
 * the ink of one tile never cuts the light of its neighbour.
 */
function Rim({ tileKey }: { tileKey: string }) {
  return (
    <div data-mycelium-rim={tileKey} className="hypha-call-mycelium-rim">
      <div className="hypha-call-mycelium-feather" />
    </div>
  );
}

/**
 * The light of one tile's soft edge (glow, waves, motes). The engine keeps the box on the tile (it glides with it),
 * and writes the level, the waves and the motes.
 */
function Edge({
  tileKey,
  moving,
  state,
}: {
  tileKey: string;
  moving: boolean;
  state: CallTileEdgeKind | null;
}) {
  return (
    <div
      data-mycelium-edge={tileKey}
      data-call-tile-state={state ?? undefined}
      className="hypha-call-mycelium-edge"
      /** Glow, waves and motes read the accent: for this edge it is the state's color. */
      /** Away keeps the space accent and only dims (the state styles). */
      style={
        state && state !== 'away'
          ? ({
              '--space-accent': CALL_TILE_STATE_COLORS[state],
            } as CSSProperties)
          : undefined
      }
    >
      {moving
        ? WAVE_INDEXES.map((i) => (
            <div
              key={i}
              data-mycelium-wave=""
              className="hypha-call-mycelium-wave"
            />
          ))
        : null}
      <div className="hypha-call-mycelium-aura" data-reach="far" />
      <div className="hypha-call-mycelium-aura" data-reach="near" />
      {moving
        ? MOTE_INDEXES.map((i) => (
            <div
              key={i}
              data-mycelium-mote=""
              className="hypha-call-mycelium-mote"
            />
          ))
        : null}
    </div>
  );
}

/** The wave of light of the entrance: a ring around the centre, as wide as the stage's diagonal. */
function IntroRing({
  width,
  height,
  gain,
}: {
  width: number;
  height: number;
  gain: number;
}) {
  const radius = Math.ceil(Math.hypot(width, height) / 2);
  return (
    <div
      data-mycelium-intro-ring={gain}
      className="hypha-call-mycelium-intro-ring"
      style={{
        left: width / 2 - radius,
        top: height / 2 - radius,
        width: radius * 2,
        height: radius * 2,
      }}
    />
  );
}

/**
 * Tiles that get a living edge: the visible ones, when the stage really is the network (every
 * tile a `main`; the grid used for compact windows keeps plain tiles) and they are big enough.
 */
function edgeTilesOf(
  rects: Record<string, MyceliumTileRect>,
): CallMyceliumEngineTile[] {
  const visible = Object.keys(rects)
    .sort()
    .map((key) => ({ key, rect: rects[key]! }))
    .filter(({ rect }) => rect.visible !== false && rect.w > 0 && rect.h > 0);
  if (
    visible.some(({ rect }) => rect.role !== undefined && rect.role !== 'main')
  ) {
    return [];
  }
  return visible
    .filter(({ rect }) => callMyceliumHasSoftEdge(rect))
    .map(({ key, rect }) => ({
      key,
      rect: { x: rect.x, y: rect.y, w: rect.w, h: rect.h },
    }));
}

function CallMyceliumLayerImpl({
  rects,
  width,
  height,
  activeId = null,
  states = null,
  energy = null,
  room = null,
  tiles = null,
  levels = null,
  animate = true,
  introGate = null,
  introEntry = 0,
  introSession = null,
}: CallMyceliumLayerProps) {
  /** Dev replay without a stage around it. */
  const [ownSession] = useState(createCallMyceliumIntroSession);
  const gradientId = `mycelium-intro-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const reducedMotion = useCallMyceliumReducedMotion();

  /** The stage hands a new `rects` object on every render: the network follows its content. */
  const signature = Object.keys(rects)
    .sort()
    .map((id) => {
      const r = rects[id]!;
      return r.visible === false
        ? ''
        : `${id}:${r.x},${r.y},${r.w},${r.h},${r.role ?? ''}`;
    })
    .join(';');
  const network = useMemo(
    () => buildMyceliumNetwork(rects, width, height),
    /** `signature` stands for `rects`, whose identity changes on every stage render. */
    [signature, width, height],
  );
  const edgeTiles = useMemo(
    () => edgeTilesOf(rects),
    /** As above. */
    [signature],
  );

  /** For the engine: who each thread joins and the part of it a signal travels. */
  const engineThreads = useMemo<CallMyceliumEngineThread[]>(
    () =>
      network.threads.map(({ key, from, to, path }) => ({
        key,
        from,
        to,
        span: callMyceliumThreadRoute(
          path,
          rects[from],
          to != null ? rects[to] : null,
        ),
      })),
    /** `network` follows `signature`, which stands for `rects`. */
    [network],
  );

  /** The stage hands a new `tiles` array on every render too: only who is who matters. */
  const identitySignature = [...callMyceliumIdentities(tiles)]
    .map(([key, identity]) => `${key}=${identity}`)
    .join(';');
  const source = useMemo<CallMyceliumLevelSource | null>(
    () =>
      levels ??
      (room
        ? createCallMyceliumRoomLevelSource(room, callMyceliumIdentities(tiles))
        : null),
    /** `identitySignature` stands for `tiles`. */
    [levels, room, identitySignature],
  );
  const demo = useMemo(() => callMyceliumDemoLevelsRequested(), []);
  /** The stage hands a new `states` object on every render; the engine reads the latest one. */
  /** With the state layer on, an emoji is its pulse and the edge keeps its own color. */
  const edgeStates = useMemo(() => {
    if (!energy || reducedMotion || !states) return states;
    return Object.fromEntries(
      Object.entries(states).filter(([, state]) => state !== 'emoji'),
    );
  }, [energy, reducedMotion, states]);
  const statesRef = useRef(edgeStates);
  statesRef.current = edgeStates;
  const energyRef = useRef(energy);
  energyRef.current = energy;
  const lift = useCallback((key: string, tSeconds: number | null) => {
    const state = statesRef.current?.[key];
    if (state) return callTileStateLift(state, tSeconds);
    /** A lively call glows a little; nothing of its energy where nothing moves. */
    return tSeconds === null
      ? 0
      : Math.max(0, 0.1 * (energyRef.current?.() ?? 0));
  }, []);
  const slowed = useMemo(
    () => callMyceliumSlowedNeighbours(edgeTiles, edgeStates),
    [edgeTiles, edgeStates],
  );
  const slowedRef = useRef(slowed);
  slowedRef.current = slowed;
  const tempo = useCallback(
    (key: string) =>
      callMyceliumTempo(
        statesRef.current?.[key] ?? null,
        energyRef.current?.() ?? 0,
        slowedRef.current.has(key),
      ),
    [],
  );
  const waveGate = useCallback(
    (key: string) => callMyceliumWaveGate(statesRef.current?.[key] ?? null),
    [],
  );

  const sparks = useMemo(
    () =>
      callMyceliumIntroSparkPoints(
        network.threads.map((thread) => thread.path[1]),
        width,
        height,
      ),
    [network, width, height],
  );
  const replay = useMemo(() => callMyceliumIntroReplayRequested(), []);
  const replayed = useRef(false);

  const threadsRef = useRef<SVGSVGElement | null>(null);
  const edgesRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<CallMyceliumEngine | null>(null);
  if (engineRef.current === null) {
    engineRef.current = createCallMyceliumEngine();
  }
  const engine = engineRef.current;
  const lastSize = useRef({ width, height });

  const sized = width > 0 && height > 0;
  const drawn = sized && (network.threads.length > 0 || edgeTiles.length > 0);
  const hasEdges = drawn && edgeTiles.length > 0;

  /** After every commit, before the paint: the engine takes the elements and the rectangles. */
  useLayoutEffect(() => {
    const resized =
      lastSize.current.width !== width || lastSize.current.height !== height;
    lastSize.current = { width, height };
    engine.sync({
      edges: edgesRef.current,
      threads: threadsRef.current,
      width,
      height,
      tiles: hasEdges ? edgeTiles : [],
      network: drawn ? engineThreads : null,
      activeId,
      source,
      demo,
      lift,
      /** Without the full effects nothing stands in for the waves a state holds back. */
      tempo: energy ? tempo : null,
      waveGate: energy ? waveGate : null,
      reducedMotion,
      snap: !animate || resized,
    });
  });
  useEffect(() => () => engine.dispose(), [engine]);

  /**
   * The entrance, once per entry into a large view (the gate), when the network is really drawn.
   * Dev replay (`?intro=1`): every time the layer mounts.
   */
  useLayoutEffect(() => {
    if (!hasEdges) return;
    const entered = introGate?.take() === true;
    const again = replay !== null && !replayed.current;
    replayed.current = true;
    if (!entered && !again) return;
    /** Maximize, then full screen a moment later: one entrance, not two. */
    if (engine.introPlaying()) return;
    /** Counted in the call's session when its first frame is drawn, not now. */
    const plan = planCallMyceliumIntro({
      session: introSession ?? ownSession,
      reducedMotion,
      replay,
    });
    engine.startIntro(plan.strength, plan.count);
  }, [
    engine,
    hasEdges,
    introEntry,
    introGate,
    introSession,
    ownSession,
    reducedMotion,
    replay,
  ]);

  const frame = useCallback((nowMs: number) => engine.frame(nowMs), [engine]);
  /**
   * Whenever threads or edges are drawn. With reduced motion the engine still writes the colour of
   * the threads of whoever talks (no signals, no pulses), also when there are threads but no soft
   * edges.
   */
  useCallMyceliumLoop(threadsRef, frame, drawn);

  if (!drawn) return null;

  const layerClass =
    'pointer-events-none absolute left-0 top-0 block select-none';

  const intro = hasEdges && !reducedMotion;
  const bloom = Math.min(width, height) * 1.1;

  return (
    <>
      <svg
        aria-hidden
        focusable="false"
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className={layerClass}
        ref={threadsRef}
        data-call-mycelium-layer=""
        data-reduced-motion={reducedMotion ? '' : undefined}
        style={{ pointerEvents: 'none' }}
      >
        <style>{LAYER_CSS}</style>
        {intro ? (
          <defs>
            {/* Its radius is the wave of the entrance (written by the engine). */}
            <radialGradient
              id={gradientId}
              data-mycelium-intro-gradient=""
              gradientUnits="userSpaceOnUse"
              cx={width / 2}
              cy={height / 2}
              r={1}
            >
              <stop
                offset="0"
                stopOpacity={0.45}
                style={{ stopColor: ACCENT }}
              />
              <stop
                offset="0.7"
                stopOpacity={0.7}
                style={{ stopColor: ACCENT }}
              />
              <stop offset="0.94" stopOpacity={1} stopColor="#fff" />
              <stop offset="1" stopOpacity={0} stopColor="#fff" />
            </radialGradient>
          </defs>
        ) : null}
        {network.threads.map((thread, i) => (
          <Thread
            key={thread.key}
            thread={thread}
            route={engineThreads[i]!.span}
            activeId={activeId}
            pulse={!reducedMotion}
          />
        ))}
        {!reducedMotion && network.threads.length > 0 ? (
          /** A fixed pool: the engine gives each signal its thread, place and light. */
          <g data-mycelium-signals="">
            {SIGNAL_INDEXES.map((i) => (
              <g
                key={i}
                className="hypha-call-mycelium-signal"
                data-mycelium-signal=""
              >
                <path
                  pathLength={100}
                  className="hypha-call-mycelium-signal-glow"
                />
                <path
                  pathLength={100}
                  className="hypha-call-mycelium-signal-core"
                />
              </g>
            ))}
          </g>
        ) : null}
        {intro ? (
          <g
            data-mycelium-intro-root=""
            data-mycelium-intro-threads=""
            className="hypha-call-mycelium-intro-threads"
            stroke={`url(#${gradientId})`}
          >
            {network.threads.map((thread) => (
              <path key={thread.key} d={line(thread.path)} />
            ))}
          </g>
        ) : null}
      </svg>
      {hasEdges ? (
        <div
          aria-hidden
          ref={edgesRef}
          data-call-mycelium-edges=""
          data-reduced-motion={reducedMotion ? '' : undefined}
          className={layerClass}
          style={{ pointerEvents: 'none', zIndex: EDGE_Z_INDEX, width, height }}
        >
          {edgeTiles.map((tile) => (
            <Rim key={tile.key} tileKey={tile.key} />
          ))}
          {edgeTiles.map((tile) => (
            <Edge
              key={tile.key}
              tileKey={tile.key}
              moving={!reducedMotion}
              state={edgeStates?.[tile.key] ?? null}
            />
          ))}
          {intro ? (
            /**
             * After every rim, like all light here: the ink of a rim would cut it at the tiles'
             * corners. A thin front, so a face is only brushed by it.
             */
            <div
              data-mycelium-intro-root=""
              className="hypha-call-mycelium-intro"
              style={{ width, height }}
            >
              <div
                data-mycelium-intro-bloom=""
                className="hypha-call-mycelium-intro-bloom"
                style={{
                  left: (width - bloom) / 2,
                  top: (height - bloom) / 2,
                  width: bloom,
                  height: bloom,
                }}
              />
              <IntroRing width={width} height={height} gain={1} />
              {sparks.map((spark, i) => (
                <div
                  key={i}
                  data-mycelium-intro-spark=""
                  data-reach={spark.reach.toFixed(4)}
                  data-jitter={spark.jitter.toFixed(4)}
                  className="hypha-call-mycelium-intro-spark"
                  style={{ left: spark.x, top: spark.y }}
                />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

export const CallMyceliumLayer = memo(CallMyceliumLayerImpl);

/**
 * For the stage: opens the gate of the entrance each time the stage enters a large view
 * (`large` turns true, or it mounts large) and each time its document goes full screen, and
 * keeps the session of the joined call (`call`: the LiveKit room; a new join is a new session).
 * Pass the three values on to `CallMyceliumLayer`. Leaving the large view closes the gate again.
 */
export function useCallMyceliumIntroEntry(
  anchor: RefObject<Element | null>,
  large: boolean,
  call: object | null | undefined,
): {
  gate: CallMyceliumIntroGate;
  entry: number;
  session: CallMyceliumIntroSession;
} {
  const [gate] = useState(createCallMyceliumIntroGate);
  const [ownSession] = useState(createCallMyceliumIntroSession);
  const [entry, setEntry] = useState(0);
  useEffect(() => {
    if (!large) return;
    const enter = () => {
      gate.enter();
      setEntry((n) => n + 1);
    };
    enter();
    const doc = anchor.current?.ownerDocument;
    const onFullscreen = () => {
      if (doc?.fullscreenElement) enter();
    };
    doc?.addEventListener('fullscreenchange', onFullscreen);
    return () => {
      doc?.removeEventListener('fullscreenchange', onFullscreen);
      gate.leave();
    };
  }, [anchor, gate, large]);
  return {
    gate,
    entry,
    session: callMyceliumIntroSessionFor(call, ownSession),
  };
}
