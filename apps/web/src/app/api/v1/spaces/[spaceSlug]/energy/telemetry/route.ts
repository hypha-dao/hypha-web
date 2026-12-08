import { NextRequest, NextResponse } from 'next/server';
import {
  findSpaceBySlug,
  findEnergyCommunityBySpaceId,
  fetchEnergyTelemetry,
  isEnergyDbConfigured,
  isEnergyTelemetryCacheUsable,
  parseEnergyTelemetryPeriod,
} from '@hypha-platform/core/server';
import { db } from '@hypha-platform/storage-postgres';
import { checkSpaceAccess } from '@web/utils/check-space-access';
import {
  readStaleWhileRevalidate,
  StaleWhileRevalidateBusyError,
} from '@web/utils/stale-while-revalidate';

/** Pool worst case (15s connect + 70s query) plus space/access lookups. */
export const maxDuration = 90;

/**
 * Azure aggregates take 17–45s uncached. Readings land in 15-minute windows,
 * so serve the last aggregate and refresh it after the response once it is
 * older than this. Kept for a week so a quiet community still opens warm —
 * but never paint a multi-hour-old payload when refreshes keep failing
 * (`maxStaleMs`), and drop entries whose `dataTo` lags the clock.
 */
const TELEMETRY_FRESH_MS = 5 * 60_000;
const TELEMETRY_MAX_STALE_MS = 2 * 60 * 60_000;
const TELEMETRY_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;
/** Bumped when poisoned v1 entries kept charts ending days behind. */
const TELEMETRY_CACHE_KEY_VERSION = 'v2';

const disabledTelemetryPayload = (
  period: ReturnType<typeof parseEnergyTelemetryPeriod>,
) => ({
  enabled: false,
  configured: isEnergyDbConfigured(),
  period,
  labels: [],
  consumptionKwh: [],
  consumptionByMeter: [],
  productionBySource: [],
  gridImportKwh: [],
  gridExportKwh: [],
  totals: {
    producedKwh: 0,
    consumedKwh: 0,
    netKwh: 0,
    gridImportedKwh: 0,
    gridExportedKwh: 0,
  },
  dataFrom: null,
  dataTo: null,
  communityId: null,
});

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ spaceSlug: string }> },
) {
  const { spaceSlug } = await params;
  const period = parseEnergyTelemetryPeriod(
    request.nextUrl.searchParams.get('period'),
  );

  try {
    const space = await findSpaceBySlug({ slug: spaceSlug }, { db });
    if (!space) {
      return NextResponse.json({ error: 'Space not found' }, { status: 404 });
    }

    if (space.web3SpaceId == null) {
      return NextResponse.json(disabledTelemetryPayload(period));
    }

    const access = await checkSpaceAccess(request, space.web3SpaceId as number);
    if (!access.hasAccess) {
      return (
        access.response ??
        NextResponse.json({ error: 'Forbidden' }, { status: 403 })
      );
    }

    const mapping = await findEnergyCommunityBySpaceId(space.id, { db });
    if (!mapping) {
      return NextResponse.json(disabledTelemetryPayload(period));
    }

    if (mapping.factoryCommunityId == null) {
      return NextResponse.json(disabledTelemetryPayload(period));
    }

    const communityId = mapping.factoryCommunityId;

    if (!isEnergyDbConfigured()) {
      return NextResponse.json(
        await fetchEnergyTelemetry({ communityId, period }),
      );
    }

    const telemetry = await readStaleWhileRevalidate({
      key: `energy-telemetry:${TELEMETRY_CACHE_KEY_VERSION}:${communityId}:${period}`,
      freshMs: TELEMETRY_FRESH_MS,
      maxStaleMs: TELEMETRY_MAX_STALE_MS,
      ttlSeconds: TELEMETRY_CACHE_TTL_SECONDS,
      isUsable: isEnergyTelemetryCacheUsable,
      load: () => fetchEnergyTelemetry({ communityId, period }),
      // Parallel cold aggregates slow each other down past the query timeout,
      // so one instance per region queries Azure and the rest wait for it.
      coalesce: { waitMs: 55_000, lockSeconds: maxDuration },
    });

    return NextResponse.json(telemetry, {
      headers: {
        'Cache-Control': 'private, max-age=30, stale-while-revalidate=60',
      },
    });
  } catch (error) {
    if (error instanceof StaleWhileRevalidateBusyError) {
      return NextResponse.json(
        { error: 'Energy telemetry is still loading.' },
        { status: 503, headers: { 'Retry-After': '10' } },
      );
    }
    // Azure connect/query cutoffs and cancelled statements are transient —
    // surface 503 so the client retries instead of treating it as a hard fail.
    const message = error instanceof Error ? error.message : String(error);
    if (
      /timeout|timed out|canceling statement|ECONNRESET|ETIMEDOUT|Connection terminated/i.test(
        message,
      )
    ) {
      console.warn('[spaces/energy/telemetry] transient:', message);
      return NextResponse.json(
        { error: 'Energy telemetry is still loading.' },
        { status: 503, headers: { 'Retry-After': '10' } },
      );
    }
    console.error('[spaces/energy/telemetry] failed:', error);
    return NextResponse.json(
      { error: 'Failed to fetch energy telemetry.' },
      { status: 500 },
    );
  }
}
