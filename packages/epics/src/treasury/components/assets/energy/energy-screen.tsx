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
import { PRODUCTION_DEFAULT_TIMEFRAME } from './energy-constants';
import { namedSpaceScreen } from '../../../../common/space-section-nav';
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
      period: PRODUCTION_DEFAULT_TIMEFRAME,
      settled: false,
    });
  const energyOn = Boolean(data?.enabled && data.overview);

  React.useEffect(() => {
    if (view === 'collective') setVisitedCollective(true);
  }, [view]);

  // Home and Flows both default to 7d (day-bucket cache). Start that scan
  // while the space config skeleton is still up so MemberEnergyHome hits a
  // warm SWR/inflight entry instead of waiting serially behind useSpaceEnergy.
  useSpaceEnergyTelemetry(PRODUCTION_DEFAULT_TIMEFRAME, spaceSlug, {
    enabled: Boolean(spaceSlug?.trim()) && (isLoading || energyOn),
    refreshInterval: 0,
  });

  // Hourly 1d is a separate Azure path and stalls when it races the default
  // 7d scan. Only fetch it when the user opens Today — MemberEnergyHome
  // already requests the selected period.
  useSpaceEnergyTelemetry('1d', spaceSlug, {
    enabled: energyOn && homeTelemetry.period === '1d',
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
          <header className="flex flex-col gap-2">
            <p className={cn(EYEBROW, 'hidden sm:block')}>
              {t('collectiveEyebrow', { name: collectiveLabel })}
            </p>
            <div className="flex items-start justify-between gap-3">
              <h1
                className={cn(TITLE, 'min-w-0 flex-1')}
                style={{ fontFamily: 'var(--font-family-heading)' }}
              >
                {namedSpaceScreen(
                  'energy',
                  t('collectiveTitle', { name: collectiveLabel }),
                  space?.screenLayout,
                  locale,
                )}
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
