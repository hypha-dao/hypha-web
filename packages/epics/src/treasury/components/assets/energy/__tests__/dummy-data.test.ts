import { describe, expect, it } from 'vitest';

import { buildProductionSeries, emptyProductionSeries } from '../dummy-data';

describe('emptyProductionSeries', () => {
  it('is zeros, not the dummy production curves', () => {
    const empty = emptyProductionSeries(
      ['School PV', 'Apartment PV', 'Battery'],
      '7d',
    );
    expect(
      empty.perSource.every((series) => series.values.every((v) => v === 0)),
    ).toBe(true);
    expect(empty.consumption.every((value) => value === 0)).toBe(true);

    const dummy = buildProductionSeries(
      ['School PV', 'Apartment PV', 'Battery'],
      '7d',
    );
    const dummyProduced = dummy.perSource.reduce(
      (total, series) =>
        total + series.values.reduce((sum, value) => sum + value, 0),
      0,
    );
    // Prod Home "You produce 498 kWh" is an ownership share of live
    // telemetry, not this placeholder (~90–250 kWh community dummy).
    expect(dummyProduced).not.toBe(498);
    expect(dummyProduced).toBeGreaterThan(0);
  });
});
