import { memberProductionFromSources } from '@hypha-platform/core/client';
import type { SpaceEnergyResponse } from '../../../hooks/use-space-energy';

export type HomeEnergySeries = {
  makeIsHome: boolean;
  useIsHome: boolean;
  /** False when the ownership read failed. An empty ownership list is zero. */
  makeKnown: boolean;
  /** False when the meter read failed. An empty meter list is zero. */
  useKnown: boolean;
  paired: boolean;
  make: number[];
  use: number[];
};

const sumBuckets = (series: { values: number[] }[]) => {
  const length = Math.max(0, ...series.map((item) => item.values.length));
  return Array.from({ length }, (_, index) =>
    series.reduce((total, item) => total + (item.values[index] ?? 0), 0),
  );
};

type ProductionSeries = {
  values: number[];
  label?: string;
  meterId?: number;
};
type SourceKind = 'solar' | 'battery' | 'other';

const labelKind = (label: string): SourceKind => {
  const text = label.toLowerCase();
  if (text.includes('battery')) return 'battery';
  if (text.includes('solar') || text.includes('pv') || text.includes('roof')) {
    return 'solar';
  }
  return 'other';
};

const sourceKind = (source: {
  sourceType: string;
  sourceDisplayName?: string;
  sourceLabel: string;
}): SourceKind => {
  const type = source.sourceType.toUpperCase();
  if (type === 'BATTERY') return 'battery';
  if (type === 'SOLAR') return 'solar';
  return labelKind(`${source.sourceDisplayName ?? ''} ${source.sourceLabel}`);
};

const scaleByBps = (values: number[], bps: number) =>
  values.map((value) => (value * bps) / 10000);

function isCommunityProductionLabel(label: string | undefined): boolean {
  const text = (label ?? '').trim().toLowerCase();
  return text === 'community' || text === 'community grid';
}

/** Azure `interval_readings` fallback names from PRODUCTION_METER_LABELS. */
const AZURE_FALLBACK_PRODUCTION_LABELS = new Set([
  'solar park',
  'battery 1',
  'battery 2',
]);

function isAzureFallbackProductionLabel(label: string | undefined): boolean {
  return AZURE_FALLBACK_PRODUCTION_LABELS.has(
    (label ?? '').trim().toLowerCase(),
  );
}

/**
 * Hypha.API payloads get per-source name matching. Legacy Azure series keep
 * `memberMakeSeries` so "Battery 1" is not substring-matched onto "Battery".
 */
function usesHyphaPerSourceProduction(
  production: ProductionSeries[],
  batteryDischarge: ProductionSeries[],
): boolean {
  if (batteryDischarge.length > 0) return true;
  if (
    production.some(
      (item) => item.meterId === 0 || isCommunityProductionLabel(item.label),
    )
  ) {
    return true;
  }
  const labeled = production.filter((item) => item.label?.trim());
  if (labeled.length === 0) return false;
  if (labeled.every((item) => isAzureFallbackProductionLabel(item.label))) {
    return false;
  }
  return true;
}

/** Same share as `ownershipProductionShare` — average bps across sources. */
function averageOwnershipShare(
  ownership: Map<string, number>,
  sourceCount: number,
): number {
  if (sourceCount <= 0 || ownership.size === 0) return 0;
  let bps = 0;
  for (const value of ownership.values()) {
    if (Number.isFinite(value) && value > 0) bps += value;
  }
  return Math.min(1, bps / (10_000 * sourceCount));
}

/**
 * Each production reading is scaled by the member's ownership of that source.
 * A named series is scaled by the source of that name, even when other
 * readings in the same window do not match. Telemetry names (for example
 * "Solar park") often differ from ownership names (for example "School PV"),
 * so an unmatched reading is pooled by solar / battery and scaled by the
 * member's average ownership of that kind. Unlabelled series stay in source
 * order. A meter with no solar, battery, or other keyword is left out: there
 * is no source to apply an ownership share to.
 */
function memberMakeSeries(
  sources: SpaceEnergyResponse['sources'],
  ownership: Map<string, number>,
  production: ProductionSeries[],
): number[][] {
  const list = sources ?? [];
  const nameOf = (label: string) => label.trim().toLowerCase();
  const sourceForName = (label: string) => {
    const key = nameOf(label);
    return list.find(
      (source) =>
        source.sourceDisplayName?.trim().toLowerCase() === key ||
        source.sourceLabel.trim().toLowerCase() === key,
    );
  };
  const bpsOf = (sourceId: string | undefined) =>
    sourceId ? ownership.get(sourceId.toLowerCase()) ?? 0 : 0;

  if (production.every((item) => !item.label?.trim())) {
    return production.map((item, index) =>
      scaleByBps(item.values ?? [], bpsOf(list[index]?.sourceId)),
    );
  }

  const communityShare = averageOwnershipShare(ownership, list.length);
  const exact: number[][] = [];
  const community: number[][] = [];
  const unmatched: ProductionSeries[] = [];
  for (const item of production) {
    if (item.meterId === 0 || isCommunityProductionLabel(item.label)) {
      community.push(
        (item.values ?? []).map((value) => value * communityShare),
      );
      continue;
    }
    const source = item.label?.trim() ? sourceForName(item.label) : undefined;
    if (source) {
      exact.push(scaleByBps(item.values ?? [], bpsOf(source.sourceId)));
    } else {
      unmatched.push(item);
    }
  }
  if (unmatched.length === 0) return [...exact, ...community];

  // Unmatched meters have no per-source output. Scale each kind by the
  // member's average ownership of that kind, which equals their share only
  // when those sources produce about the same amount.
  const length = Math.max(0, ...unmatched.map((item) => item.values.length));
  const made = Array.from({ length }, () => 0);
  for (const kind of ['solar', 'battery', 'other'] as const) {
    const meters = unmatched.filter(
      (item) => labelKind(item.label ?? '') === kind,
    );
    const owned = list.filter((source) => sourceKind(source) === kind);
    if (meters.length === 0 || owned.length === 0) continue;
    const bps = owned.reduce(
      (total, source) => total + bpsOf(source.sourceId),
      0,
    );
    const share = Math.min(1, bps / (10000 * owned.length));
    for (let index = 0; index < length; index++) {
      const bucket = meters.reduce(
        (total, meter) => total + (meter.values[index] ?? 0),
        0,
      );
      made[index] = (made[index] ?? 0) + bucket * share;
    }
  }
  return [...exact, ...community, made];
}

