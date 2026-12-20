/**
 * #2857: the spores of Energized (over the tiles) and the embers of Tension (behind them). Plain
 * particles on two canvases, outside React; the values are those of the approved mockup.
 */

export const CALL_MYCELIUM_PARTICLE_MAX = 1000;
/** The longest step one frame may stand for, in seconds. */
const MAX_STEP_S = 0.05;
const SPORE_BEAT_MS = 620;
const SPORE_TRICKLE_PER_S = 14;
/** One beat: how many spores, and how far they reach. */
const SPORE_RINGS = [
  [18, 1],
  [13, 0.7],
  [9, 0.45],
] as const;
const SPORE_DRAG = 1.5;
const EMBERS_PER_S = 11;
const EMBER_BURST = 16;
const EMBER_BURST_STRENGTH = 2.3;

export type CallMyceliumEmitter = {
  key: string;
  kind: 'energized' | 'tension';
  rect: { x: number; y: number; w: number; h: number };
};

type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  drag: number;
  grav: number;
  size: number;
  seed: number;
} & (
  | { spore: true; ox: number; oy: number; clear: number }
  | { spore: false; hue: number }
);

type EmitterState = { owed: number; nextBeat: number };

export type CallMyceliumParticles = {
  /** Spawns for `emitters` and moves what is in the air. `nowMs` is the frame's time. */
  step(nowMs: number, emitters: readonly CallMyceliumEmitter[]): void;
  /** Draws onto contexts already scaled to CSS pixels and cleared. */
  draw(
    front: CanvasRenderingContext2D | null,
    back: CanvasRenderingContext2D | null,
    nowMs: number,
  ): void;
  count(kind?: 'spore' | 'ember'): number;
  clear(): void;
};

