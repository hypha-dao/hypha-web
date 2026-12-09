/**
 * How the space energy Home / Flows charts should paint.
 *
 * Live is only real telemetry with at least one reading. Example (dummy)
 * charts are for an unconfigured energy DB — never for a failed fetch or
 * an empty member list. The space graph does not wait on
 * `/people/:slug/energy/home`.
 */
export type TelemetryPaint = 'loading' | 'live' | 'empty' | 'error' | 'example';

export function telemetryPaint(input: {
  matching:
    | {
        enabled: boolean;
        configured: boolean;
        dataFrom: string | null;
      }
    | undefined;
  error: unknown;
  loading: boolean;
}): TelemetryPaint {
  const { matching, error, loading } = input;
  if (matching?.enabled && matching.configured && matching.dataFrom) {
    return 'live';
  }
  if (error && !matching) return 'error';
  if (loading && !matching) return 'loading';
  if (matching?.configured === false) return 'example';
  if (matching) return 'empty';
  return 'example';
}
