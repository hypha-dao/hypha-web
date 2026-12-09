// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ENERGY_TIME_CHART_FRAME } from '../energy-time-chart';
import { HomeChartSkeleton, HomeFiguresSkeleton } from '../home-chart-skeleton';

describe('HomeChartSkeleton', () => {
  it('covers the line chart plot, not a bar chart card', () => {
    const { container } = render(<HomeChartSkeleton height={340} />);
    const frame = ENERGY_TIME_CHART_FRAME;
    const box = container.querySelector('[data-home-chart-frame]');
    const plot = container.querySelector('[data-home-chart-plot]');

    expect(box?.getAttribute('style')).toContain(
      `aspect-ratio: ${frame.width} / ${frame.height}`,
    );
    // Cap width from intended height so aspect-ratio can resolve; maxHeight
    // alone letterboxes the SVG into a tiny plot on wide parents.
    expect(box?.getAttribute('style')).toContain(
      `max-width: min(100%, calc(340px * ${frame.width} / ${frame.height}))`,
    );
    expect(box?.getAttribute('style')).not.toContain('max-height:');
    expect(plot?.getAttribute('style')).toContain(
      `left: ${(frame.padLeft / frame.width) * 100}%`,
    );
    expect(plot?.getAttribute('style')).toContain(
      `width: ${
        ((frame.width - frame.padLeft - frame.padRight) / frame.width) * 100
      }%`,
    );
    expect(container.querySelector('.rounded-lg')).toBeNull();
  });

  it('keeps the three figures in one row on a narrow screen', () => {
    const { container } = render(<HomeFiguresSkeleton />);
    const grid = container.firstElementChild;

    expect(grid?.className).toContain('grid-cols-3');
    expect(grid?.className).not.toContain('grid-cols-1');
    expect(grid?.querySelector('.craft-card')).toBeNull();
    expect(grid?.querySelectorAll(':scope > div')).toHaveLength(3);
  });
});
