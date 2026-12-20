'use client';

import * as React from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Card, CardContent, CardHeader, CardTitle } from '@hypha-platform/ui';
import type { SpaceEnergyResponse } from '../../../hooks/use-space-energy';
import { useSpaceEnergyTelemetry } from '../../../hooks/use-space-energy-telemetry';
import { BarChart, type ChartSeries } from './charts';
import { ENERGY_PALETTE } from './energy-palette';
import {
  buildProductionSeries,
  buildGridFlowSeries,
  emptyProductionSeries,
  timeframeLabels,
  type Timeframe,
} from './dummy-data';
import { telemetryPaint, telemetryRetryMessages } from './home-telemetry-view';
import { PRODUCTION_DEFAULT_TIMEFRAME } from './energy-constants';
import { TimeframeToggle } from './timeframe-toggle';
import { StatCard } from './shared';
import {
  energyAxisUnitForPeriod,
  formatEnergyAxisLabels,
  formatEnergyDate,
  readableSourceMetadataLabel,
  sourceCardLabel,
} from './format';
import {
  EnergyLoadingStatus,
  EnergyTelemetryRetry,
} from './energy-loading-status';
import {
  EnergyChartSkeleton,
  EnergyStatCardsSkeleton,
  EnergyTextSkeleton,
} from './loading-skeletons';

const sum = (arr: number[]) => arr.reduce((a, b) => a + b, 0);

export { PRODUCTION_DEFAULT_TIMEFRAME };

