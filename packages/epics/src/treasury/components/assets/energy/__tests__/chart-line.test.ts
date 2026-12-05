import { describe, expect, it } from 'vitest';

import { connectPointsPath } from '../chart-line';

describe('connectPointsPath', () => {
  it('draws a segment through every point in order', () => {
    expect(
      connectPointsPath([
        { x: 1, y: 2 },
        { x: 3, y: 4 },
        { x: 5, y: 6 },
      ]),
    ).toBe('M 1 2 L 3 4 L 5 6');
  });

  it('is empty when there are no readings', () => {
    expect(connectPointsPath([])).toBe('');
  });
});
