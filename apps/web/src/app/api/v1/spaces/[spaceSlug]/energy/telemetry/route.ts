import { NextRequest, NextResponse } from 'next/server';
import {
  findSpaceShellBySlug,
  findEnergyCommunityBySpaceId,
  fetchEnergyTelemetry,
  hyphaEnergyDeviceIdsQuery,
  hyphaEnergyMemberQuery,
  isEnergyDbConfigured,
  isHyphaEnergyApiConfigured,
  isTransientEnergyTelemetryError,
  parseEnergyTelemetryPeriod,
  resolveHyphaApiCommunityId,
  ENERGY_TELEMETRY_SWR_FRESH_MS,
  ENERGY_TELEMETRY_SWR_MAX_STALE_MS,
  ENERGY_TELEMETRY_SWR_TTL_SECONDS,
  energyTelemetrySwrCacheKey,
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
 * older than this. Kept for a week so a quiet community still opens warm.
 *
 * Do **not** reject payloads whose `dataTo` lags the wall clock — meter ingest
 * can trail by days. Treating that as "unusable" forced a cold Azure scan on
 * every request, which timed out and left the UI on example charts. Cache age
 * (`maxStaleMs`) + key bump handles poisoned entries; the chart window already
 * follows "now" so trailing empty days stay visible.
 */
const disabledTelemetryPayload = (
  period: ReturnType<typeof parseEnergyTelemetryPeriod>,
) => ({
  enabled: false,
  configured: isEnergyDbConfigured(),
  provider: 'azure' as const,
  period,
  labels: [],
  consumptionKwh: [],
  consumptionByMeter: [],
  productionBySource: [],
  batteryDischargeBySource: [],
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
  const member = hyphaEnergyMemberQuery(
    request.nextUrl.searchParams.get('member'),
  );
  const deviceIds = hyphaEnergyDeviceIdsQuery(
    request.nextUrl.searchParams.get('deviceIds'),
  );

  try {
    const space = await findSpaceShellBySlug({ slug: spaceSlug }, { db });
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
    const apiCommunityId = await resolveHyphaApiCommunityId(communityId);

    const useHyphaMetrics =
      apiCommunityId != null && isHyphaEnergyApiConfigured();

    if (!isEnergyDbConfigured() && !useHyphaMetrics) {
      return NextResponse.json(
        await fetchEnergyTelemetry({
          communityId,
          period,
          apiCommunityId: apiCommunityId ?? null,
        }),
      );
    }

    const memberScope = useHyphaMetrics ? member : undefined;
    const deviceScope = useHyphaMetrics ? deviceIds : undefined;
    const telemetry = await readStaleWhileRevalidate({
      key: energyTelemetrySwrCacheKey(
        communityId,
        period,
        memberScope,
        deviceScope,
        apiCommunityId,
      ),
      freshMs: ENERGY_TELEMETRY_SWR_FRESH_MS,
      maxStaleMs: ENERGY_TELEMETRY_SWR_MAX_STALE_MS,
      ttlSeconds: ENERGY_TELEMETRY_SWR_TTL_SECONDS,
      load: () =>
        fetchEnergyTelemetry({
          communityId,
          period,
          member: memberScope,
          deviceIds: deviceScope,
          apiCommunityId: apiCommunityId ?? null,
        }),
      // Partial fills keep day-cache progress but must not pin incomplete
      // totals in the shared aggregate cache.
      shouldStore: (value) => value.partial !== true,
      // Parallel cold aggregates slow each other down past the query timeout,
      // so one instance per region queries Azure and the rest wait for it.
      coalesce: { waitMs: 55_000, lockSeconds: maxDuration },
    });

    return NextResponse.json(telemetry, {
      headers: {
        'Cache-Control': telemetry.partial
          ? 'private, max-age=0, must-revalidate'
          : 'private, max-age=30, stale-while-revalidate=60',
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
    if (isTransientEnergyTelemetryError(error)) {
      const message = error instanceof Error ? error.message : String(error);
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
