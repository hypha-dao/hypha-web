import 'server-only';

import {
  hyphaApiCommunityId,
  mapHyphaEnergyMetricsToTelemetry,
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

const hyphaUsersCache = createTtlCache<HyphaCommunityUser[]>(
  ENERGY_TELEMETRY_CACHE_TTL_MS,
  { maxSize: HYPHA_USERS_CACHE_MAX_SIZE },
);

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

  const apiCommunityId = hyphaApiCommunityId(input.communityId);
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
      return mapHyphaEnergyMetricsToTelemetry({
        body,
        communityId: input.communityId,
        period: input.period,
        configured: true,
        sourceLabels: input.sourceLabels,
        member: user.id,
      });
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
