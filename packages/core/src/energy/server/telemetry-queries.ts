import 'server-only';

import { Pool } from 'pg';

import { getEnergyDbConfigFromEnv } from './azure-db-config';
import {
  assembleEnergyTelemetry,
  emptyEnergyTelemetryResponse,
  parseEnergyTelemetryPeriod,
  type EnergyTelemetryAggregateRow,
} from './telemetry-assemble';
import type { EnergyTelemetryResponse } from './telemetry-types';
import {
  missingTelemetryRange,
  nextUtcDayKey,
  storeTelemetryRowsByDay,
  telemetryPeriodDayKeys,
  utcDayKey,
  utcDayKeysInRange,
  utcDayStart,
} from './telemetry-window';
import { createTtlCache } from './ttl-cache';

/** Keep assembled period payloads for the same freshness window as the route. */
export const ENERGY_TELEMETRY_CACHE_TTL_MS = 5 * 60_000;
/** Daily buckets are reused across 7d/30d/12m on the same instance. */
const ENERGY_TELEMETRY_DAY_TTL_MS = 10 * 60_000;

const telemetryCache = createTtlCache<EnergyTelemetryResponse>(
  ENERGY_TELEMETRY_CACHE_TTL_MS,
);
const telemetryDayCache = createTtlCache<EnergyTelemetryAggregateRow[]>(
  ENERGY_TELEMETRY_DAY_TTL_MS,
);

const communityWindowLoads = new Map<number, Promise<boolean>>();

let energyDbPool: Pool | undefined;

function getEnergyDbPool(): Pool | null {
  const dbConfig = getEnergyDbConfigFromEnv();
  if (!dbConfig) return null;
  if (!energyDbPool) {
    energyDbPool = new Pool({
      host: dbConfig.host,
      port: dbConfig.port,
      database: dbConfig.database,
      user: dbConfig.user,
      password: dbConfig.password,
      ssl: dbConfig.ssl ? { rejectUnauthorized: false } : undefined,
      max: 8,
      idleTimeoutMillis: 15_000,
      // Cold Azure connects can take 8–15s. Same-key loads coalesce in
      // the TTL cache, so pool slots are for distinct community:period
      // keys. 30d aggregates have reached ~43s; 15s connect + 70s query
      // fits the 90s route budget. `query_timeout` only stops waiting on our
      // side; `statement_timeout` makes Azure cancel the query too, so an
      // abandoned aggregate does not keep loading the database.
      connectionTimeoutMillis: 15_000,
      statement_timeout: 65_000,
      query_timeout: 70_000,
      // Bucket timestamps are UTC. A session zone would shift date_trunc.
      options: '-c timezone=UTC',
    });
    energyDbPool.on('error', (error) => {
      console.warn('[energy/telemetry] pool error', error);
    });
  }
  return energyDbPool;
}

/**
 * Sums for one community. `bucket` is baked into the SQL as a literal
 * (`day` / `hour`) — binding it as `$4::text` made Azure reuse a generic
 * plan that failed for the hourly `1d` path while multi-day charts still
 * worked. Bounds are timestamptz so the scan stays inside the chart window.
 * Rows are not sorted here; the chart buckets them.
 */
export function energyTelemetryAggregateSql(bucket: 'day' | 'hour'): string {
  return `
      select
        date_trunc('${bucket}', interval_start at time zone 'UTC')::text as bucket,
        case
          when direction = 'production'
            or (direction is null and meter_id in (9001, 9002, 9003))
            then 'production'
          when direction = 'consumption'
            or (direction is null and meter_id between 1 and 5)
            then 'consumption'
          when direction = 'import' then 'import'
          else 'export'
        end as kind,
        meter_id,
        sum(energy_wh)::bigint as total_wh,
        to_char(
          min(interval_start) at time zone 'UTC',
          'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'
        ) as first_reading,
        to_char(
          max(interval_start) at time zone 'UTC',
          'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'
        ) as last_reading
      from accounting.interval_readings
      where community_id = $1
        and interval_start >= $2::timestamptz
        and interval_start < $3::timestamptz
        and (
          direction in ('consumption', 'production', 'import', 'export')
          or (
            direction is null
            and meter_id in (1, 2, 3, 4, 5, 9001, 9002, 9003)
          )
        )
      group by 1, 2, 3
    `;
}

