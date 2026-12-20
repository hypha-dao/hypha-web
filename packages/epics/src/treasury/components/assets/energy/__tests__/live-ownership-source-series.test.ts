import { describe, expect, it } from 'vitest';

import { liveOwnershipSourceSeries } from '../live-ownership-source-series';

const school = {
  meterId: 9001,
  label: 'Ponta do Sol School Solar',
  valuesKwh: [80],
};
const apartment = {
  meterId: 9002,
  label: 'Ponta Apartment Solar',
  valuesKwh: [20],
};
const community = {
  meterId: 0,
  label: 'Community',
  valuesKwh: [100],
};
const battery = {
  meterId: 9003,
  label: 'Ponta Community Battery',
  valuesKwh: [50],
};

describe('liveOwnershipSourceSeries', () => {
  it('matches battery discharge by name, not by combined-list index', () => {
    const series = liveOwnershipSourceSeries({
      sourceIndex: 2,
      sourceName: 'Ponta Community Battery',
      sourceCount: 3,
      productionBySource: [community, school, apartment],
      batteryDischargeBySource: [battery],
    });

    expect(series?.meterId).toBe(9003);
    expect(series?.valuesKwh).toEqual([50]);
  });

  it('does not pick battery discharge by index when meter 0 is filtered', () => {
    const series = liveOwnershipSourceSeries({
      sourceIndex: 2,
      sourceName: 'Unknown Field Array',
      sourceCount: 3,
      provider: 'hypha-api',
      productionBySource: [community, school, apartment],
      batteryDischargeBySource: [battery],
    });

    expect(series).toBeUndefined();
  });

  it('falls back by index on Azure production when lengths align and no meter 0', () => {
    const series = liveOwnershipSourceSeries({
      sourceIndex: 1,
      sourceName: 'Ownership token name',
      sourceCount: 2,
      provider: 'azure',
      productionBySource: [
        { meterId: 9001, label: 'Solar park', valuesKwh: [100] },
        { meterId: 9002, label: 'Battery 1', valuesKwh: [40] },
      ],
    });

    expect(series?.meterId).toBe(9002);
    expect(series?.valuesKwh).toEqual([40]);
  });

  it('falls back by index on Azure when fewer meters reported than sources', () => {
    const series = liveOwnershipSourceSeries({
      sourceIndex: 0,
      sourceName: 'Ownership token name',
      sourceCount: 3,
      provider: 'azure',
      productionBySource: [
        { meterId: 9001, label: 'Solar park', valuesKwh: [100] },
      ],
    });

    expect(series?.meterId).toBe(9001);
    expect(series?.valuesKwh).toEqual([100]);
  });

  it('does not index-fallback Hypha.API when production length does not match sources', () => {
    const series = liveOwnershipSourceSeries({
      sourceIndex: 0,
      sourceName: 'Unknown Field Array',
      sourceCount: 3,
      provider: 'hypha-api',
      productionBySource: [school, apartment],
      batteryDischargeBySource: [battery],
    });

    expect(series).toBeUndefined();
  });
});
