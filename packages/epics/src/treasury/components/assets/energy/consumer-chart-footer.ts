import {
  telemetryRetryMessages,
  type TelemetryPaint,
  type TelemetryRetryMessage,
} from './home-telemetry-view';

export type ConsumerChartFooter =
  | { kind: 'loading' }
  | { kind: 'retry'; messages: TelemetryRetryMessage[] }
  | { kind: 'status'; message: 'noReadings' | 'placeholder' | 'live' };

/**
 * Footer of the expanded member consumption chart. Same rules as Home /
 * Production: a failed refresh with a cached payload still shows Retry, and
 * `partial: true` is incomplete — not live. Error and incomplete copy can
 * both apply until a complete response arrives.
 */
export function consumerChartFooter(input: {
  paint: TelemetryPaint;
  error: unknown;
  matching: { partial?: boolean } | undefined;
  isPlaceholder: boolean;
}): ConsumerChartFooter {
  if (input.paint === 'loading') return { kind: 'loading' };

  const messages = telemetryRetryMessages(input);
  if (messages.length > 0) {
    return { kind: 'retry', messages };
  }
  if (input.paint === 'empty') {
    return { kind: 'status', message: 'noReadings' };
  }
  if (input.isPlaceholder) {
    return { kind: 'status', message: 'placeholder' };
  }
  return { kind: 'status', message: 'live' };
}
