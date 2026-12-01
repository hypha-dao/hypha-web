'use client';

import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react';
import {
  buildMyceliumNetwork,
  myceliumTextHash,
  type MyceliumPoint,
  type MyceliumThread,
  type MyceliumTileRect,
} from './call-layout-mycelium';
import {
  CALL_MYCELIUM_LEVEL_PROPERTY,
  createCallMyceliumEngine,
  type CallMyceliumEngine,
  type CallMyceliumEngineTile,
} from './call-mycelium-engine';
import {
  callMyceliumDemoLevelsRequested,
  callMyceliumIdentities,
  createCallMyceliumRoomLevelSource,
  type CallMyceliumLevelSource,
  type CallMyceliumRoomLike,
  type CallMyceliumTileLike,
} from './call-mycelium-levels';
import { useCallMyceliumLoop } from './call-mycelium-loop';

/**
 * Drawing for the mycelium layout (#2597 Step E): the threads that join the people of the call,
 * in the language of `MemberHomeMark` (straight hairlines, square nodes), and the living edge of
 * every tile.
 *
 * Threads, in one `<svg>` BEHIND the tiles:
 * - Resting: quiet paper-white hairlines on the ink canvas (the canvas is ink in both themes).
 * - Someone speaks: their threads take the space accent and a pulse travels out along each one,
 *   to the neighbours, at the speed of the voice.
 * - Someone joins: threads are keyed by the tiles they join, so only the new ones grow in.
 *
 * Edges, in a second `<svg>` OVER the tiles (below their badges and labels): an organic outline
 * cut a few pixels into the border of the picture and feathered into the ink, a soft glow in the
 * space accent, and sparks that travel the outline, fade away and come back. All of it follows
 * the voice of the person in the tile: quiet is slow, faint and calm; talking is faster and
 * brighter and the outline changes shape faster. The `<video>` is never clipped, transformed or
 * filtered: the outline is ink painted on top of its border (see `call-mycelium-edge.ts`).
 *
 * Both are siblings of the tiles: no `transform`, no pointer events, hidden from assistive tech.
 * React renders the elements (keyed by tile, so the nodes survive a speaker change or a join);
 * everything that moves is written to the DOM by `call-mycelium-engine.ts` from ONE animation
 * loop, which stops in a hidden tab. With `prefers-reduced-motion` the threads and the edges are
 * static and no pulse or spark is rendered; the voice still changes how strongly an edge glows.
 */
export type CallMyceliumLayerProps = {
  rects: Record<string, MyceliumTileRect>;
  width: number;
  height: number;
  /** Tile key of the active speaker; only the drawing reacts, tiles never move. */
  activeId?: string | null;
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
};

const ACCENT = 'var(--space-accent, var(--color-accent-9))';
const INK = 'var(--hypha-ink, #040404)';
const LEVEL = `var(${CALL_MYCELIUM_LEVEL_PROPERTY}, 0)`;
/** Over the picture and the speaker line (z 8), under the badges (z 9, later in the DOM). */
const EDGE_Z_INDEX = 9;
/** Smaller tiles keep a plain border: an edge of a few pixels would cost too much face. */
const EDGE_MIN_W = 96;
const EDGE_MIN_H = 54;
/** Widest first: see the `data-reach` rules of the stylesheet. */
const GLOW_REACHES = [5, 4, 3, 2, 1] as const;

