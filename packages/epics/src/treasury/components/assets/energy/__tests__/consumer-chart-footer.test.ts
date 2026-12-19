import { describe, expect, it } from 'vitest';

import { consumerChartFooter } from '../consumer-chart-footer';

const matching = { partial: false };
const livePaint = {
  paint: 'live' as const,
  matching,
  isPlaceholder: false,
};

describe('consumerChartFooter', () => {
  it('shows the refresh error and Retry when cached live data is still matching', () => {
    expect(
      consumerChartFooter({
        ...livePaint,
        error: new Error('503-sentinel'),
      }),
    ).toEqual({ kind: 'retry', messages: ['telemetryError'] });
  });

  it('shows incomplete copy and Retry for a partial payload, not live', () => {
    expect(
      consumerChartFooter({
        paint: 'live',
        error: undefined,
        matching: { partial: true },
        isPlaceholder: false,
      }),
    ).toEqual({ kind: 'retry', messages: ['telemetryPartial'] });
  });

  it('keeps the incomplete notice next to a refresh error on a partial cache', () => {
    expect(
      consumerChartFooter({
        paint: 'live',
        error: new Error('503-sentinel'),
        matching: { partial: true },
        isPlaceholder: false,
      }),
    ).toEqual({
      kind: 'retry',
      messages: ['telemetryError', 'telemetryPartial'],
    });
  });

  it('shows placeholder copy when live community data has no member meters', () => {
    expect(
      consumerChartFooter({
        paint: 'live',
        error: undefined,
        matching,
        isPlaceholder: true,
      }),
    ).toEqual({ kind: 'status', message: 'placeholder' });
  });

  it('keeps live meter copy for a complete cached window with no error', () => {
    expect(
      consumerChartFooter({
        ...livePaint,
        error: undefined,
      }),
    ).toEqual({ kind: 'status', message: 'live' });
  });

  it('still retries a first-load error with no matching payload', () => {
    expect(
      consumerChartFooter({
        paint: 'error',
        error: new Error('503-sentinel'),
        matching: undefined,
        isPlaceholder: true,
      }),
    ).toEqual({ kind: 'retry', messages: ['telemetryError'] });
  });
});
