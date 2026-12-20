import { describe, expect, it } from 'vitest';

import {
  labelTelemetrySourceSeries,
  sumSeriesByBucket,
} from '../label-telemetry-source-series';

const roof = {
  sourceId: '0x1111111111111111111111111111111111111111',
  sourceLabel: 'Roof',
  sourceDisplayName: 'Roof',
  sourceType: 'SOLAR',
};
const battery = {
  sourceId: '0x3333333333333333333333333333333333333333',
  sourceLabel: 'Battery',
  sourceDisplayName: 'Battery',
  sourceType: 'BATTERY',
};

describe('labelTelemetrySourceSeries', () => {
  it('matches series by name when solar and battery order is swapped', () => {
    const labeled = labelTelemetrySourceSeries(
      [
        { label: 'Battery', valuesKwh: [40] },
        { label: 'Roof', valuesKwh: [100] },
      ],
      [roof, battery],
    );

    expect(labeled).toEqual([
      { label: 'Battery', values: [40] },
      { label: 'Roof', values: [100] },
    ]);
  });

  it('keeps the telemetry label when no on-chain source matches', () => {
    const labeled = labelTelemetrySourceSeries(
      [{ label: 'Mystery meter', valuesKwh: [7] }],
      [roof, battery],
    );

    expect(labeled).toEqual([{ label: 'Mystery meter', values: [7] }]);
  });

  it('keeps Produced bars on generation while Energy by source includes battery', () => {
    const generation = labelTelemetrySourceSeries(
      [
        { label: 'Ponta do Sol School Solar', valuesKwh: [200, 220] },
        { label: 'Ponta Apartment Solar', valuesKwh: [50, 55] },
      ],
      [roof, battery],
    );
    const discharge = labelTelemetrySourceSeries(
      [{ label: 'Ponta Community Battery', valuesKwh: [150, 160] }],
      [roof, battery],
    );
    const producedBars = sumSeriesByBucket(generation, 2);
    const stacked = sumSeriesByBucket([...generation, ...discharge], 2);
    const consumed = [400, 410];
    const net = producedBars.map((value, index) => value - consumed[index]!);

    expect(producedBars).toEqual([250, 275]);
    expect(stacked).toEqual([400, 435]);
    expect(net).toEqual([-150, -135]);
    expect([...generation, ...discharge].map((row) => row.label)).toEqual([
      'Ponta do Sol School Solar',
      'Ponta Apartment Solar',
      'Battery',
    ]);
  });
});