const LAYER_CSS = `
@keyframes hypha-call-mycelium-grow { from { stroke-dashoffset: 100; } to { stroke-dashoffset: 0; } }
@keyframes hypha-call-mycelium-node { from { opacity: 0; } to { opacity: 1; } }
.hypha-call-mycelium-thread { fill: none; stroke: rgba(255, 255, 255, 0.26); stroke-width: 1; stroke-linecap: square; stroke-linejoin: miter; stroke-dasharray: 100; stroke-dashoffset: 0; transition: stroke 320ms ease-out, d 240ms ease-out; animation: hypha-call-mycelium-grow 700ms cubic-bezier(0.22, 1, 0.36, 1) both; }
.hypha-call-mycelium-thread[data-sprout] { stroke: rgba(255, 255, 255, 0.18); animation-delay: 360ms; }
.hypha-call-mycelium-thread[data-live] { stroke: ${ACCENT}; stroke-width: 1.5; }
.hypha-call-mycelium-node { fill: rgba(255, 255, 255, 0.5); transition: fill 320ms ease-out; animation: hypha-call-mycelium-node 240ms ease-out 420ms both; }
.hypha-call-mycelium-node[data-live] { fill: ${ACCENT}; }
.hypha-call-mycelium-pulse { fill: none; stroke: #fff; stroke: color-mix(in srgb, ${ACCENT} 45%, #fff); stroke-width: 2; stroke-linecap: butt; stroke-linejoin: miter; stroke-dasharray: 18 200; stroke-dashoffset: 18; }
.hypha-call-mycelium-edge-veil { fill: ${INK}; fill-rule: evenodd; stroke: none; }
.hypha-call-mycelium-edge-feather { fill: none; stroke: ${INK}; stroke-width: 5; stroke-linejoin: round; opacity: 0.5; }
.hypha-call-mycelium-edge-glow { fill: none; stroke: ${ACCENT}; stroke-linejoin: round; }
.hypha-call-mycelium-edge-glow[data-reach="5"] { stroke-width: 36; opacity: calc(${LEVEL} * 0.04); }
.hypha-call-mycelium-edge-glow[data-reach="4"] { stroke-width: 27; opacity: calc(${LEVEL} * 0.05); }
.hypha-call-mycelium-edge-glow[data-reach="3"] { stroke-width: 19; opacity: calc(0.015 + ${LEVEL} * 0.07); }
.hypha-call-mycelium-edge-glow[data-reach="2"] { stroke-width: 12; opacity: calc(0.03 + ${LEVEL} * 0.1); }
.hypha-call-mycelium-edge-glow[data-reach="1"] { stroke-width: 6; opacity: calc(0.06 + ${LEVEL} * 0.2); }
.hypha-call-mycelium-edge-line { fill: none; stroke: rgba(255, 255, 255, 0.3); stroke-width: 1; stroke-linejoin: miter; }
.hypha-call-mycelium-edge-line[data-voice] { stroke: ${ACCENT}; stroke-width: 1.5; opacity: calc(${LEVEL} * 1.5); }
.hypha-call-mycelium-spark { opacity: 0; }
.hypha-call-mycelium-spark-tail { fill: none; stroke: #fff; stroke: color-mix(in srgb, ${ACCENT} 55%, #fff); stroke-width: 2; stroke-linecap: butt; stroke-linejoin: miter; stroke-dasharray: 30 970; }
.hypha-call-mycelium-spark-node { fill: #fff; fill: color-mix(in srgb, ${ACCENT} 35%, #fff); }
@media (prefers-reduced-motion: reduce) {
  .hypha-call-mycelium-thread, .hypha-call-mycelium-node { animation: none; transition: none; }
  .hypha-call-mycelium-pulse, .hypha-call-mycelium-spark { display: none; animation: none; }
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
  activeId,
  pulse,
}: {
  thread: MyceliumThread;
  activeId: string | null;
  pulse: boolean;
}) {
  const live =
    activeId != null && (thread.from === activeId || thread.to === activeId);
  /** The pulse leaves the speaker: reversed when the speaker is the far end. */
  const outward =
    live && thread.to === activeId ? [...thread.span].reverse() : thread.span;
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
 * The elements of one tile's edge. No geometry here: the engine writes `d`, the level and the
 * sparks. One unstyled shape, used by every stroke, so a frame rewrites one path per tile (and
 * the veil, which is the tile's rectangle with that shape as a hole).
 */
function Edge({
  tileKey,
  shapeId,
  sparks,
}: {
  tileKey: string;
  shapeId: string;
  sparks: boolean;
}) {
  const href = `#${shapeId}`;
  return (
    <g data-mycelium-edge={tileKey}>
      <defs>
        <path id={shapeId} data-mycelium-edge-shape="" pathLength={1000} />
      </defs>
      <path
        data-mycelium-edge-veil=""
        className="hypha-call-mycelium-edge-veil"
      />
      <use href={href} className="hypha-call-mycelium-edge-feather" />
      {/* The glow: wide faint strokes under narrow stronger ones (a feather without a filter). */}
      {GLOW_REACHES.map((reach) => (
        <use
          key={reach}
          href={href}
          className="hypha-call-mycelium-edge-glow"
          data-reach={reach}
        />
      ))}
      <use href={href} className="hypha-call-mycelium-edge-line" />
      <use
        href={href}
        className="hypha-call-mycelium-edge-line"
        data-voice=""
      />
      {sparks
        ? [0, 1].map((i) => (
            <g
              key={i}
              data-mycelium-spark=""
              className="hypha-call-mycelium-spark"
            >
              <use
                href={href}
                data-mycelium-spark-tail=""
                className="hypha-call-mycelium-spark-tail"
              />
              <rect
                data-mycelium-spark-node=""
                className="hypha-call-mycelium-spark-node"
                width={3}
                height={3}
              />
            </g>
          ))
        : null}
    </g>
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
    .filter(({ rect }) => rect.w >= EDGE_MIN_W && rect.h >= EDGE_MIN_H)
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
  room = null,
  tiles = null,
  levels = null,
  animate = true,
}: CallMyceliumLayerProps) {
  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    readReducedMotion,
    () => false,
  );
  const idBase = useId().replace(/[^a-zA-Z0-9_-]/g, '');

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

  const threadsRef = useRef<SVGSVGElement | null>(null);
  const edgesRef = useRef<SVGSVGElement | null>(null);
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
      tiles: hasEdges ? edgeTiles : [],
      activeId,
      source,
      demo,
      reducedMotion,
      snap: !animate || resized,
    });
  });
  useEffect(() => () => engine.dispose(), [engine]);

  const frame = useCallback((nowMs: number) => engine.frame(nowMs), [engine]);
  /** Reduced motion without edges has nothing to write: no loop at all. */
  useCallMyceliumLoop(threadsRef, frame, drawn && (hasEdges || !reducedMotion));

  if (!drawn) return null;

  const svgProps = {
    'aria-hidden': true,
    focusable: 'false',
    width,
    height,
    viewBox: `0 0 ${width} ${height}`,
    className: 'pointer-events-none absolute left-0 top-0 block select-none',
  } as const;

  return (
    <>
      <svg
        {...svgProps}
        ref={threadsRef}
        data-call-mycelium-layer=""
        data-reduced-motion={reducedMotion ? '' : undefined}
        style={{ pointerEvents: 'none' }}
      >
        <style>{LAYER_CSS}</style>
        {network.threads.map((thread) => (
          <Thread
            key={thread.key}
            thread={thread}
            activeId={activeId}
            pulse={!reducedMotion}
          />
        ))}
      </svg>
      {hasEdges ? (
        <svg
          {...svgProps}
          ref={edgesRef}
          data-call-mycelium-edges=""
          data-reduced-motion={reducedMotion ? '' : undefined}
          style={{ pointerEvents: 'none', zIndex: EDGE_Z_INDEX }}
        >
          {edgeTiles.map((tile) => (
            <Edge
              key={tile.key}
              tileKey={tile.key}
              shapeId={`${idBase}-${myceliumTextHash(tile.key).toString(36)}`}
              sparks={!reducedMotion}
            />
          ))}
        </svg>
      ) : null}
    </>
  );
}

export const CallMyceliumLayer = memo(CallMyceliumLayerImpl);
