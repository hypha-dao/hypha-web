import { describe, expect, it } from 'vitest';
import {
  CALL_MYCELIUM_PARTICLE_MAX,
  createCallMyceliumParticles,
  type CallMyceliumEmitter,
} from '../call-mycelium-particles';

const rect = { x: 0, y: 0, w: 320, h: 180 };
const emitters = (
  n: number,
  kind: CallMyceliumEmitter['kind'],
): CallMyceliumEmitter[] =>
  Array.from({ length: n }, (_, i) => ({ key: `t${i}`, kind, rect }));

/** Deterministic, and spread enough for the lifetimes. */
function seeded() {
  let s = 1;
  return () => (s = (s * 48271) % 2147483647) / 2147483647;
}

function run(
  particles: ReturnType<typeof createCallMyceliumParticles>,
  list: CallMyceliumEmitter[],
  from: number,
  ms: number,
) {
  let now = from;
  let most = 0;
  for (; now < from + ms; now += 16) {
    particles.step(now, list);
    most = Math.max(most, particles.count());
  }
  return { now, most };
}

describe('spores and embers (#2857)', () => {
  it('Energized bursts at once; Tension trickles and bursts a moment later', () => {
    const spores = createCallMyceliumParticles(seeded());
    spores.step(0, emitters(1, 'energized'));
    expect(spores.count('spore')).toBe(40);
    const embers = createCallMyceliumParticles(seeded());
    run(embers, emitters(1, 'tension'), 0, 250);
    expect(embers.count('ember')).toBeLessThan(5);
    run(embers, emitters(1, 'tension'), 250, 200);
    expect(embers.count('ember')).toBeGreaterThanOrEqual(16);
  });

  it('six emitters stay under the cap, and more never pass it', () => {
    const six = createCallMyceliumParticles(seeded());
    const { most } = run(six, emitters(6, 'energized'), 0, 6000);
    expect(most).toBeGreaterThan(700);
    expect(most).toBeLessThanOrEqual(CALL_MYCELIUM_PARTICLE_MAX);
    const many = createCallMyceliumParticles(seeded());
    expect(run(many, emitters(12, 'energized'), 0, 6000).most).toBe(
      CALL_MYCELIUM_PARTICLE_MAX,
    );
  });

  it('what is in the air dies out once nothing emits', () => {
    const particles = createCallMyceliumParticles(seeded());
    const { now } = run(particles, emitters(1, 'energized'), 0, 1000);
    run(particles, [], now, 3000);
    expect(particles.count()).toBe(0);
  });
});