/** @deprecated Prefer {@link energyTelemetryAggregateSql}; kept for SQL shape tests. */
export const ENERGY_TELEMETRY_AGGREGATE_SQL =
  energyTelemetryAggregateSql('day');

function dayCacheKey(communityId: number, dayKey: string) {
  return `${communityId}:${dayKey}`;
}

/** Azure connect/query cutoffs and cancelled statements. Callers retry these. */
export function isTransientEnergyDbError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /timeout|timed out|canceling statement|ECONNRESET|ETIMEDOUT|Connection terminated/i.test(
    message,
  );
}

function isRecentEmptyDay(day: string, now = new Date()): boolean {
  const today = utcDayKey(now);
  const yesterdayDate = new Date(now);
  yesterdayDate.setUTCDate(yesterdayDate.getUTCDate() - 1);
  return day === today || day === utcDayKey(yesterdayDate);
}

/**
 * Days present in the process cache. Empty today/yesterday stay "missing"
 * until the current fill successfully queries them (`settledEmptyDays`), so
 * a later request can still refresh the tail without this fill looping.
 */
function cachedDaysFor(
  communityId: number,
  dayKeys: string[],
  settledEmptyDays: ReadonlySet<string> = new Set(),
): Set<string> {
  const cached = new Set<string>();

  for (const day of dayKeys) {
    const rows = telemetryDayCache.get(dayCacheKey(communityId, day));
    if (!rows) continue;
    if (
      rows.length === 0 &&
      isRecentEmptyDay(day) &&
      !settledEmptyDays.has(day)
    ) {
      continue;
    }
    cached.add(day);
  }
  return cached;
}

async function queryTelemetryWindow(
  pool: Pool,
  communityId: number,
  from: Date,
  to: Date,
  bucket: 'day' | 'hour',
): Promise<EnergyTelemetryAggregateRow[]> {
  const started = Date.now();
  const result = await pool.query<EnergyTelemetryAggregateRow>(
    energyTelemetryAggregateSql(bucket),
    [communityId, from, to],
  );
  console.info(
    `[energy/telemetry] community ${communityId} ${bucket} ${from.toISOString()}–${to.toISOString()} ${
      result.rowCount
    } rows in ${Date.now() - started}ms`,
  );
  return result.rows;
}