export const ProductionConsumptionTab = ({
  data,
  spaceSlug,
}: {
  data: SpaceEnergyResponse;
  spaceSlug: string;
}) => {
  const locale = useLocale();
  const t = useTranslations('Energy.productionConsumption');
  const tShared = useTranslations('Energy.shared');
  const [timeframe, setTimeframe] = React.useState<Timeframe>(
    PRODUCTION_DEFAULT_TIMEFRAME,
  );
  const {
    data: telemetry,
    isLoading: telemetryLoading,
    error: telemetryError,
    refresh: refreshTelemetry,
  } = useSpaceEnergyTelemetry(timeframe, spaceSlug);

  const sourceFallback = tShared('source');

  const sourceLabels = React.useMemo(() => {
    const sourceTypeLabels = {
      SOLAR: tShared('sourceTypeSolar'),
      BATTERY: tShared('sourceTypeBattery'),
    };
    return (data.sources ?? []).map((s, i) =>
      sourceCardLabel(s, i, sourceFallback, sourceTypeLabels),
    );
  }, [data.sources, sourceFallback, tShared]);

  const metadataSourceLabels = React.useMemo(
    () => (data.sources ?? []).map((s) => readableSourceMetadataLabel(s)),
    [data.sources],
  );

  const chartSources = React.useMemo(
    () => (sourceLabels.length ? sourceLabels : [t('communityGrid')]),
    [sourceLabels, t],
  );
  const dummy = React.useMemo(
    () => buildProductionSeries(chartSources, timeframe),
    [chartSources, timeframe],
  );
  const empty = React.useMemo(
    () => emptyProductionSeries(chartSources, timeframe),
    [chartSources, timeframe],
  );

  const matchingTelemetry =
    telemetry?.period === timeframe ? telemetry : undefined;
  const paint = telemetryPaint({
    matching: matchingTelemetry,
    error: telemetryError,
    loading: telemetryLoading,
  });
  const useLiveTelemetry = paint === 'live';
  const placeholder = paint === 'example' ? dummy : empty;

  const labels = React.useMemo(() => {
    const raw = useLiveTelemetry
      ? matchingTelemetry!.labels
      : timeframeLabels(timeframe, locale);
    return useLiveTelemetry
      ? formatEnergyAxisLabels(raw, energyAxisUnitForPeriod(timeframe), locale)
      : raw;
  }, [locale, matchingTelemetry, timeframe, useLiveTelemetry]);
  // Prefer readable on-chain metadata (e.g. "School PV") over telemetry meter
  // labels. Skip generated sourceCardLabel fallbacks ("Source 1"). Match by
  // index across solar + battery series: production series are sorted by
  // meter id / activation order. Battery discharge stays its own series.
  const liveProduction = useLiveTelemetry
    ? [
        ...matchingTelemetry!.productionBySource,
        ...(matchingTelemetry!.batteryDischargeBySource ?? []),
      ]
    : [];
  const perSource = useLiveTelemetry
    ? liveProduction.map((s, i) => ({
        label:
          liveProduction.length === metadataSourceLabels.length
            ? metadataSourceLabels[i] ?? s.label
            : s.label,
        values: s.valuesKwh,
      }))
    : placeholder.perSource;
  const consumption = useLiveTelemetry
    ? matchingTelemetry!.consumptionKwh
    : placeholder.consumption;

  const placeholderGrid = React.useMemo(
    () => buildGridFlowSeries(placeholder.perSource, placeholder.consumption),
    [placeholder.consumption, placeholder.perSource],
  );

  const gridImport = useLiveTelemetry
    ? matchingTelemetry!.gridImportKwh
    : placeholderGrid.gridImport;
  const gridExport = useLiveTelemetry
    ? matchingTelemetry!.gridExportKwh
    : placeholderGrid.gridExport;

  const totalProduced = useLiveTelemetry
    ? matchingTelemetry!.totals.producedKwh
    : perSource.reduce((acc, s) => acc + sum(s.values), 0);
  const totalConsumed = useLiveTelemetry
    ? matchingTelemetry!.totals.consumedKwh
    : sum(consumption);
  const net = totalProduced - totalConsumed;
  const totalGridImport = useLiveTelemetry
    ? matchingTelemetry!.totals.gridImportedKwh
    : sum(gridImport);
  const totalGridExport = useLiveTelemetry
    ? matchingTelemetry!.totals.gridExportedKwh
    : sum(gridExport);

  const productionVsConsumption: ChartSeries[] = [
    {
      key: 'produced',
      label: t('produced'),
      color: ENERGY_PALETTE[0]!,
      values: labels.map((_, i) =>
        perSource.reduce((acc, s) => acc + (s.values[i] ?? 0), 0),
      ),
    },
    {
      key: 'consumed',
      label: t('consumed'),
      color: ENERGY_PALETTE[2]!,
      values: consumption,
    },
  ];

  const bySource: ChartSeries[] = perSource.map((s, i) => ({
    key: s.label,
    label: s.label,
    color: ENERGY_PALETTE[i % ENERGY_PALETTE.length]!,
    values: s.values,
  }));

  const gridImportExport: ChartSeries[] = [
    {
      key: 'grid-import',
      label: t('gridImport'),
      color: ENERGY_PALETTE[4]!,
      values: gridImport,
    },
    {
      key: 'grid-export',
      label: t('gridExport'),
      color: ENERGY_PALETTE[1]!,
      values: gridExport,
    },
  ];

  const kwhSuffix = t('kwhSuffix');

  const retryMessages = telemetryRetryMessages({
    paint,
    error: telemetryError,
    matching: matchingTelemetry,
  });
  const showTelemetryRetry = retryMessages.length > 0;
  const statusMessage = React.useMemo(() => {
    if (paint === 'loading') return t('loadingTelemetry');
    if (retryMessages.length > 0) {
      return retryMessages.map((key) => t(key)).join(' ');
    }
    if (paint === 'empty') return t('noReadings');
    if (paint === 'example') return t('dbNotConfigured');
    if (matchingTelemetry?.dataFrom && matchingTelemetry?.dataTo) {
      const from = formatEnergyDate(matchingTelemetry.dataFrom, locale);
      const to = formatEnergyDate(matchingTelemetry.dataTo, locale);
      return t('liveDataRange', { from, to });
    }
    return t('placeholderTelemetry');
  }, [locale, matchingTelemetry, paint, retryMessages, t]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        {paint === 'loading' ? (
          <EnergyLoadingStatus label={t('loadingTelemetry')} />
        ) : showTelemetryRetry ? (
          <EnergyTelemetryRetry
            label={statusMessage}
            retryLabel={t('telemetryRetry')}
            onRetry={() => {
              void refreshTelemetry();
            }}
          />
        ) : (
          <p className="text-[12px] leading-snug text-muted-foreground">
            {statusMessage}
          </p>
        )}
        <TimeframeToggle value={timeframe} onChange={setTimeframe} />
      </div>

      {paint === 'loading' ? (
        <EnergyStatCardsSkeleton count={3} />
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <StatCard
            label={t('totalProduced')}
            value={t('kwhValue', {
              value: totalProduced.toLocaleString(locale),
            })}
            accent={ENERGY_PALETTE[0]}
          />
          <StatCard
            label={t('totalConsumed')}
            value={t('kwhValue', {
              value: totalConsumed.toLocaleString(locale),
            })}
            accent={ENERGY_PALETTE[2]}
          />
          <StatCard
            label={t('netSurplus')}
            value={t('netKwhValue', {
              sign: net >= 0 ? '+' : '−',
              value: Math.abs(net).toLocaleString(locale),
            })}
            accent={net >= 0 ? ENERGY_PALETTE[1] : ENERGY_PALETTE[4]}
          />
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t('productionVsConsumption')}</CardTitle>
        </CardHeader>
        <CardContent>
          {paint === 'loading' ? (
            <EnergyChartSkeleton height={192} bars={12} />
          ) : (
            <BarChart
              series={productionVsConsumption}
              labels={labels}
              mode="grouped"
              valueSuffix={kwhSuffix}
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('energyBySource')}</CardTitle>
        </CardHeader>
        <CardContent>
          {paint === 'loading' ? (
            <EnergyChartSkeleton height={192} bars={12} />
          ) : (
            <BarChart
              series={bySource}
              labels={labels}
              mode="stacked"
              valueSuffix={kwhSuffix}
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('gridImportVsExport')}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {paint === 'loading' ? (
            <>
              <EnergyStatCardsSkeleton count={2} />
              <EnergyChartSkeleton height={192} bars={12} />
              <EnergyTextSkeleton className="w-64" />
            </>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <StatCard
                  label={t('totalGridImport')}
                  value={t('kwhValue', {
                    value: totalGridImport.toLocaleString(locale),
                  })}
                  accent={ENERGY_PALETTE[4]}
                />
                <StatCard
                  label={t('totalGridExport')}
                  value={t('kwhValue', {
                    value: totalGridExport.toLocaleString(locale),
                  })}
                  accent={ENERGY_PALETTE[1]}
                />
              </div>
              <BarChart
                series={gridImportExport}
                labels={labels}
                mode="grouped"
                valueSuffix={kwhSuffix}
              />
              <p className="text-[12px] text-muted-foreground">
                {t('gridFlowsHint')}
              </p>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
