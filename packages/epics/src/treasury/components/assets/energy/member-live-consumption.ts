/**
 * Per-member consumption from live telemetry meter series.
 *
 * Hypha.API community metrics are currently collective-only: `consumptionByMeter`
 * is empty even when the community chart is live. Matching that as 0 kWh made
 * Overview consumers look like they had readings. Return null so the chart
 * can fall through to the existing placeholder instead of live zeros.
 */
export function memberLiveConsumption(input: {
  labels: string[];
  consumptionByMeter: { meterId: number; valuesKwh: number[] }[];
  deviceIds: number[] | null;
}): { values: number[] } | null {
  if (!input.deviceIds || input.deviceIds.length === 0) return null;
  const meterSet = new Set(input.deviceIds);
  const matched = input.consumptionByMeter.filter((series) =>
    meterSet.has(series.meterId),
  );
  if (matched.length === 0) return null;
  return {
    values: input.labels.map((_, index) =>
      matched.reduce(
        (total, series) => total + (series.valuesKwh[index] ?? 0),
        0,
      ),
    ),
  };
}
