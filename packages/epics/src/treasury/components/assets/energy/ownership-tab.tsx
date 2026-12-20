'use client';

import * as React from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ChevronDownIcon } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { PersonAvatar } from '../../../../people/components/person-avatar';
import type { EnergyParticipantProfile } from '../../../hooks/use-space-energy';
import { useEnergySevenDaySettled } from '../../../../common/energy-seven-day-settled';
import { matchEnergySourceByName } from '@hypha-platform/core/client';
import { useSpaceEnergyTelemetry } from '../../../hooks/use-space-energy-telemetry';
import { BarChart, type ChartSeries } from './charts';
import { buildProductionSeries, timeframeLabels } from './dummy-data';
import { OWNERSHIP_COLLAPSED_PERIOD } from './energy-constants';
import { ENERGY_PALETTE } from './energy-palette';
import { type EnergyPerson } from './use-energy-people';
import {
  energyAxisUnitForPeriod,
  formatBpsPct,
  formatEnergyAxisLabels,
  resolveEnergyParticipantDisplay,
  resolveEnergyPersonId,
  sourceDisplayName,
  shortAddr,
  UNAVAILABLE,
} from './format';
import {
  buildSourceProductionSeries,
  granularityLabels,
  telemetryPeriodForOwnershipWindow,
  type Granularity,
  type OwnershipProductionWindow,
} from './granularity';
import { GranularityToggle } from './granularity-toggle';
import type { EnergyTabProps } from './energy-tab-props';
import { energyAvatarLoading } from './energy-tab-props';
import {
  EnergyListRevealButton,
  useEnergyListReveal,
} from './energy-list-reveal';
import { EnergyChartSkeleton, EnergyTextSkeleton } from './loading-skeletons';

type Owner = { address: string; bps: number };

type SourceGroup = {
  sourceId: string;
  name: string;
  /** Index of this source in the registered source list (`data.sources`). */
  sourceIndex: number;
  /**
   * On-chain internal price units: value / 100 = stablecoin per kWh.
   * Null when this source was not in the loaded source list.
   */
  basePricePerKwh: number | null;
  owners: Owner[];
};

/**
 * Production series for one source under a daily/weekly/monthly granularity,
 * or the collapsed-row 7d window. Live interval telemetry when available;
 * deterministic placeholder otherwise. Solar series come from
 * `productionBySource`; battery discharge is a separate list. Match by
 * source name, then by index across the combined lists.
 */
const useSourceProduction = (
  sourceIndex: number,
  sourceName: string,
  window: OwnershipProductionWindow,
  locale: string,
  spaceSlug: string,
  enabled = true,
) => {
  const period = telemetryPeriodForOwnershipWindow(window);
  const {
    data: telemetry,
    isLoading,
    error,
  } = useSpaceEnergyTelemetry(period, spaceSlug, { enabled });

  const live = Boolean(
    telemetry?.period === period &&
      telemetry.enabled &&
      telemetry.configured &&
      !error &&
      telemetry.dataFrom,
  );

  return React.useMemo(() => {
    // Disabled (waiting on 7d) and in-flight must not fall back to placeholder
    // series — that briefly renders default/fake "earned from source" amounts.
    if (!enabled || isLoading) {
      return {
        labels: [] as string[],
        values: [] as number[],
        isPlaceholder: false,
        isLoading: true,
      };
    }
    const liveSeries = live
      ? (() => {
          const all = [
            ...telemetry!.productionBySource,
            ...(telemetry!.batteryDischargeBySource ?? []),
          ].filter((series) => series.meterId !== 0);
          const matched = matchEnergySourceByName(
            sourceName,
            all.map((series) => ({
              sourceId: String(series.meterId),
              sourceLabel: series.label,
              sourceDisplayName: series.label,
            })),
          );
          return (
            (matched
              ? all.find(
                  (series) => String(series.meterId) === matched.sourceId,
                )
              : undefined) ?? all[sourceIndex]
          );
        })()
      : undefined;
    // Meter 0 is a community-level Hypha.API total, not a per-source series.
    if (liveSeries && liveSeries.meterId !== 0) {
      const period = telemetryPeriodForOwnershipWindow(window);
      return {
        labels: formatEnergyAxisLabels(
          telemetry!.labels,
          energyAxisUnitForPeriod(period),
          locale,
        ),
        values: liveSeries.valuesKwh,
        isPlaceholder: false,
        isLoading: false,
      };
    }
    if (window === OWNERSHIP_COLLAPSED_PERIOD) {
      return {
        labels: timeframeLabels(OWNERSHIP_COLLAPSED_PERIOD, locale),
        values:
          buildProductionSeries([sourceName], OWNERSHIP_COLLAPSED_PERIOD)
            .perSource[0]?.values ?? [],
        isPlaceholder: true,
        isLoading: false,
      };
    }
    return {
      labels: granularityLabels(window, locale),
      values: buildSourceProductionSeries(sourceName, window),
      isPlaceholder: true,
      isLoading: false,
    };
  }, [
    enabled,
    live,
    telemetry,
    sourceIndex,
    sourceName,
    window,
    isLoading,
    locale,
  ]);
};

