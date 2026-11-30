import { describe, expect, it } from 'vitest';

import {
  boundaryScrollLeftover,
  clampChainDeltaToBannerFloor,
  spaceBannerSettleExcessPx,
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

describe('clampChainDeltaToBannerFloor', () => {
  it('leaves downward page scroll alone', () => {
    expect(clampChainDeltaToBannerFloor(40, -200)).toBe(40);
    expect(clampChainDeltaToBannerFloor(12, 80)).toBe(12);
  });

  it('blocks upward scroll once the banner is settled or open', () => {
    expect(clampChainDeltaToBannerFloor(-30, 0)).toBe(0);
    expect(clampChainDeltaToBannerFloor(-30, 40)).toBe(0);
    expect(clampChainDeltaToBannerFloor(-30, -0.5)).toBe(0);
  });

  it('allows upward scroll only back to the settle line', () => {
    expect(clampChainDeltaToBannerFloor(-50, -200)).toBe(-50);
    expect(clampChainDeltaToBannerFloor(-300, -200)).toBe(-200);
  });
});

describe('spaceBannerSettleExcessPx', () => {
  it('is sentinel bottom minus the sticky appear line', () => {
    expect(
      spaceBannerSettleExcessPx({ sentinelBottom: 400, appearAt: 136 }),
    ).toBe(264);
    expect(
      spaceBannerSettleExcessPx({ sentinelBottom: 136, appearAt: 136 }),
    ).toBe(0);
    expect(
      spaceBannerSettleExcessPx({ sentinelBottom: 100, appearAt: 136 }),
    ).toBe(-36);
  });
});