export function createCallMyceliumParticles(
  random: () => number = Math.random,
): CallMyceliumParticles {
  let particles: Particle[] = [];
  const states = new Map<string, EmitterState>();
  let lastMs: number | null = null;

  const between = (a: number, b: number) => a + random() * (b - a);
  const room = () => particles.length < CALL_MYCELIUM_PARTICLE_MAX;

  function spore(
    rect: CallMyceliumEmitter['rect'],
    angle: number,
    reach: number,
  ): void {
    if (!room()) return;
    const x = rect.x + rect.w / 2;
    const y = rect.y + rect.h / 2;
    const speed = Math.max(rect.w, rect.h) * 0.66 * reach * SPORE_DRAG;
    particles.push({
      spore: true,
      x,
      y,
      ox: x,
      oy: y,
      clear: Math.min(rect.w, rect.h) * 0.3,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed * 0.82,
      age: 0,
      life: between(1.5, 2.5),
      drag: SPORE_DRAG,
      grav: -9,
      size: between(0.9, 2.3),
      seed: random() * 9,
    });
  }

  function perimeterPoint(r: CallMyceliumEmitter['rect']) {
    const t = random() * 2 * (r.w + r.h);
    if (t < r.w) return { x: r.x + t, y: r.y, nx: 0, ny: -1 };
    if (t < r.w + r.h) {
      return { x: r.x + r.w, y: r.y + (t - r.w), nx: 1, ny: 0 };
    }
    if (t < 2 * r.w + r.h) {
      return { x: r.x + (t - r.w - r.h), y: r.y + r.h, nx: 0, ny: 1 };
    }
    return { x: r.x, y: r.y + (t - 2 * r.w - r.h), nx: -1, ny: 0 };
  }

  function ember(
    point: ReturnType<typeof perimeterPoint>,
    strength: number,
  ): void {
    if (!room()) return;
    particles.push({
      spore: false,
      x: point.x - point.nx * 3 + between(-4, 4),
      y: point.y - point.ny * 3 + between(-4, 4),
      vx: point.nx * between(12, 46) * strength + between(-16, 16),
      vy: point.ny * between(12, 46) * strength - between(8, 34),
      age: 0,
      life: between(0.6, 1.5),
      drag: 1.2,
      grav: -16,
      size: between(0.8, 1.9),
      hue: between(0, 26),
      seed: random() * 9,
    });
  }

  function emit(
    emitter: CallMyceliumEmitter,
    state: EmitterState,
    nowMs: number,
    dt: number,
  ): void {
    const { rect } = emitter;
    if (emitter.kind === 'energized') {
      if (nowMs >= state.nextBeat) {
        const turn = random() * Math.PI * 2;
        for (const [n, reach] of SPORE_RINGS) {
          for (let i = 0; i < n; i += 1) {
            spore(
              rect,
              turn + (Math.PI * 2 * i) / n + between(-0.07, 0.07),
              reach * between(0.92, 1.08),
            );
          }
        }
        state.nextBeat = nowMs + SPORE_BEAT_MS;
      }
      state.owed += dt * SPORE_TRICKLE_PER_S;
      for (; state.owed > 1; state.owed -= 1) {
        spore(rect, random() * Math.PI * 2, between(0.35, 1));
      }
      return;
    }
    state.owed += dt * EMBERS_PER_S;
    for (; state.owed > 1; state.owed -= 1) ember(perimeterPoint(rect), 1);
    if (nowMs >= state.nextBeat) {
      const point = perimeterPoint(rect);
      for (let i = 0; i < EMBER_BURST; i += 1) {
        ember(point, EMBER_BURST_STRENGTH);
      }
      state.nextBeat = nowMs + between(600, 1500);
    }
  }

  return {
    step(nowMs, emitters) {
      const dt =
        lastMs === null
          ? 0.016
          : Math.min(MAX_STEP_S, Math.max(0, (nowMs - lastMs) / 1000));
      lastMs = nowMs;
      const live = new Set<string>();
      for (const emitter of emitters) {
        const id = `${emitter.kind}|${emitter.key}`;
        live.add(id);
        let state = states.get(id);
        if (!state) {
          /** Spores burst at once; the first burst of embers waits a moment. */
          state = {
            owed: 0,
            nextBeat: emitter.kind === 'tension' ? nowMs + 300 : nowMs,
          };
          states.set(id, state);
        }
        emit(emitter, state, nowMs, dt);
      }
      for (const id of states.keys()) if (!live.has(id)) states.delete(id);

      particles = particles.filter((p) => {
        p.age += dt;
        if (p.age >= p.life) return false;
        const damp = Math.exp(-p.drag * dt);
        p.vx *= damp;
        p.vy = p.vy * damp + p.grav * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        /** A light wind carries the spores aside. */
        if (p.spore) p.vx += 14 * dt;
        return true;
      });
      /** Idle: the next frame after a pause starts a fresh step. */
      if (particles.length === 0 && emitters.length === 0) lastMs = null;
    },

    draw(front, back, nowMs) {
      if (front) front.globalCompositeOperation = 'lighter';
      if (back) back.globalCompositeOperation = 'lighter';
      for (const p of particles) {
        const ctx = p.spore ? front : back;
        if (!ctx) continue;
        const fade = Math.pow(1 - p.age / p.life, 1.5);
        let x = p.x;
        let y = p.y;
        let alpha: number;
        let halo: string;
        let core: string;
        let haloRadius: number;
        if (p.spore) {
          /** Hidden over the middle of the tile: the face stays clear. */
          const near = Math.min(1, Math.hypot(x - p.ox, y - p.oy) / p.clear);
          const twinkle = 0.55 + 0.45 * Math.sin(nowMs * 0.022 + p.seed * 7);
          alpha = Math.min(1, fade * 1.5) * near * near * twinkle;
          x += Math.sin(nowMs * 0.05 + p.seed * 3) * 1.1;
          y += Math.cos(nowMs * 0.043 + p.seed * 5) * 1.1;
          halo = `rgba(74, 222, 128, ${(alpha * 0.28).toFixed(3)})`;
          core = `rgba(190, 255, 210, ${alpha.toFixed(3)})`;
          haloRadius = p.size * 2.8;
        } else {
          alpha = fade * (0.65 + 0.35 * Math.sin(nowMs * 0.03 + p.seed));
          halo = `hsla(${p.hue}, 100%, 62%, ${(alpha * 0.28).toFixed(3)})`;
          core = `hsla(${p.hue + 12}, 100%, 72%, ${alpha.toFixed(3)})`;
          haloRadius = p.size * 3;
        }
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(x, y, haloRadius, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = core;
        ctx.beginPath();
        ctx.arc(x, y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
    },

    count(kind) {
      if (!kind) return particles.length;
      return particles.filter((p) => p.spore === (kind === 'spore')).length;
    },

    clear() {
      particles = [];
      states.clear();
      lastMs = null;
    },
  };
}
