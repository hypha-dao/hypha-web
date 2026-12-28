import 'server-only';

import { Pool, type PoolClient } from 'pg';

import { getEnergyDbConfigFromEnv } from './azure-db-config';
import {
  HyphaEnergyApiError,
  clearHyphaEnergyApiCache,
  fetchHyphaEnergyMetricsTelemetry,
  resolveHyphaApiCommunityId,
} from './hypha-energy-api';
import {
  assembleEnergyTelemetry,
  emptyEnergyTelemetryResponse,
  parseEnergyTelemetryPeriod,
  type EnergyTelemetryAggregateRow,
} from './telemetry-assemble';
import {
  ENERGY_TELEMETRY_CACHE_MAX_SIZE,
  ENERGY_TELEMETRY_CACHE_TTL_MS,
  ENERGY_TELEMETRY_DAY_CACHE_MAX_SIZE,
  ENERGY_TELEMETRY_LATEST_TTL_MS,
  ENERGY_TELEMETRY_RECENT_DAY_TTL_MS,
  energyTelemetrySwrCacheKey,
  telemetryDayTtlMs,
} from './telemetry-cache-policy';
import type { EnergyTelemetryResponse } from './telemetry-types';
import {
  emptyDaysAfterLatest,
  isRecentTelemetryUtcDay,
  missingTelemetryRange,
  nextUtcDayKey,
  storeTelemetryRowsByDay,
  telemetryDaysNewestFirst,
  telemetryPeriodDayKeys,
  utcDayKey,
  utcDayKeysInRange,
  utcDayStart,
} from './telemetry-window';
import { createTtlCache } from './ttl-cache';

export {
  ENERGY_TELEMETRY_CACHE_MAX_SIZE,
  ENERGY_TELEMETRY_CACHE_TTL_MS,
  ENERGY_TELEMETRY_DAY_CACHE_MAX_SIZE,
  ENERGY_TELEMETRY_HISTORICAL_DAY_TTL_MS,
  ENERGY_TELEMETRY_LATEST_TTL_MS,
  ENERGY_TELEMETRY_RECENT_DAY_TTL_MS,
  telemetryDayTtlMs,
} from './telemetry-cache-policy';

const telemetryCache = createTtlCache<EnergyTelemetryResponse>(
  ENERGY_TELEMETRY_CACHE_TTL_MS,
  { maxSize: ENERGY_TELEMETRY_CACHE_MAX_SIZE },
);
const telemetryDayCache = createTtlCache<EnergyTelemetryAggregateRow[]>(
  ENERGY_TELEMETRY_RECENT_DAY_TTL_MS,
  { maxSize: ENERGY_TELEMETRY_DAY_CACHE_MAX_SIZE },
);
const latestIntervalCache = createTtlCache<Date | null>(
  ENERGY_TELEMETRY_LATEST_TTL_MS,
);

const communityWindowLoads = new Map<number, Promise<boolean>>();

/**
 * Leave headroom under the 90s route / 85s client budgets. Past this we stop
 * scanning and return whatever days are already cached as `partial`.
 */
const TELEMETRY_FILL_BUDGET_MS = 50_000;
/**
 * Community 2 (Ponta do Sol) 3-day aggregates hit Azure `statement_timeout`
 * (65s). One UTC day stays inside the budget and lets trailing empty days
 * skip via `max(interval_start)`.
 */
const TELEMETRY_FILL_DAY_CHUNK = 1;
/** Matches the pool `statement_timeout` so a borrowed client is restored. */
const TELEMETRY_STATEMENT_TIMEOUT_MS = 65_000;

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

/** Index-friendly head of the table: where ingest actually stopped. */
export const ENERGY_TELEMETRY_LATEST_SQL = `
      select max(interval_start) as latest
      from accounting.interval_readings
      where community_id = $1
    `;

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

