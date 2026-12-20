import { describe, expect, it } from 'vitest';

import { labelTelemetrySourceSeries } from '../label-telemetry-source-series';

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
});
