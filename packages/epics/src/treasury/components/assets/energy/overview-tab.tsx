'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import { UsersIcon, ZapIcon } from 'lucide-react';
import { ENERGY_PALETTE } from './energy-palette';
import { SourceCard, SectionTitle } from './shared';
import { ConsumerConsumptionCard } from './consumer-consumption-card';
import {
  formatEnergyPricePerKwh,
  resolveEnergyParticipantDisplay,
  resolveEnergyPersonId,
  sourceCardLabel,
} from './format';
import type { EnergyTabProps } from './energy-tab-props';
import { energyAvatarLoading } from './energy-tab-props';
import {
  EnergyListRevealButton,
  useEnergyListReveal,
} from './energy-list-reveal';

export const EnergyOverviewTab = ({
  spaceSlug,
  data,
  people,
  peopleLoading,
}: EnergyTabProps) => {
  const t = useTranslations('Energy.overview');
  const tShared = useTranslations('Energy.shared');
  const sources = data.sources ?? [];
  // A failed device read leaves `deviceIds` null, so whether that member
  // consumes is unknown; show the list as unavailable rather than guess.
  const consumersUnavailable =
    data.memberAddressesOk === false ||
    (data.memberDetails ?? []).some((detail) => detail.deviceIds === null);
  const sourcesUnavailable = data.sourcesOk === false;

  const deviceIdsByAddress = React.useMemo(() => {
    const map = new Map<string, number[] | null>();
    (data.memberDetails ?? []).forEach((detail) => {
      map.set(detail.address.toLowerCase(), detail.deviceIds ?? null);
    });
    return map;
  }, [data.memberDetails]);

  const consumers = React.useMemo(
    () =>
      (data.members ?? []).filter((address) => {
        const deviceIds = deviceIdsByAddress.get(address.toLowerCase());
        return deviceIds === undefined || deviceIds === null
          ? true
          : deviceIds.length > 0;
      }),
    [data.members, deviceIdsByAddress],
  );
  const consumerList = useEnergyListReveal(consumers);
  const sourceList = useEnergyListReveal(sources);

  const participantProfiles = data.participantProfiles;
  const sourceFallback = tShared('source');
  const sourceTypeLabels = {
    SOLAR: tShared('sourceTypeSolar'),
    BATTERY: tShared('sourceTypeBattery'),
  };

  return (
    <div className="flex flex-col gap-7 sm:gap-8">
      <section className="flex flex-col gap-3 sm:gap-4">
        <SectionTitle
          title={t('consumersTitle')}
          description={t('consumersDescription')}
          right={
            consumersUnavailable ? null : (
              <span className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
                <UsersIcon size={14} />
                {t('consumerCount', { count: consumers.length })}
              </span>
            )
          }
        />
        {consumersUnavailable ? (
          <p className="text-2 text-muted-foreground">
            {t('consumersUnavailable')}
          </p>
        ) : consumers.length ? (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-1 gap-2.5 sm:gap-3 md:grid-cols-2 xl:grid-cols-3">
              {consumerList.visible.map((address, index) => {
                const display = resolveEnergyParticipantDisplay(
                  address,
                  people,
                  participantProfiles,
                );
                return (
                  <ConsumerConsumptionCard
                    key={address}
                    spaceSlug={spaceSlug}
                    address={address}
                    displayName={display.displayName}
                    avatarUrl={display.avatarUrl}
                    personId={resolveEnergyPersonId(
                      address,
                      people,
                      participantProfiles,
                    )}
                    subtitle={display.subtitle}
                    isLoading={energyAvatarLoading(
                      address,
                      peopleLoading,
                      participantProfiles,
                    )}
                    deviceIds={
                      deviceIdsByAddress.get(address.toLowerCase()) ?? null
                    }
                    priority={index < 3}
                  />
                );
              })}
            </div>
            {consumerList.canToggle ? (
              <EnergyListRevealButton
                hidden={consumerList.hidden}
                expanded={consumerList.expanded}
                onToggle={consumerList.toggle}
              />
            ) : null}
          </div>
        ) : (
          <p className="text-2 text-muted-foreground">{t('noConsumers')}</p>
        )}
      </section>

      <section className="flex flex-col gap-3 sm:gap-4">
        <SectionTitle
          title={t('sourcesTitle')}
          description={t('sourcesDescription')}
          right={
            sourcesUnavailable ? null : (
              <span className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
                <ZapIcon size={14} />
                {t('sourceCount', { count: sources.length })}
              </span>
            )
          }
        />
        {sourcesUnavailable ? (
          <p className="text-2 text-muted-foreground">
            {t('sourcesUnavailable')}
          </p>
        ) : sources.length ? (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-1 gap-2.5 sm:gap-3 md:grid-cols-2 xl:grid-cols-3">
              {sourceList.visible.map((source, index) => {
                const originalIndex = sources.indexOf(source);
                return (
                  <SourceCard
                    key={source.sourceId}
                    label={sourceCardLabel(
                      source,
                      originalIndex >= 0 ? originalIndex : index,
                      sourceFallback,
                      sourceTypeLabels,
                    )}
                    type={source.sourceType}
                    basePrice={formatEnergyPricePerKwh(source.basePricePerKwh)}
                    active={source.active}
                    accent={
                      ENERGY_PALETTE[
                        (originalIndex >= 0 ? originalIndex : index) %
                          ENERGY_PALETTE.length
                      ]!
                    }
                  />
                );
              })}
            </div>
            {sourceList.canToggle ? (
              <EnergyListRevealButton
                hidden={sourceList.hidden}
                expanded={sourceList.expanded}
                onToggle={sourceList.toggle}
              />
            ) : null}
          </div>
        ) : (
          <p className="text-2 text-muted-foreground">{t('noSources')}</p>
        )}
      </section>
    </div>
  );
};
