/**
 * Figures for the member-home energy panel.
 *
 * Month charges use the member's meter kWh times the community's on-chain
 * base price. That price is stored as euro cents per kWh (the same unit the
 * energy readings poster uses). The settle amount is the outstanding
 * stablecoin debt on the energy contract, which is what a payment should cover.
 */

import {
  isBatteryEnergySource,
  matchEnergySourceByName,
  type EnergySourceMatchMeta,
} from './energy-source-match';

export {
  energySourceNamesMatch,
  isBatteryEnergySource,
  matchEnergySourceByName,
  normalizeEnergySourceName,
} from './energy-source-match';
export type { EnergySourceMatchMeta } from './energy-source-match';

export type MemberEnergyBankPay = {
  paymentRail: string;
  currency: string;
  iban: string | null;
  bic: string | null;
  accountNumber: string | null;
  routingNumber: string | null;
  sortCode: string | null;
  bankName: string | null;
  accountName: string | null;
};

export type MemberEnergyHomeCommunity = {
  spaceSlug: string;
  spaceTitle: string;
  youUsedKwh: number | null;
  youMadeKwh: number | null;
  communityUsedKwh: number | null;
  communityMadeKwh: number | null;
  /** Usage this calendar month, in euros, at the community price. */
  oweThisMonth: string | null;
  /** Usage last calendar month, in euros, at the community price. */
  oweLastMonth: string | null;
  /** Outstanding debt still to pay, in euros. */
  settleAmount: string | null;
  treasuryAddress: `0x${string}` | null;
  bank: MemberEnergyBankPay | null;
};

export type MemberEnergyHomeResponse = {
  communities: MemberEnergyHomeCommunity[];
};

export type MemberEnergyHomeRequestOptions = {
  /**
   * When false, `/energy/home` only reports which spaces have an energy
   * community. Skip Azure `interval_readings` and on-chain bill figures.
   */
  includeTelemetry?: boolean;
  refreshInterval?: number;
  revalidateOnFocus?: boolean;
};

/** Tab-bar / badge callers: membership only, no 60s telemetry polling. */
export const MEMBER_ENERGY_MEMBERSHIP_SWR: MemberEnergyHomeRequestOptions = {
  includeTelemetry: false,
  refreshInterval: 0,
  revalidateOnFocus: false,
};

export function memberEnergyHomeIncludeTelemetry(searchParams: {
  get(name: string): string | null;
}): boolean {
  const raw = searchParams.get('includeTelemetry');
  if (raw == null) return true;
  return raw !== 'false' && raw !== '0';
}

export function memberEnergyHomePath(
  personSlug: string,
  options?: Pick<MemberEnergyHomeRequestOptions, 'includeTelemetry'>,
): string {
  const base = `/api/v1/people/${personSlug}/energy/home`;
  return options?.includeTelemetry === false
    ? `${base}?includeTelemetry=false`
    : base;
}

export function membershipOnlyEnergyCommunity(input: {
  spaceSlug: string;
  spaceTitle: string;
}): MemberEnergyHomeCommunity {
  return {
    spaceSlug: input.spaceSlug,
    spaceTitle: input.spaceTitle,
    youUsedKwh: null,
    youMadeKwh: null,
    communityUsedKwh: null,
    communityMadeKwh: null,
    oweThisMonth: null,
    oweLastMonth: null,
    settleAmount: null,
    treasuryAddress: null,
    bank: null,
  };
}

type MeterSeries = { meterId: number; valuesKwh: number[] };
type OwnershipBps = {
  sourceId?: string;
  sourceLabel?: string;
  ownershipBps: string | number;
};
type NamedProductionSeries = {
  meterId?: number;
  label?: string;
  valuesKwh: number[];
};

export type EnergyTelemetryProvider = 'hypha-api' | 'azure';

