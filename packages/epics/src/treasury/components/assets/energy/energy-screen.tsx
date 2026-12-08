'use client';

import * as React from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useSpaceBySlug } from '@hypha-platform/core/client';
import { cn } from '@hypha-platform/ui-utils';
import {
  holdEnergySevenDaySettled,
  shouldHoldSettledForDisabledEnergy,
} from '../../../../common/energy-seven-day-settled';
import { useSpaceEnergy } from '../../../hooks/use-space-energy';
import { useSpaceEnergyTelemetry } from '../../../hooks/use-space-energy-telemetry';
import { SpaceEnergySection } from '../space-energy-section';
import { energySpaceNoun } from './energy-space-noun';
import { EnergyViewToggle, type EnergyView } from './energy-view-toggle';
import { EnergySectionSkeleton } from './loading-skeletons';
import {
  EYEBROW,
  MemberEnergyHome,
  TITLE,
  type HomeTelemetryActivity,
} from './member-energy-home';

/**
 * Home energy over time. The home / collective icons sit on the title row;
 * the period switch sits under the title on the home chart.
 *
 * Both views stay mounted after first open so telemetry SWR cache and the
 * home period toggle survive switches — remounting was aborting the Azure
 * scan and painting skeletons again.
 */
export function EnergyScreen({ spaceSlug }: { spaceSlug: string }) {
  const locale = useLocale();
  const t = useTranslations('Energy.home');
  const tSpaces = useTranslations('Spaces');
  const { space } = useSpaceBySlug(spaceSlug);
  const collectiveLabel = energySpaceNoun(space?.screenLayout, locale, {
    space: tSpaces('nounSpace'),
    community: tSpaces('nounCommunity'),
    organisation: tSpaces('nounOrganisation'),
    ecosystem: tSpaces('nounEcosystem'),
  });
  const { data, isLoading, error } = useSpaceEnergy(spaceSlug);
  const [view, setView] = React.useState<EnergyView>('home');
  const [visitedCollective, setVisitedCollective] = React.useState(false);
  const [homeTelemetry, setHomeTelemetry] =
    React.useState<HomeTelemetryActivity>({
      period: '1d',
      settled: false,
    });
  const energyOn = Boolean(data?.enabled && data.overview);

  React.useEffect(() => {
    if (view === 'collective') setVisitedCollective(true);
  }, [view]);

  // Start today's aggregate while the space config skeleton is still up so
  // MemberEnergyHome can hit a warm SWR/inflight entry instead of waiting
  // serially behind useSpaceEnergy.
  useSpaceEnergyTelemetry('1d', spaceSlug, {
    enabled: Boolean(spaceSlug?.trim()) && (isLoading || energyOn),
    refreshInterval: 0,
  });

  // The home chart already loads its selected period. A second seven-day
  // aggregate at the same time is what made both scans time out. Start 7d
  // after the first home period settles, and keep it on when the user
  // switches periods so the network menu does not lose its settled signal.
  useSpaceEnergyTelemetry('7d', spaceSlug, {
    enabled:
      energyOn &&
      (view !== 'home' ||
        homeTelemetry.period === '7d' ||
        homeTelemetry.settled),
    refreshInterval: 0,
  });

  const onHomeTelemetryActivity = React.useCallback(
    (activity: HomeTelemetryActivity) => {
      setHomeTelemetry((previous) => ({
        period: activity.period,
        settled: previous.settled || activity.settled,
      }));
    },
    [],
  );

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

  const showCollective = view === 'collective' || visitedCollective;

  return (
    <div className="flex flex-col gap-4">
      <div className={cn(view !== 'home' && 'hidden')}>
        <MemberEnergyHome
          spaceSlug={spaceSlug}
          onViewChange={setView}
          onTelemetryActivity={onHomeTelemetryActivity}
        />
      </div>
      {showCollective ? (
        <div
          className={cn(
            'flex flex-col gap-5 sm:gap-6',
            view !== 'collective' && 'hidden',
          )}
        >
          <header className="flex flex-col gap-3">
            <p className={cn(EYEBROW, 'hidden sm:block')}>
              {t('collectiveEyebrow', { name: collectiveLabel })}
            </p>
            <div className="flex items-start justify-between gap-3">
              <h1
                className={cn(TITLE, 'min-w-0 flex-1')}
                style={{ fontFamily: 'var(--font-family-heading)' }}
              >
                {t('collectiveTitle', { name: collectiveLabel })}
              </h1>
              <EnergyViewToggle
                value={view}
                onChange={setView}
                collectiveLabel={collectiveLabel}
              />
            </div>
          </header>
          <SpaceEnergySection spaceSlug={spaceSlug} />
        </div>
      ) : null}
    </div>
  );
}
