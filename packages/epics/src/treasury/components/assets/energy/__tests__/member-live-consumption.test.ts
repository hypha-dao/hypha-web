import { describe, expect, it } from 'vitest';

import { memberLiveConsumption } from '../member-live-consumption';

describe('memberLiveConsumption', () => {
  it('prefers member-scoped Hypha.API consumption over meter series', () => {
    expect(
      memberLiveConsumption({
        labels: ['2026-11-29', '2026-11-30'],
        consumptionByMeter: [{ meterId: 1, valuesKwh: [4, 5] }],
        memberConsumptionKwh: [27.56, 12.5],
        deviceIds: [1],
      }),
    ).toEqual({ values: [27.56, 12.5] });
  });

  it('uses member-scoped consumption even when on-chain device ids are missing', () => {
    expect(
      memberLiveConsumption({
        labels: ['2026-11-29'],
        consumptionByMeter: [],
        memberConsumptionKwh: [3.25],
        deviceIds: null,
      }),
    ).toEqual({ values: [3.25] });
  });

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