/** Azure timeouts plus Hypha.API 5xx / hung metrics calls. */
export function isTransientEnergyTelemetryError(error: unknown): boolean {
  if (isTransientEnergyDbError(error)) return true;
  if (error instanceof HyphaEnergyApiError) {
    return error.status == null || error.status >= 500;
  }
  return false;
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
      isRecentTelemetryUtcDay(day) &&
      !settledEmptyDays.has(day)
    ) {
      continue;
    }
    cached.add(day);
  }
  return cached;
}

function storeTelemetryDay(
  communityId: number,
  dayKey: string,
  rows: EnergyTelemetryAggregateRow[],
) {
  telemetryDayCache.set(
    dayCacheKey(communityId, dayKey),
    rows,
    telemetryDayTtlMs(dayKey),
  );
}

async function withFillDeadline<T>(
  pool: Pool,
  deadlineMs: number,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const remaining = deadlineMs - Date.now();
  if (remaining <= 0) {
    throw new Error('canceling statement due to statement timeout');
  }
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query(
      `SET statement_timeout = ${Math.max(
        1,
        Math.min(TELEMETRY_STATEMENT_TIMEOUT_MS, remaining),
      )}`,
    );
    return await work(client);
  } finally {
    try {
      await client.query(
        `SET statement_timeout = ${TELEMETRY_STATEMENT_TIMEOUT_MS}`,
      );
    } catch {
      discard = true;
    }
    client.release(discard);
  }
}

async function queryLatestIntervalStart(
  pool: Pool,
  communityId: number,
  deadlineMs: number,
): Promise<Date | null> {
  const started = Date.now();
  const result = await withFillDeadline(pool, deadlineMs, (client) =>
    client.query<{ latest: Date | string | null }>(
      ENERGY_TELEMETRY_LATEST_SQL,
      [communityId],
    ),
  );
  const value = result.rows[0]?.latest;
  const latest =
    value == null ? null : value instanceof Date ? value : new Date(value);
  console.info(
    `[energy/telemetry] community ${communityId} latest ${
      latest?.toISOString() ?? 'none'
    } in ${Date.now() - started}ms`,
  );
  if (!latest || Number.isNaN(latest.getTime())) return null;
  return latest;
}

async function readLatestIntervalStart(
  pool: Pool,
  communityId: number,
  deadlineMs = Date.now() + TELEMETRY_STATEMENT_TIMEOUT_MS,
): Promise<Date | null> {
  return latestIntervalCache.getOrLoad(String(communityId), () =>
    queryLatestIntervalStart(pool, communityId, deadlineMs),
  );
}

async function queryTelemetryWindow(
  pool: Pool,
  communityId: number,
  from: Date,
  to: Date,
  bucket: 'day' | 'hour',
  deadlineMs = Date.now() + TELEMETRY_STATEMENT_TIMEOUT_MS,
): Promise<EnergyTelemetryAggregateRow[]> {
  const started = Date.now();
  const result = await withFillDeadline(pool, deadlineMs, (client) =>
    client.query<EnergyTelemetryAggregateRow>(
      energyTelemetryAggregateSql(bucket),
      [communityId, from, to],
    ),
  );
  console.info(
    `[energy/telemetry] community ${communityId} ${bucket} ${from.toISOString()}–${to.toISOString()} ${
      result.rowCount
    } rows in ${Date.now() - started}ms`,
  );
  return result.rows;
}

/**
 * Loads missing UTC days into the day cache. Returns `true` when the window
 * is still incomplete (budget/timeout) so the caller can assemble a partial
 * response without storing it as a complete aggregate.
 */
