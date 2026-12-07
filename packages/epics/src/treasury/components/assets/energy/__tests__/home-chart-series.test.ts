import { describe, expect, it } from 'vitest';

import { HOME_CHART_KEYS, buildHomeChartSeries } from '../home-chart-series';

describe('buildHomeChartSeries', () => {
  it('plots your consumption, your production, and the space pair over time', () => {
    const series = buildHomeChartSeries({
      pointCount: 3,
      yourConsumption: [1, 2],
      yourProduction: [4, 5, 6],
      spaceConsumption: [7],
      spaceProduction: [8, 9, 10],
      labels: {
        yourConsumption: 'Your consumption',
        yourProduction: 'Your production',
        spaceConsumption: 'Community consumption',
        spaceProduction: 'Community production',
      },
    });

    expect(series.map((item) => item.key)).toEqual([...HOME_CHART_KEYS]);
    expect(series.map((item) => item.label)).toEqual([
      'Your consumption',
      'Your production',
      'Community consumption',
      'Community production',
    ]);
    expect(series[0]?.values).toEqual([1, 2, 0]);
    expect(series[2]?.values).toEqual([7, 0, 0]);
    expect(series[3]?.values).toEqual([8, 9, 10]);
  });
});
