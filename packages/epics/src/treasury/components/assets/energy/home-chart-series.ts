export const HOME_CHART_KEYS = [
  'yourConsumption',
  'yourProduction',
  'spaceConsumption',
  'spaceProduction',
] as const;

export type HomeChartKey = (typeof HOME_CHART_KEYS)[number];

export type HomeChartSeries = {
  key: HomeChartKey;
  label: string;
  values: number[];
};

const align = (values: number[], length: number) =>
  Array.from({ length }, (_, index) => values[index] ?? 0);

/**
 * Time-series for the home energy chart. The horizontal axis is the period
 * labels (dates), never source or zone names.
 */
export function buildHomeChartSeries({
  pointCount,
  yourConsumption,
  yourProduction,
  spaceConsumption,
  spaceProduction,
  labels,
}: {
  pointCount: number;
  yourConsumption: number[];
  yourProduction: number[];
  spaceConsumption: number[];
  spaceProduction: number[];
  labels: Record<HomeChartKey, string>;
}): HomeChartSeries[] {
  const length = Math.max(0, pointCount);
  return [
    {
      key: 'yourConsumption',
      label: labels.yourConsumption,
      values: align(yourConsumption, length),
    },
    {
      key: 'yourProduction',
      label: labels.yourProduction,
      values: align(yourProduction, length),
    },
    {
      key: 'spaceConsumption',
      label: labels.spaceConsumption,
      values: align(spaceConsumption, length),
    },
    {
      key: 'spaceProduction',
      label: labels.spaceProduction,
      values: align(spaceProduction, length),
    },
  ];
}
