import type { TelemetryPaint } from './home-telemetry-view';

export type ConsumerChartFooter =
  | { kind: 'loading' }
  | { kind: 'retry'; message: 'telemetryError' | 'telemetryPartial' }
  | { kind: 'status'; message: 'noReadings' | 'placeholder' | 'live' };

/**
 * Footer of the expanded member consumption chart. Same rules as Home /
 * Production: a failed refresh with a cached payload still shows Retry, and
 * `partial: true` is incomplete — not live.
 */
export function consumerChartFooter(input: {
  paint: TelemetryPaint;
  error: unknown;
  matching: { partial?: boolean } | undefined;
  isPlaceholder: boolean;
}): ConsumerChartFooter {
  if (input.paint === 'loading') return { kind: 'loading' };

  const showRetry =
    input.paint === 'error' ||
    Boolean(input.error && input.matching) ||
    Boolean(input.matching?.partial);

  if (showRetry) {
    return {
      kind: 'retry',
      message:
        input.paint === 'error' || input.error
          ? 'telemetryError'
          : 'telemetryPartial',
    };
  }
  if (input.paint === 'empty') {
    return { kind: 'status', message: 'noReadings' };
  }
  if (input.isPlaceholder) {
    return { kind: 'status', message: 'placeholder' };
  }
  return { kind: 'status', message: 'live' };
}