async function fillMissingTelemetryDays(
  pool: Pool,
  communityId: number,
  dayKeys: string[],
  settledEmptyDays: Set<string> = new Set(),
  deadlineMs = Date.now() + TELEMETRY_FILL_BUDGET_MS,
): Promise<boolean> {
  const run = async (): Promise<boolean> => {
    if (
      !missingTelemetryRange(
        dayKeys,
        cachedDaysFor(communityId, dayKeys, settledEmptyDays),
      )
    ) {
      return false;
    }

    let latest: Date | null;
    try {
      latest = await readLatestIntervalStart(pool, communityId, deadlineMs);
    } catch (error) {
      if (
        isTransientEnergyDbError(error) &&
        cachedDaysFor(communityId, dayKeys, settledEmptyDays).size > 0
      ) {
        console.warn(
          `[energy/telemetry] community ${communityId} latest-read timed out; serving partial`,
        );
        return true;
      }
      throw error;
    }

    for (const day of emptyDaysAfterLatest(dayKeys, latest)) {
      if (!telemetryDayCache.get(dayCacheKey(communityId, day))) {
        storeTelemetryDay(communityId, day, []);
      }
      settledEmptyDays.add(day);
    }

    const missing = missingTelemetryRange(
      dayKeys,
      cachedDaysFor(communityId, dayKeys, settledEmptyDays),
    );
    if (!missing) return false;

    const rangeDays = telemetryDaysNewestFirst(
      utcDayKeysInRange(missing.from, missing.to).filter(
        (day) => !cachedDaysFor(communityId, [day], settledEmptyDays).has(day),
      ),
    );

    for (let i = 0; i < rangeDays.length; i += TELEMETRY_FILL_DAY_CHUNK) {
      if (Date.now() >= deadlineMs) {
        console.warn(
          `[energy/telemetry] community ${communityId} hit fill budget with ${
            rangeDays.length - i
          } day(s) left; serving partial`,
        );
        return true;
      }

      const chunk = [
        ...rangeDays.slice(i, i + TELEMETRY_FILL_DAY_CHUNK),
      ].sort();
      const from = utcDayStart(chunk[0]!);
      const to = utcDayStart(nextUtcDayKey(chunk[chunk.length - 1]!));
      let rows: EnergyTelemetryAggregateRow[];
      try {
        rows = await queryTelemetryWindow(
          pool,
          communityId,
          from,
          to,
          'day',
          deadlineMs,
        );
      } catch (error) {
        const haveDays =
          cachedDaysFor(communityId, dayKeys, settledEmptyDays).size > 0;
        if (isTransientEnergyDbError(error) && haveDays) {
          console.warn(
            `[energy/telemetry] community ${communityId} stopped at ${chunk[0]} after a transient error; serving partial`,
          );
          return true;
        }
        throw error;
      }
      storeTelemetryRowsByDay(
        rows,
        (dayKey, dayRows) => {
          storeTelemetryDay(communityId, dayKey, dayRows);
        },
        chunk,
      );
      for (const day of chunk) {
        const dayRows = telemetryDayCache.get(dayCacheKey(communityId, day));
        if (dayRows && dayRows.length === 0 && isRecentTelemetryUtcDay(day)) {
          settledEmptyDays.add(day);
        }
      }
    }
    return false;
  };

  const previous = communityWindowLoads.get(communityId);
  // Always run after the prior community fill settles — periods share this
  // queue, and an incomplete 7d must not skip a later 30d scan.
  const chained = previous
    ? previous.then(
        () => run(),
        () => run(),
      )
    : run();
  communityWindowLoads.set(communityId, chained);
  let incomplete = false;
  try {
    incomplete = await chained;
  } finally {
    if (communityWindowLoads.get(communityId) === chained) {
      communityWindowLoads.delete(communityId);
    }
  }

  if (incomplete) return true;

  if (
    missingTelemetryRange(
      dayKeys,
      cachedDaysFor(communityId, dayKeys, settledEmptyDays),
    )
  ) {
    return fillMissingTelemetryDays(
      pool,
      communityId,
      dayKeys,
      settledEmptyDays,
      deadlineMs,
    );
  }
  return false;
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
    const today = utcDayKey(now);
    const latest = await readLatestIntervalStart(pool, input.communityId);
    if (!latest || utcDayKey(latest) !== today) {
      return assembleEnergyTelemetry({
        period: input.period,
        communityId: input.communityId,
        configured: true,
        rows: [],
        sourceLabels: input.sourceLabels,
        now,
      });
    }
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
      now,
    });
  }

  const dayKeys = telemetryPeriodDayKeys(input.period);
  const incomplete = await fillMissingTelemetryDays(
    pool,
    input.communityId,
    dayKeys,
  );

  const telemetry = assembleEnergyTelemetry({
    period: input.period,
    communityId: input.communityId,
    configured: true,
    rows: rowsForDays(input.communityId, dayKeys),
    sourceLabels: input.sourceLabels,
    now: new Date(),
  });
  return incomplete ? { ...telemetry, partial: true } : telemetry;
}

