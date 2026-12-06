import { describe, expect, it } from 'vitest';

import { curvePointsPath } from '../chart-curve';

describe('curvePointsPath', () => {
  it('is empty when there are no readings', () => {
    expect(curvePointsPath([])).toBe('');
  });

  it('joins two readings with a straight segment', () => {
    expect(
      curvePointsPath([
        { x: 0, y: 0 },
        { x: 10, y: 4 },
      ]),
    ).toBe('M 0 0 L 10 4');
  });

  it('curves through every reading and ends on the last point', () => {
    const path = curvePointsPath([
      { x: 0, y: 0 },
      { x: 10, y: 8 },
      { x: 20, y: 2 },
    ]);

    expect(path.startsWith('M 0 0')).toBe(true);
    expect(path.includes(' C ')).toBe(true);
    expect(path.endsWith('20 2')).toBe(true);
    expect(path.includes('10 8')).toBe(true);
  });

  it('keeps a zero-to-zero interval flat on the baseline', () => {
    const path = curvePointsPath([
      { x: 0, y: 248 },
      { x: 10, y: 248 },
      { x: 20, y: 16 },
    ]);
    const coordinates = path.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
    const ys = coordinates.filter((_, index) => index % 2 === 1);

    expect(Math.max(...ys)).toBe(248);
    expect(Math.min(...ys)).toBe(16);
    expect(path).toContain('10 248');
  });
});
