'use client';

import * as React from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMe, useSpaceBySlug } from '@hypha-platform/core/client';
import { Wave } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { useSpaceEnergy } from '../../../hooks/use-space-energy';
import { useSpaceEnergyTelemetry } from '../../../hooks/use-space-energy-telemetry';
import {
  buildProductionSeries,
  timeframeLabels,
  type Timeframe,
} from './dummy-data';

export type HomeTelemetryActivity = {
  period: Timeframe;
  settled: boolean;
};
import { energySpaceNoun } from './energy-space-noun';
import { EnergyTimeChart, type EnergyTimeSeries } from './energy-time-chart';
import { UNAVAILABLE } from './format';
import { EnergyViewToggle, type EnergyView } from './energy-view-toggle';
import { buildHomeChartSeries, type HomeChartKey } from './home-chart-series';
import { HomeChartSkeleton, HomeFiguresSkeleton } from './home-chart-skeleton';
import { homeTotals } from './member-energy-home-totals';
import { TimeframeToggle } from './timeframe-toggle';

const YOU_PRODUCE = '#3cae4a';
const YOU_CONSUME = '#8fd19a';
const SPACE_CONSUME = '#3b6cb5';
const SPACE_PRODUCE = '#8a918c';

export const EYEBROW =
  'm-0 text-[11px] font-bold tracking-[0.12em] text-muted-foreground uppercase';
export const TITLE =
  'm-0 text-balance text-[22px] font-medium leading-[1.2] tracking-[-0.02em] text-foreground sm:text-[24px]';
const KPI =
  'm-0 text-[28px] font-light leading-none tracking-normal sm:text-[32px]';