const earningsFromProduction = (
  productionKwh: number[],
  basePricePerKwh: number,
  bps: number,
) => productionKwh.map((kwh) => kwh * (basePricePerKwh / 100) * (bps / 10_000));

const formatEarnings = (value: number) =>
  value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const OwnerEarningsChart = ({
  group,
  owner,
  accent,
  spaceSlug,
}: {
  group: SourceGroup;
  owner: Owner;
  accent: string;
  spaceSlug: string;
}) => {
  const locale = useLocale();
  const t = useTranslations('Energy.ownership');
  const [granularity, setGranularity] = React.useState<Granularity>('daily');
  const sevenDaySettled = useEnergySevenDaySettled();
  const production = useSourceProduction(
    group.sourceIndex,
    group.name,
    granularity,
    locale,
    spaceSlug,
    sevenDaySettled,
  );

  const earnings =
    group.basePricePerKwh === null
      ? []
      : earningsFromProduction(
          production.values,
          group.basePricePerKwh,
          owner.bps,
        );
  const total = earnings.reduce((a, b) => a + b, 0);

  const series: ChartSeries[] = [
    {
      key: 'earnings',
      label: t('earnings'),
      color: accent,
      values: earnings.map((v) => Math.round(v * 100) / 100),
    },
  ];

  return (
    <div className="flex flex-col gap-3 border-t border-border px-3 pb-3 pt-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        {production.isLoading ? (
          <EnergyTextSkeleton className="w-56" />
        ) : (
          <p className="text-1 text-neutral-11">
            {t('earningsOverWindow', { amount: formatEarnings(total) })}
          </p>
        )}
        <GranularityToggle value={granularity} onChange={setGranularity} />
      </div>
      {production.isLoading ? (
        <EnergyChartSkeleton height={200} bars={10} />
      ) : (
        <BarChart
          series={series}
          labels={production.labels}
          mode="grouped"
          height={200}
          valueSuffix={t('eurcSuffix')}
          valueDecimals={2}
          showLegend={false}
        />
      )}
      {production.isLoading ? (
        <EnergyTextSkeleton className="w-72" />
      ) : (
        <p className="text-1 text-neutral-11">
          {production.isPlaceholder
            ? t('placeholderEstimate')
            : t('liveEstimate')}
        </p>
      )}
    </div>
  );
};