async function fillMissingTelemetryDays(
  pool: Pool,
  communityId: number,
  dayKeys: string[],
  settledEmptyDays: Set<string> = new Set(),
): Promise<void> {
  const run = async (): Promise<boolean> => {
    const missing = missingTelemetryRange(
      dayKeys,
      cachedDaysFor(communityId, dayKeys, settledEmptyDays),
    );
    if (!missing) return false;

    // One UTC day per query. A 7d scan that hits the statement timeout used
    // to fail the whole request and leave the chart on example data; days
    // that already returned stay cached and the chart can paint them.
    const rangeDays = utcDayKeysInRange(missing.from, missing.to);
    for (const day of rangeDays) {
      if (cachedDaysFor(communityId, [day], settledEmptyDays).has(day)) {
        continue;
      }
      const from = utcDayStart(day);
      const to = utcDayStart(nextUtcDayKey(day));
      let rows: EnergyTelemetryAggregateRow[];
      try {
        rows = await queryTelemetryWindow(pool, communityId, from, to, 'day');
      } catch (error) {
        const haveDays =
          cachedDaysFor(communityId, dayKeys, settledEmptyDays).size > 0;
        if (!isTransientEnergyDbError(error) || !haveDays) throw error;
        console.warn(
          `[energy/telemetry] community ${communityId} stopped at ${day} after a transient error; serving days already loaded`,
        );
        return true;
      }
      storeTelemetryRowsByDay(
        rows,
        (dayKey, dayRows) => {
          telemetryDayCache.set(dayCacheKey(communityId, dayKey), dayRows);
        },
        [day],
      );
      const dayRows = telemetryDayCache.get(dayCacheKey(communityId, day));
      if (dayRows && dayRows.length === 0 && isRecentEmptyDay(day)) {
        settledEmptyDays.add(day);
      }
    }
    return false;
  };

  const previous = communityWindowLoads.get(communityId);
  const chained = previous ? previous.then(run, run) : run();
  communityWindowLoads.set(communityId, chained);
  let stopped = false;
  try {
    stopped = await chained;
  } finally {
    if (communityWindowLoads.get(communityId) === chained) {
      communityWindowLoads.delete(communityId);
    }
  }

  if (stopped) return;

  if (
    missingTelemetryRange(
      dayKeys,
      cachedDaysFor(communityId, dayKeys, settledEmptyDays),
    )
  ) {
    await fillMissingTelemetryDays(
      pool,
      communityId,
      dayKeys,
      settledEmptyDays,
    );
  }
}

function rowsForDays(
  communityId: number,
  dayKeys: string[],
): EnergyTelemetryAggregateRow[] {
  const rows: EnergyTelemetryAggregateRow[] = [];
  for (const day of dayKeys) {
    const dayRows = telemetryDayCache.get(dayCacheKey(communityId, day));
    if (dayRows) rows.push(...dayRows);
  }
  return rows;
}

async function queryEnergyTelemetryUncached(input: {
  communityId: number;
  period: ReturnType<typeof parseEnergyTelemetryPeriod>;
  sourceLabels?: Record<number, string>;
}): Promise<EnergyTelemetryResponse> {
  const pool = getEnergyDbPool();
  if (!pool) {
    return emptyEnergyTelemetryResponse(input.period, input.communityId, false);
  }

  if (input.period === '1d') {
    const now = new Date();
    const from = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );
    const to = new Date(from);
    to.setUTCDate(to.getUTCDate() + 1);
    const rows = await queryTelemetryWindow(
      pool,
      input.communityId,
      from,
      to,
      'hour',
    );
    return assembleEnergyTelemetry({
      period: input.period,
      communityId: input.communityId,
      configured: true,
      rows,
      sourceLabels: input.sourceLabels,
    });
  }

  const dayKeys = telemetryPeriodDayKeys(input.period);
  await fillMissingTelemetryDays(pool, input.communityId, dayKeys);

  return assembleEnergyTelemetry({
    period: input.period,
    communityId: input.communityId,
    configured: true,
    rows: rowsForDays(input.communityId, dayKeys),
    sourceLabels: input.sourceLabels,
  });
}

export async function fetchEnergyTelemetry(input: {
  communityId: number;
  period?: string | null;
  sourceLabels?: Record<number, string>;
}): Promise<EnergyTelemetryResponse> {
  const period = parseEnergyTelemetryPeriod(input.period);
  if (!getEnergyDbConfigFromEnv()) {
    return emptyEnergyTelemetryResponse(period, input.communityId, false);
  }

  const cacheKey = `${input.communityId}:${period}`;
  const telemetry = await telemetryCache.getOrLoad(cacheKey, () =>
    queryEnergyTelemetryUncached({
      communityId: input.communityId,
      period,
      sourceLabels: input.sourceLabels,
    }),
  );
  return structuredClone(telemetry);
}

/** Test helper. */
export function clearEnergyTelemetryCache() {
  telemetryCache.clear();
  telemetryDayCache.clear();
  communityWindowLoads.clear();
}
