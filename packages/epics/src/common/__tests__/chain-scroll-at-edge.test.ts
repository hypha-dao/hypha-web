import { describe, expect, it } from 'vitest';

import {
  boundaryScrollLeftover,
  splitScrollBeforeStick,
} from '../chain-scroll-at-edge';

describe('boundaryScrollLeftover', () => {
  it('keeps the page still while the list can still move', () => {
    expect(boundaryScrollLeftover(40, 200, 800, 30)).toBeNull();
    expect(boundaryScrollLeftover(40, 200, 800, -20)).toBeNull();
  });

  it('hands the leftover to the page at the bottom and the top', () => {
    expect(boundaryScrollLeftover(590, 200, 800, 40)).toBe(30);
    expect(boundaryScrollLeftover(0, 200, 800, -25)).toBe(-25);
  });

  it('forwards the whole gesture when the list itself cannot scroll', () => {
    expect(boundaryScrollLeftover(0, 400, 400, 18)).toBe(18);
    expect(boundaryScrollLeftover(0, 400, 400, -12)).toBe(-12);
  });
});

describe('splitScrollBeforeStick', () => {
  it('gives the page the wheel while the column is still below its stick line', () => {
    expect(splitScrollBeforeStick(400, 136, 0, 24)).toEqual({
      page: 24,
      inner: 0,
    });
  });

  it('keeps the remainder inside the column once the stick line is crossed', () => {
    expect(splitScrollBeforeStick(160, 136, 0, 50)).toEqual({
      page: 24,
      inner: 26,
    });
  });

  it('leaves an already stuck column to its own scroller', () => {
    expect(splitScrollBeforeStick(136, 136, 40, 20)).toBeNull();
    expect(splitScrollBeforeStick(137, 136, 0, -12)).toBeNull();
  });

  it('reopens the page upward, rewinding a mid-scroll column first', () => {
    expect(splitScrollBeforeStick(400, 136, 0, -30)).toEqual({
      page: -30,
      inner: 0,
    });
    expect(splitScrollBeforeStick(400, 136, 10, -30)).toEqual({
      page: -20,
      inner: -10,
    });
  });
});
