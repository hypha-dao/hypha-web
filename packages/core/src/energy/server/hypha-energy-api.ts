import 'server-only';

import {
  HYPHA_API_COMMUNITY_BASELINE,
  hyphaApiCommunityId,
  mapHyphaEnergyMetricsToTelemetry,
  parseHyphaApiCommunityMap,
  telemetryPeriodToHyphaMetricsPeriod,
  type HyphaEnergyMetricsPeriod,
} from '../hypha-energy-metrics';
import {
  normalizeHyphaEnergyDeviceIds,
  parseHyphaCommunityUsers,
  resolveHyphaCommunityUser,
  type HyphaCommunityUser,
} from '../hypha-energy-users';
import { ENERGY_TELEMETRY_CACHE_TTL_MS } from './telemetry-cache-policy';
import type {
  EnergyTelemetryPeriod,
  EnergyTelemetryResponse,
} from './telemetry-types';
import { emptyEnergyTelemetryResponse } from './telemetry-assemble';
import { createTtlCache } from './ttl-cache';

const DEFAULT_API_BASE = 'https://api.hypha.energy';
/** Metrics are sub-second in production; bound a hung upstream. */
const FETCH_TIMEOUT_MS = 15_000;
/** Few communities; share the user directory across expanded member charts. */
const HYPHA_USERS_CACHE_MAX_SIZE = 32;
/** Brief in-memory TTL for `GET /v1/communities` factory → API id map. */
export const HYPHA_API_COMMUNITIES_CACHE_TTL_MS = ENERGY_TELEMETRY_CACHE_TTL_MS;
/**
 * Cold-start wait for the first catalog snapshot. Home's deadline is 8s and
 * the upstream abort is 15s — never block that long when no snapshot exists.
 */
export const HYPHA_API_COMMUNITIES_FOREGROUND_WAIT_MS = 2_000;

const hyphaUsersCache = createTtlCache<HyphaCommunityUser[]>(
  ENERGY_TELEMETRY_CACHE_TTL_MS,
  { maxSize: HYPHA_USERS_CACHE_MAX_SIZE },
);

type HyphaApiCommunityCatalog = {
  map: ReadonlyMap<number, number>;
  fetchedAt: number;
};

let communityCatalog: HyphaApiCommunityCatalog | null = null;
let communityCatalogInFlight: Promise<ReadonlyMap<number, number>> | null =
  null;

export function getHyphaEnergyApiKey(): string | undefined {
  const key =
    process.env.ENERGY_API_KEY?.trim() || process.env.X_API_KEY?.trim();
  return key || undefined;
}

export function getHyphaEnergyApiBaseUrl(): string {
  return (process.env.ENERGY_API_BASE_URL?.trim() || DEFAULT_API_BASE).replace(
    /\/$/,
    '',
  );
}

export function isHyphaEnergyApiConfigured(): boolean {
  return Boolean(getHyphaEnergyApiKey());
}

export class HyphaEnergyApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = 'HyphaEnergyApiError';
  }
}

export function hyphaEnergyMemberQuery(
  member?: string | null,
): string | undefined {
  const value = member?.trim();
  if (!value) return undefined;
  if (/^0x[a-fA-F0-9]{40}$/.test(value)) return value.toLowerCase();
  if (/^\d+$/.test(value)) return value;
  return undefined;
}

export function clearHyphaEnergyApiCache() {
  hyphaUsersCache.clear();
  communityCatalog = null;
  communityCatalogInFlight = null;
}

function fallbackCommunityMap(): ReadonlyMap<number, number> {
  return communityCatalog?.map ?? HYPHA_API_COMMUNITY_BASELINE;
}

async function loadHyphaApiCommunityMap(
  fetchImpl?: typeof fetch,
): Promise<ReadonlyMap<number, number>> {
  const body = await fetchHyphaEnergyJson({
    path: '/v1/communities',
    fetchImpl,
    timeoutLabel: 'Hypha energy communities timed out',
    failureLabel: 'Hypha energy communities failed',
  });
  const map = parseHyphaApiCommunityMap(body);
  if (map == null) {
    throw new HyphaEnergyApiError(
      'Hypha energy communities returned an unexpected payload',
    );
  }
  return map;
}

