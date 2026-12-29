/**
 * Per-member consumption from live telemetry.
 *
 * Prefer a member-scoped Hypha.API series (`memberConsumptionKwh`) when the
 * telemetry request resolved that member. Otherwise sum `consumptionByMeter`
 * entries that match on-chain `deviceIds` (Azure, and future Hypha.API
 * per-meter breakdowns). Empty `consumptionByMeter` on a live community
 * chart is not 0 kWh for the member — return null so Overview keeps the
 * placeholder until a real series exists.
 */
export function memberLiveConsumption(input: {
  labels: string[];
  consumptionByMeter: { meterId: number; valuesKwh: number[] }[];
  deviceIds: number[] | null;
  memberConsumptionKwh?: number[];
}): { values: number[] } | null {
  if (
    input.memberConsumptionKwh &&
    input.memberConsumptionKwh.length === input.labels.length
  ) {
    return { values: input.memberConsumptionKwh };
  }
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
