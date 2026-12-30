'use client';

import * as React from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useSpaceEnergyTelemetry } from '../../../hooks/use-space-energy-telemetry';
import { BarChart, type ChartSeries } from './charts';
import { ENERGY_PALETTE } from './energy-palette';
import {
  buildMemberConsumptionSeries,
  granularityConfig,
  granularityLabels,
  type Granularity,
} from './granularity';
import { GranularityToggle } from './granularity-toggle';
import { energyAxisUnitForPeriod, formatEnergyAxisLabels } from './format';
import { EnergyChartSkeleton, EnergyTextSkeleton } from './loading-skeletons';
import { EnergyTelemetryRetry } from './energy-loading-status';
import { consumerChartFooter } from './consumer-chart-footer';
import { telemetryPaint } from './home-telemetry-view';
import { memberLiveConsumption } from './member-live-consumption';

export const ConsumerConsumptionChart = ({
  address,
  deviceIds,
  spaceSlug,
}: {
  address: string;
  deviceIds: number[] | null;
  spaceSlug: string;
}) => {
  const locale = useLocale();
  const t = useTranslations('Energy.consumerCard');
  const tShared = useTranslations('Energy.shared');
  const tTelemetry = useTranslations('Energy.productionConsumption');
  const [granularity, setGranularity] = React.useState<Granularity>('daily');
  const cfg = granularityConfig(granularity);
  const {
    data: telemetry,
    isLoading,
    error,
    refresh,
  } = useSpaceEnergyTelemetry(cfg.period, spaceSlug, {
    member: address,
    deviceIds,
  });

  const matchingTelemetry =
    telemetry?.period === cfg.period ? telemetry : undefined;
  const paint = telemetryPaint({
    matching: matchingTelemetry,
    error,
    loading: isLoading,
  });
  const useLiveTelemetry = paint === 'live';

  const { labels, values, isPlaceholder } = React.useMemo(() => {
    if (useLiveTelemetry && matchingTelemetry) {
      const live = memberLiveConsumption({
        labels: matchingTelemetry.labels,
        consumptionByMeter: matchingTelemetry.consumptionByMeter ?? [],
        memberConsumptionKwh: matchingTelemetry.memberConsumptionKwh,
        deviceIds,
      });
      if (live) {
        return {
          labels: formatEnergyAxisLabels(
            matchingTelemetry.labels,
            energyAxisUnitForPeriod(cfg.period),
            locale,
          ),
          values: live.values,
          isPlaceholder: false,
        };
      }
    }
    const labels = granularityLabels(granularity, locale);
    const values =
      paint === 'example'
        ? buildMemberConsumptionSeries(address, granularity)
        : labels.map(() => 0);
    return {
      labels,
      values,
      isPlaceholder: true,
    };
  }, [
    useLiveTelemetry,
    matchingTelemetry,
    paint,
    deviceIds,
    address,
    granularity,
    locale,
    cfg.period,
  ]);

  const total = values.reduce((a, b) => a + b, 0);

  const useWh = values.every((v) => v < 10);
  const unit = useWh ? tShared('wh') : tShared('kwh');
  const displayValues = useWh
    ? values.map((v) => Math.round(v * 1000))
    : values;
  const displayTotal = useWh ? Math.round(total * 1000) : Math.round(total);

  const series: ChartSeries[] = [
    {
      key: 'consumption',
      label: t('consumption'),
      color: ENERGY_PALETTE[2]!,
      values: displayValues,
    },
  ];
  const footer = consumerChartFooter({
    paint,
    error,
    matching: matchingTelemetry,
    isPlaceholder,
  });

  return (
    <div className="flex flex-col gap-3 border-t border-border px-3 pb-3 pt-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        {paint === 'loading' ? (
          <EnergyTextSkeleton className="w-40" />
        ) : (
          <p className="text-1 text-neutral-11">
            {tShared('overWindow', {
              total: displayTotal.toLocaleString(locale),
              unit,
            })}
          </p>
        )}
        <GranularityToggle value={granularity} onChange={setGranularity} />
      </div>
      {paint === 'loading' ? (
        <EnergyChartSkeleton height={200} bars={10} />
      ) : (
        <BarChart
          series={series}
          labels={labels}
          mode="grouped"
          height={200}
          valueSuffix={` ${unit}`}
          showLegend={false}
        />
      )}
      {footer.kind === 'loading' ? (
        <EnergyTextSkeleton className="w-56" />
      ) : footer.kind === 'retry' ? (
        <EnergyTelemetryRetry
          label={footer.messages.map((key) => tTelemetry(key)).join(' ')}
          retryLabel={tTelemetry('telemetryRetry')}
          onRetry={() => {
            void refresh();
          }}
        />
      ) : (
        <p className="text-1 text-neutral-11">
          {footer.message === 'noReadings'
            ? tTelemetry('noReadings')
            : footer.message === 'placeholder'
            ? t('placeholderConsumption')
            : tShared('liveMeterData', { count: deviceIds?.length ?? 0 })}
        </p>
      )}
    </div>
  );
};