function hyphaTelemetryCacheKey(
  communityId: number,
  period: string,
  member: string | null | undefined,
  deviceIds: readonly number[] | null | undefined,
  apiCommunityId: number,
): string {
  return `hypha-api:${energyTelemetrySwrCacheKey(
    communityId,
    period,
    member,
    deviceIds,
    apiCommunityId,
  )}`;
}

export async function fetchEnergyTelemetry(input: {
  communityId: number;
  period?: string | null;
  sourceLabels?: Record<number, string>;
  member?: string | null;
  deviceIds?: readonly number[] | null;
  /**
   * Caller's routing decision. `number` is the Hypha.API path id, `null` is
   * Azure. Omit (`undefined`) to resolve from the catalog.
   */
  apiCommunityId?: number | null;
}): Promise<EnergyTelemetryResponse> {
  const period = parseEnergyTelemetryPeriod(input.period);
  const apiCommunityId =
    input.apiCommunityId === undefined
      ? await resolveHyphaApiCommunityId(input.communityId)
      : input.apiCommunityId ?? undefined;

  if (apiCommunityId != null) {
    const cacheKey = hyphaTelemetryCacheKey(
      input.communityId,
      period,
      input.member,
      input.deviceIds,
      apiCommunityId,
    );
    const telemetry = await telemetryCache.getOrLoad(cacheKey, () =>
      fetchHyphaEnergyMetricsTelemetry({
        communityId: input.communityId,
        period,
        sourceLabels: input.sourceLabels,
        member: input.member,
        deviceIds: input.deviceIds,
        apiCommunityId,
      }),
    );
    return {
      ...structuredClone(telemetry),
      provider: 'hypha-api',
    };
  }

  if (!getEnergyDbConfigFromEnv()) {
    return {
      ...emptyEnergyTelemetryResponse(period, input.communityId, false),
      provider: 'azure',
    };
  }

  const cacheKey = `azure:${input.communityId}:${period}`;
  const telemetry = await telemetryCache.getOrLoad(
    cacheKey,
    () =>
      queryEnergyTelemetryUncached({
        communityId: input.communityId,
        period,
        sourceLabels: input.sourceLabels,
      }),
    (value) => value.partial !== true,
  );
  return {
    ...structuredClone(telemetry),
    provider: 'azure',
  };
}

/** Test helper. */
export function peekEnergyTelemetryLatest(
  communityId: number,
): Date | null | undefined {
  return latestIntervalCache.get(String(communityId));
}

/** Test helper. */
export function peekEnergyTelemetryDay(
  communityId: number,
  dayKey: string,
): EnergyTelemetryAggregateRow[] | undefined {
  return telemetryDayCache.get(dayCacheKey(communityId, dayKey));
}

/** Test helper. */
export function peekEnergyTelemetryCacheSize(): number {
  return telemetryCache.size();
}

/** Test helper. */
export function clearEnergyTelemetryCache() {
  telemetryCache.clear();
  telemetryDayCache.clear();
  latestIntervalCache.clear();
  communityWindowLoads.clear();
  clearHyphaEnergyApiCache();
}