const KPI_SM = 'm-0 text-[22px] font-light leading-none tracking-normal';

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
  size = 'large',
}: {
  label: string;
  value: string;
  unit?: string;
  caption?: string;
  size?: 'large' | 'small';
}) {
  return (
    <div className="min-w-0">
      <p className={EYEBROW}>{label}</p>
      <p
        className={cn(size === 'small' ? `mt-1 ${KPI_SM}` : `mt-1.5 ${KPI}`)}
        style={{
          fontFamily: 'var(--font-family-heading)',
          color: size === 'large' ? YOU_PRODUCE : undefined,
        }}
      >
        {value}
        {unit ? (
          <span className="ml-1.5 text-[13px] font-normal text-muted-foreground">
            {unit}
          </span>
        ) : null}
      </p>
      {caption ? (
        <p className="mt-2 text-[12px] leading-snug text-muted-foreground">
          {caption}
        </p>
      ) : null}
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
  const t = useTranslations('Energy.home');
  const tSpaces = useTranslations('Spaces');
  const tProduction = useTranslations('Energy.productionConsumption');
  const { person } = useMe();
  const { space } = useSpaceBySlug(spaceSlug);
  // Shared with EnergyScreen / collective — SWR cache, no second network trip.
  const { data, isLoading } = useSpaceEnergy(spaceSlug);
  const spaceName = energySpaceNoun(space?.screenLayout, locale, {
    space: tSpaces('nounSpace'),
    community: tSpaces('nounCommunity'),
    organisation: tSpaces('nounOrganisation'),
    ecosystem: tSpaces('nounEcosystem'),
  });
  const [timeframe, setTimeframe] = React.useState<Timeframe>('1d');
  const {
    data: telemetry,
    isLoading: telemetryLoading,
    error: telemetryError,
    retriesExhausted,
  } = useSpaceEnergyTelemetry(timeframe, spaceSlug);

  React.useEffect(() => {
    onTelemetryActivity?.({
      period: timeframe,
      settled: telemetry !== undefined || retriesExhausted,
    });
  }, [onTelemetryActivity, retriesExhausted, telemetry, timeframe]);

  const sourceLabels = React.useMemo(
    () =>
      (data?.sources ?? []).map(
        (source, index) =>
          source.sourceDisplayName || source.sourceLabel || `${index}`,
      ),
    [data?.sources],
  );
  const dummy = React.useMemo(
    () =>
      buildProductionSeries(
        sourceLabels.length ? sourceLabels : [tProduction('communityGrid')],
        timeframe,
      ),
    [sourceLabels, tProduction, timeframe],
  );
  const live = Boolean(
    telemetry?.enabled &&
      telemetry.configured &&
      !telemetryError &&
      telemetry.dataFrom,
  );
  const labels = live ? telemetry!.labels : timeframeLabels(timeframe, locale);
  const production = live
    ? telemetry!.productionBySource.map((source) => ({
        label: source.label,
        values: source.valuesKwh,
      }))
    : dummy.perSource;
  const spaceConsumption = live ? telemetry!.consumptionKwh : dummy.consumption;
  const spaceProduction = bucketSum(production);
  const home = homeTotals(
    data ?? { enabled: false },
    person?.address,
    production,
    live ? telemetry!.consumptionByMeter : [],
  );
  const youMake = sum(home.make);
  const youUse = sum(home.use);
  const shareKnown = home.makeKnown && home.useKnown;
  const youShare = home.paired ? Math.max(0, youMake - youUse) : 0;
  // Telemetry is the slow Azure aggregate. Do not block the whole home shell
  // on /me — space lines can paint as soon as telemetry (or keepPreviousData)
  // is ready; personal lines show unavailable until the profile arrives.
  const personalLoading = telemetryLoading && telemetry === undefined;
  const spaceMade = live ? telemetry!.totals.producedKwh : sum(spaceProduction);
  const spaceUsed = live
    ? telemetry!.totals.consumedKwh
    : sum(spaceConsumption);
  const labelledBattery = production.filter((series) =>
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

  let status: string | null = null;
  if (telemetryLoading) status = tProduction('loadingTelemetry');
  else if (telemetryError) status = tProduction('telemetryError');
  else if (!telemetry?.configured) status = tProduction('dbNotConfigured');
  else if (telemetry?.enabled && !telemetry?.dataFrom) {
    status = tProduction('noReadings');
  } else if (!live) status = tProduction('placeholderTelemetry');

  if (!isLoading && (!data?.enabled || !data.overview)) return null;
  if (isLoading || !data?.overview) return null;

  return (
    <section className="flex flex-col gap-4" data-energy-home="">
      <div>
        <p className={EYEBROW}>{t('eyebrow', { name: spaceName })}</p>
        <div className="mt-2 flex items-start justify-between gap-3">
          <h1
            className={cn(TITLE, 'min-w-0')}
            style={{ fontFamily: 'var(--font-family-heading)' }}
          >
            {t('title')}
          </h1>
          <EnergyViewToggle
            value="home"
            onChange={onViewChange}
            collectiveLabel={spaceName}
          />
        </div>
        <div className="mt-3">
          <TimeframeToggle value={timeframe} onChange={setTimeframe} />
        </div>
      </div>

      <div>
        <div className="mb-5 flex items-center justify-between gap-3">
          <p className={EYEBROW}>{t('balance')}</p>
          {status ? (
            <p className="m-0 text-1 text-muted-foreground">{status}</p>
          ) : (
            <p
              className={cn(EYEBROW, 'inline-flex items-center gap-1.5')}
              style={{ color: YOU_PRODUCE }}
            >
              <span
                className="inline-block size-1.5 rounded-full"
                style={{ backgroundColor: YOU_PRODUCE }}
                aria-hidden
              />
              {t('live')}
            </p>
          )}
        </div>

        {personalLoading ? (
          <HomeFiguresSkeleton />
        ) : (
          <div className="grid grid-cols-3 divide-x divide-border">
            <div className="min-w-0 px-2 text-center sm:pl-0 sm:pr-6 sm:text-left">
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
            <div className="min-w-0 px-2 text-center sm:px-6 sm:text-left">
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
            <div className="min-w-0 px-2 text-center sm:pl-6 sm:pr-0 sm:text-left">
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
        )}

        <div className="mt-6">
          {personalLoading ? (
            <HomeChartSkeleton height={340} />
          ) : (
            <EnergyTimeChart
              locale={locale}
              name={t('chartName')}
              timeHeading={t('chartTime')}
              series={chartSeries}
              labels={labels}
              height={340}
              valueSuffix={` ${t('kwhUnit')}`}
            />
          )}
        </div>

        {telemetryLoading ? (
          <HomeFiguresSkeleton size="small" className="mt-6" />
        ) : (
          <div className="mt-6 grid grid-cols-3 divide-x divide-border">
            <div className="min-w-0 px-2 text-center sm:pl-0 sm:pr-6 sm:text-left">
              <EnergyFigure
                label={t('nounProduces', { name: spaceName })}
                value={formatEnergy(spaceMade, locale)}
                unit={t('kwhUnit')}
                caption={t('overThisPeriod')}
                size="small"
              />
            </div>
            <div className="min-w-0 px-2 text-center sm:px-6 sm:text-left">
              <EnergyFigure
                label={t('nounConsumes', { name: spaceName })}
                value={formatEnergy(spaceUsed, locale)}
                unit={t('kwhUnit')}
                caption={t('overThisPeriod')}
                size="small"
              />
            </div>
            <div className="min-w-0 px-2 text-center sm:pl-6 sm:pr-0 sm:text-left">
              <EnergyFigure
                label={batteryKwh > 0 ? t('battery') : t('shared')}
                value={`${batteryShare}%`}
                caption={t('overThisPeriod')}
                size="small"
              />
            </div>
          </div>
        )}
      </div>

      {telemetryLoading ? (
        <div aria-hidden>
          <div className="flex items-start justify-between gap-4">
            <Wave className="h-5 w-40 max-w-full" />
            <div className="flex shrink-0 flex-col items-end gap-1">
              <Wave className="h-7 w-12" />
              <Wave className="h-3 w-24" />
            </div>
          </div>
          <div className="mt-4 h-1.5 overflow-hidden bg-foreground/10">
            <Wave className="h-full w-1/3 rounded-none" />
          </div>
        </div>
      ) : (
        <div>
          <div className="flex items-start justify-between gap-4">
            <p
              className="m-0 min-w-0 text-[17px] font-normal leading-[1.3] tracking-[-0.01em] text-foreground"
              style={{ fontFamily: 'var(--font-family-heading)' }}
            >
              {batteryKwh > 0
                ? t('batteryTitle', { name: spaceName })
                : t('sharedOnward')}
            </p>
            <div className="shrink-0 text-right">
              <p
                className={KPI_SM}
                style={{
                  fontFamily: 'var(--font-family-heading)',
                  color: YOU_PRODUCE,
                }}
              >
                {batteryShare}%
              </p>
              <p className="mt-1 text-[13px] text-muted-foreground">
                {t('youAdded', {
                  value: shareKnown
                    ? formatEnergy(youShare, locale)
                    : UNAVAILABLE,
                })}
              </p>
            </div>
          </div>
          <div className="mt-4 h-1.5 overflow-hidden bg-foreground/10">
            <div
              className="h-full"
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
