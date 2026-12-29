'use client';

import * as React from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMe, useSpaceBySlug } from '@hypha-platform/core/client';
import { useIsMobile, Wave } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { useSpaceEnergy } from '../../../hooks/use-space-energy';
import { useSpaceEnergyTelemetry } from '../../../hooks/use-space-energy-telemetry';
import {
  buildProductionSeries,
  emptyProductionSeries,
  timeframeLabels,
  type Timeframe,
} from './dummy-data';
import { telemetryPaint, telemetryRetryMessages } from './home-telemetry-view';
import { energySpaceNoun } from './energy-space-noun';
import { EnergyTimeChart, type EnergyTimeSeries } from './energy-time-chart';
import {
  energyAxisUnitForPeriod,
  formatEnergyAxisLabels,
  UNAVAILABLE,
} from './format';
import { EnergyViewToggle, type EnergyView } from './energy-view-toggle';
import { buildHomeChartSeries, type HomeChartKey } from './home-chart-series';
import { HomeChartSkeleton, HomeFiguresSkeleton } from './home-chart-skeleton';
import { homeTotals } from './member-energy-home-totals';
import {
  EnergyLoadingStatus,
  EnergyTelemetryRetry,
} from './energy-loading-status';
import { PRODUCTION_DEFAULT_TIMEFRAME } from './energy-constants';
import { TimeframeToggle } from './timeframe-toggle';
import { useSpaceMenuLabel } from '../../../../common/use-named-space-screen';

export type HomeTelemetryActivity = {
  period: Timeframe;
  settled: boolean;
};

const YOU_PRODUCE = '#3cae4a';
const YOU_CONSUME = '#8fd19a';
const SPACE_CONSUME = '#3b6cb5';
const SPACE_PRODUCE = '#8a918c';

export const EYEBROW =
  'm-0 text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase';
export const TITLE =
  'm-0 text-balance text-[20px] font-medium leading-[1.25] tracking-[-0.02em] text-foreground sm:text-[24px] sm:leading-[1.2]';
const KPI =
  'm-0 text-[26px] font-light leading-none tracking-normal sm:text-[32px]';

const sum = (values: number[]) =>
  values.reduce((total, value) => total + value, 0);

const formatEnergy = (value: number, locale: string) =>
  value.toLocaleString(locale, {
    maximumFractionDigits: Math.abs(value) >= 100 ? 0 : 1,
  });

const bucketSum = (series: { values: number[] }[]) => {
  const length = Math.max(0, ...series.map((item) => item.values.length));
  return Array.from({ length }, (_, index) =>
    series.reduce((total, item) => total + (item.values[index] ?? 0), 0),
  );
};

const seriesStyle = (
  key: HomeChartKey,
): Pick<EnergyTimeSeries, 'color' | 'dash' | 'dots'> => {
  switch (key) {
    case 'yourConsumption':
      return { color: YOU_CONSUME, dash: '5 4' };
    case 'yourProduction':
      return { color: YOU_PRODUCE, dots: true };
    case 'spaceConsumption':
      return { color: SPACE_CONSUME };
    case 'spaceProduction':
      return { color: SPACE_PRODUCE, dash: '2 3' };
  }
};

function EnergyFigure({
  label,
  value,
  unit,
  caption,
}: {
  label: string;
  value: string;
  unit?: string;
  caption?: string;
}) {
  return (
    <div className="min-w-0">
      <p className={EYEBROW}>{label}</p>
      <p
        className={cn('mt-1.5', KPI)}
        style={{
          fontFamily: 'var(--font-family-heading)',
          color: YOU_PRODUCE,
        }}
      >
        {value}
        {unit ? (
          <span className="ml-1 text-[12px] font-normal text-muted-foreground sm:ml-1.5 sm:text-[13px]">
            {unit}
          </span>
        ) : null}
      </p>
      {caption ? (
        <p className="mt-1.5 hidden text-[12px] leading-snug text-muted-foreground sm:block">
          {caption}
        </p>
      ) : null}
    </div>
  );
}

function QuietStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 text-center sm:text-left">
      <p className="m-0 text-[11px] leading-snug text-muted-foreground text-balance">
        {label}
      </p>
      <p
        className="mt-1.5 m-0 truncate text-[15px] font-medium leading-none tracking-[-0.01em] text-foreground sm:text-[16px]"
        style={{ fontFamily: 'var(--font-family-heading)' }}
      >
        {value}
      </p>
    </div>
  );
}

