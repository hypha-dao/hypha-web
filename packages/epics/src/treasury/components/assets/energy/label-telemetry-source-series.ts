import { matchEnergySourceByName } from '@hypha-platform/core/client';
import { readableSourceMetadataLabel } from './format';

export type TelemetrySourceSeries = {
  label: string;
  valuesKwh: number[];
};

export type SpaceEnergySourceMeta = {
  sourceId: string;
  sourceLabel: string;
  sourceDisplayName?: string;
  sourceType?: string;
};

/**
 * Relabel telemetry series from on-chain source names by name match, not
 * concatenated-list position. Unmatched series keep the telemetry label.
 */
export function labelTelemetrySourceSeries(
  series: readonly TelemetrySourceSeries[],
  sources: readonly SpaceEnergySourceMeta[],
): { label: string; values: number[] }[] {
  return series.map((item) => {
    const matched = matchEnergySourceByName(item.label, sources);
    const relabel = matched ? readableSourceMetadataLabel(matched) : undefined;
    return {
      label: relabel ?? item.label,
      values: item.valuesKwh,
    };
  });
}
