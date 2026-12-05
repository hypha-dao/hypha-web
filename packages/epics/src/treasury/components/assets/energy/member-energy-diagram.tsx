'use client';

import * as React from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMe, useSpaceBySlug } from '@hypha-platform/core/client';
import { useSpaceEnergy } from '../../../hooks/use-space-energy';
import { useSpaceEnergyTelemetry } from '../../../hooks/use-space-energy-telemetry';
import { MemberSpacePageTitle } from '../../../../people/components/member-space-page-title';
import { LineChart, type ChartSeries } from './charts';
import { PRODUCTION_DEFAULT_TIMEFRAME } from './energy-constants';
import {
  buildGridFlowSeries,
  buildProductionSeries,
  timeframeLabels,
  type Timeframe,
} from './dummy-data';
import { TimeframeToggle } from './timeframe-toggle';
import {
  MEMBER_BODY,
  MEMBER_EYEBROW,
  MEMBER_KPI,
  MEMBER_KPI_SM,
  MEMBER_SECTION_TITLE,
} from '../../../../people/components/member-type';
import {
  EnergyLineChartSkeleton,
  MemberEnergyBoardSkeleton,
} from './loading-skeletons';
import { energySpaceNoun } from './energy-space-noun';
import { homeTotals } from './member-energy-home-totals';
import { cn } from '@hypha-platform/ui-utils';

const SOLAR = '#3cae4a';
const SHARED = '#8a918c';
const COMMUNITY = '#3b6cb5';
const GRID = '#b0b0b0';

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

function EnergyFigure({
  label,
  value,
  unit,
  caption,
  size = 'large',
  accent = false,
}: {
  label: string;
  value: string;
  unit?: string;
  caption?: string;
  size?: 'large' | 'small';
  accent?: boolean;
}) {
  return (
    <div className="min-w-0">
      <p className={MEMBER_EYEBROW}>{label}</p>
      <p
        className={cn(
          size === 'small' ? `mt-1 ${MEMBER_KPI_SM}` : `mt-1.5 ${MEMBER_KPI}`,
        )}
        style={{
          color: accent || size === 'large' ? SOLAR : undefined,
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
        <p className={cn(MEMBER_BODY, 'mt-2 text-[12px] leading-snug')}>
          {caption}
        </p>
      ) : null}
    </div>
  );
}