export function MemberEnergyHome({
  spaceSlug,
  onViewChange,
  onTelemetryActivity,
}: {
  spaceSlug: string;
  onViewChange: (view: EnergyView) => void;
  onTelemetryActivity?: (activity: HomeTelemetryActivity) => void;
}) {
  const locale = useLocale();
  const isMobile = useIsMobile() ?? false;
  const t = useTranslations('Energy.home');
  const screenTitle = useSpaceMenuLabel(spaceSlug, 'energy');
  const tSpaces = useTranslations('Spaces');
  const tProduction = useTranslations('Energy.productionConsumption');
  const { person } = useMe();
  const { space } = useSpaceBySlug(spaceSlug);
  // Shared with EnergyScreen / collective — SWR cache, no second network trip.
  const { data, isLoading } = useSpaceEnergy(spaceSlug);
  const memberDeviceIds = React.useMemo(() => {
    const address = person?.address?.toLowerCase();
    if (!address) return undefined;
    return data?.memberDetails?.find(
      (detail) => detail.address.toLowerCase() === address,
    )?.deviceIds;
  }, [data?.memberDetails, person?.address]);
  const spaceName = energySpaceNoun(space?.screenLayout, locale, {
    space: tSpaces('nounSpace'),
    community: tSpaces('nounCommunity'),
    organisation: tSpaces('nounOrganisation'),
    ecosystem: tSpaces('nounEcosystem'),
  });
  const [timeframe, setTimeframe] = React.useState<Timeframe>(
    PRODUCTION_DEFAULT_TIMEFRAME,
  );
  const {
    data: telemetry,
    isLoading: telemetryLoading,
    error: telemetryError,
    refresh: refreshTelemetry,
  } = useSpaceEnergyTelemetry(timeframe, spaceSlug, {
    member: person?.address,
    deviceIds: memberDeviceIds,
  });

  const sourceLabels = React.useMemo(
    () =>
      (data?.sources ?? []).map(
        (source, index) =>
          source.sourceDisplayName || source.sourceLabel || `${index}`,
      ),
    [data?.sources],
  );
  const chartSources = React.useMemo(
    () => (sourceLabels.length ? sourceLabels : [tProduction('communityGrid')]),
    [sourceLabels, tProduction],
  );
  const dummy = React.useMemo(
    () => buildProductionSeries(chartSources, timeframe),
    [chartSources, timeframe],
  );
  const empty = React.useMemo(
    () => emptyProductionSeries(chartSources, timeframe),
    [chartSources, timeframe],
  );
  // keepPreviousData can still hold the prior period. Only paint live series
  // when the payload matches the selected tab — otherwise the axis stayed on
  // yesterday's window and the toggle looked broken.
  const matchingTelemetry =
    telemetry?.period === timeframe ? telemetry : undefined;
  const paint = telemetryPaint({
    matching: matchingTelemetry,
    error: telemetryError,
    loading: telemetryLoading,
  });
  const live = paint === 'live';

  React.useEffect(() => {
    onTelemetryActivity?.({
      period: timeframe,
      settled: paint !== 'loading',
    });
  }, [onTelemetryActivity, paint, timeframe]);
  const labels = React.useMemo(() => {
    const raw = live
      ? matchingTelemetry!.labels
      : timeframeLabels(timeframe, locale);
    return live
      ? formatEnergyAxisLabels(raw, energyAxisUnitForPeriod(timeframe), locale)
      : raw;
  }, [live, locale, matchingTelemetry, timeframe]);
  const placeholder = paint === 'example' ? dummy : empty;
  const production = live
    ? matchingTelemetry!.productionBySource.map((source) => ({
        meterId: source.meterId,
        label: source.label,
        values: source.valuesKwh,
      }))
    : placeholder.perSource;
  const batteryDischarge = live
    ? (matchingTelemetry!.batteryDischargeBySource ?? []).map((source) => ({
        meterId: source.meterId,
        label: source.label,
        values: source.valuesKwh,
      }))
    : [];
  const spaceConsumption = live
    ? matchingTelemetry!.consumptionKwh
    : placeholder.consumption;
  const spaceProduction = bucketSum(production);
  const home = homeTotals(
    data ?? { enabled: false },
    person?.address,
    production,
    live ? matchingTelemetry!.consumptionByMeter : [],
    {
      batteryDischarge,
      memberConsumptionKwh: live
        ? matchingTelemetry!.memberConsumptionKwh
        : undefined,
      memberScope: live ? matchingTelemetry!.memberScope : undefined,
      provider:
        live || paint === 'empty' ? matchingTelemetry?.provider : undefined,
    },
  );
  const youMake = sum(home.make);
  const youUse = sum(home.use);
  const shareKnown = home.makeKnown && home.useKnown;
  const youShare = home.paired ? Math.max(0, youMake - youUse) : 0;
  // Skeleton only on the first load. A 503 must not keep "Loading energy
  // data…" up through retries — that is what left Home spinning for 70s+.
  const personalLoading = paint === 'loading';
  const awaitingPeriod = paint === 'loading';
  const spaceMade = live
    ? matchingTelemetry!.totals.producedKwh
    : sum(spaceProduction);
  const spaceUsed = live
    ? matchingTelemetry!.totals.consumedKwh
    : sum(spaceConsumption);
  const labelledBattery =
    batteryDischarge.length > 0
      ? batteryDischarge
      : production.filter((series) =>
          (series.label ?? '').toLowerCase().includes('battery'),
        );
  const batterySeries =
    labelledBattery.length > 0
      ? labelledBattery
      : live
      ? []
      : production.filter(
          (_, index) =>
            (data?.sources?.[index]?.sourceType ?? '').toUpperCase() ===
            'BATTERY',
        );
  const batteryKwh = sum(batterySeries.flatMap((series) => series.values));
  const batteryShare =
    spaceMade > 0 ? Math.round((batteryKwh / spaceMade) * 100) : 0;

  const chartSeries: EnergyTimeSeries[] = buildHomeChartSeries({
    pointCount: labels.length,
    yourConsumption: home.use,
    yourProduction: home.make,
    spaceConsumption,
    spaceProduction,
    labels: {
      yourConsumption: t('yourConsumption'),
      yourProduction: t('yourProduction'),
      spaceConsumption: t('nounConsumption', { name: spaceName }),
      spaceProduction: t('nounProduction', { name: spaceName }),
    },
  }).flatMap((series) => {
    if (series.key === 'yourProduction' && !home.makeKnown) return [];
    if (series.key === 'yourConsumption' && !home.useKnown) return [];
    return [{ ...series, ...seriesStyle(series.key) }];
  });

  const retryMessages = telemetryRetryMessages({
    paint,
    error: telemetryError,
    matching: matchingTelemetry,
  });
  const showTelemetryRetry = retryMessages.length > 0;
  let status: string | null = null;
  if (paint === 'loading') status = tProduction('loadingTelemetry');
  else if (retryMessages.length > 0) {
    status = retryMessages.map((key) => tProduction(key)).join(' ');
  } else if (paint === 'empty') status = tProduction('noReadings');
  else if (paint === 'example') {
    status = tProduction('dbNotConfigured');
  }

  if (!isLoading && (!data?.enabled || !data.overview)) return null;
  if (isLoading || !data?.overview) return null;

  const chartHeight = isMobile ? 280 : 340;

  return (
    <section
      className="flex flex-col gap-7 sm:gap-8 pb-4 sm:pb-2"
      data-energy-home=""
    >
      <header className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <p className={cn(EYEBROW, 'hidden sm:block')}>
            {t('eyebrow', { name: spaceName })}
          </p>
          <div className="flex items-start justify-between gap-3">
            <h1
              className={cn(TITLE, 'min-w-0')}
              style={{ fontFamily: 'var(--font-family-heading)' }}
            >
              {screenTitle}
            </h1>
            <EnergyViewToggle
              value="home"
              onChange={onViewChange}
              collectiveLabel={spaceName}
            />
          </div>
        </div>
        <TimeframeToggle value={timeframe} onChange={setTimeframe} />
        {awaitingPeriod && status ? (
          <EnergyLoadingStatus label={status} />
        ) : showTelemetryRetry && status ? (
          <EnergyTelemetryRetry
            label={status}
            retryLabel={tProduction('telemetryRetry')}
            onRetry={() => {
              void refreshTelemetry();
            }}
          />
        ) : status ? (
          <p className="m-0 text-[12px] leading-snug text-muted-foreground">
            {status}
          </p>
        ) : live ? (
          <p
            className="m-0 inline-flex items-center gap-1.5 text-[12px]"
            style={{ color: YOU_PRODUCE }}
          >
            <span
              className="inline-block size-1.5 rounded-full"
              style={{ backgroundColor: YOU_PRODUCE }}
              aria-hidden
            />
            {t('live')}
          </p>
        ) : null}
      </header>

      {personalLoading ? (
        <HomeFiguresSkeleton />
      ) : (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-3 gap-2 sm:gap-0 sm:divide-x sm:divide-border">
            <div className="min-w-0 text-center sm:pr-6 sm:text-left">
              <EnergyFigure
                label={t('youProduce')}
                value={
                  home.makeKnown ? formatEnergy(youMake, locale) : UNAVAILABLE
                }
                unit={home.makeKnown ? t('kwhUnit') : undefined}
                caption={
                  !home.makeKnown
                    ? undefined
                    : home.makeIsHome
                    ? t('fromYourShare')
                    : t('producedIn', { name: spaceName })
                }
              />
            </div>
            <div className="min-w-0 text-center sm:px-6 sm:text-left">
              <EnergyFigure
                label={t('youConsume')}
                value={
                  home.useKnown ? formatEnergy(youUse, locale) : UNAVAILABLE
                }
                unit={home.useKnown ? t('kwhUnit') : undefined}
                caption={
                  home.useKnown
                    ? t('consumedHere', { name: spaceName })
                    : undefined
                }
              />
            </div>
            <div className="min-w-0 text-center sm:pl-6 sm:text-left">
              <EnergyFigure
                label={t('youShare')}
                value={
                  shareKnown ? formatEnergy(youShare, locale) : UNAVAILABLE
                }
                unit={shareKnown ? t('kwhUnit') : undefined}
                caption={
                  shareKnown ? t('passedOn', { name: spaceName }) : undefined
                }
              />
            </div>
          </div>
          {home.note ? (
            <p className="m-0 text-[12px] leading-snug text-muted-foreground">
              {t(home.note)}
            </p>
          ) : null}
        </div>
      )}

      <div>
        {personalLoading ? (
          <HomeChartSkeleton height={chartHeight} />
        ) : (
          <EnergyTimeChart
            locale={locale}
            name={t('chartName')}
            timeHeading={t('chartTime')}
            series={chartSeries}
            labels={labels}
            height={chartHeight}
            valueSuffix={` ${t('kwhUnit')}`}
          />
        )}
      </div>

      {telemetryLoading ? (
        <div className="grid grid-cols-3 gap-3" role="status" aria-busy="true">
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="min-w-0 text-center sm:text-left">
              <Wave className="mx-auto h-3 w-20 max-w-full sm:mx-0" />
              <Wave className="mx-auto mt-1 h-4 w-14 max-w-full sm:mx-0" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-3 border-t border-border/60 pt-5 sm:pt-4">
          <QuietStat
            label={t('nounProduces', { name: spaceName })}
            value={`${formatEnergy(spaceMade, locale)} ${t('kwhUnit')}`}
          />
          <QuietStat
            label={t('nounConsumes', { name: spaceName })}
            value={`${formatEnergy(spaceUsed, locale)} ${t('kwhUnit')}`}
          />
          <QuietStat
            label={batteryKwh > 0 ? t('battery') : t('shared')}
            value={`${batteryShare}%`}
          />
        </div>
      )}

      {telemetryLoading ? (
        <div aria-hidden>
          <div className="flex items-start justify-between gap-4">
            <Wave className="h-5 w-40 max-w-full" />
            <Wave className="h-7 w-12 shrink-0" />
          </div>
          <div className="mt-4 h-1 overflow-hidden bg-foreground/10">
            <Wave className="h-full w-1/3 rounded-none" />
          </div>
        </div>
      ) : (
        <div className="pt-1">
          <div className="flex items-end justify-between gap-4">
            <p
              className="m-0 min-w-0 text-[15px] font-normal leading-snug tracking-[-0.01em] text-foreground sm:text-[17px] sm:leading-[1.3]"
              style={{ fontFamily: 'var(--font-family-heading)' }}
            >
              {batteryKwh > 0
                ? t('batteryTitle', { name: spaceName })
                : t('sharedOnward')}
            </p>
            <p className="m-0 shrink-0 text-right text-[12px] leading-snug text-muted-foreground">
              {t('youAdded', {
                value: shareKnown
                  ? formatEnergy(youShare, locale)
                  : UNAVAILABLE,
              })}
            </p>
          </div>
          <div className="mt-4 h-1 overflow-hidden bg-foreground/10">
            <div
              className="h-full transition-[width] duration-500 ease-out"
              style={{
                width: `${Math.max(0, Math.min(100, batteryShare))}%`,
                backgroundColor: YOU_PRODUCE,
              }}
            />
          </div>
        </div>
      )}
    </section>
  );
}
