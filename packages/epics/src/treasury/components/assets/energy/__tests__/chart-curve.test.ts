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
});
