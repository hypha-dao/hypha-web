import { describe, expect, it } from 'vitest';

import {
  connectionAllowsPrefetch,
  PREFETCH_MIN_DOWNLINK_MBPS,
} from '../screen-prefetch';

describe('which connections may load screens ahead', () => {
  it('a browser that reports nothing may, as before', () => {
    expect(connectionAllowsPrefetch(undefined)).toBe(true);
    expect(connectionAllowsPrefetch(null)).toBe(true);
    expect(connectionAllowsPrefetch({})).toBe(true);
  });

  it('a fast connection may', () => {
    expect(
      connectionAllowsPrefetch({
        saveData: false,
        effectiveType: '4g',
        downlink: 10,
      }),
    ).toBe(true);
    expect(
      connectionAllowsPrefetch({
        effectiveType: '4g',
        downlink: PREFETCH_MIN_DOWNLINK_MBPS,
      }),
    ).toBe(true);
  });

  it('data saver may not, however fast', () => {
    expect(
      connectionAllowsPrefetch({
        saveData: true,
        effectiveType: '4g',
        downlink: 10,
      }),
    ).toBe(false);
  });

  it.each(['slow-2g', '2g', '3g'])('%s may not', (effectiveType) => {
    expect(connectionAllowsPrefetch({ effectiveType, downlink: 10 })).toBe(
      false,
    );
  });

  it('slow 4G (1.6 Mbps) may not', () => {
    expect(
      connectionAllowsPrefetch({ effectiveType: '4g', downlink: 1.6 }),
    ).toBe(false);
  });

  it('a downlink of 0 is "not measured", not "slow"', () => {
    expect(connectionAllowsPrefetch({ effectiveType: '4g', downlink: 0 })).toBe(
      true,
    );
  });
});
