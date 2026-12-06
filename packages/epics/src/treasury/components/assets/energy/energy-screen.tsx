'use client';

import * as React from 'react';
import {
  holdEnergySevenDaySettled,
  shouldHoldSettledForDisabledEnergy,
} from '../../../../common/energy-seven-day-settled';
import { useSpaceEnergy } from '../../../hooks/use-space-energy';
import { useSpaceEnergyTelemetry } from '../../../hooks/use-space-energy-telemetry';
import { SpaceEnergySection } from '../space-energy-section';
import { EnergyViewToggle, type EnergyView } from './energy-view-toggle';
import { EnergySectionSkeleton } from './loading-skeletons';
import {
  MemberEnergyHome,
  type HomeTelemetryActivity,
} from './member-energy-home';

/**
 * Home energy over time, with the existing collective dashboard one icon away.
 * The toggle stays mounted across both views so keyboard focus survives the switch.
 */
export function EnergyScreen({ spaceSlug }: { spaceSlug: string }) {
  const { data, isLoading, error } = useSpaceEnergy(spaceSlug);
  const [view, setView] = React.useState<EnergyView>('home');
  const [homeTelemetry, setHomeTelemetry] =
    React.useState<HomeTelemetryActivity>({
      period: '7d',
      settled: false,
    });
  const energyOn = Boolean(data?.enabled && data.overview);

  // The home chart already loads its selected period. A second seven-day
  // aggregate at the same time is what made both scans time out. Start 7d
  // after that scan when the chart is on a longer period, so the network
  // menu still gets its settled signal.
  useSpaceEnergyTelemetry('7d', spaceSlug, {
    enabled:
      energyOn &&
      (view !== 'home' ||
        homeTelemetry.period === '7d' ||
        homeTelemetry.settled),
    refreshInterval: 0,
  });

  React.useEffect(() => {
    if (
      shouldHoldSettledForDisabledEnergy(isLoading, data) ||
      (error && !data)
    ) {
      return holdEnergySevenDaySettled();
    }
  }, [data, error, isLoading]);

  if (!isLoading && (!data?.enabled || !data.overview)) return null;
  if (isLoading || !data?.overview) return <EnergySectionSkeleton />;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <EnergyViewToggle value={view} onChange={setView} />
      </div>
      {view === 'collective' ? (
        <SpaceEnergySection spaceSlug={spaceSlug} />
      ) : (
        <MemberEnergyHome
          spaceSlug={spaceSlug}
          onTelemetryActivity={setHomeTelemetry}
        />
      )}
    </div>
  );
}
