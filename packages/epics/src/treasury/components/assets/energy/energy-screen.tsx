'use client';

import * as React from 'react';
import { useSpaceEnergy } from '../../../hooks/use-space-energy';
import { SpaceEnergySection } from '../space-energy-section';
import { EnergySectionSkeleton } from './loading-skeletons';
import { MemberEnergyHome } from './member-energy-home';
import { EnergyViewToggle, type EnergyView } from './energy-view-toggle';

/**
 * Home energy over time, with the existing collective dashboard one icon away.
 */
export function EnergyScreen({ spaceSlug }: { spaceSlug: string }) {
  const { data, isLoading } = useSpaceEnergy(spaceSlug);
  const [view, setView] = React.useState<EnergyView>('home');

  if (!isLoading && (!data?.enabled || !data.overview)) return null;
  if (isLoading || !data?.overview) return <EnergySectionSkeleton />;

  if (view === 'collective') {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex justify-end">
          <EnergyViewToggle value={view} onChange={setView} />
        </div>
        <SpaceEnergySection spaceSlug={spaceSlug} />
      </div>
    );
  }

  return (
    <MemberEnergyHome
      spaceSlug={spaceSlug}
      view={view}
      onViewChange={setView}
    />
  );
}
