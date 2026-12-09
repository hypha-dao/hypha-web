import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  ENERGY_TELEMETRY_AGGREGATE_SQL,
  ENERGY_TELEMETRY_LATEST_SQL,
  energyTelemetryAggregateSql,
} from '../server/telemetry-queries';

describe('energy telemetry aggregate SQL', () => {
  it('bounds the scan with timestamptz so chunks outside the window are dropped', () => {
    const sql = ENERGY_TELEMETRY_AGGREGATE_SQL.replace(/\s+/g, ' ');

    expect(sql.match(/from accounting.interval_readings/g)).toHaveLength(1);
    expect(sql).toContain('interval_start >= $2::timestamptz');
    expect(sql).toContain('interval_start < $3::timestamptz');
    expect(sql).toContain('direction is null');
    expect(sql).toContain('meter_id in (1, 2, 3, 4, 5, 9001, 9002, 9003)');
    // Literal field — binding $4::text broke hourly 1d aggregates on Azure.
    expect(sql).toContain(
      "date_trunc('day', interval_start at time zone 'UTC')",
    );
    expect(sql).not.toContain('$4');
    expect(sql).not.toContain('order by');
  });

  it('uses a distinct literal hour trunc for the 1d path', () => {
    const sql = energyTelemetryAggregateSql('hour').replace(/\s+/g, ' ');
    expect(sql).toContain(
      "date_trunc('hour', interval_start at time zone 'UTC')",
    );
    expect(sql).not.toContain('$4');
    expect(sql).not.toContain("date_trunc('day'");
  });

  it('reads max(interval_start) for one community without a window scan', () => {
    const sql = ENERGY_TELEMETRY_LATEST_SQL.replace(/\s+/g, ' ');
    expect(sql).toContain('select max(interval_start) as latest');
    expect(sql).toContain('from accounting.interval_readings');
    expect(sql).toContain('where community_id = $1');
    expect(sql).not.toContain('interval_start >=');
    expect(sql).not.toContain('group by');
  });
});