const OwnerEarningsRow = ({
  spaceSlug,
  group,
  owner,
  displayName,
  avatarUrl,
  personId,
  isLoading,
  accent,
  totalEarned,
  totalIsPlaceholder,
  earningsLoading,
  earningsUnavailable,
}: {
  spaceSlug: string;
  group: SourceGroup;
  owner: Owner;
  displayName: string;
  avatarUrl?: string;
  personId?: number;
  isLoading?: boolean;
  accent: string;
  totalEarned: number | null;
  totalIsPlaceholder: boolean;
  earningsLoading?: boolean;
  earningsUnavailable: boolean;
}) => {
  const t = useTranslations('Energy.ownership');
  const [expanded, setExpanded] = React.useState(false);

  return (
    <div className="craft-card border-border/50">
      <button
        type="button"
        className="flex w-full items-center gap-2.5 p-2.5 text-left sm:gap-3 sm:p-3"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
      >
        <PersonAvatar
          avatarSrc={avatarUrl}
          userName={displayName}
          size="md"
          shape="circle"
          isLoading={isLoading}
          personId={personId}
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-2 font-medium tracking-tight text-foreground">
            {displayName}
          </p>
          {earningsUnavailable || totalEarned === null ? (
            <p className="craft-meta truncate">{UNAVAILABLE}</p>
          ) : earningsLoading ? (
            <EnergyTextSkeleton className="mt-1 w-48" />
          ) : (
            <p className="craft-meta min-w-0 break-words">
              {t('earnedFromSource', {
                prefix: totalIsPlaceholder ? '≈ ' : '',
                amount: formatEarnings(totalEarned),
              })}
            </p>
          )}
        </div>
        <span
          className="shrink-0 rounded-full px-2 py-1 text-1 font-medium"
          style={{ backgroundColor: `${accent}22`, color: accent }}
        >
          {formatBpsPct(owner.bps)}
        </span>
        <ChevronDownIcon
          size={16}
          className={cn(
            'shrink-0 text-muted-foreground transition-transform duration-200',
            expanded && 'rotate-180',
          )}
          aria-hidden
        />
      </button>
      {expanded ? (
        earningsUnavailable ? (
          <p className="border-t border-border/50 px-3 pb-3 pt-3 text-[12px] text-muted-foreground">
            {t('earningsUnavailable')}
          </p>
        ) : (
          <OwnerEarningsChart
            group={group}
            owner={owner}
            accent={accent}
            spaceSlug={spaceSlug}
          />
        )
      ) : null}
    </div>
  );
};

const SourceOwnershipCard = ({
  spaceSlug,
  group,
  accent,
  people,
  participantProfiles,
  peopleLoading,
  earningsUnavailable,
}: {
  spaceSlug: string;
  group: SourceGroup;
  accent: string;
  people: Record<string, EnergyPerson | null>;
  participantProfiles?: Record<string, EnergyParticipantProfile>;
  peopleLoading: boolean;
  earningsUnavailable: boolean;
}) => {
  const locale = useLocale();
  const t = useTranslations('Energy.ownership');
  const tShared = useTranslations('Energy.shared');
  const production = useSourceProduction(
    group.sourceIndex,
    group.name,
    OWNERSHIP_COLLAPSED_PERIOD,
    locale,
    spaceSlug,
    !earningsUnavailable,
  );
  const totalProductionKwh = production.values.reduce((a, b) => a + b, 0);
  const ownerList = useEnergyListReveal(group.owners);

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <span
            className="h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: accent }}
          />
          <CardTitle>{group.name}</CardTitle>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {ownerList.visible.map((owner) => {
          const display = resolveEnergyParticipantDisplay(
            owner.address,
            people,
            participantProfiles,
          );
          return (
            <OwnerEarningsRow
              spaceSlug={spaceSlug}
              key={`${group.sourceId}-${owner.address}`}
              group={group}
              owner={owner}
              displayName={display.displayName}
              avatarUrl={display.avatarUrl}
              personId={resolveEnergyPersonId(
                owner.address,
                people,
                participantProfiles,
              )}
              isLoading={energyAvatarLoading(
                owner.address,
                peopleLoading,
                participantProfiles,
              )}
              accent={accent}
              totalEarned={
                group.basePricePerKwh === null
                  ? null
                  : totalProductionKwh *
                    (group.basePricePerKwh / 100) *
                    (owner.bps / 10_000)
              }
              totalIsPlaceholder={production.isPlaceholder}
              earningsLoading={production.isLoading}
              earningsUnavailable={earningsUnavailable}
            />
          );
        })}
        {ownerList.canToggle ? (
          <EnergyListRevealButton
            hidden={ownerList.hidden}
            expanded={ownerList.expanded}
            onToggle={ownerList.toggle}
          />
        ) : null}
        {earningsUnavailable ? (
          <p className="text-[12px] text-muted-foreground">
            {t('earningsUnavailable')}
          </p>
        ) : production.isLoading ? (
          <EnergyTextSkeleton className="w-64" />
        ) : (
          <p className="text-[12px] text-muted-foreground">
            {t('earningsHint', {
              dataType: production.isPlaceholder ? t('placeholder') : t('live'),
            })}
          </p>
        )}
      </CardContent>
    </Card>
  );
};