function startCatalogRefresh(
  fetchImpl?: typeof fetch,
): Promise<ReadonlyMap<number, number>> {
  if (communityCatalogInFlight) return communityCatalogInFlight;

  const pending = loadHyphaApiCommunityMap(fetchImpl)
    .then((map) => {
      communityCatalog = { map, fetchedAt: Date.now() };
      return map;
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(
        '[hypha-energy-api] GET /v1/communities failed; using cached or baseline map:',
        message,
      );
      const map = fallbackCommunityMap();
      communityCatalog = { map, fetchedAt: Date.now() };
      return map;
    })
    .finally(() => {
      communityCatalogInFlight = null;
    });

  communityCatalogInFlight = pending;
  return pending;
}

async function waitForCatalogOrFallback(
  pending: Promise<ReadonlyMap<number, number>>,
): Promise<ReadonlyMap<number, number>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<ReadonlyMap<number, number>>((resolve) => {
    timer = setTimeout(() => {
      if (!communityCatalog) {
        communityCatalog = {
          map: HYPHA_API_COMMUNITY_BASELINE,
          fetchedAt: Date.now(),
        };
      }
      resolve(communityCatalog.map);
    }, HYPHA_API_COMMUNITIES_FOREGROUND_WAIT_MS);
  });
  try {
    return await Promise.race([pending, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Live `factoryCommunityId → Hypha.API id` map from `GET /v1/communities`.
 * A fresh snapshot is returned immediately. An expired snapshot is returned
 * immediately while a refresh runs in the background (in-flight coalesced).
 * With no snapshot yet, the first wait is capped so Home's 8s deadline cannot
 * be spent on a 15s catalog abort. A failed refresh keeps the last map or the
 * Ponta / Netherlands-001 baseline. A valid empty catalog is cached as-is.
 */
export async function getHyphaApiCommunityMap(
  fetchImpl?: typeof fetch,
): Promise<ReadonlyMap<number, number>> {
  if (!isHyphaEnergyApiConfigured()) {
    return fallbackCommunityMap();
  }

  const now = Date.now();
  if (
    communityCatalog &&
    now - communityCatalog.fetchedAt < HYPHA_API_COMMUNITIES_CACHE_TTL_MS
  ) {
    return communityCatalog.map;
  }

  const pending = startCatalogRefresh(fetchImpl);

  if (communityCatalog) {
    return communityCatalog.map;
  }

  return waitForCatalogOrFallback(pending);
}

/** Hypha.API path id for a factory community, or `undefined` to keep Azure. */
export async function resolveHyphaApiCommunityId(
  factoryCommunityId: number,
  fetchImpl?: typeof fetch,
): Promise<number | undefined> {
  const map = await getHyphaApiCommunityMap(fetchImpl);
  return hyphaApiCommunityId(factoryCommunityId, map);
}

async function fetchHyphaEnergyJson(input: {
  path: string;
  fetchImpl?: typeof fetch;
  timeoutLabel: string;
  failureLabel: string;
}): Promise<unknown> {
  const apiKey = getHyphaEnergyApiKey();
  if (!apiKey) {
    throw new HyphaEnergyApiError('ENERGY_API_KEY is not configured');
  }

  const fetchImpl = input.fetchImpl ?? fetch;
  const url = `${getHyphaEnergyApiBaseUrl()}${input.path}`;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Api-Key': apiKey,
  };

  let response: Response;
  try {
    response = await fetchImpl(url, {
      headers,
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new HyphaEnergyApiError(`${input.timeoutLabel}: ${message}`);
  }

  if (!response.ok) {
    throw new HyphaEnergyApiError(
      `${input.failureLabel}: ${response.status}`,
      response.status,
    );
  }

  return response.json() as Promise<unknown>;
}

export async function fetchHyphaCommunityMetrics(input: {
  communityId: number;
  metricsPeriod: HyphaEnergyMetricsPeriod;
  fetchImpl?: typeof fetch;
}): Promise<unknown> {
  return fetchHyphaEnergyJson({
    path: `/v1/communities/${
      input.communityId
    }/metrics?period=${encodeURIComponent(input.metricsPeriod)}`,
    fetchImpl: input.fetchImpl,
    timeoutLabel: 'Hypha energy metrics timed out',
    failureLabel: 'Hypha energy metrics failed',
  });
}

export async function fetchHyphaCommunityUsers(input: {
  communityId: number;
  fetchImpl?: typeof fetch;
}): Promise<HyphaCommunityUser[]> {
  const load = async () =>
    parseHyphaCommunityUsers(
      await fetchHyphaEnergyJson({
        path: `/v1/communities/${input.communityId}/users`,
        fetchImpl: input.fetchImpl,
        timeoutLabel: 'Hypha energy users timed out',
        failureLabel: 'Hypha energy users failed',
      }),
    );

  // Injected fetch is for tests — skip the process cache so fixtures stay isolated.
  if (input.fetchImpl) return load();
  return hyphaUsersCache.getOrLoad(`users:${input.communityId}`, load);
}

export async function fetchHyphaUserMetrics(input: {
  communityId: number;
  userId: string;
  metricsPeriod: HyphaEnergyMetricsPeriod;
  fetchImpl?: typeof fetch;
}): Promise<unknown> {
  return fetchHyphaEnergyJson({
    path: `/v1/communities/${input.communityId}/users/${encodeURIComponent(
      input.userId,
    )}/metrics?period=${encodeURIComponent(input.metricsPeriod)}`,
    fetchImpl: input.fetchImpl,
    timeoutLabel: 'Hypha energy user metrics timed out',
    failureLabel: 'Hypha energy user metrics failed',
  });
}

function memberWalletAndDeviceIds(input: {
  member?: string | null;
  deviceIds?: readonly number[] | null;
}): { wallet?: string; deviceIds: number[] } {
  const member = hyphaEnergyMemberQuery(input.member);
  const wallet = member && /^0x[a-f0-9]{40}$/.test(member) ? member : undefined;
  const meterFromMember =
    member && /^\d+$/.test(member) ? Number(member) : undefined;
  return {
    wallet,
    deviceIds: normalizeHyphaEnergyDeviceIds([
      ...(input.deviceIds ?? []),
      ...(meterFromMember != null ? [meterFromMember] : []),
    ]),
  };
}

export async function fetchHyphaEnergyMetricsTelemetry(input: {
  communityId: number;
  period: EnergyTelemetryPeriod;
  sourceLabels?: Record<number, string>;
  member?: string | null;
  deviceIds?: readonly number[] | null;
  fetchImpl?: typeof fetch;
  /** Already-resolved Hypha.API path id; looked up from the catalog when omitted. */
  apiCommunityId?: number;
}): Promise<EnergyTelemetryResponse> {
  const configured = isHyphaEnergyApiConfigured();
  const metricsPeriod = telemetryPeriodToHyphaMetricsPeriod(input.period);
  if (!configured || !metricsPeriod) {
    return {
      ...emptyEnergyTelemetryResponse(
        input.period,
        input.communityId,
        configured,
      ),
      enabled: configured,
      provider: 'hypha-api',
    };
  }

  const apiCommunityId =
    input.apiCommunityId != null
      ? input.apiCommunityId
      : await resolveHyphaApiCommunityId(input.communityId, input.fetchImpl);
  if (apiCommunityId == null) {
    return {
      ...emptyEnergyTelemetryResponse(
        input.period,
        input.communityId,
        configured,
      ),
      enabled: configured,
      provider: 'hypha-api',
    };
  }

  const { wallet, deviceIds } = memberWalletAndDeviceIds(input);

  if (wallet || deviceIds.length > 0) {
    const users = await fetchHyphaCommunityUsers({
      communityId: apiCommunityId,
      fetchImpl: input.fetchImpl,
    });
    const user = resolveHyphaCommunityUser({
      users,
      wallet,
      deviceIds,
    });
    if (user) {
      const body = await fetchHyphaUserMetrics({
        communityId: apiCommunityId,
        userId: user.id,
        metricsPeriod,
        fetchImpl: input.fetchImpl,
      });
      const telemetry = mapHyphaEnergyMetricsToTelemetry({
        body,
        communityId: input.communityId,
        period: input.period,
        configured: true,
        sourceLabels: input.sourceLabels,
        member: user.id,
      });
      // The wallet Hypha.API has on file says whose readings these are. A
      // user with no wallet was matched by meter id, so they belong to the
      // requested wallet.
      const memberScope = user.walletAddress ?? wallet;
      return memberScope ? { ...telemetry, memberScope } : telemetry;
    }
  }

  const body = await fetchHyphaCommunityMetrics({
    communityId: apiCommunityId,
    metricsPeriod,
    fetchImpl: input.fetchImpl,
  });

  return mapHyphaEnergyMetricsToTelemetry({
    body,
    communityId: input.communityId,
    period: input.period,
    configured: true,
    sourceLabels: input.sourceLabels,
  });
}
