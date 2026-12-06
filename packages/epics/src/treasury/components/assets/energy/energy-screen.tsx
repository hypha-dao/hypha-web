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
import { MemberEnergyHome } from './member-energy-home';

/**
 * Home energy over time, with the existing collective dashboard one icon away.
 * The toggle stays mounted across both views so keyboard focus survives the switch.
 */
export function EnergyScreen({ spaceSlug }: { spaceSlug: string }) {
  const { data, isLoading, error } = useSpaceEnergy(spaceSlug);
  const [view, setView] = React.useState<EnergyView>('home');
  const energyOn = Boolean(data?.enabled && data.overview);

  // Keep a seven-day subscription even when the home chart shows another
  // period. Dropping it releases the settled signal the network menu waits on.
  useSpaceEnergyTelemetry('7d', spaceSlug, {
    enabled: energyOn,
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
        <MemberEnergyHome spaceSlug={spaceSlug} />
      )}
    </div>
  );
}