export function MemberEnergyDiagram({ spaceSlug }: { spaceSlug: string }) {
  const locale = useLocale();
  const t = useTranslations('Energy.memberDiagram');
  const tProduction = useTranslations('Energy.productionConsumption');
  const { person } = useMe();
  const { space } = useSpaceBySlug(spaceSlug);
  const { data, isLoading } = useSpaceEnergy(spaceSlug);
  const spaceName = energySpaceNoun(space?.screenLayout, locale, {
    space: t('nounSpace'),
    community: t('nounCommunity'),
    organisation: t('nounOrganisation'),
    ecosystem: t('nounEcosystem'),
  });
  const [timeframe, setTimeframe] = React.useState<Timeframe>(
    PRODUCTION_DEFAULT_TIMEFRAME,
  );
  const {
    data: telemetry,
    isLoading: telemetryLoading,
    error: telemetryError,
  } = useSpaceEnergyTelemetry(timeframe, spaceSlug);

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
  const communityUse = live ? telemetry!.consumptionKwh : dummy.consumption;
  const dummyGrid = React.useMemo(
    () => buildGridFlowSeries(dummy.perSource, dummy.consumption),
    [dummy.consumption, dummy.perSource],
  );
  const gridImport = live ? telemetry!.gridImportKwh : dummyGrid.gridImport;
  const gridExport = live ? telemetry!.gridExportKwh : dummyGrid.gridExport;
  const communityMake = bucketSum(production);

  // Always resolve against the signed-in wallet — never gate on live telemetry.
  const home = homeTotals(
    data ?? { enabled: false },
    person?.address,
    production,
    live ? telemetry!.consumptionByMeter : [],
  );
  const youMake = sum(home.make);
  const youUse = sum(home.use);
  const youShare = home.paired ? Math.max(0, youMake - youUse) : 0;
  const communityMade = live
    ? telemetry!.totals.producedKwh
    : sum(communityMake);
  const communityUsed = live
    ? telemetry!.totals.consumedKwh
    : sum(communityUse);
  const labelledBattery = production.filter((series) =>
    (series.label ?? '').toLowerCase().includes('battery'),
  );
  const batterySeries =
    labelledBattery.length > 0
      ? labelledBattery
      : production.filter(
          (_, index) =>
            (data?.sources?.[index]?.sourceType ?? '').toUpperCase() ===
            'BATTERY',
        );
  const batteryKwh = sum(batterySeries.flatMap((series) => series.values));
  const batteryShare =
    communityMade > 0 ? Math.round((batteryKwh / communityMade) * 100) : 0;
  const exportedShare =
    communityMade > 0 ? Math.round((sum(gridExport) / communityMade) * 100) : 0;
  const meterPercent = batteryKwh > 0 ? batteryShare : exportedShare;

  if (!isLoading && (!data?.enabled || !data.overview)) return null;
  if (isLoading || !data?.overview) return <MemberEnergyBoardSkeleton />;

  // Each point is this member's share of that bucket. "You make" is the sum.
  const yourSolar = home.makeIsHome ? home.make : communityMake.map(() => 0);

  const series: ChartSeries[] = [
    {
      key: 'solar',
      label: t('yourSolar'),
      color: SOLAR,
      values: yourSolar,
      dots: true,
    },
    {
      key: 'shared',
      label: t('shared'),
      color: SHARED,
      values: home.paired
        ? yourSolar.map((made, index) =>
            Math.max(0, made - (home.use[index] ?? 0)),
          )
        : gridExport.map(() => 0),
    },
    {
      key: 'community',
      label: t('communityUse', { name: spaceName }),
      color: COMMUNITY,
      values: communityUse,
    },
    {
      key: 'grid',
      label: t('grid'),
      color: GRID,
      values: gridImport,
    },
  ];
  const titleKey =
    timeframe === '30d'
      ? 'title30d'
      : timeframe === '90d'
      ? 'title90d'
      : timeframe === '12m'
      ? 'title12m'
      : 'title7d';

  return (
    <section className="flex flex-col gap-4" data-member-energy="">
      <MemberSpacePageTitle
        title={t(titleKey)}
        screen="energy"
        eyebrow={t('eyebrow', { name: spaceName })}
        memberTitle={t(titleKey)}
        actions={<TimeframeToggle value={timeframe} onChange={setTimeframe} />}
      />

      <div>
        <div className="mb-5 flex items-center justify-between gap-3">
          <p className={MEMBER_EYEBROW}>{t('balance')}</p>
          {live ? (
            <p
              className={cn(MEMBER_EYEBROW, 'inline-flex items-center gap-1.5')}
              style={{ color: SOLAR }}
            >
              <span
                className="inline-block size-1.5 rounded-full"
                style={{ backgroundColor: SOLAR }}
                aria-hidden
              />
              {t('live')}
            </p>
          ) : (
            <p className="m-0 text-1 text-muted-foreground">
              {telemetryLoading
                ? tProduction('loadingTelemetry')
                : telemetryError
                ? tProduction('telemetryError')
                : !telemetry?.configured
                ? tProduction('dbNotConfigured')
                : telemetry?.enabled && !telemetry?.dataFrom
                ? tProduction('noReadings')
                : tProduction('placeholderTelemetry')}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 gap-6 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-border">
          <div className="min-w-0 sm:pr-6">
            <EnergyFigure
              label={t('youMake')}
              value={formatEnergy(youMake, locale)}
              unit={t('kwhUnit')}
              caption={
                home.makeIsHome
                  ? t('fromYourShare')
                  : t('madeHere', { name: spaceName })
              }
              accent
            />
          </div>
          <div className="min-w-0 sm:px-6">
            <EnergyFigure
              label={t('youUse')}
              value={formatEnergy(youUse, locale)}
              unit={t('kwhUnit')}
              caption={
                home.useIsHome
                  ? t('usedAtHome')
                  : t('usedHere', { name: spaceName })
              }
            />
          </div>
          <div className="min-w-0 sm:pl-6">
            <EnergyFigure
              label={t('youShare')}
              value={formatEnergy(youShare, locale)}
              unit={t('kwhUnit')}
              caption={
                home.paired
                  ? t('passedOn')
                  : t('passedOnCommunity', { name: spaceName })
              }
              accent
            />
          </div>
        </div>

        <div className="mt-6">
          {telemetryLoading ? (
            <EnergyLineChartSkeleton height={340} />
          ) : (
            <LineChart
              series={series}
              labels={labels}
              height={340}
              valueSuffix={` ${t('kwhUnit')}`}
              bands={[
                t('zoneRoof'),
                t('zoneBattery'),
                t('zoneNeighbours', { name: spaceName }),
              ]}
            />
          )}
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-border">
          <div className="min-w-0 sm:pr-6">
            <EnergyFigure
              label={t('communityMakes', { name: spaceName })}
              value={formatEnergy(communityMade, locale)}
              unit={t('kwhUnit')}
              caption={t('overThisPeriod')}
              size="small"
            />
          </div>
          <div className="min-w-0 sm:px-6">
            <EnergyFigure
              label={t('communityUses', { name: spaceName })}
              value={formatEnergy(communityUsed, locale)}
              unit={t('kwhUnit')}
              caption={t('overThisPeriod')}
              size="small"
            />
          </div>
          <div className="min-w-0 sm:pl-6">
            <EnergyFigure
              label={batteryKwh > 0 ? t('battery') : t('shared')}
              value={`${meterPercent}%`}
              caption={t('overThisPeriod')}
              size="small"
            />
          </div>
        </div>
      </div>

      <div>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className={MEMBER_SECTION_TITLE}>
              {batteryKwh > 0
                ? t('neighbourhoodBattery', { name: spaceName })
                : t('sharedOnward')}
            </p>
            <p className={cn(MEMBER_BODY, 'mt-1 text-[13px]')}>
              {t('youAdded', {
                value: formatEnergy(youShare, locale),
              })}
            </p>
          </div>
          <p className={MEMBER_KPI_SM} style={{ color: SOLAR }}>
            {meterPercent}%
          </p>
        </div>
        <div className="mt-4 h-1.5 overflow-hidden bg-foreground/10">
          <div
            className="h-full"
            style={{
              width: `${Math.max(0, Math.min(100, meterPercent))}%`,
              backgroundColor: SOLAR,
            }}
          />
        </div>
      </div>
    </section>
  );
}