export const OwnershipTab = ({
  spaceSlug,
  data,
  people,
  peopleLoading,
}: EnergyTabProps) => {
  const t = useTranslations('Energy.ownership');
  const tShared = useTranslations('Energy.shared');
  const details = data.memberDetails ?? [];

  // sourceId -> { type, label, index, price } from the registered source list
  // so we can show friendly names (Solar / Battery) instead of the raw
  // on-chain id and derive earnings from the source base price.
  const sourceMeta = React.useMemo(() => {
    const map = new Map<
      string,
      {
        type: string;
        label: string;
        displayName?: string;
        index: number;
        basePricePerKwh: number;
      }
    >();
    (data.sources ?? []).forEach((source, index) => {
      map.set(source.sourceId.toLowerCase(), {
        type: source.sourceType,
        label: source.sourceLabel,
        displayName: source.sourceDisplayName,
        index,
        basePricePerKwh: Number(source.basePricePerKwh) || 0,
      });
    });
    return map;
  }, [data.sources]);

  const { groups } = React.useMemo(() => {
    const map = new Map<string, { owners: Owner[] }>();
    for (const member of details) {
      for (const ownership of member.ownerships) {
        // Hide members with no active share in the source.
        if (ownership.ownershipBps <= 0) continue;
        const existing = map.get(ownership.sourceId) ?? { owners: [] };
        existing.owners.push({
          address: member.address,
          bps: ownership.ownershipBps,
        });
        map.set(ownership.sourceId, existing);
      }
    }
    const groups: SourceGroup[] = Array.from(map.entries())
      .filter(([, value]) => value.owners.length > 0)
      .map(([sourceId, value], index) => {
        const meta = sourceMeta.get(sourceId.toLowerCase());
        return {
          sourceId,
          name: sourceDisplayName(
            meta?.type,
            meta?.label,
            index,
            tShared('source'),
            {
              SOLAR: tShared('sourceTypeSolar'),
              BATTERY: tShared('sourceTypeBattery'),
            },
            meta?.displayName,
          ),
          sourceIndex: meta?.index ?? index,
          basePricePerKwh: meta ? meta.basePricePerKwh : null,
          owners: value.owners.sort((a, b) => b.bps - a.bps),
        };
      });
    return { groups };
  }, [details, sourceMeta, tShared]);

  const participantProfiles = data.participantProfiles;
  const groupList = useEnergyListReveal(groups);

  if (data.memberAddressesOk === false) {
    return (
      <p className="text-2 text-muted-foreground">
        {tShared('memberListUnavailable')}
      </p>
    );
  }

  // An empty or partial grouping would misstate who owns the sources.
  if (details.some((member) => member.ownershipsOk === false)) {
    return (
      <p className="text-2 text-muted-foreground">
        {t('ownershipUnavailable')}
      </p>
    );
  }

  if (!groups.length) {
    return <p className="text-2 text-muted-foreground">{t('noOwnership')}</p>;
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {groupList.visible.map((group) => {
          const index = groups.indexOf(group);
          return (
            <SourceOwnershipCard
              key={group.sourceId}
              spaceSlug={spaceSlug}
              group={group}
              accent={ENERGY_PALETTE[index % ENERGY_PALETTE.length]!}
              people={people}
              participantProfiles={participantProfiles}
              peopleLoading={peopleLoading}
              earningsUnavailable={group.basePricePerKwh === null}
            />
          );
        })}
      </div>
      {groupList.canToggle ? (
        <EnergyListRevealButton
          hidden={groupList.hidden}
          expanded={groupList.expanded}
          onToggle={groupList.toggle}
        />
      ) : null}
    </div>
  );
};
