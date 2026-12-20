import { matchEnergySourceByName } from '@hypha-platform/core/client';

export type OwnershipTelemetrySeries = {
  meterId: number;
  label: string;
  valuesKwh: number[];
};

/**
 * Live production for one registered source. Name-match solar generation and
 * battery discharge. Index fallback never picks a battery discharge series.
 * Azure indexes reporting production meters (no length check — only meters
 * that reported are returned). Hypha.API requires no meter-0 series and
 * `productionBySource.length === sourceCount`.
 */
export function liveOwnershipSourceSeries(input: {
  sourceIndex: number;
  sourceName: string;
  sourceCount: number;
  provider?: 'hypha-api' | 'azure';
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

  const productionMeters = production.filter((series) => series.meterId !== 0);
  if (input.provider === 'hypha-api') {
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

  return productionMeters[input.sourceIndex];
}
