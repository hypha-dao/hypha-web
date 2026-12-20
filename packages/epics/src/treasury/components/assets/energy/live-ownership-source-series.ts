import { matchEnergySourceByName } from '@hypha-platform/core/client';

export type OwnershipTelemetrySeries = {
  meterId: number;
  label: string;
  valuesKwh: number[];
};

/**
 * Live production for one registered source. Name-match solar generation and
 * battery discharge. Index fallback is Azure-only: unfiltered
 * `productionBySource` with no meter-0 community series and length equal to
 * the registered source list. Never pick a battery discharge series by index.
 */
export function liveOwnershipSourceSeries(input: {
  sourceIndex: number;
  sourceName: string;
  sourceCount: number;
  productionBySource: OwnershipTelemetrySeries[];
  batteryDischargeBySource?: OwnershipTelemetrySeries[];
}): OwnershipTelemetrySeries | undefined {
  const production = input.productionBySource;
  const discharge = input.batteryDischargeBySource ?? [];
  const named = [...production, ...discharge].filter(
    (series) => series.meterId !== 0,
  );
  const matched = matchEnergySourceByName(
    input.sourceName,
    named.map((series) => ({
      sourceId: String(series.meterId),
      sourceLabel: series.label,
      sourceDisplayName: series.label,
    })),
  );
  if (matched) {
    return named.find((series) => String(series.meterId) === matched.sourceId);
  }

  const hasMeter0 = production.some((series) => series.meterId === 0);
  if (
    hasMeter0 ||
    production.length !== input.sourceCount ||
    input.sourceIndex < 0 ||
    input.sourceIndex >= production.length
  ) {
    return undefined;
  }
  const byIndex = production[input.sourceIndex];
  return byIndex && byIndex.meterId !== 0 ? byIndex : undefined;
}