export function seriesAt(
  values: number[] | undefined,
  index: number,
): number | null {
  if (!values || index < 0 || index >= values.length) return null;
  const value = values[index];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function memberConsumptionKwh(
  meters: MeterSeries[],
  deviceIds: number[] | null,
  index: number,
): number | null {
  if (deviceIds == null || index < 0) return null;
  const wanted = new Set(deviceIds);
  // No matching meter series (empty Hypha.API breakdown, or only other
  // members' meters) is unknown usage, not 0 kWh.
  if (
    deviceIds.length > 0 &&
    !meters.some((meter) => wanted.has(meter.meterId))
  ) {
    return null;
  }
  let total = 0;
  for (const meter of meters) {
    if (!wanted.has(meter.meterId)) continue;
    const value = seriesAt(meter.valuesKwh, index);
    if (value == null) continue;
    total += value;
  }
  return Math.round(total * 100) / 100;
}

export function productionKwhAt(
  sources: Array<{ valuesKwh: number[] }>,
  index: number,
): number | null {
  if (index < 0) return null;
  if (sources.length === 0) return 0;
  let total = 0;
  let seen = false;
  for (const source of sources) {
    const value = seriesAt(source.valuesKwh, index);
    if (value == null) continue;
    total += value;
    seen = true;
  }
  if (!seen) return null;
  return Math.round(total * 100) / 100;
}

/** Share of community production this member co-owns, from 0 to 1. */
export function ownershipProductionShare(
  ownerships: OwnershipBps[],
  sourceCount: number,
): number {
  if (sourceCount <= 0 || ownerships.length === 0) return 0;
  let bps = 0;
  for (const row of ownerships) {
    const parsed = Number(row.ownershipBps);
    if (Number.isFinite(parsed) && parsed > 0) bps += parsed;
  }
  return Math.min(1, bps / (10_000 * sourceCount));
}

export function memberProductionKwh(
  communityKwh: number | null,
  share: number,
): number | null {
  if (communityKwh == null) return null;
  if (!Number.isFinite(share) || share <= 0) return 0;
  return Math.round(communityKwh * Math.min(1, share) * 100) / 100;
}

function roundKwhValue(value: number): number {
  return Math.round(value * 100) / 100;
}

function ownershipBpsBySourceId(
  ownerships: OwnershipBps[],
): Map<string, number> {
  const mapped = new Map<string, number>();
  for (const row of ownerships) {
    const parsed = Number(row.ownershipBps);
    if (!Number.isFinite(parsed) || parsed <= 0 || !row.sourceId) continue;
    mapped.set(row.sourceId.toLowerCase(), parsed);
  }
  return mapped;
}

function isCommunitySeries(series: NamedProductionSeries): boolean {
  if (series.meterId === 0) return true;
  const label = (series.label ?? '').trim().toLowerCase();
  return label === 'community' || label === 'community grid';
}

function solarSourcesOf(
  sources: EnergySourceMatchMeta[],
): EnergySourceMatchMeta[] {
  const solar = sources.filter((source) => !isBatteryEnergySource(source));
  return solar.length > 0 ? solar : sources;
}

/**
 * Per-source "You produce": Σ (ownershipBps / 10_000) * sourceKwh over
 * solar generation only. Battery discharge is stored energy, not new
 * production, so `batteryDischargeBySource` is ignored here (Ownership
 * still reads it separately). Falls back to average solar bps × community
 * solar when a named series cannot be matched to every owned solar source.
 *
 * Solar-only share applies only to Hypha.API payloads. Azure still keeps
 * battery in `productionBySource`, so dropping it from the denominator while
 * multiplying by all production inflates You produce.
 */
export function memberProductionFromSources(input: {
  productionBySource: NamedProductionSeries[];
  /** Parsed for other views; never counted as You produce. */
  batteryDischargeBySource?: NamedProductionSeries[];
  ownerships: OwnershipBps[];
  sources?: EnergySourceMatchMeta[];
  sourceCount: number;
  provider?: EnergyTelemetryProvider;
}): { values: number[]; usedPerSource: boolean } {
  const solar = input.productionBySource;
  const length = Math.max(0, ...solar.map((series) => series.valuesKwh.length));
  const sources = input.sources ?? [];
  const solarOnly = input.provider === 'hypha-api';
  const solarSources = solarOnly ? solarSourcesOf(sources) : sources;
  const shareOwnerships =
    solarSources.length > 0
      ? input.ownerships.filter((row) => {
          if (!row.sourceId) return true;
          return solarSources.some(
            (source) =>
              source.sourceId.toLowerCase() === row.sourceId!.toLowerCase(),
          );
        })
      : input.ownerships;
  const shareCount =
    solarSources.length > 0 ? solarSources.length : input.sourceCount;
  const share = ownershipProductionShare(shareOwnerships, shareCount);
  const fallbackValues = Array.from({ length }, (_, index) => {
    const communityKwh = productionKwhAt(solar, index);
    return memberProductionKwh(communityKwh, share) ?? 0;
  });
  if (!solarOnly) {
    return { values: fallbackValues, usedPerSource: false };
  }

  const bpsById = ownershipBpsBySourceId(input.ownerships);
  const matchPool = solarSources.length > 0 ? solarSources : sources;
  const hasNamedSeries = solar.some(
    (series) => !isCommunitySeries(series) && Boolean(series.label?.trim()),
  );
  if (!hasNamedSeries || matchPool.length === 0 || bpsById.size === 0) {
    return { values: fallbackValues, usedPerSource: false };
  }

  const made = Array.from({ length }, () => 0);
  const matchedIds = new Set<string>();
  for (const series of solar) {
    if (isCommunitySeries(series)) continue;
    const source = matchEnergySourceByName(series.label, matchPool);
    if (!source) continue;
    const id = source.sourceId.toLowerCase();
    const bps = bpsById.get(id) ?? 0;
    if (bps <= 0) continue;
    matchedIds.add(id);
    for (let index = 0; index < length; index++) {
      made[index] =
        (made[index] ?? 0) + ((series.valuesKwh[index] ?? 0) * bps) / 10_000;
    }
  }
  const ownedSolar = matchPool.filter(
    (source) => (bpsById.get(source.sourceId.toLowerCase()) ?? 0) > 0,
  );
  const allOwnedSolarMatched =
    ownedSolar.length > 0 &&
    ownedSolar.every((source) => matchedIds.has(source.sourceId.toLowerCase()));
  if (!allOwnedSolarMatched) {
    return { values: fallbackValues, usedPerSource: false };
  }
  return {
    values: made.map(roundKwhValue),
    usedPerSource: true,
  };
}

function formatCents(cents: bigint): string {
  const whole = cents / 100n;
  const frac = cents % 100n;
  return `${whole.toString()}.${frac.toString().padStart(2, '0')}`;
}

/** `kwh` at `pricePerKwhCt` (euro cents per kWh) as a euro string. */
export function oweEurosFromKwh(
  kwh: number | null,
  pricePerKwhCt: bigint | null,
): string | null {
  if (
    kwh == null ||
    !Number.isFinite(kwh) ||
    pricePerKwhCt == null ||
    pricePerKwhCt <= 0n
  ) {
    return null;
  }
  const milli = BigInt(Math.max(0, Math.round(kwh * 1000)));
  const cents = (milli * pricePerKwhCt) / 1000n;
  return formatCents(cents);
}

/** Stablecoin micro-units (6 decimals) as a euro string. Null when unknown. */
export function formatStablecoinMicro(
  micro: string | null | undefined,
): string | null {
  if (micro == null || micro === '') return null;
  let amount: bigint;
  try {
    amount = BigInt(micro);
  } catch {
    return null;
  }
  if (amount <= 0n) return '0.00';
  const cents = (amount + 5_000n) / 10_000n;
  return formatCents(cents);
}

export function buildMemberEnergyFigures(input: {
  telemetryEnabled: boolean;
  consumptionKwh: number[];
  consumptionByMeter: MeterSeries[];
  productionBySource: NamedProductionSeries[];
  batteryDischargeBySource?: NamedProductionSeries[];
  memberConsumptionKwh?: number[];
  deviceIds: number[] | null;
  ownerships: OwnershipBps[];
  sources?: EnergySourceMatchMeta[];
  sourceCount: number;
  provider?: EnergyTelemetryProvider;
  pricePerKwhCt: bigint | null;
  debtMicro: string | null;
}): Pick<
  MemberEnergyHomeCommunity,
  | 'youUsedKwh'
  | 'youMadeKwh'
  | 'communityUsedKwh'
  | 'communityMadeKwh'
  | 'oweThisMonth'
  | 'oweLastMonth'
  | 'settleAmount'
> {
  const settleAmount = formatStablecoinMicro(input.debtMicro);
  if (!input.telemetryEnabled) {
    return {
      youUsedKwh: null,
      youMadeKwh: null,
      communityUsedKwh: null,
      communityMadeKwh: null,
      oweThisMonth: null,
      oweLastMonth: null,
      settleAmount,
    };
  }

  const current = input.consumptionKwh.length - 1;
  const previous = current - 1;
  const communityUsedKwh = seriesAt(input.consumptionKwh, current);
  const communityMadeKwh = productionKwhAt(input.productionBySource, current);
  const produced = memberProductionFromSources({
    productionBySource: input.productionBySource,
    ownerships: input.ownerships,
    sources: input.sources,
    sourceCount: input.sourceCount,
    provider: input.provider,
  });
  const youUsedFromMember = seriesAt(input.memberConsumptionKwh, current);
  const youUsedLastFromMember = seriesAt(input.memberConsumptionKwh, previous);
  const youUsedKwh =
    youUsedFromMember ??
    memberConsumptionKwh(input.consumptionByMeter, input.deviceIds, current);
  const youUsedLast =
    youUsedLastFromMember ??
    memberConsumptionKwh(input.consumptionByMeter, input.deviceIds, previous);

  return {
    youUsedKwh,
    youMadeKwh: seriesAt(produced.values, current) ?? 0,
    communityUsedKwh,
    communityMadeKwh,
    oweThisMonth: oweEurosFromKwh(youUsedKwh, input.pricePerKwhCt),
    oweLastMonth: oweEurosFromKwh(youUsedLast, input.pricePerKwhCt),
    settleAmount,
  };
}

const ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;

export function walletQrPayload(
  address: string | null | undefined,
): string | null {
  if (!address || !ADDRESS_RE.test(address)) return null;
  return address;
}

function epcName(name: string): string {
  const cleaned = name
    .replace(/[^\u0020-\u00ff]/g, '')
    .replace(/[\r\n]/g, ' ')
    .trim()
    .slice(0, 70);
  return cleaned || 'Space';
}

/** SEPA EPC QR when an IBAN is active, otherwise the account number. */
export function bankQrPayload(
  bank: MemberEnergyBankPay | null,
  amountEur: string | null,
  beneficiary: string,
): string | null {
  if (!bank) return null;
  const iban = bank.iban?.replace(/\s+/g, '').toUpperCase() ?? '';
  if (bank.paymentRail === 'sepa' && iban) {
    const amount =
      amountEur && /^\d+\.\d{2}$/.test(amountEur) && amountEur !== '0.00'
        ? `EUR${amountEur}`
        : '';
    const bic = (bank.bic ?? '').replace(/\s+/g, '').toUpperCase();
    return [
      'BCD',
      '002',
      '1',
      'SCT',
      bic,
      epcName(beneficiary),
      iban,
      amount,
      '',
      '',
    ].join('\n');
  }
  const account = bank.accountNumber ?? (iban || null);
  return account;
}

type BankAccountLike = {
  status: string;
  paymentRail: string;
  currency: string;
  depositInstructions: Record<string, unknown>;
};

function instructionString(
  instructions: Record<string, unknown>,
  key: string,
): string | null {
  const value = instructions[key];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export function pickActivatedBankAccount(
  accounts: BankAccountLike[],
): MemberEnergyBankPay | null {
  const activated = accounts.filter(
    (account) => account.status.trim().toLowerCase() === 'activated',
  );
  const preferred =
    activated.find((account) => account.paymentRail === 'sepa') ?? activated[0];
  if (!preferred) return null;
  const read = (key: string) =>
    instructionString(preferred.depositInstructions, key);
  const pay: MemberEnergyBankPay = {
    paymentRail: preferred.paymentRail,
    currency: preferred.currency,
    iban: read('iban'),
    bic: read('bic'),
    accountNumber: read('bank_account_number') ?? read('account_number'),
    routingNumber: read('bank_routing_number'),
    sortCode: read('sort_code'),
    bankName: read('bank_name'),
    accountName:
      read('account_holder_name') ??
      read('account_name') ??
      read('bank_beneficiary_name'),
  };
  if (!pay.iban && !pay.accountNumber) return null;
  return pay;
}
