import { describe, expect, it } from 'vitest';

import { memberLiveConsumption } from '../member-live-consumption';

describe('memberLiveConsumption', () => {
  it('sums matching meter series for the member', () => {
    expect(
      memberLiveConsumption({
        labels: ['2026-12-14', '2026-12-15'],
        consumptionByMeter: [
          { meterId: 1, valuesKwh: [4, 5] },
          { meterId: 10, valuesKwh: [1, 2] },
        ],
        deviceIds: [1],
      }),
    ).toEqual({ values: [4, 5] });
  });

  it('returns null when live telemetry has no per-meter series', () => {
    expect(
      memberLiveConsumption({
        labels: ['2026-12-14', '2026-12-15'],
        consumptionByMeter: [],
        deviceIds: [1],
      }),
    ).toBeNull();
  });

  it('returns null when the member meters are absent from the breakdown', () => {
    expect(
      memberLiveConsumption({
        labels: ['2026-12-14'],
        consumptionByMeter: [{ meterId: 9, valuesKwh: [12] }],
        deviceIds: [1],
      }),
    ).toBeNull();
  });

  it('returns null when the member has no linked meters', () => {
    expect(
      memberLiveConsumption({
        labels: ['2026-12-14'],
        consumptionByMeter: [{ meterId: 1, valuesKwh: [4] }],
        deviceIds: [],
      }),
    ).toBeNull();
    expect(
      memberLiveConsumption({
        labels: ['2026-12-14'],
        consumptionByMeter: [{ meterId: 1, valuesKwh: [4] }],
        deviceIds: null,
      }),
    ).toBeNull();
  });
});
