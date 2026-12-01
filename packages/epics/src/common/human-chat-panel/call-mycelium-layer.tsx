'use client';

import { memo, useMemo, useSyncExternalStore } from 'react';
import {
  buildMyceliumNetwork,
  type MyceliumPoint,
  type MyceliumThread,
  type MyceliumTileRect,
} from './call-layout-mycelium';

/**
 * Drawing behind the tiles for the mycelium layout (#2597 Step E): the threads that join the
 * people of the call, in the language of `MemberHomeMark` (straight hairlines, square nodes).
 *
 * - Resting: quiet paper-white hairlines on the ink canvas (the canvas is ink in both themes).
 * - Someone speaks: their threads take the space accent and a pulse travels out along each one.
 * - Someone joins: threads are keyed by the tiles they join, so only the new ones grow in.
 *
 * One `<svg>`, a sibling behind the tiles: no `transform`, no pointer events, hidden from
 * assistive tech. Motion is CSS only (no React work per frame, nothing runs in a hidden tab);
 * with `prefers-reduced-motion` the threads are static and no pulse is rendered.
 */
export type CallMyceliumLayerProps = {
  rects: Record<string, MyceliumTileRect>;
  width: number;
  height: number;
  /** Tile key of the active speaker; only the drawing reacts, tiles never move. */
  activeId?: string | null;
};

const ACCENT = 'var(--space-accent, var(--color-accent-9))';

const LAYER_CSS = `
@keyframes hypha-call-mycelium-grow { from { stroke-dashoffset: 100; } to { stroke-dashoffset: 0; } }
@keyframes hypha-call-mycelium-node { from { opacity: 0; } to { opacity: 1; } }
@keyframes hypha-call-mycelium-pulse { from { stroke-dashoffset: 18; } to { stroke-dashoffset: -100; } }
.hypha-call-mycelium-thread { fill: none; stroke: rgba(255, 255, 255, 0.26); stroke-width: 1; stroke-linecap: square; stroke-linejoin: miter; stroke-dasharray: 100; stroke-dashoffset: 0; transition: stroke 320ms ease-out, d 240ms ease-out; animation: hypha-call-mycelium-grow 700ms cubic-bezier(0.22, 1, 0.36, 1) both; }
.hypha-call-mycelium-thread[data-sprout] { stroke: rgba(255, 255, 255, 0.18); animation-delay: 360ms; }
.hypha-call-mycelium-thread[data-live] { stroke: ${ACCENT}; stroke-width: 1.5; }
.hypha-call-mycelium-node { fill: rgba(255, 255, 255, 0.5); transition: fill 320ms ease-out; animation: hypha-call-mycelium-node 240ms ease-out 420ms both; }
.hypha-call-mycelium-node[data-live] { fill: ${ACCENT}; }
.hypha-call-mycelium-pulse { fill: none; stroke: #fff; stroke: color-mix(in srgb, ${ACCENT} 45%, #fff); stroke-width: 2; stroke-linecap: butt; stroke-linejoin: miter; stroke-dasharray: 18 200; stroke-dashoffset: 18; animation: hypha-call-mycelium-pulse 1800ms linear infinite; }
@media (prefers-reduced-motion: reduce) {
  .hypha-call-mycelium-thread, .hypha-call-mycelium-node { animation: none; transition: none; }
  .hypha-call-mycelium-pulse { display: none; animation: none; }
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
  order,
}: {
  thread: MyceliumThread;
  activeId: string | null;
  pulse: boolean;
  order: number;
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
        <path
          d={line(outward)}
          pathLength={100}
          className="hypha-call-mycelium-pulse"
          data-mycelium-pulse=""
          style={{ animationDelay: `${(order % 5) * 140}ms` }}
        />
      ) : null}
    </g>
  );
}

function CallMyceliumLayerImpl({
  rects,
  width,
  height,
  activeId = null,
}: CallMyceliumLayerProps) {
  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    readReducedMotion,
    () => false,
  );

  /** The stage hands a new `rects` object on every render: the network follows its content. */
  const signature = Object.keys(rects)
    .sort()
    .map((id) => {
      const r = rects[id]!;
      return r.visible === false ? '' : `${id}:${r.x},${r.y},${r.w},${r.h}`;
    })
    .join(';');
  const network = useMemo(
    () => buildMyceliumNetwork(rects, width, height),
    /** `signature` stands for `rects`, whose identity changes on every stage render. */
    [signature, width, height],
  );

  if (!(width > 0) || !(height > 0) || network.threads.length === 0) {
    return null;
  }

  return (
    <svg
      aria-hidden
      focusable="false"
      data-call-mycelium-layer=""
      data-reduced-motion={reducedMotion ? '' : undefined}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="pointer-events-none absolute left-0 top-0 block select-none"
      style={{ pointerEvents: 'none' }}
    >
      <style>{LAYER_CSS}</style>
      {network.threads.map((thread, index) => (
        <Thread
          key={thread.key}
          thread={thread}
          activeId={activeId}
          pulse={!reducedMotion}
          order={index}
        />
      ))}
    </svg>
  );
}

export const CallMyceliumLayer = memo(CallMyceliumLayerImpl);