/**
 * Personal energy series for the signed-in member.
 *
 * Make = ownership share of each production source. A collective "Community"
 * series (Hypha.API meter 0) is scaled by average ownership across sources.
 * Use = meters linked to that member. Never use unscaled community consumption
 * for "You …" figures. A member with no ownership or no meters stays at zero.
 * A failed ownership or meter read, or live telemetry with no meter breakdown,
 * is unknown (`makeKnown` / `useKnown` false), not a zero.
 */
export function homeTotals(
  data: SpaceEnergyResponse,
  address: string | undefined,
  production: ProductionSeries[],
  consumptionByMeter: { meterId: number; valuesKwh: number[] }[],
  extras?: {
    batteryDischarge?: ProductionSeries[];
    memberConsumptionKwh?: number[];
  },
): HomeEnergySeries {
  const batteryDischarge = extras?.batteryDischarge ?? [];
  const empty = Array.from(
    {
      length: Math.max(
        0,
        ...production.map((item) => item.values.length),
        ...batteryDischarge.map((item) => item.values.length),
        ...consumptionByMeter.map((item) => item.valuesKwh.length),
        extras?.memberConsumptionKwh?.length ?? 0,
      ),
    },
    () => 0,
  );

  const member = address
    ? data.memberDetails?.find(
        (detail) => detail.address.toLowerCase() === address.toLowerCase(),
      )
    : undefined;

  if (!member) {
    return {
      makeIsHome: false,
      useIsHome: false,
      makeKnown: true,
      useKnown: true,
      paired: false,
      make: empty,
      use: empty,
    };
  }

  const makeKnown = member.ownershipsOk !== false;
  const meterIds = new Set(member.deviceIds ?? []);
  const usedBuckets = consumptionByMeter.filter((meter) =>
    meterIds.has(meter.meterId),
  );
  const memberUse =
    extras?.memberConsumptionKwh && extras.memberConsumptionKwh.length > 0
      ? extras.memberConsumptionKwh
      : null;
  // Linked meters with no matching series (Hypha.API community totals, or
  // only other members' meters) are unknown usage, not a live 0 kWh reading
  // — unless a member-scoped metrics series was returned. Measured member
  // consumption is known even when the snapshot has no device ids.
  const useKnown =
    memberUse != null ||
    (member.deviceIds !== null &&
      (member.deviceIds.length === 0 || usedBuckets.length > 0));
  const ownership = new Map(
    (member.ownerships ?? []).map((item) => [
      item.sourceId.toLowerCase(),
      item.ownershipBps,
    ]),
  );
  const unlabeled = production.every((item) => !item.label?.trim());
  const useHyphaPerSource =
    !unlabeled && usesHyphaPerSourceProduction(production, batteryDischarge);
  const made = makeKnown
    ? useHyphaPerSource
      ? memberProductionFromSources({
          productionBySource: production.map((item) => ({
            meterId: item.meterId,
            label: item.label,
            valuesKwh: item.values ?? [],
          })),
          ownerships: member.ownerships ?? [],
          sources: (data.sources ?? []).map((source) => ({
            sourceId: source.sourceId,
            sourceLabel: source.sourceLabel,
            sourceDisplayName: source.sourceDisplayName,
            sourceType: source.sourceType,
          })),
          sourceCount: data.sources?.length ?? data.overview?.sourceCount ?? 0,
        }).values
      : sumBuckets(
          memberMakeSeries(data.sources, ownership, production).map(
            (values) => ({
              values,
            }),
          ),
        )
    : empty;
  const used = memberUse
    ? memberUse
    : sumBuckets(usedBuckets.map((meter) => ({ values: meter.valuesKwh })));

  const hasMake =
    makeKnown && (made.some((value) => value > 0) || ownership.size > 0);
  const hasUse = useKnown && (usedBuckets.length > 0 || memberUse != null);

  return {
    makeIsHome: hasMake,
    useIsHome: hasUse,
    makeKnown,
    useKnown,
    paired: hasMake && hasUse,
    make: hasMake ? made : empty,
    use: hasUse ? used : empty,
  };
}
