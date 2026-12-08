// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { EnergyTimeChart } from '../energy-time-chart';

describe('EnergyTimeChart', () => {
  it('uses a time axis and curves for the four energy series', () => {
    const { container } = render(
      <EnergyTimeChart
        locale="en"
        name="Energy over time"
        timeHeading="Time"
        valueSuffix=" kWh"
        labels={['1/12', '2/12', '3/12']}
        series={[
          {
            key: 'yourConsumption',
            label: 'Your consumption',
            color: '#111111',
            values: [1, 2, 3],
          },
          {
            key: 'yourProduction',
            label: 'Your production',
            color: '#222222',
            values: [2, 3, 4],
            dots: true,
          },
          {
            key: 'spaceConsumption',
            label: 'Community consumption',
            color: '#333333',
            values: [3, 4, 5],
          },
          {
            key: 'spaceProduction',
            label: 'Community production',
            color: '#444444',
            values: [4, 5, 6],
            dash: '2 3',
          },
        ]}
      />,
    );

    const text = container.textContent ?? '';
    expect(container.querySelector('svg')?.getAttribute('aria-label')).toBe(
      'Energy over time',
    );
    expect(text).toContain('Time');
    expect(text).toContain('1/12');
    expect(text).toContain('3/12');
    expect(text).toContain('Your consumption');
    expect(text).toContain('Your production');
    expect(text).toContain('Community consumption');
    expect(text).toContain('Community production');
    expect(text).toContain('kWh');
    expect(text.toLowerCase()).not.toContain('your roof');
    expect(text.toLowerCase()).not.toContain('shared battery');

    const curves = [...container.querySelectorAll('path')].map((path) =>
      path.getAttribute('d'),
    );
    expect(curves).toHaveLength(4);
    expect(curves.every((path) => path?.includes(' C '))).toBe(true);
  });
});
