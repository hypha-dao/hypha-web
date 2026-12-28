import 'server-only';

import {
  hyphaApiCommunityId,
  mapHyphaEnergyMetricsToTelemetry,
  telemetryPeriodToHyphaMetricsPeriod,
  type HyphaEnergyMetricsPeriod,
} from '../hypha-energy-metrics';
import type {
  EnergyTelemetryPeriod,
  EnergyTelemetryResponse,
} from './telemetry-types';
import { emptyEnergyTelemetryResponse } from './telemetry-assemble';

const DEFAULT_API_BASE = 'https://api.hypha.energy';
/** Metrics are sub-second in production; bound a hung upstream. */
const FETCH_TIMEOUT_MS = 15_000;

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

export async function fetchHyphaCommunityMetrics(input: {
  communityId: number;
  metricsPeriod: HyphaEnergyMetricsPeriod;
  member?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<unknown> {
  const apiKey = getHyphaEnergyApiKey();
  if (!apiKey) {
    throw new HyphaEnergyApiError('ENERGY_API_KEY is not configured');
  }

  const fetchImpl = input.fetchImpl ?? fetch;
  const member = hyphaEnergyMemberQuery(input.member);
  const memberQuery = member ? `&member=${encodeURIComponent(member)}` : '';
  const url = `${getHyphaEnergyApiBaseUrl()}/v1/communities/${
    input.communityId
  }/metrics?period=${encodeURIComponent(input.metricsPeriod)}${memberQuery}`;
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
    throw new HyphaEnergyApiError(`Hypha energy metrics timed out: ${message}`);
  }

  if (!response.ok) {
    throw new HyphaEnergyApiError(
      `Hypha energy metrics failed: ${response.status}`,
      response.status,
    );
  }

  return response.json() as Promise<unknown>;
}

export async function fetchHyphaEnergyMetricsTelemetry(input: {
  communityId: number;
  period: EnergyTelemetryPeriod;
  sourceLabels?: Record<number, string>;
  member?: string | null;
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

  const body = await fetchHyphaCommunityMetrics({
    communityId: hyphaApiCommunityId(input.communityId),
    metricsPeriod,
    member: input.member,
    fetchImpl: input.fetchImpl,
  });

  return mapHyphaEnergyMetricsToTelemetry({
    body,
    communityId: input.communityId,
    period: input.period,
    configured: true,
    sourceLabels: input.sourceLabels,
    member: hyphaEnergyMemberQuery(input.member),
  });
}
