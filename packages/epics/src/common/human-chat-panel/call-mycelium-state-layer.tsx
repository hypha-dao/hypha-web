'use client';

import {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { callMyceliumFeather } from './call-mycelium-edge';
import { useCallMyceliumReducedMotion } from './call-mycelium-layer';
import { useCallMyceliumLoop } from './call-mycelium-loop';
import {
  createCallMyceliumParticles,
  type CallMyceliumEmitter,
  type CallMyceliumParticles,
} from './call-mycelium-particles';
import {
  pickCallMyceliumEffects,
  type CallMyceliumEffectCandidate,
} from './call-mycelium-state-effects';
import {
  CALL_TILE_STATE_COLORS,
  type CallTileStateKind,
} from './call-tile-state';
import type { CallEmojiReaction } from './use-call-reactions';

/**
 * #2857: the full effects of the in-call states on the drawn mycelium, beside the tiles and never
 * on a `<video>` or its ancestors: the yellow wave closing in (Attention), faint waves drifting
 * down (Discouraged), a red breathing glow with embers (Tension), green spores (Energized), and
 * one white pulse per emoji. At most six at once. Nothing of it with reduced motion.
 */

export type CallMyceliumStateTile = CallMyceliumEffectCandidate & {
  rect: { x: number; y: number; w: number; h: number };
  emoji: readonly CallEmojiReaction[];
};

export type CallMyceliumStateLayerProps = {
  /** The tiles that can show an effect: visible, with a soft edge. */
  tiles: readonly CallMyceliumStateTile[];
  /** People in the call (not tiles on this page): the more, the shorter a mood's effect. */
  people: number;
  width: number;
  height: number;
  /** `false` while the tiles take their rectangles at once (window resize). */
  animate?: boolean;
};

/** An effect stays this long after its end, to fade out. */
const FADE_MS = 400;
/** A pulse older than this is not drawn (again). */
const PULSE_MS = 1200;

const FLOW_TILE = (() => {
  let paths = '';
  for (let i = 0; i < 5; i += 1) {
    const y = 24 * i + 12;
    const amp = 7 + (i % 3) * 3;
    const opacity = (0.4 + (0.3 * ((7 * i) % 3)) / 2).toFixed(2);
    paths += `<path d="M0 ${y}Q30 ${
      y - amp
    } 60 ${y}T120 ${y}T180 ${y}T240 ${y}" stroke-opacity="${opacity}"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="120" fill="none" stroke="#cdb89c" stroke-width="1.3" stroke-linecap="round">${paths}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
})();

const PATCHES = [
  'radial-gradient(ellipse 20% 26% at 16% 34%, #000 0%, transparent 100%)',
  'radial-gradient(ellipse 17% 30% at 84% 26%, rgba(0,0,0,.85) 0%, transparent 100%)',
  'radial-gradient(ellipse 24% 22% at 70% 80%, #000 0%, transparent 100%)',
  'radial-gradient(ellipse 15% 20% at 30% 88%, rgba(0,0,0,.8) 0%, transparent 100%)',
  'radial-gradient(ellipse 12% 16% at 50% 12%, rgba(0,0,0,.7) 0%, transparent 100%)',
].join(', ');

const ATTENTION = CALL_TILE_STATE_COLORS.attention;
const TENSION = CALL_TILE_STATE_COLORS.tension;
const mixed = (color: string, share: number) =>
  `color-mix(in srgb, ${color} ${share}%, transparent)`;

const CSS = `
.hypha-call-fx, .hypha-call-fx-canvas { position:absolute; pointer-events:none; }
.hypha-call-fx { z-index:9; mix-blend-mode:screen; transition:left 240ms ease-out, top 240ms ease-out, width 240ms ease-out, height 240ms ease-out;
  animation:hypha-call-fx-in ${FADE_MS}ms ease both; }
.hypha-call-fx[data-snap] { transition:none; }
.hypha-call-fx[data-leaving] { animation:hypha-call-fx-out ${FADE_MS}ms ease both; }
@keyframes hypha-call-fx-in { from { opacity:0 } to { opacity:1 } }
@keyframes hypha-call-fx-out { from { opacity:1 } to { opacity:0 } }

.hypha-call-fx-collapse { position:absolute; inset:0; box-sizing:border-box; opacity:0; will-change:transform, opacity;
  animation:hypha-call-fx-collapse 2.6s cubic-bezier(.3,0,.65,1) infinite;
  box-shadow:inset 0 0 var(--w) ${mixed(ATTENTION, 26)},
    inset 0 0 calc(var(--w) * .5) ${mixed(ATTENTION, 30)},
    0 0 calc(var(--w) * .5) ${mixed(ATTENTION, 30)},
    0 0 calc(var(--w) * .2) ${mixed(ATTENTION, 26)}; }
@keyframes hypha-call-fx-collapse {
  0% { transform:scale(var(--sx0), var(--sy0)); opacity:0 } 22% { opacity:.8 } 55% { opacity:.4 }
  80%, 100% { transform:scale(var(--sx1), var(--sy1)); opacity:0 } }

.hypha-call-fx[data-fx=discouraged] { overflow:hidden;
  -webkit-mask-image:${PATCHES}; -webkit-mask-composite:source-over;
  mask-image:${PATCHES}; mask-composite:add; }
.hypha-call-fx-flow { position:absolute; left:0; right:0; top:-240px; bottom:-240px; opacity:.75; will-change:transform;
  background:${FLOW_TILE} repeat; animation:hypha-call-fx-flow 13s linear infinite; }
@keyframes hypha-call-fx-flow { from { transform:translateY(0) } to { transform:translateY(120px) } }

.hypha-call-fx-glow { position:absolute; inset:2px; border-radius:var(--r); will-change:opacity;
  box-shadow:0 0 var(--b) calc(var(--b) * .16) ${mixed(TENSION, 55)},
    inset 0 0 calc(var(--b) * 1.1) 0 ${mixed(TENSION, 30)};
  animation:hypha-call-fx-breathe 2.8s ease-in-out infinite; }
@keyframes hypha-call-fx-breathe { 0%, 100% { opacity:.72 } 50% { opacity:1 } }

.hypha-call-fx-pulse { position:absolute; z-index:9; pointer-events:none; opacity:0; border-radius:var(--r);
  box-shadow:0 0 var(--b) 0 #fff, inset 0 0 var(--b) 0 #fff;
  animation:hypha-call-fx-pulse 1.1s ease-out both; }
@keyframes hypha-call-fx-pulse {
  0% { opacity:0; transform:scale(1) } 18% { opacity:.55 } 100% { opacity:0; transform:scale(1.12) } }

.hypha-call-fx-canvas { left:0; top:0; }
.hypha-call-fx-canvas[data-fx-canvas=front] { z-index:9; mix-blend-mode:screen; }
`;

type Box = {
  /** The tile and the reaction it draws: a new mood is a new box. */
  id: string;
  key: string;
  kind: CallTileStateKind;
  rect: CallMyceliumStateTile['rect'];
};

/** The boxes to draw: the current ones, and those that just ended, while they fade. */
function useFadingBoxes(current: readonly Box[]) {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const shownRef = useRef(new Map<string, Box & { leftAt: number | null }>());
  const now = Date.now();
  const running = new Map(current.map((box) => [box.id, box]));
  const next = new Map<string, Box & { leftAt: number | null }>();
  /** Each box keeps its place: a moved element would start its animations over. */
  for (const [id, box] of shownRef.current) {
    const still = running.get(id);
    if (still) {
      next.set(id, { ...still, leftAt: null });
      continue;
    }
    const leftAt = box.leftAt ?? now;
    if (now - leftAt < FADE_MS) next.set(id, { ...box, leftAt });
  }
  for (const box of current) next.set(box.id, { ...box, leftAt: null });
  shownRef.current = next;
  const leaving = [...next.values()]
    .filter((box) => box.leftAt !== null)
    .map((box) => box.id)
    .join(';');
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(redraw, FADE_MS);
    return () => window.clearTimeout(timer);
  }, [leaving]);
  return [...next.values()];
}

function boxStyle({
  kind,
  rect,
}: Box): CSSProperties & Record<`--${string}`, string> {
  const short = Math.min(rect.w, rect.h);
  const { feather, radius } = callMyceliumFeather(rect);
  /** Discouraged reaches a little past its tile. */
  const out = kind === 'discouraged' ? Math.round(short * 0.22) : 0;
  const scale = (by: number, side: number) => (1 + (2 * by) / side).toFixed(3);
  return {
    left: rect.x - out,
    top: rect.y - out,
    width: rect.w + out * 2,
    height: rect.h + out * 2,
    '--r': `${radius}px`,
    '--b': `${2.4 * feather}px`,
    '--w': `${Math.round(0.26 * short)}px`,
    '--sx0': scale(0.24 * short, rect.w),
    '--sy0': scale(0.24 * short, rect.h),
    '--sx1': scale(-0.05 * short, rect.w),
    '--sy1': scale(-0.05 * short, rect.h),
  };
}

function Canvases({
  emitters,
  width,
  height,
}: {
  emitters: readonly CallMyceliumEmitter[];
  width: number;
  height: number;
}) {
  const backRef = useRef<HTMLCanvasElement | null>(null);
  const frontRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<CallMyceliumParticles | null>(null);
  particlesRef.current ??= createCallMyceliumParticles();
  const emittersRef = useRef(emitters);
  emittersRef.current = emitters;
  const sizeRef = useRef({ width, height });
  sizeRef.current = { width, height };
  /** Emitting, or particles still in the air: the loop runs only then. */
  const [draining, setDraining] = useState(false);
  const emitting = emitters.length > 0;
  useEffect(() => {
    if (emitting) setDraining(true);
  }, [emitting]);

  const frame = useCallback((nowMs: number) => {
    const particles = particlesRef.current!;
    particles.step(nowMs, emittersRef.current);
    const { width: w, height: h } = sizeRef.current;
    const [front, back] = [frontRef.current, backRef.current].map((canvas) => {
      const ctx = canvas?.getContext('2d') ?? null;
      if (!canvas || !ctx) return null;
      const view = canvas.ownerDocument.defaultView;
      const dpr = Math.min(view?.devicePixelRatio || 1, 2);
      const pixels = [Math.round(w * dpr), Math.round(h * dpr)] as const;
      if (canvas.width !== pixels[0] || canvas.height !== pixels[1]) {
        [canvas.width, canvas.height] = pixels;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      return ctx;
    });
    particles.draw(front ?? null, back ?? null, nowMs);
    if (particles.count() === 0 && emittersRef.current.length === 0) {
      setDraining(false);
    }
  }, []);
  useCallMyceliumLoop(backRef, frame, emitting || draining);

  const style: CSSProperties = { width, height };
  return (
    <>
      {/* Behind the tiles: it comes before them and takes no layer of its own. */}
      <canvas
        ref={backRef}
        aria-hidden
        className="hypha-call-fx-canvas"
        data-fx-canvas="back"
        style={style}
      />
      <canvas
        ref={frontRef}
        aria-hidden
        className="hypha-call-fx-canvas"
        data-fx-canvas="front"
        style={style}
      />
    </>
  );
}

/** One white pulse from the tile, for one emoji. */
function Pulse({
  tileKey,
  rect,
  at,
}: {
  tileKey: string;
  rect: CallMyceliumStateTile['rect'];
  at: number;
}) {
  /**
   * Mounted late (the effects came back on), it goes on from the emoji's age. Set once: a delay
   * that changes would move a running animation.
   */
  const [delayMs] = useState(() => Math.min(0, at - Date.now()));
  const { feather, radius } = callMyceliumFeather(rect);
  const inset = 0.4 * feather;
  return (
    <div
      aria-hidden
      className="hypha-call-fx-pulse"
      data-fx-pulse={tileKey}
      style={
        {
          left: rect.x + inset,
          top: rect.y + inset,
          width: rect.w - inset * 2,
          height: rect.h - inset * 2,
          animationDelay: `${delayMs}ms`,
          '--r': `${radius}px`,
          '--b': `${1.6 * feather}px`,
        } as CSSProperties
      }
    />
  );
}

function StateEffects({
  tiles,
  people,
  width,
  height,
  animate = true,
}: CallMyceliumStateLayerProps) {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const now = Date.now();
  const { effects, nextChangeAt } = pickCallMyceliumEffects(tiles, people, now);
  useEffect(() => {
    if (nextChangeAt === null) return;
    const timer = window.setTimeout(
      redraw,
      Math.max(0, nextChangeAt - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [nextChangeAt]);

  const current: Box[] = [];
  const emitters: CallMyceliumEmitter[] = [];
  for (const tile of tiles) {
    const kind = effects.get(tile.key);
    if (!kind) continue;
    if (kind === 'energized' || kind === 'tension') {
      emitters.push({ key: tile.key, kind, rect: tile.rect });
    }
    if (kind === 'energized') continue;
    current.push({
      id: `${tile.key}|${kind}|${tile.mood?.startedAt ?? ''}`,
      key: tile.key,
      kind,
      rect: tile.rect,
    });
  }
  const boxes = useFadingBoxes(current);

  return (
    <>
      <style>{CSS}</style>
      <Canvases emitters={emitters} width={width} height={height} />
      {boxes.map((box) => (
        <div
          key={box.id}
          aria-hidden
          className="hypha-call-fx"
          data-fx={box.kind}
          data-fx-tile={box.key}
          data-leaving={box.leftAt !== null ? '' : undefined}
          data-snap={animate ? undefined : ''}
          style={boxStyle(box)}
        >
          {box.kind === 'attention' ? (
            [0, 1.3].map((delay) => (
              <div
                key={delay}
                className="hypha-call-fx-collapse"
                style={{
                  animationDelay: `${delay}s`,
                  borderRadius: `calc(var(--r) + 14px)`,
                }}
              />
            ))
          ) : box.kind === 'discouraged' ? (
            <div className="hypha-call-fx-flow" />
          ) : (
            <div className="hypha-call-fx-glow" />
          )}
        </div>
      ))}
      {tiles.flatMap(({ key, rect, emoji }) =>
        emoji
          .filter(({ at }) => now - at < PULSE_MS)
          .map(({ id, at }) => (
            /** One person on two devices has two tiles with the same reaction. */
            <Pulse
              key={`pulse-${key}-${id}`}
              tileKey={key}
              rect={rect}
              at={at}
            />
          )),
      )}
    </>
  );
}

export function CallMyceliumStateLayer(props: CallMyceliumStateLayerProps) {
  if (useCallMyceliumReducedMotion()) return null;
  return <StateEffects {...props} />;
}
